import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { sampleStellarLighting, stellarVisibility } from "../src/stellar-light.ts";

// Kilometres. Sweep the light through the observer's tangent plane at 6 m
// above a spherical surface. The apparent horizon is slightly below it.
function horizon(planetRadius, sourceRadius, distance) {
  const planet = { id: "ground", kind: "planet", radius: planetRadius, position: [0, 0, 0] };
  const eye = new THREE.Vector3(0, planetRadius + 0.006, 0);
  const sourceAt = elevation => ({
    id: "gargantua", kind: "black-hole", radius: sourceRadius,
    position: [distance * Math.cos(elevation), eye.y + distance * Math.sin(elevation), 0],
  });
  const dip = Math.acos(planetRadius / eye.y);
  const halfAngle = Math.asin(sourceRadius / distance);
  return { planet, eye, sourceAt, dip, halfAngle };
}

test("Miller's extended light source is still partly covered just above the tangent plane", () => {
  const { planet, eye, sourceAt } = horizon(6580, 30000, 342000);
  const visibility = [-1e-5, 0, 1e-5].map(elevation =>
    sampleStellarLighting([planet, sourceAt(elevation)], eye, 1)[0].visibility);
  const [below, tangent, above] = visibility;
  assert(below > 0.5 && above < 0.55, `expected a partial disk across sunrise, got ${visibility}`);
  assert(below < tangent && tangent < above);
  assert(above - below < 0.001, "sunrise must not flash from half to full brightness");
});

test("small and large stellar disks brighten continuously from first to last contact", () => {
  for (const sizes of [[6371, 695700, 149597870], [6580, 30000, 342000]]) {
    const { planet, eye, sourceAt, dip, halfAngle } = horizon(...sizes);
    const visible = elevation => stellarVisibility([planet], eye, sourceAt(elevation));
    let previous = visible(-dip - halfAngle * 1.01);
    assert.equal(previous, 0);
    for (let i = 0; i <= 100; i++) {
      const current = visible(-dip + halfAngle * (i / 50 - 1) * 1.01);
      assert(current >= previous - 1e-8 && current - previous < 0.02, `step ${i}: ${previous} -> ${current}`);
      previous = current;
    }
    assert.equal(previous, 1);
    assert.equal(visible(Math.PI / 2), 1);
    assert.equal(stellarVisibility([planet], eye, sourceAt(0), planet.id), 1);
  }
});
