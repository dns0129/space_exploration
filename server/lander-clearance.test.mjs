import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { validateFlightState } from "../shared/flight-state.mjs";
import { LANDING_CLEARANCE_KM } from "../shared/surface.mjs";
import { createShip } from "../src/ship-model.ts";
import { emptyInput, ShipDynamics } from "../src/ship-dynamics.ts";
import { initializeWalkingPhysics, WalkingDynamics } from "../src/walking-dynamics.ts";
import { LanderClearance } from "../src/lander-clearance.ts";

await initializeWalkingPhysics();

// A nearly flat, non-axis-aligned lunar site (under 2 cm relief at the
// tested points). Use the actual ship geometry as an independent ceiling.
const normal = [-0.3700871565, 0.2615384615, -0.8914219706];
const craft = createShip();
craft.group.remove(craft.gear, craft.exhaust);
craft.group.scale.setScalar(24 / craft.hullLength);
craft.group.position.y = craft.landingFootOffset * craft.group.scale.y;
craft.group.updateMatrixWorld(true);
const up = new THREE.Vector3(0, 1, 0);
const footDrop = LANDING_CLEARANCE_KM * 1000;
function ceilingAt(x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 0, z), up);
  return ray.intersectObject(craft.group, true)[0]?.distance ?? Infinity;
}

function moonWalk(x, z, height = 0.04) {
  const ship = new ShipDynamics(), walker = new WalkingDynamics();
  assert.equal(ship.placeOnSurface("moon", normal), null);
  if (x === undefined) assert.equal(walker.disembark(ship), null);
  else {
    const offset = new THREE.Vector3(x, height - footDrop, z).applyQuaternion(ship.orientation);
    walker.restore({ bodyId: "moon", offsetM: offset.toArray(), velocityMps: [0, 0, 0],
      orientation: ship.orientation.toArray(), pitch: 0, grounded: false }, ship);
    assert(walker.active);
    assert(walker.offsetM.distanceTo(offset) < 1e-6);
  }
  const inverse = ship.orientation.clone().invert();
  const local = () => walker.offsetM.clone().applyQuaternion(inverse).addScaledVector(up, footDrop);
  return { ship, walker, local };
}

test("lunar jumps stop under the actual keel, fuselage, both engines and both wings, then fall immediately", () => {
  for (const [x, z] of [[0, -2.8], [1.7, -3], [-8.73, 0], [8.73, 0], [-13, 3.1], [13, 3.1]]) {
    const { ship, walker, local } = moonWalk(x, z);
    try {
      walker.step(0.25, emptyInput());
      assert(walker.grounded && Math.abs(local().y) < 0.02);
      const ceiling = ceilingAt(x, z);
      assert(Number.isFinite(ceiling));
      let peak = 0, struck = false;
      for (let i = 0; i < 600; i++) {
        walker.step(1 / 120, { ...emptyInput(), brake: true });
        const y = local().y;
        peak = Math.max(peak, y);
        assert(y + 1.876 < ceiling, "the helmet remains below the actual mesh");
        if (walker.grounded) break;
        const speed = walker.velocity.dot(walker.outward);
        if (struck) assert(speed < -0.01, "gravity resumes on the first step after contact");
        if (!struck && speed < 0.001) {
          struck = true;
          const eye = walker.localPositionM.clone().addScaledVector(walker.outward, 1.65);
          const camera = walker.constrainCamera(eye, eye);
          assert(camera.distanceTo(eye) < 1e-6 && y + 1.65 + 0.2 < ceiling);
          assert(validateFlightState({ ...ship.snapshot(), walking: walker.snapshot() }));
          assert(walker.board(ship), "hitting the ceiling cannot enable boarding");
        }
      }
      assert(struck && walker.grounded);
      assert(ceiling - peak < 2.2, "still jump right up to the overhead geometry");
      assert(Math.abs(walker.collisionGroundClearanceM) < 0.015);
      if (Math.abs(x) < 10) assert.equal(walker.board(ship), null);
    } finally { walker.reset(); }
  }
});

test("the lunar exit clears the intake for a full jump and a legacy save inside the hull can fall out", () => {
  const { ship, walker, local } = moonWalk();
  try {
    assert(Math.abs(walker.distanceToShipM - 10) < 0.01);
    assert.equal(ceilingAt(local().x, local().z), Infinity);
    let peak = 0;
    for (let i = 0; i < 400; i++) {
      walker.step(1 / 60, { ...emptyInput(), brake: true });
      peak = Math.max(peak, walker.groundClearanceM);
      if (walker.grounded) break;
    }
    assert(walker.grounded && Math.abs(peak - 6.25) < 0.05);
    assert.equal(walker.board(ship), null);
  } finally { walker.reset(); }

  const old = moonWalk(0, 0, 4.7);
  try {
    for (let i = 0; i < 12; i++) old.walker.step(0.25, emptyInput());
    assert(old.walker.grounded);
    old.walker.step(0.25, { ...emptyInput(), brake: true });
    for (let i = 0; i < 4; i++) old.walker.step(0.25, emptyInput());
    assert(!old.walker.grounded && old.local().y + 1.876 < ceilingAt(0, 0));
    assert(old.walker.velocity.dot(old.walker.outward) < 0);
  } finally { old.walker.reset(); }
});

test("running into the swept wing stops the upward motion and allows descent", () => {
  const clearance = new LanderClearance(new THREE.Vector3(), up, new THREE.Quaternion());
  const feet = new THREE.Vector3(13, 4.65, -2);
  const velocity = new THREE.Vector3(0, 0.5, 5.5);
  for (let i = 0; i < 100 && velocity.y > 0; i++) {
    const step = velocity.clone().multiplyScalar(1 / 120);
    clearance.limitJump(feet, up, step, velocity);
    feet.add(step);
  }
  assert.equal(velocity.y, 0);
  assert.equal(ceilingAt(feet.x, feet.z), Infinity);
  velocity.y = -0.1;
  const falling = velocity.clone().multiplyScalar(1 / 120);
  clearance.limitJump(feet, up, falling, velocity);
  assert(falling.y < 0 && velocity.y < 0);

  // Near lunar apogee the eye is above the wing but inside the intake's
  // vertical span. Air steering must not let the pilot enter from the side.
  const high = new THREE.Vector3(9, 6.25, -3.45);
  velocity.set(0, -0.01, 5);
  for (let i = 0; i < 20; i++) {
    const step = velocity.clone().multiplyScalar(1 / 120);
    clearance.limitJump(high, up, step, velocity);
    high.add(step);
  }
  assert(high.z < -3.1 && high.y < 6.25);
});
