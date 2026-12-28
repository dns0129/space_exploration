import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { ShipDynamics } from "../src/ship-dynamics";
import { SurfaceScene } from "../src/surface-scene";
import { tidalLandingPoint } from "../src/tidal-worlds";
import { atmosphereEntry } from "../src/atmosphere";
import { VisibleGround } from "../src/visible-ground";
import type { WalkingDynamics } from "../src/walking-dynamics";
import { buildWalkingTerrain, PATCH_HALF_EXTENT_M, terrainTopology } from "../src/walking-terrain";

// Independent of the block bounds. Every skipped triangle must be entirely
// outside a side plane or be a back face in Float32 clip coordinates.
function verifyIndices(camera: THREE.PerspectiveCamera, mesh: THREE.Mesh, source: THREE.BufferGeometry) {
  const mv = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
  const m = mv.elements.map(Math.fround), p = camera.projectionMatrix.elements.map(Math.fround);
  const position = source.getAttribute("position"), mask = new Uint8Array(position.count);
  const clip = new Float32Array(3 * position.count);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const a = Math.fround(p[0] * Math.fround(m[0]*x + m[4]*y + m[8]*z + m[12]));
    const b = Math.fround(p[5] * Math.fround(m[1]*x + m[5]*y + m[9]*z + m[13]));
    const w = -Math.fround(m[2]*x + m[6]*y + m[10]*z + m[14]);
    clip[3*i] = a; clip[3*i+1] = b; clip[3*i+2] = w;
    mask[i] = (a > w ? 1 : 0) | (a < -w ? 2 : 0) | (b > w ? 4 : 0) | (b < -w ? 8 : 0);
  }
  const ids = source.index!.array, kept = mesh.geometry.index!.array;
  const { start, count } = source.drawRange, end = Math.min(start + count, ids.length);
  const visible = mesh.geometry.drawRange.count;
  let j = 0;
  for (let i = start; i < end; i += 3) {
    if (j < visible && ids[i] === kept[j] && ids[i+1] === kept[j+1] && ids[i+2] === kept[j+2]) j += 3;
    else if (!(mask[ids[i]] & mask[ids[i+1]] & mask[ids[i+2]])) {
      // The signed area before perspective division works across w=0.
      const a = 3*ids[i], b = 3*ids[i+1], c = 3*ids[i+2];
      const area = clip[a] * (clip[b+1]*clip[c+2] - clip[b+2]*clip[c+1])
        + clip[a+1] * (clip[b+2]*clip[c] - clip[b]*clip[c+2])
        + clip[a+2] * (clip[b]*clip[c+1] - clip[b+1]*clip[c]);
      if (mesh.name !== "complete-surface-globe" || Array.isArray(mesh.material)
          || mesh.material.side !== THREE.FrontSide || !(area < 0))
        throw new Error(`${mesh.name} dropped a potentially visible triangle at index ${i}`);
    }
  }
  expect(j).toBe(visible);
  expect(j).toBeLessThan(end - start);
}

