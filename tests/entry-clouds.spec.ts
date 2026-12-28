import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { lightingQuality } from "../src/lighting-quality";
import { ShipDynamics } from "../src/ship-dynamics";
import { SurfaceScene } from "../src/surface-scene";

test("俯视云层与天空共享相机、天气、采样档位，离开地表后恢复完整天空", () => {
  const ship = new ShipDynamics(), scene = new SurfaceScene();
  const camera = new THREE.PerspectiveCamera(), sun = new THREE.PointLight();
  const sky = scene.sky.material as THREE.ShaderMaterial;
  try {
    const kinds = { miller: 1, mann: 2, edmunds: 3, earth: 0, venus: 0, titan: 0, "proxima-b": 0, "proxima-c": 0, moon: 0 };
    for (const id of Object.keys(kinds) as (keyof typeof kinds)[]) {
      const up = new THREE.Vector3(0, id === "mann" ? -1 : 1, 0);
      expect(ship.placeOnSurface(id, up.toArray())).toBeNull();
      const altitude = id === "edmunds" ? 20 : id === "mann" ? 14 : 12;
      const radius = ship.environment.body.radius * ship.scale.metresPerUnit;
      camera.position.copy(ship.localPositionM).addScaledVector(up, radius + altitude * 1000 - ship.bodyRadialM.length());
      sun.position.copy(up);
      scene.update(ship, camera, sun);
      const mesh = scene.group.getObjectByName("complete-surface-globe") as THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
      const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as Parameters<THREE.Material["onBeforeCompile"]>[0];
      mesh.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      expect(sky.uniforms.altitude.value).toBeCloseTo(altitude, 5);
      expect(sky.uniforms.cloudKind.value).toBe(kinds[id]);
      expect(!!sky.defines.TIDAL_CLOUDS).toBe(kinds[id] !== 0);
      if (id === "moon") {
        expect(sky.uniforms.terrainClouds.value).toBe(0);
        expect(shader.fragmentShader).not.toContain("scatterViewClouds");
        expect(shader.fragmentShader).not.toContain("scatterAirSegment");
        continue;
      }
      expect(sky.uniforms.terrainClouds.value).toBe(1);
      expect(sky.uniforms.cloudVolume.value).toBeGreaterThan(0);
      expect(shader.uniforms.groundCloudMapBlend.value).toBe(0);
      expect(shader.fragmentShader).toContain("scatterViewClouds(rayToSurface, stopKm)");
      if (!kinds[id]) {
        expect(shader.fragmentShader).toContain("scatterAirSegment");
        expect(shader.uniforms.airHeight).toBe(sky.uniforms.height);
        expect(shader.uniforms.airStrength).toBe(sky.uniforms.strength);
        expect(shader.uniforms.airTint).toBe(sky.uniforms.color);
      }
      for (const key of ["up", "altitude", "radius", "cloudVolume", "cloudScale", "cloudCoverage",
        "cloudKind", "cloudColor", "time", "sun", "atmosphericField", "stellarVisibility", "boundaryAir"])
        expect(shader.uniforms[key]).toBe(sky.uniforms[key]);
      for (const preset of ["standard", "high", "ultra"] as const) {
        const quality = lightingQuality(preset);
        scene.configureLighting(quality);
        expect(shader.uniforms.groundCloudSteps.value).toBe(quality.cloudSteps);
        if (!kinds[id]) expect(shader.uniforms.groundAtmosphereSteps.value).toBe(quality.atmosphereSteps);
        expect(shader.uniforms.fieldReflections.value).toBe(quality.reflectionLevel);
        expect(sky.defines.CLOUD_STEPS).toBe(quality.cloudSteps);
      }
      scene.configureLighting({ ...lightingQuality("high"), reflectionLevel: 0 });
      expect(shader.uniforms.fieldReflections.value).toBe(0);
      if (id === "earth") {
        // Deliberately offset the lens from the landed craft. Both maps must
        // fade according to this lens altitude as the camera crosses 27 km.
        camera.position.addScaledVector(up, (27 - altitude) * 1000);
        scene.update(ship, camera, sun);
        expect(sky.uniforms.cloudVolume.value).toBeCloseTo(0.5, 5);
        expect(shader.uniforms.groundCloudMapBlend.value).toBeCloseTo(0.5, 5);
      }
      const skyVersion = sky.version;
      scene.updateSky(ship, camera, sun, ship.environment, false);
      expect(sky.version).toBe(skyVersion);
      expect(sky.uniforms.terrainClouds.value).toBe(0);
      expect(sky.uniforms.cloudKind.value).toBe(kinds[id]);
    }
  } finally {
    scene.dispose();
  }
});

