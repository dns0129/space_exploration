import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { world } from "../shared/flight-state.mjs";
import { ShipDynamics } from "../src/ship-dynamics";
import { SurfaceScene } from "../src/surface-scene";
import { tidalLandingPoint } from "../src/tidal-worlds";
import { buildWalkingTerrain } from "../src/walking-terrain";

function checkLightingNormals(geometry: THREE.SphereGeometry) {
  const normals = geometry.getAttribute("normal");
  const { widthSegments, heightSegments } = geometry.parameters;
  const first = new THREE.Vector3(), other = new THREE.Vector3();
  let worstGap = 0, shortest = 1;
  for (let row = 0; row <= heightSegments; row++) {
    const start = row * (widthSegments + 1);
    first.fromBufferAttribute(normals, start);
    shortest = Math.min(shortest, first.length());
    // Compare all coincident vertices at either pole, both endpoints elsewhere.
    const pole = row === 0 || row === heightSegments;
    for (let col = pole ? 1 : widthSegments; col <= widthSegments; col++)
      worstGap = Math.max(worstGap, first.distanceTo(other.fromBufferAttribute(normals, start + col)));
  }
  expect(shortest).toBeGreaterThan(0.999);
  expect(worstGap).toBeLessThan(1e-6);
}

test("暗渊三颗行星着陆和浮动原点重置后保持天光、法线和步行底色一致", () => {
  const surface = new SurfaceScene(), camera = new THREE.PerspectiveCamera();
  const sun = new THREE.PointLight();
  const sky = surface.group.children.find(light => light instanceof THREE.HemisphereLight)!;
  const ship = new ShipDynamics();
  try {
    for (const id of ["miller", "mann", "edmunds"] as const) {
      const up = new THREE.Vector3().fromArray(tidalLandingPoint(id)!);
      const right = new THREE.Vector3(1, 0, 0).projectOnPlane(up).normalize();
      const nearby = up.clone().addScaledVector(right, 0.001).normalize();
      const probe = up.clone().multiplyScalar(6_400_000).addScaledVector(right, 321.5);
      let revision = 0;
      for (const normal of [up, nearby]) {
        expect(ship.placeOnSurface(id, normal.toArray())).toBeNull();
        if (normal === nearby) expect(ship.localFrame.revision).toBeGreaterThan(revision);
        revision = ship.localFrame.revision;
        sun.position.copy(ship.position).negate();
        surface.update(ship, camera, sun);
        const skyDirection = sky.getWorldPosition(new THREE.Vector3()).normalize();
        expect(skyDirection.dot(normal)).toBeGreaterThan(0.999999);
        const globe = surface.group.getObjectByName("complete-surface-globe") as THREE.Mesh<THREE.SphereGeometry>;
        checkLightingNormals(globe.geometry);
        // At a fixed physical point, a re-anchor can change coordinates
        // only by an integer number of periods in either texture band.
        const fields = surface["terrainUniforms"];
        const local = probe.clone().sub(surface["anchor"]);
        for (const [period, offset] of [[2048, fields.fieldOffset.value], [65536, fields.fieldRegionOffset.value]] as const) {
          for (const [axis, shift] of [[fields.fieldEast.value, offset.x], [fields.fieldNorth.value, offset.y]] as const) {
            const cycles = (local.dot(axis) + shift - probe.dot(axis)) / period;
            expect(Math.abs(cycles - Math.round(cycles))).toBeLessThan(1e-9);
          }
        }

        // Compare raw mesh colours before an asynchronous photograph can mask a mismatch.
        const anchor = ship.bodyRadialM.toArray();
        const patch = buildWalkingTerrain(world, id, anchor, anchor);
        const middle = (patch.renderColors.length - 3) / 2;
        const ground = new THREE.Vector3().fromArray(patch.renderColors, middle);
        const horizon = new THREE.Vector3().fromBufferAttribute(globe.geometry.getAttribute("color"), 0);
        expect(ground.distanceTo(horizon)).toBeLessThan(1e-5);
      }
    }
  } finally {
    surface.dispose();
  }
});