test("三处真实地形的裁剪保持索引顺序、接缝和浮动原点，静止时复用缓冲", () => {
  const surface = new SurfaceScene(), ship = new ShipDynamics(), selection = new VisibleGround();
  const camera = new THREE.PerspectiveCamera(65, 1.5, .03, 3e7), sun = new THREE.PointLight();
  const proxies = new Set<THREE.BufferGeometry>();
  let disposed = 0;
  try {
    for (const id of ["miller", "mann", "edmunds"] as const) {
      expect(ship.placeOnSurface(id, tidalLandingPoint(id)!)).toBeNull();
      sun.position.copy(ship.position).negate();
      const origin = ship.bodyRadialM, up = ship.environment.outward;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.orientation);
      const build = buildWalkingTerrain(ship.config, id, origin.toArray(), origin.toArray());
      const center = new THREE.Vector3().fromArray(build.centerRadialM);
      const patch = { ...build, centerRadialM: center, centerLocalM: center.clone().sub(origin),
        right: new THREE.Vector3().fromArray(build.right), forward: new THREE.Vector3().fromArray(build.forward),
        indices: terrainTopology(), halfExtentM: PATCH_HALF_EXTENT_M };
      const walker = { active: true, bodyId: id, grounded: false, bodyRadialM: center, outward: up,
        localShipPositionM: new THREE.Vector3(), localPositionM: patch.centerLocalM.clone(), terrainPatch: patch };
      camera.position.copy(walker.localPositionM).addScaledVector(up, 2.35).addScaledVector(forward, -5);
      camera.up.copy(up);
      camera.lookAt(walker.localPositionM.clone().addScaledVector(up, 1.65).addScaledVector(forward, 8));
      const update = () => surface.update(ship, camera, sun, walker as unknown as WalkingDynamics);
      update();
      const globe = surface["horizon"]!, ground = surface["collisionGround"]!, join = surface["terrainJoin"]!.geometry;
      const originals = [globe, ground].map(mesh => ({ mesh, source: mesh.geometry, hook: mesh.onBeforeRender,
        range: { ...mesh.geometry.drawRange }, indices: mesh.geometry.index!.array.slice() }));
      expect(globe.geometry.drawRange.start).toBeGreaterThan(0);
      const check = () => {
        const { visible, original } = selection.update(camera, globe, ground);
        expect(visible).toBeLessThan(original);
        for (const { mesh, source, hook } of originals) {
          expect(mesh.onBeforeRender).toBe(hook);
          if (!proxies.has(mesh.geometry)) {
            proxies.add(mesh.geometry);
            mesh.geometry.addEventListener("dispose", () => disposed++);
          }
          verifyIndices(camera, mesh, source);
          for (const name in source.attributes)
            expect(mesh.geometry.attributes[name].array).toBe(source.attributes[name].array);
        }
        expect(surface["terrainJoin"]!.geometry).toBe(join);
        selection.restore();
        expect(selection.update(camera, globe, ground).uploads).toBe(0);
        selection.restore();
        for (const { mesh, source, range, indices } of originals) {
          expect(mesh.geometry).toBe(source);
          expect(source.drawRange).toEqual(range);
          expect(indices.every((v, i) => v === source.index!.array[i])).toBe(true);
        }
        return visible;
      };
      const before = check();
      const shift = new THREE.Vector3(-256, 12, 100);
      for (const p of [camera.position, walker.localPositionM, walker.localShipPositionM, patch.centerLocalM]) p.add(shift);
      update();
      expect(check()).toBe(before);
      camera.rotateY(1.4).rotateX(-.5);
      check();
      // Boarding removes the patch and returns the globe's polar cap.
      camera.position.copy(ship.localPositionM).add(new THREE.Vector3(12, 26, 76).applyQuaternion(ship.orientation));
      camera.lookAt(ship.localPositionM);
      surface.update(ship, camera, sun);
      expect(globe.geometry.drawRange).toEqual({ start: 0, count: Infinity });
      const full = globe.geometry;
      const front = selection.update(camera, globe).visible;
      verifyIndices(camera, globe, full);
      selection.restore();
      globe.material.side = THREE.DoubleSide;
      const both = selection.update(camera, globe).visible;
      expect(both).toBeGreaterThan(front);
      verifyIndices(camera, globe, full);
      selection.restore();
      globe.material.side = THREE.FrontSide;
      expect(selection.update(camera, globe).visible).toBe(front);
      selection.restore();
      // Scaling changes the distance in mesh space. Fall back to the same
      // frustum selection as a double-sided material. Displacement can
      // invalidate even those bounds, so it must use the full geometry.
      globe.scale.setScalar(.5);
      const scaled = selection.update(camera, globe).visible;
      verifyIndices(camera, globe, full);
      selection.restore();
      globe.material.side = THREE.DoubleSide;
      expect(selection.update(camera, globe).visible).toBe(scaled);
      selection.restore();
      globe.material.side = THREE.FrontSide;
      globe.scale.setScalar(1);
      globe.material.displacementMap = new THREE.Texture();
      expect(selection.update(camera, globe).visible).toBe(full.index!.count / 3);
      expect(globe.geometry).toBe(full);
      selection.restore();
      globe.material.displacementMap.dispose();
      globe.material.displacementMap = null;
      // A new nearby landing site rewrites the same geometry's positions.
      const next = up.clone().addScaledVector(forward, 75 / origin.length()).normalize();
      expect(ship.placeOnSurface(id, next.toArray())).toBeNull();
      surface.update(ship, camera, sun);
      expect(globe.geometry).toBe(full);
      expect(selection.update(camera, globe).uploads).toBe(1);
      verifyIndices(camera, globe, full);
      selection.restore();
    }
  } finally {
    selection.dispose();
    selection.dispose();
    surface.dispose();
  }
  expect(proxies.size).toBe(6);
  expect(disposed).toBe(proxies.size);
});