test("俯视可见云层，云层前方的山壁遮住积云和卷云", async ({ page }) => {
  await page.goto("/site.html");
  const result = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { entryClouds, groundEntryClouds } = await import("/src/entry-clouds.ts");
    const { weatherShader, weatherVolume } = await import("/src/weather-volume.ts");
    const { stellarShader } = await import("/src/stellar-light.ts");
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(8, 8);
    const camera = new THREE.Camera(), scene = new THREE.Scene(), volume = weatherVolume();
    const up = new THREE.Vector3(0, 1, 0);
    // A controlled overcast fixture isolates the terrain cutoff from particular
    // weather seeds, map exposure and the presence of a background sky pass.
    const uniforms = {
      up: { value: up }, sun: { value: up }, radius: { value: 6580 }, altitude: { value: 17 },
      cloudCoverage: { value: 1 }, cloudScale: { value: 1 }, cloudVolume: { value: 1 },
      time: { value: 0 }, showSolarDisk: { value: 0 }, cloudKind: { value: 1 }, atmosphericField: { value: volume },
      cloudColor: { value: new THREE.Color(0xffffff) }, lightTint: { value: new THREE.Color(0xffffff) },
      stellarEnergy: { value: 1 }, stellarVisibility: { value: 1 }, groundCloudSteps: { value: 4 },
      surfaceRange: { value: 0 }, testRay: { value: new THREE.Vector3() },
      cirrusOnly: { value: false },
      boundaryAir: { value: new THREE.Vector4(0, 0, 0, 0) },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: "void main(){ gl_Position = vec4(position.xy,0.,1.); }",
      fragmentShader: `
        uniform float surfaceRange;
        uniform bool cirrusOnly;
        uniform vec3 testRay;
        uniform int groundCloudSteps;
        #define CLOUD_STEPS groundCloudSteps
        ${stellarShader}
        ${weatherShader}
        ${entryClouds}
        void main() {
          vec3 groundCamera = vec3(0.0), groundPosition = testRay * surfaceRange;
          float groundDistance = surfaceRange;
          vec3 outgoingLight = vec3(0.0);
          ${groundEntryClouds}
          if (cirrusOnly) outgoingLight = vec3(scatterHighClouds(up, altitude, testRay, radius, sun, time,
            cloudScale, cloudCoverage, cloudColor, stopKm).a);
          gl_FragColor = vec4(outgoingLight,1.0);
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const gl = renderer.getContext(), pixel = new Uint8Array(4);
    const capture = (distanceKm: number) => {
      uniforms.surfaceRange.value = distanceKm * 1000;
      renderer.render(scene, camera);
      gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return pixel[0];
    };
    const values = [];
    for (const pole of [-1, 1]) for (const steps of [4, 6, 8]) {
      up.y = pole;
      uniforms.testRay.value.copy(up).negate();
      uniforms.groundCloudSteps.value = steps;
      uniforms.altitude.value = 17;
      const terrain = capture(0.5), visible = capture(17);
      uniforms.altitude.value = 22;
      const highTerrain = capture(0.5);
      values.push({ terrain, visible, highTerrain });
    }
    // A horizontal sight-line accumulates aerosol extinction only up to
    // the terrain. Near footsteps and high-elevation rays stay unobscured.
    uniforms.cloudVolume.value = 0;
    uniforms.altitude.value = 0;
    uniforms.boundaryAir.value.set(1, 1, 1, 0.23);
    uniforms.testRay.value.set(1, 0, 0);
    const close = capture(0.03), middle = capture(1), horizon = capture(8), beyond = capture(50);
    uniforms.testRay.value.copy(up);
    const above = capture(8);
    // At 17 km the geometric horizon sits below the local horizontal.
    // Use a full lattice to remove weather holes from this visibility test.
    uniforms.cirrusOnly.value = true;
    volume.image.data.fill(255);
    volume.needsUpdate = true;
    uniforms.altitude.value = 17;
    uniforms.testRay.value.set(1, -0.005, 0).normalize();
    const cirrus = [];
    for (const kind of [0, 1, 2, 3]) {
      uniforms.cloudKind.value = kind;
      cirrus.push({ blocked: capture(200), visible: capture(400) });
    }
    // On a smaller sphere even the far crossing is in range, behind rock.
    uniforms.radius.value = 500;
    uniforms.testRay.value.set(1, -0.4, 0).normalize();
    const farSide = capture(700);
    const error = gl.getError();
    material.dispose(); mesh.geometry.dispose(); volume.dispose();
    renderer.dispose(); renderer.forceContextLoss();
    return { values, error, close, middle, horizon, beyond, above, cirrus, farSide };
  });
  expect(result.error).toBe(0);
  expect(result.close).toBe(0);
  expect(result.middle).toBeGreaterThan(20);
  expect(result.horizon).toBeGreaterThan(result.middle);
  expect(result.beyond).toBe(result.horizon);
  expect(result.above).toBe(0);
  for (const sample of result.cirrus) {
    expect(sample.visible).toBeGreaterThan(10);
    expect(sample.blocked).toBe(0);
  }
  expect(result.farSide).toBe(0);
  for (const sample of result.values) {
    expect(sample.visible).toBeGreaterThan(25);
    expect(sample.terrain).toBe(0);
    expect(sample.highTerrain).toBe(0);
  }
});

test("三颗行星的晨空在各档位有颜色，被地面挡住的天空像素不再绘制", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/site.html");
  const samples = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { ShipDynamics } = await import("/src/ship-dynamics.ts");
    const { SurfaceScene } = await import("/src/surface-scene.ts");
    const { prepareTerrainFields } = await import("/shared/terrain-fields.mjs");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { lightingQuality } = await import("/src/lighting-quality.ts");
    const ids = ["miller", "mann", "edmunds"];
    await prepareTerrainFields(ids);
    const renderer = new THREE.WebGLRenderer({ antialias: false });
    renderer.setSize(16, 16);
    const gl = renderer.getContext();
    const pixel = new Uint8Array(4);
    const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 1e7);
    const sun = new THREE.PointLight(), surface = new SurfaceScene(), ship = new ShipDynamics();
    const scene = new THREE.Scene(), results = [];
    scene.add(surface.sky);
    function brightness(y: number) {
      gl.readPixels(8, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return pixel[0] + pixel[1] + pixel[2];
    }
    try {
      for (const [index, id] of ids.entries()) {
        const up = new THREE.Vector3().fromArray(tidalLandingPoint(id));
        if (ship.placeOnSurface(id, up.toArray())) throw new Error("Cannot land on " + id);
        const source = ship.activeBodies.find((body: { id: string }) => body.id === "gargantua");
        sun.position.fromArray(source.position).sub(ship.position);
        camera.position.copy(ship.localPositionM).addScaledVector(up, 3000);
        camera.up.copy(up);
        camera.lookAt(sun.position.clone().projectOnPlane(up).normalize().add(camera.position));
        surface.configureLighting(lightingQuality(["standard", "high", "ultra"][index]));
        surface.updateSky(ship, camera, sun, ship.environment, true);
        renderer.render(scene, camera);
        const material = surface.sky.material;
        if (material.defines.TIDAL_CLOUDS !== true) throw Error("Missing tidal sky");
        const specialized = new Uint8Array(16 * 16 * 4);
        const dynamic = new Uint8Array(specialized.length);
        gl.readPixels(0, 0, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, specialized);
        const sky = brightness(12), ground = brightness(2);
        // Render the same cloud field via the general weather path. The
        // next update must select the tidal program again without a new body.
        delete material.defines.TIDAL_CLOUDS;
        material.needsUpdate = true;
        renderer.render(scene, camera);
        gl.readPixels(0, 0, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, dynamic);
        surface.updateSky(ship, camera, sun, ship.environment, true);
        results.push({ id, sky, ground, error: gl.getError(), restored: material.defines.TIDAL_CLOUDS,
          same: specialized.every((v, i) => v === dynamic[i]) });
      }
      return results;
    } finally {
      surface.dispose();
      renderer.dispose();
    }
  });
  expect(errors).toEqual([]);
  for (const sample of samples) {
    expect(sample.error).toBe(0);
    expect(sample.restored, sample.id).toBe(true);
    expect(sample.same, sample.id).toBe(true);
    expect(sample.sky, sample.id).toBeGreaterThan(35);
    expect(sample.ground, sample.id).toBe(0);
  }
});
