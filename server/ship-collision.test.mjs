import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { ShipDynamics, emptyInput } from "../src/ship-dynamics.ts";
import { world } from "../shared/flight-state.mjs";
import { LANDING_CLEARANCE_KM, surfaceProfile, terrainHeightKm } from "../shared/surface.mjs";
import { mappedMountainNormal } from "./terrain-fixtures.mjs";

function place(ship, body, normal, clearanceM) {
  ship.jump(body.id);
  const heightKm = terrainHeightKm(body.id, normal.toArray()) + LANDING_CLEARANCE_KM;
  ship.position.fromArray(body.position).addScaledVector(normal, body.radius + (heightKm + clearanceM / 1000) / world.unitsKm);
}

test("free flight rejects distant worlds before sampling their exact contact surfaces", () => {
  const ship = new ShipDynamics();
  const sampled = new Set();
  const physicalRadius = ship.physicalRadius;
  ship.physicalRadius = function (body, position) {
    sampled.add(body.id);
    return physicalRadius.call(this, body, position);
  };
  ship.stepPilotFrame(1 / 60, emptyInput());
  ship.stepPilotFrame(1 / 60, { ...emptyInput(), throttle: 1 });
  assert.equal(sampled.size, 0, "the departure orbit cannot touch any surface");
  const earth = world.bodies.find(body => body.id === "earth");
  place(ship, earth, new THREE.Vector3(0, 0, -1), 4);
  ship.stepPilotFrame(1 / 60, { ...emptyInput(), lift: 1 });
  assert.deepEqual([...sampled], ["earth"]);
});

test("restoring just above or inside the landing clearance respects each world's actual relief", () => {
  const ship = new ShipDynamics();
  for (const body of world.bodies.filter(body => surfaceProfile(body.id).solid)) {
    for (const normal of [new THREE.Vector3(0, 0, -1), mappedMountainNormal(body.id)]) {
      for (const clearanceM of [-0.5, 0.5]) {
        place(ship, body, normal, clearanceM);
        assert(ship.restore(ship.snapshot()), body.id);
        assert.equal(ship.landedBody, clearanceM < 0 ? body.id : null, body.id);
        assert(Math.abs(ship.environment.groundAltitudeKm * 1000 - Math.max(0, clearanceM)) < 0.01, body.id);
      }
    }
  }
});

test("a sweep starting outside the terrain envelope catches both low-flight entry and surface contact", () => {
  // The shallow tidal flats have at most 4 m of relief. Starting 20 m above
  // them exercises the travel term even with the full landing clearance.
  const miller = world.bodies.find(body => body.id === "miller");
  const normal = new THREE.Vector3(0, 0, -1);
  const ship = new ShipDynamics();
  ship.assist = false;
  place(ship, miller, normal, 10_080);
  ship.velocity.copy(normal).multiplyScalar(-100 / world.unitsKm);
  ship.stepPilotFrame(0.05, emptyInput());
  assert(ship.environment.lowFlight);
  assert(ship.environment.groundAltitudeKm > 9.94);
  assert(ship.velocity.length() * world.unitsKm <= 1.000001);

  place(ship, miller, normal, 20);
  ship.velocity.copy(normal).multiplyScalar(-1 / world.unitsKm);
  ship.stepPilotFrame(0.05, emptyInput());
  assert.equal(ship.collision, miller.id);
  assert.equal(ship.velocity.length(), 0);
  assert.equal(ship.landingPhase, "manual");
  assert(ship.environment.groundAltitudeKm < 0.00002);
});