test("月面掠过山脊时沿用裁剪网格，升至 16 公里才释放", () => {
  const scene = new THREE.Scene(), surface = new SurfaceScene(), ship = new ShipDynamics();
  const camera = new THREE.PerspectiveCamera(58, 1.5, .03, 3e7), sun = new THREE.PointLight();
  expect(ship.placeOnSurface("moon", [0, 0, -1])).toBeNull();
  const env = ship.environment;
  sun.position.copy(ship.position).negate();
  camera.position.copy(ship.localPositionM).add(new THREE.Vector3(12, 26, 76).applyQuaternion(ship.orientation));
  camera.up.copy(env.outward);
  camera.lookAt(ship.localPositionM);
  let drawn: THREE.BufferGeometry | undefined, released = 0;
  const renderer = { shadowMap: { type: THREE.PCFSoftShadowMap },
    render: () => { drawn = surface["horizon"]!.geometry; } } as unknown as THREE.WebGLRenderer;
  const fly = (groundAltitudeKm: number) => {
    surface.update(ship, camera, sun, undefined, { ...env, groundAltitudeKm });
    drawn = undefined;
    surface.renderLocal(renderer, scene, camera);
    return drawn as THREE.BufferGeometry | undefined;
  };
  try {
    const source = fly(15);
    expect(source).toBe(surface["horizon"]!.geometry);
    const clipped = fly(13.9);
    expect(clipped).toBeDefined();
    expect(clipped).not.toBe(source);
    clipped!.addEventListener("dispose", () => released++);
    for (const km of [14.1, 13.99, 14.3, 15.99]) expect(fly(km)).toBe(clipped);
    expect(released).toBe(0);
    expect(fly(16)).toBe(source);
    expect(released).toBe(1);
    expect(fly(14.5)).toBe(source);
    const next = fly(13);
    expect(next).not.toBe(source);
    expect(next).not.toBe(clipped);
  } finally {
    surface.dispose();
  }
});

test("冰谷着陆、攀升和上层大气交接共用一份裁剪几何，升出交接区后释放", () => {
  const scene = new THREE.Scene(), surface = new SurfaceScene(), ship = new ShipDynamics();
  const camera = new THREE.PerspectiveCamera(58, 1.5, .03, 3e7), sun = new THREE.PointLight();
  expect(ship.placeOnSurface("mann", tidalLandingPoint("mann")!)).toBeNull();
  const env = ship.environment, height = env.body.atmosphereKm!;
  sun.position.copy(ship.position).negate();
  camera.position.copy(ship.localPositionM).add(new THREE.Vector3(12, 26, 76).applyQuaternion(ship.orientation));
  camera.up.copy(env.outward);
  camera.lookAt(ship.localPositionM);
  let drawn: THREE.BufferGeometry | undefined, released = 0;
  let hasDepth = true, late = false, fail = false;
  const renderer = {
    shadowMap: { type: THREE.PCFSoftShadowMap },
    getRenderTarget: () => ({ depthBuffer: hasDepth }),
    render: () => {
      if (surface.group.visible) drawn = surface["horizon"]!.geometry;
      late = surface["skyMaterial"].depthTest;
      expect(surface.sky.renderOrder).toBe(late ? -13.5 : -20);
      if (fail) throw Error("lost context");
    },
  } as unknown as THREE.WebGLRenderer;
  const fly = (altitudeKm: number) => {
    const weight = THREE.MathUtils.smoothstep(altitudeKm / height, atmosphereEntry.lower, atmosphereEntry.upper);
    surface.update(ship, camera, sun, undefined, { ...env, altitudeKm, groundAltitudeKm: altitudeKm },
      undefined, false, weight);
    drawn = undefined;
    surface.renderLocal(renderer, scene, camera);
    expect(late).toBe(hasDepth && weight === 0);
    expect(surface.sky.renderOrder).toBe(-20);
    expect(surface["skyMaterial"].depthTest).toBe(false);
    return drawn as THREE.BufferGeometry | undefined;
  };
  try {
    const upper = atmosphereEntry.upper * height;
    const clipped = fly(upper - .1);
    expect(clipped).toBeDefined();
    expect(clipped).not.toBe(surface["horizon"]!.geometry);
    clipped!.addEventListener("dispose", () => ++released);
    for (const km of [height * .68, height * .5, 16, 1, 0, 14, 16, height * .82]) expect(fly(km)).toBe(clipped);
    hasDepth = false;
    expect(fly(0)).toBe(clipped);
    hasDepth = true;
    const source = surface["horizon"]!.geometry;
    fail = true;
    expect(() => fly(0)).toThrow("lost context");
    expect(surface.sky.renderOrder).toBe(-20);
    expect(surface["skyMaterial"].depthTest).toBe(false);
    expect(surface["horizon"]!.geometry).toBe(source);
    fail = false;
    expect(fly(upper + .5)).toBeUndefined();
    expect(fly(upper - .5)).toBe(clipped);
    expect(released).toBe(0);
    expect(fly(upper + 2.1)).toBeUndefined();
    expect(released).toBe(1);
    expect(fly(upper - .5)).not.toBe(clipped);
  } finally { surface.dispose(); }
});

