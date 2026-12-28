import { test, expect } from "@playwright/test";

test("浅海水波、冰雪和红砂足迹的范围裁剪不改变颜色、法线与粗糙度", async ({ page }) => {
  await page.goto("/site.html");
  const results = await page.evaluate(async () => {
    const THREE = await import("/node_modules/.vite/deps/three.js");
    const { GroundTracks } = await import("/src/ground-tracks.ts");
    const { groundMaterialKind, createGroundGrain, groundGrainColour, groundGrainUniforms } =
      await import("/src/ground-material.ts");
    const renderer = new THREE.WebGLRenderer(), camera = new THREE.Camera();
    const scene = new THREE.Scene(), grain = createGroundGrain();
    const width = 320, height = 160;
    const target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
    const geometry = new THREE.PlaneGeometry(2, 2);
    renderer.setRenderTarget(target);
    const east = new THREE.Vector3(1, 0, 0), north = new THREE.Vector3(0, 0, 1);
    const checks = [], iceWraps = [];
    for (const id of ["miller", "mann", "edmunds"]) {
      const tracks = new GroundTracks();
      const { trailCount, trailBounds } = tracks.uniforms;
      const origin = new THREE.Vector3(2_300_000, 4_700_000, -1_900_000);
      const walker = { bodyId: id, grounded: true, active: true, bodyRadialM: origin.clone(), orientation: new THREE.Quaternion() };
      const anchor = origin.clone();
      const uniforms = {
        ...tracks.uniforms, fieldGrain: { value: grain }, fieldClose: { value: 1 }, fieldTime: { value: 0 },
        fieldWash: { value: new THREE.Vector4(0, 0, 0, 0) },
        fieldEast: { value: east }, fieldNorth: { value: north }, fieldOffset: { value: new THREE.Vector2() },
        fieldRegionOffset: { value: new THREE.Vector2() }, center: { value: new THREE.Vector2() }, slopePass: { value: false },
      };
      const material = new THREE.ShaderMaterial({
        uniforms, defines: { GROUND_KIND: groundMaterialKind(id) },
        vertexShader: "void main(){ gl_Position = vec4(position.xy,0.0,1.0); }",
        fragmentShader: `
          ${groundGrainUniforms}
          uniform vec2 center;
          uniform bool slopePass;
          void main() {
            vec2 uv = center + (gl_FragCoord.xy - vec2(160.0,80.0)) / 16.0;
            vec3 groundPosition = vec3(uv.x, 0.0, uv.y);
            vec3 groundCamera = vec3(center.x, 2.4, center.y);
            vec4 diffuseColor = vec4(0.45,0.32,0.18,1.0);
            ${groundGrainColour}
            gl_FragColor = slopePass ? vec4(0.5 + fieldSlope, fieldGloss, crest) : diffuseColor;
          }`,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      const sample = () => {
        const pixels = new Uint8Array(width * height * 4);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
        return pixels;
      };
      for (let step = 0; step <= 32; step++) {
        const x = step * 0.56, z = Math.sin(x * 0.6) * 2;
        walker.bodyRadialM.copy(origin).addScaledVector(east, x).addScaledVector(north, z);
        if (step === 32) anchor.addScaledVector(north, 33);
        tracks.update(walker, step * .08, anchor, east, north);
        if (![2, 31, 32].includes(step)) continue;
        uniforms.center.value.set(x - 4, origin.z - anchor.z);
        uniforms.fieldOffset.value.set(0, anchor.z - origin.z);
        uniforms.fieldTime.value = step * .08;
        const n = trailCount.value, bounds = trailBounds.value.clone();
        let difference = 0, affected = 0;
        for (const slope of [false, true]) {
          uniforms.slopePass.value = slope;
          const culled = sample();
          trailBounds.value.set(-1000, -1000, 1000, 1000);
          const full = sample();
          trailCount.value = 0;
          const blank = sample();
          trailCount.value = n;
          trailBounds.value.copy(bounds);
          for (let k = 0; k < full.length; k++) {
            if (full[k] !== culled[k]) difference++;
            if (full[k] !== blank[k]) affected++;
          }
        }
        checks.push({ id, step, difference, affected });
      }
      if (id === "mann") {
        // At the same physical point a change of local origin can wrap the
        // near grain by a full 2048 m, independently along either axis.
        trailCount.value = 0;
        uniforms.center.value.set(8, -4);
        for (const slope of [false, true]) {
          uniforms.slopePass.value = slope;
          uniforms.fieldOffset.value.set(0, 0);
          const baseline = sample();
          for (const [x, y] of [[2048, 0], [0, -2048]]) {
            uniforms.fieldOffset.value.set(x, y);
            const wrapped = sample();
            let delta = 0;
            for (let k = 0; k < baseline.length; k++) delta += Math.abs(wrapped[k] - baseline[k]);
            iceWraps.push({ slope, x, y, mean: delta / (3 * width * height) });
          }
        }
      }
      scene.remove(mesh);
      material.dispose();
    }
    geometry.dispose();
    target.dispose();
    grain.dispose();
    renderer.dispose();
    return { checks, iceWraps };
  });
  expect(results.iceWraps).toHaveLength(4);
  // Allow the small UV precision loss from multiplying by the rotated axes.
  for (const wrap of results.iceWraps) expect(wrap.mean, JSON.stringify(wrap)).toBeLessThan(1);
  expect(results.checks).toHaveLength(9);
  for (const check of results.checks) {
    expect(check.affected, JSON.stringify(check)).toBeGreaterThan(0);
    expect(check.difference, JSON.stringify(check)).toBe(0);
  }
});
