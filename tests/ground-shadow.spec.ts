import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { GroundShadow } from "../src/ground-shadow";

test("阴影边界包含贴边滤波，换帧后跟随活动遮挡物和浮动原点", () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const light = new THREE.DirectionalLight();
  light.position.set(0, 0, 10);
  light.castShadow = true;
  const map = new THREE.WebGLRenderTarget(512, 1024);
  light.shadow.map = map;
  const caster = new THREE.Mesh(new THREE.BoxGeometry(.5, .5, .5), new THREE.MeshStandardMaterial());
  caster.castShadow = true;
  const extras = new THREE.Group();
  scene.add(light, light.target, caster, extras);
  const gate = new GroundShadow(light, caster);
  const shader = {
    fragmentShader: THREE.ShaderLib.standard.fragmentShader, uniforms: {},
  } as Parameters<THREE.Material["onBeforeCompile"]>[0];
  gate.patch(shader);
  expect(shader.fragmentShader).toContain("greaterThanEqual(shadowCoord.xy, groundShadowBounds.xy)");
  const bounds = shader.uniforms.groundShadowBounds.value as THREE.Vector4;
  const renderer = { info: { render: { frame: 0 } }, shadowMap: { enabled: true, type: THREE.PCFSoftShadowMap } };
  const render = () => {
    renderer.info.render.frame++;
    scene.updateMatrixWorld(true);
    light.shadow.updateMatrices(light);
    gate.beforeRender(renderer as unknown as THREE.WebGLRenderer, scene, camera, caster.geometry,
      caster.material, new THREE.Group());
    return bounds.toArray();
  };
  try {
    const first = render();
    expect(first[0]).toBeCloseTo(.475 - 3 / map.width, 8);
    expect(first[1]).toBeCloseTo(.475 - 3 / map.height, 8);
    // The shadow map clips the caster at its top right corner.
    caster.position.set(5, 5, 0);
    const clipped = render();
    expect(clipped.slice(2)).toEqual([1, 1]);
    const offset = new THREE.Vector3(256, -128, 64);
    for (const object of [caster, light, light.target]) object.position.add(offset);
    expect(render()).toEqual(clipped);
    const extra = caster.clone();
    extras.add(extra);
    extra.position.copy(offset).add(new THREE.Vector3(-5, -5, 0));
    expect(render()).toEqual([0, 0, 1, 1]);
    extras.visible = false;
    expect(render()).toEqual(clipped);
    caster.customDepthMaterial = new THREE.MeshDepthMaterial();
    expect(render()).toEqual([0, 0, 1, 1]);
    caster.customDepthMaterial.dispose();
    caster.customDepthMaterial = undefined;
    gate.enabled = false;
    expect(render()).toEqual([0, 0, 1, 1]);
    gate.enabled = true;
    expect(render()).toEqual(clipped);
    renderer.shadowMap.enabled = false;
    expect(render()).toEqual([0, 0, 1, 1]);
  } finally {
    map.dispose();
    caster.geometry.dispose();
    caster.material.dispose();
  }
});

test("三处落点的着陆器和行走投影逐像素匹配全范围软阴影", async ({ page }) => {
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
    const width = 144, height = 96;
    const target = new THREE.WebGLRenderTarget(width, height);
    renderer.setRenderTarget(target);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, width / height, .03, 3e7);
    const ship = new ShipDynamics(), walker = new WalkingDynamics(), explorer = new ExplorerView();
    const surface = new SurfaceScene(explorer.group), sun = new THREE.PointLight();
    surface.configureLighting(lightingQuality("standard"));
    scene.add(surface.group, explorer.group);
    const gate = surface.groundShadow;
    const read = (bounded: boolean) => {
      gate.enabled = bounded;
      renderer.render(scene, camera);
      const pixels = new Uint8Array(width * height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      return pixels;
    };
    const differences = (a: Uint8Array, b: Uint8Array) => {
      let count = 0;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++;
      return count;
    };
    const checks = [];
    for (const id of ids) {
      const error = ship.placeOnSurface(id, tidalLandingPoint(id));
      if (error) throw new Error(error);
      const up = ship.environment.outward;
      sun.position.copy(ship.position).negate();
      for (const phase of ["parked", "exit", "walk"]) {
        if (phase === "parked") {
          explorer.updateParked(ship, up);
          camera.position.copy(ship.localPositionM).add(new THREE.Vector3(12, 26, 76).applyQuaternion(ship.orientation));
          camera.up.copy(up);
          camera.lookAt(ship.localPositionM);
          camera.fov = 58;
          camera.updateProjectionMatrix();
        } else {
          if (phase === "exit") {
            const blocked = walker.disembark(ship);
            if (blocked) throw new Error(blocked);
          } else {
            const input = { ...emptyInput(), throttle: 1, strafe: .5 };
            for (let step = 0; step < 4; step++) walker.step(.25, input);
            ship.elapsed += 1;
          }
          explorer.update(walker, ship, camera, "third", .1, false, true);
        }
        surface.update(ship, camera, sun, walker.active ? walker : undefined, ship.environment, undefined, !walker.active);
        const receivers = ["complete-surface-globe", "rapier-collision-ground", "walking-terrain-join"]
          .map(name => surface.group.getObjectByName(name)).filter(Boolean);
        if (receivers.length !== (walker.active ? 3 : 1) || receivers.some(mesh => mesh.onBeforeRender !== gate.beforeRender))
          throw new Error("Missing terrain shadow receiver");
        // Freeze both the simulated time and character pose between renders.
        const bounded = read(true);
        const bounds = gate.bounds.value.clone();
        const full = read(false);
        if (!gate.bounds.value.equals(new THREE.Vector4(0, 0, 1, 1))) throw new Error("Reference bounds not restored");
        for (const mesh of receivers) mesh.receiveShadow = false;
        const clear = read(false);
        for (const mesh of receivers) mesh.receiveShadow = true;
        checks.push({ id, phase, area: (bounds.z - bounds.x) * (bounds.w - bounds.y),
          difference: differences(bounded, full), affected: differences(full, clear) });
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
    expect(check.difference, JSON.stringify(check)).toBe(0);
    expect(check.area, JSON.stringify(check)).toBeGreaterThan(0);
    expect(check.area, JSON.stringify(check)).toBeLessThan(1);
  }
  // The comparison must exercise an actual shadow on both types of receiver.
  for (const phase of ["parked", "exit", "walk"])
    expect(result.checks.some(item => item.phase === phase && item.affected > 0), JSON.stringify(result.checks)).toBe(true);
});
