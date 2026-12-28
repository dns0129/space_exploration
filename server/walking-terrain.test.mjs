import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { world } from "../shared/flight-state.mjs";
import { METRES_PER_KILOMETRE, sampleSurface } from "../shared/spatial-frame.mjs";
import { registerTerrainHeightField, surfaceProfile, terrainHeightField } from "../shared/surface.mjs";
import { groundFallbackShade } from "../src/ground-material.ts";
import { PATCH_HALF_EXTENT_M, PATCH_SPACING_M, buildWalkingTerrain, terrainTopology } from "../src/walking-terrain.ts";

test("walking worker reuses the received Echo and raster fields and reproduces the landing mesh", async t => {
  // Run the actual worker handler in Node so we can also check the identity
  // of the registered postMessage clone, even for deterministic geology.
  const previous = globalThis.self;
  const worker = { postMessage(message) { this.reply = message; } };
  globalThis.self = worker;
  t.after(() => {
    if (previous === undefined) delete globalThis.self;
    else globalThis.self = previous;
  });
  await import("../src/walking-terrain.worker.ts");
  let id = 0;
  const send = message => {
    worker.onmessage({ data: { ...message, id: ++id } });
    assert.equal(worker.reply.id, id);
    assert.equal(worker.reply.error, undefined);
    return worker.reply;
  };

  for (const bodyId of ["echo-thalassa", "cinder", "mann"]) {
    const body = world.bodies.find(b => b.id === bodyId);
    const original = terrainHeightField(bodyId);
    t.after(() => registerTerrainHeightField(bodyId, original));
    const radialM = sampleSurface(world, body, [.04, .25, -.8]).surfaceRadialM;
    const originRadialM = new THREE.Vector3(...radialM).add(new THREE.Vector3(18, -5, 2)).toArray();
    const expected = buildWalkingTerrain(world, bodyId, radialM, originRadialM);
    const field = structuredClone(original);
    assert(send({ type: "init", config: world, bodyId, field }).ready);
    assert(terrainHeightField(bodyId) === field, `${bodyId} must reuse the supplied field`);
    assert(Object.isFrozen(field));
    const { result } = send({ type: "build", radialM, originRadialM });
    assert.deepEqual(result, expected, `${bodyId} worker and synchronous meshes must match`);
    assert.deepEqual(field, original, `${bodyId} heights and water classification stay intact`);
  }
  assert.throws(() => registerTerrainHeightField("cinder", terrainHeightField("echo-thalassa")), /does not match/);
});

test("walking patches agree with the landing sampler at poles, seams and shifted origins", () => {
  const side = 1 + Math.round(2 * PATCH_HALF_EXTENT_M / PATCH_SPACING_M);
  const indices = terrainTopology();
  assert.equal(indices.length, (side - 1) ** 2 * 6);
  assert.deepEqual([...indices.subarray(0, 6)], [0, 1, side, 1, side + 1, side]);
  assert.equal(indices.at(-2), side * side - 1);

  for (const [id, direction] of [
    ["mann", [0, -1, 0]], ["edmunds", [-.5, .62, .08]], ["miller", [1, 0, 0]],
    ["earth", [0, 1, 0]], ["moon", [-1, 1e-7, 0]], ["echo-thalassa", [.04, .25, -.8]],
  ]) {
    const body = world.bodies.find(b => b.id === id);
    const center = sampleSurface(world, body, direction).surfaceRadialM;
    const origin = new THREE.Vector3(...center).add(new THREE.Vector3(12.5, -3, 7.25));
    const patch = buildWalkingTerrain(world, id, direction, origin.toArray());
    assert.deepEqual(patch.centerRadialM, center);
    const right = new THREE.Vector3(...patch.right), forward = new THREE.Vector3(...patch.forward);
    const edge = side - 1, samples = [0, 1, edge / 2 - 1, edge / 2, edge / 2 + 1, edge - 1, edge];
    for (const x of samples) for (const z of samples) {
      const start = (z * side + x) * 3;
      const point = new THREE.Vector3(...center)
        .addScaledVector(right, x * PATCH_SPACING_M - PATCH_HALF_EXTENT_M)
        .addScaledVector(forward, z * PATCH_SPACING_M - PATCH_HALF_EXTENT_M);
      const sample = sampleSurface(world, body, point.toArray());
      const vertex = new THREE.Vector3(...sample.surfaceRadialM);
      const ground = new THREE.Color(surfaceProfile(id).ground)
        .multiplyScalar(groundFallbackShade(sample.heightM / METRES_PER_KILOMETRE));
      if (id === "earth") ground.lerp(new THREE.Color("#70834f"), .16);
      const check = (key, expected) => assert.deepEqual(
        patch[key].subarray(start, start + 3), new Float32Array(expected.toArray()), [id,x,z,key].join(" "));
      check("vertices", vertex.clone().sub(origin));
      check("renderPositions", vertex.clone().sub(new THREE.Vector3(...center)));
      check("renderRadials", vertex.clone().normalize());
      check("renderColors", ground);
    }
  }
});
