import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { GroundTracks, MAX_FOOTFALLS } from "../src/ground-tracks.ts";

const east = new THREE.Vector3(1, 0, 0), north = new THREE.Vector3(0, 0, -1);
function fixture(bodyId) {
  const anchor = new THREE.Vector3(3_500_000, 4_500_000, -1_700_000);
  const walker = { bodyId, grounded: true, active: true, orientation: new THREE.Quaternion(), bodyRadialM: anchor.clone() };
  const trail = new GroundTracks();
  const update = (time, z) => {
    walker.bodyRadialM.z = -1_700_000 - z;
    trail.update(walker, time, anchor, east, north);
    return trail.uniforms.trailCount.value;
  };
  return { update, anchor, walker, feet: trail.uniforms.trailFeet.value, ages: trail.uniforms.trailAges.value,
    bounds: trail.uniforms.trailBounds.value };
}

test("snow and sand tracks follow contact distance, alternate and survive a terrain anchor change", () => {
  for (const id of ["mann", "edmunds"]) {
    const trail = fixture(id), slow = fixture(id);
    assert.equal(trail.update(0, 0), 2);
    for (let i = 0; i <= 180; i++) trail.update(i / 60, i / 10);
    for (let i = 0; i <= 12; i++) slow.update(i / 4, i * 1.5);
    assert.equal(slow.update(3, 18), MAX_FOOTFALLS);
    for (let i = 0; i < MAX_FOOTFALLS; i++) {
      assert(trail.feet[i].clone().sub(slow.feet[i]).length() < 1e-6);
      assert(Math.abs(slow.ages[i]-trail.ages[i]) < 1e-6);
      if (i) assert(trail.feet[i].x * trail.feet[i-1].x < 0);
    }
    const contact = trail.feet[0].clone();
    trail.anchor.addScaledVector(north, 33);
    trail.update(3.1, 18);
    assert(Math.abs(contact.y - trail.feet[0].y - 33) < 1e-6);
    assert.equal(trail.update(36, 18), 0);
  }
});

test("ripples fade on the game clock and a jump creates no midair trails", () => {
  const { update, walker, ages } = fixture("miller");
  assert.equal(update(5, 0), 1);
  walker.grounded = false;
  assert.equal(update(6, 4), 1);
  assert.equal(ages[0], 1);
  assert.equal(update(6, 4), 1);
  assert.equal(ages[0], 1);
  assert.equal(update(7.6, 9), 0);
  walker.grounded = true;
  assert.equal(update(8, 9.2), 1);
  walker.active = false;
  assert.equal(update(8.1, 9.2), 0);
});

test("the shader bounds enclose every live sole or ripple through turns, expiry and origin shifts", () => {
  for (const id of ["miller", "mann", "edmunds"]) {
    const { update, anchor, bounds, feet, walker } = fixture(id);
    const radius = Math.sqrt(id === "miller" ? 13 : 0.075);
    for (let i = 0; i < 120; i++) {
      const distance = i * 0.46;
      walker.bodyRadialM.x = 3_500_000 + Math.sin(distance / 3) * 5;
      if (i === 70) anchor.addScaledVector(north, 32);
      const n = update(i / 12, distance);
      assert(n > 0);
      const current = feet.slice(0, n);
      for (const [axis, low, high] of [["x", bounds.x, bounds.z], ["y", bounds.y, bounds.w]]) {
        const centers = current.map(foot => Math.fround(foot[axis]));
        const lo = Math.min(...centers) - radius, hi = Math.max(...centers) + radius;
        assert(Math.fround(low) <= lo && Math.fround(high) >= hi);
        assert(lo - low < .02 && high - hi < .02);
      }
    }
    assert.equal(update(45, 119 * .46), 0);
    assert.deepEqual(bounds.toArray(), [0, 0, 0, 0]);
  }
});
