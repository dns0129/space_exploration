import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { world, validateFlightState } from "../shared/flight-state.mjs";
import { surfaceRadiusM } from "../shared/spatial-frame.mjs";
import { LANDER_FOOT_DROP_M, LANDER_METRES_PER_UNIT, LANDING_STRUTS } from "../src/landing-gear.ts";
import { createShip } from "../src/ship-model.ts";
import { ShipDynamics, emptyInput } from "../src/ship-dynamics.ts";
import { WalkingPhysics, initializeWalkingPhysics } from "../src/walking-physics.ts";
import { WalkingDynamics } from "../src/walking-dynamics.ts";
import { tidalLandingPoint } from "../src/tidal-worlds.ts";

await initializeWalkingPhysics();

const supports = LANDING_STRUTS.map(([x, z]) => [x * LANDER_METRES_PER_UNIT, z * LANDER_METRES_PER_UNIT]);
const zero = new THREE.Vector3();

function restoreAt(id, normal, x, z) {
  const ship = new ShipDynamics(), walker = new WalkingDynamics();
  assert.equal(ship.placeOnSurface(id, normal), null);
  const body = world.bodies.find(b => b.id === id);
  const up = ship.bodyRadialM.add(new THREE.Vector3(x, 0, z).applyQuaternion(ship.orientation)).normalize();
  const offsetM = up.multiplyScalar(surfaceRadiusM(world, body, up.toArray()) + 0.03).sub(ship.bodyRadialM);
  const state = { bodyId: id, offsetM: offsetM.toArray(), velocityMps: [0, 0, 0],
    orientation: ship.orientation.toArray(), pitch: 0, grounded: false };
  walker.restore(state, ship);
  assert(walker.active);
  assert(walker.offsetM.distanceTo(offsetM) < 1e-6, "keep the saved position");
  walker.step(.25, emptyInput());
  const local = () => walker.offsetM.clone().applyQuaternion(ship.orientation.clone().invert());
  const run = (strafe, frames = 120) => {
    const input = { ...emptyInput(), strafe, boost: true };
    for (let i = 0; i < frames; i++) walker.step(1 / 60, input);
    return local();
  };
  return { ship, walker, run };
}

test("the parked collision layout matches the rendered survey ship", () => {
  const ship = createShip(), scale = 24 / ship.hullLength;
  assert(Math.abs(scale - LANDER_METRES_PER_UNIT) < .0001);
  assert(Math.abs(ship.landingFootOffset * scale - LANDER_FOOT_DROP_M) < .0001);
  assert.equal(supports.length, 3);
});

test("all three deployed supports stop a running explorer without blocking boarding or saves", () => {
  for (const [id, normal, index] of [
    ["miller", tidalLandingPoint("miller"), 0],
    ["mann", tidalLandingPoint("mann"), 1],
    ["edmunds", tidalLandingPoint("edmunds"), 2],
    ["moon", [.47, .35, -.81], 1],
  ]) {
    const [x, z] = supports[index];
    const { walker, ship, run } = restoreAt(id, normal, x - 3.5, z);
    try {
      const end = run(1);
      assert(x - end.x > 1 && x - end.x < 1.6, id + " contact distance " + (x - end.x));
      assert(walker.grounded, id);
      assert(validateFlightState({ ...ship.snapshot(), walking: walker.snapshot() }), id);
      walker.restore(walker.snapshot(), ship);
      assert(x - run(1, 55).x > 1, id + " a contact save must remain outside the support");
      assert.equal(walker.board(ship), null, id);
    } finally { walker.reset(); }
  }
});

test("a steep slope allows sliding around the side of a strut without crossing it", () => {
  // The right strut stands almost five metres uphill from the ship's origin.
  const [x, z] = supports[1];
  const { walker, ship, run } = restoreAt("mann", [.14421594, -.70063979, -.69878870], x - 1.8, z);
  try {
    const contact = run(1, 45);
    assert(x - contact.x > 1 && x - contact.x < 1.6);
    assert(contact.z < z, "downhill movement continues along the support");
    const end = run(1, 75);
    assert(end.x > x && z - end.z > 1.5, "walk past the column once clear of its edge");
    assert(validateFlightState({ ...ship.snapshot(), walking: walker.snapshot() }));
    assert.equal(walker.board(ship), null);
  } finally { walker.reset(); }
});

test("a save inside a landing strut can leave it and cannot walk back through", () => {
  const [x, z] = supports[2];
  const { walker, ship, run } = restoreAt("miller", [0, -1, 0], x, z);
  try {
    assert(run(1, 60).x > x + 2);
    assert(run(-1).x > x + 1);
    assert.equal(walker.board(ship), null);
  } finally { walker.reset(); }
});

test("the collision footprint follows rebases, releases at range, and leaves ground and camera queries alone", () => {
  const body = world.bodies.find(b => b.id === "miller");
  const up = new THREE.Vector3(0, 1, 0), rotation = new THREE.Quaternion();
  const origin = up.clone().multiplyScalar(surfaceRadiusM(world, body, up.toArray()));
  const physics = new WalkingPhysics(world, body.id, { footPlaneM: zero, orientation: rotation });
  try {
    physics.ensureTerrain(origin, origin, true);
    const count = () => physics.world.colliders.len();
    const [x, z] = supports[2];
    const feet = new THREE.Vector3(x - 3, .5, z), sweep = new THREE.Vector3(6, 0, 0);
    const move = (p, d = zero) => physics.move(p, up, rotation, d, 1 / 120).movement;
    assert.equal(count(), 2);
    assert(move(feet, sweep).x < 2);
    assert.equal(count(), 5);
    assert(Math.abs(physics.groundDistanceM(new THREE.Vector3(x, 0, z), up)) < .005);
    const through = feet.clone().add(sweep);
    assert(physics.constrainCamera(feet, through).equals(through));
    assert(move(new THREE.Vector3(-4, .5, 0), sweep).distanceTo(sweep) < 1e-5, "clear under the hull");
    assert(move(feet.clone().addScaledVector(up, 7), sweep).distanceTo(sweep) < 1e-5, "clear above the gear");
    assert.equal(count(), 2);
    move(feet);
    const shift = new THREE.Vector3(300, -90, 70);
    physics.shiftOrigin(shift);
    feet.sub(shift);
    assert(move(feet, sweep).x < 2);
    move(feet.clone().addScaledVector(sweep, 6));
    assert.equal(count(), 2);
    assert(move(feet, sweep).x < 2, "approaching installs the supports before the first contact");
    assert.equal(count(), 5);
  } finally { physics.dispose(); }
});