test("停船、步行、转身与完整地表逐像素一致，并释放额外 WebGL 几何", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/site.html");
  const result = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { SurfaceScene } = await import("/src/surface-scene.ts");
    const { ShipDynamics, emptyInput } = await import("/src/ship-dynamics.ts");
    const { WalkingDynamics, initializeWalkingPhysics } = await import("/src/walking-dynamics.ts");
    const { ExplorerView } = await import("/src/explorer-view.ts");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { lightingQuality } = await import("/src/lighting-quality.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    const ids = ["miller", "mann", "edmunds"];
    await prepareTerrainFields(ids);
    await initializeWalkingPhysics();
    const renderer = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const width = 144, height = 96, target = new THREE.WebGLRenderTarget(width, height);
    renderer.setRenderTarget(target);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, width / height, .03, 3e7);
    const ship = new ShipDynamics(), walker = new WalkingDynamics(), explorer = new ExplorerView();
    const surface = new SurfaceScene(explorer.group), sun = new THREE.PointLight();
    surface.configureLighting(lightingQuality("high"));
    scene.add(surface.group, surface.sky, explorer.group);
    const sample = (selected = false) => {
      const pixels = new Uint8Array(width * height * 4);
      if (selected) surface.renderLocal(renderer, scene, camera);
      else renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      return { pixels, triangles: renderer.info.render.triangles, memory: renderer.info.memory.geometries };
    };
    const checks = [];
    for (const id of ids) {
      const error = ship.placeOnSurface(id, tidalLandingPoint(id));
      if (error) throw new Error(error);
      const up = ship.environment.outward;
      sun.position.copy(ship.position).negate();
      for (const phase of ["parked", "walking", "turn"]) {
        if (phase === "parked") {
          explorer.updateParked(ship, up);
          camera.position.copy(ship.localPositionM).add(new THREE.Vector3(12, 26, 76).applyQuaternion(ship.orientation));
          camera.up.copy(up);
          camera.lookAt(ship.localPositionM);
          camera.fov = 58;
          camera.updateProjectionMatrix();
        } else {
          if (!walker.active) {
            const blocked = walker.disembark(ship);
            if (blocked) throw new Error(blocked);
          }
          const input = { ...emptyInput(), throttle: 1, yaw: phase === "turn" ? .9 : 0 };
          for (let step = 0; step < 4; step++) walker.step(.25, input);
          ship.elapsed += 1;
          explorer.update(walker, ship, camera, "third", .1, false, true);
        }
        surface.update(ship, camera, sun, walker.active ? walker : undefined, ship.environment, undefined, !walker.active);
        // The reference owns all its buffers before the selected pass starts.
        const full = sample();
        const selected = sample(true);
        const stats = surface.visibleGround.stats;
        let difference = 0;
        for (let i = 0; i < full.pixels.length; i++) if (selected.pixels[i] !== full.pixels[i]) difference++;
        surface.releaseLocalDraw();
        const released = renderer.info.memory.geometries;
        // A second full render exercises the original VAOs after disposal.
        const restored = sample();
        checks.push({ id, phase, difference, restored: restored.pixels.every((v, i) => v === full.pixels[i]),
          leaked: released - full.memory, extra: selected.memory - full.memory,
          expected: stats.original - stats.visible, saved: full.triangles - selected.triangles });
      }
      walker.reset();
    }
    const glError = renderer.getContext().getError();
    surface.dispose();
    target.dispose();
    renderer.dispose();
    return { checks, glError };
  });
  expect(errors).toEqual([]);
  expect(result.glError).toBe(0);
  expect(result.checks).toHaveLength(9);
  for (const check of result.checks) {
    const label = JSON.stringify(check);
    expect(check.difference, label).toBe(0);
    expect(check.restored, label).toBe(true);
    expect(check.saved, label).toBeGreaterThan(0);
    expect(check.saved, label).toBe(check.expected);
    expect(check.extra, label).toBe(check.phase === "parked" ? 1 : 2);
    expect(check.leaked, label).toBe(0);
  }
});