test("地表经度接缝横向或纵向穿过屏幕时保持正确的贴图层级", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/site.html");
  const result = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { SurfaceScene } = await import("/src/surface-scene.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    await prepareTerrainFields(["moon"]);
    const ship = new ShipDynamics();
    if (ship.placeOnSurface("moon", [-1, 0, 0])) throw new Error("Lunar placement failed");
    // Both edges are green. A derivative spanning almost the entire map
    // incorrectly samples the coarsest (predominantly red) mip at the seam.
    const data = new Uint8Array(256 * 128 * 4);
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % 256;
      data[i + (x < 8 || x >= 248 ? 1 : 0)] = 255;
      data[i + 3] = 255;
    }
    const map = new THREE.DataTexture(data, 256, 128);
    map.wrapS = THREE.RepeatWrapping;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const renderer = new THREE.WebGLRenderer({ antialias: false });
    renderer.setSize(64, 64);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 1e7);
    const sun = new THREE.PointLight();
    sun.position.set(-1, 0, 0);
    const surface = new SurfaceScene(), scene = new THREE.Scene();
    scene.add(surface.group, new THREE.AmbientLight(0xffffff, 1));
    surface.setHorizonMap("moon", map, new THREE.Matrix3());
    camera.position.copy(ship.localPositionM).addScaledVector(sun.position, 30);
    const gl = renderer.getContext(), pixels = new Uint8Array(16 * 16 * 4);
    let minGreen = 255;
    try {
      for (const vertical of [true, false]) {
        camera.up.set(0, vertical ? 1 : 0, vertical ? 0 : 1);
        camera.lookAt(ship.localPositionM);
        // Shift by a pixel so the meridian cuts a derivative quad.
        camera.setViewOffset(64, 64, vertical ? 1 : 0, vertical ? 0 : 1, 64, 64);
        surface.update(ship, camera, sun);
        renderer.render(scene, camera);
        gl.readPixels(24, 24, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        for (let i = 0; i < pixels.length; i += 4)
          minGreen = Math.min(minGreen, pixels[i + 1] - pixels[i]);
      }
      return { minGreen, glError: gl.getError() };
    } finally {
      surface.dispose();
      map.dispose();
      renderer.dispose();
    }
  });
  expect(errors).toEqual([]);
  expect(result.glError).toBe(0);
  expect(result.minGreen).toBeGreaterThan(30);
});

test("8K 地表的南北极能分辨首个像素内的纬度差，精确极点有固定经度", async ({ page }) => {
  await page.goto("/site.html");
  const samples = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { groundMapSampling } = await import("/src/ground-material.ts");
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(4, 1);
    const scene = new THREE.Scene(), camera = new THREE.Camera();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `${groundMapSampling}
        void main() {
          float y = gl_FragCoord.x < 2.0 ? -1.0 : 1.0;
          float x = mod(floor(gl_FragCoord.x), 2.0) * 0.00042;
          vec2 uv = groundCoordinates(vec3(x, y, 0.0));
          float polarDistance = y < 0.0 ? uv.y : 1.0 - uv.y;
          gl_FragColor = vec4(polarDistance*4096.0, uv.x, 0.0, 1.0);
        }`,
    }));
    quad.frustumCulled = false;
    scene.add(quad);
    try {
      renderer.render(scene, camera);
      const gl = renderer.getContext(), pixels = new Uint8Array(16);
      gl.readPixels(0, 0, 4, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return [...pixels];
    } finally {
      quad.material.dispose();
      quad.geometry.dispose();
      renderer.dispose();
    }
  });
  for (const pole of [0, 8]) {
    expect(samples[pole]).toBeLessThan(3);
    expect(Math.abs(samples[pole + 1] - 128)).toBeLessThan(2);
    const expected = Math.atan(0.00042) / Math.PI * 4096 * 255;
    expect(Math.abs(samples[pole + 4] - expected)).toBeLessThan(5);
  }
});

test("跨过大气边缘时天光渐变，长途低飞换参考方向时脚下材质连续", () => {
  const surface = new SurfaceScene(), ship = new ShipDynamics(), camera = new THREE.PerspectiveCamera();
  const sun = new THREE.PointLight();
  const sky = surface.group.children.find(child => child instanceof THREE.HemisphereLight)!;
  try {
    for (const id of ["miller", "mann", "edmunds"] as const) {
      const up = new THREE.Vector3().fromArray(tidalLandingPoint(id)!);
      expect(ship.placeOnSurface(id, up.toArray())).toBeNull();
      const env = ship.environment;
      sun.position.copy(up);
      let prior = -1;
      for (const fraction of [1, 0.75, 0.5, 0.25, 0]) {
        surface.update(ship, camera, sun, undefined, { ...env, altitudeKm: env.body.atmosphereKm! * fraction });
        expect(sky.intensity).toBeGreaterThan(prior);
        if (fraction === 1) expect(sky.intensity).toBeCloseTo(0, 5);
        if (fraction === 0) expect(sky.intensity).toBeGreaterThan(1.2);
        prior = sky.intensity;
      }
      const fields = surface["terrainUniforms"];
      const priorEast = fields.fieldEast.value.clone(), priorNorth = fields.fieldNorth.value.clone();
      const next = up.clone().applyAxisAngle(priorEast, 0.5);
      expect(ship.placeOnSurface(id, next.toArray())).toBeNull();
      surface.update(ship, camera, sun);
      const anchor = surface["anchor"];
      expect(priorNorth.dot(fields.fieldNorth.value)).toBeLessThan(0.94);
      for (const [period, offset] of [[2048, fields.fieldOffset.value], [65536, fields.fieldRegionOffset.value]] as const) {
        for (const [axis, shift] of [[priorEast, offset.x], [priorNorth, offset.y]] as const) {
          const cycles = (anchor.dot(axis) - shift) / period;
          expect(Math.abs(cycles - Math.round(cycles))).toBeLessThan(1e-9);
        }
      }
    }
  } finally {
    surface.dispose();
  }
});

test("米勒水面按反光档位切换，吸积盘亮侧与天空一致", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/site.html");
  const levels = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { groundAerialLight } = await import("/src/ground-material.ts");
    const renderer = new THREE.WebGLRenderer({ antialias: false });
    renderer.setSize(2, 1);
    const camera = new THREE.Camera(), scene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
      defines: { GROUND_KIND: 1 },
      uniforms: { fieldReflections: { value: 0 }, fieldExplorer: { value: new THREE.Vector4(0, 0, 0, 0) },
        eyeHeight: { value: 0 } },
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.0,1.0);}",
      fragmentShader: `
        #include <common>
        uniform int fieldReflections;
        uniform vec4 fieldExplorer;
        uniform float eyeHeight;
        void main() {
          // From +Z a reflection towards +X sees the approaching side.
          vec3 groundCamera=vec3(gl_FragCoord.x < 1.0 ? 0.12 : -0.12,eyeHeight,1.0);
          vec3 groundSun=vec3(0.0,0.0,-1.0), normal=vec3(0.0,1.0,0.0);
          vec3 groundRadial=normal, groundPosition=vec3(0.0), groundLightTint=vec3(1.0);
          vec3 outgoingLight=vec3(0.06), groundFog=vec3(0.0);
          vec4 diffuseColor=vec4(0.1);
          float groundNightFloor=0.0, fieldWeight=1.0, fieldDay=1.0, fieldShadowAngle=0.1;
          float crest=0.0, groundDistance=1.0, groundAtmosphere=0.0, fieldClose=1.0;
          float groundMapReady=1.0, groundMapBlend=1.0;
          ${groundAerialLight}
          gl_FragColor=vec4(outgoingLight/6.0,1.0);
        }
      `,
    });
    const plane = new THREE.PlaneGeometry(2, 2);
    scene.add(new THREE.Mesh(plane, mat));
    const gl = renderer.getContext(), pixels = new Uint8Array(8);
    try {
      function sample(level: number) {
        mat.uniforms.fieldReflections.value = level;
        renderer.render(scene, camera);
        gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return [pixels[0], pixels[4]];
      }
      const sky = [0, 1, 2, 3].map(sample);
      mat.uniforms.eyeHeight.value = 0.35;
      const clear = sample(3), low = sample(1);
      // Only the right-hand ray passes through the suit.
      mat.uniforms.fieldExplorer.value.set(0.24, 0, -2, 1);
      return { sky, clear, low, suit: sample(3), suitLow: sample(1) };
    } finally {
      mat.dispose();
      plane.dispose();
      renderer.dispose();
    }
  });
  expect(errors).toEqual([]);
  const [off, low, medium, high] = levels.sky;
  expect(off[0]).toBeLessThan(5);
  expect(low[0]).toBeGreaterThan(off[0] + 5);
  expect(low[0]).toBe(low[1]);
  expect(levels.suit[1]).toBeLessThan(levels.clear[1]);
  expect(levels.suit[0]).toBe(levels.clear[0]);
  expect(levels.suitLow).toEqual(levels.low);
  for (const [left, right] of [medium, high]) {
    expect(left).toBeGreaterThan(low[0] + 30);
    expect(right).toBeGreaterThan(left + 15);
  }
});
