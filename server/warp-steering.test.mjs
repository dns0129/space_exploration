import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { world, validateFlightState } from "../shared/flight-state.mjs";
import { ShipDynamics, emptyInput } from "../src/ship-dynamics.ts";

const station = world.bodies.find(body => body.id === "earth-station");
const earth = world.bodies.find(body => body.id === "earth");
const center = new THREE.Vector3(...station.position);
const portAxis = center.clone().sub(new THREE.Vector3(...earth.position)).normalize();

function flyToStation(origin, attitude) {
  const ship = new ShipDynamics();
  ship.jump(origin);
  if (attitude) ship.orientation.copy(attitude);
  ship.target = station.id;
  assert.equal(ship.startWarp(), null);
  return ship;
}

for (const origin of ["earth", "hyperion", "betelgeuse", "gargantua", "miller", "mann", "edmunds"]) {
  test(`station transfer from ${origin} finishes steering before the straight approach`, () => {
    const idle = emptyInput();
    for (const dt of [1 / 30, 0.25]) {
      const ship = flyToStation(origin);
      let enteredApproach = false;
      for (let frame = 0; ship.warping && frame < 800; frame++) {
        const phase = ship.warpPhase;
        const before = ship.orientation.clone();
        ship.step(dt, idle);
        if (phase === "transit") assert(before.angleTo(ship.orientation) <= 1.8 * dt + 1e-6, "turn rate exceeded");
        if (phase === "arrival") assert(ship.orientation.equals(before), "attitude changed during approach");
        if (!enteredApproach && ship.warpPhase === "arrival") {
          enteredApproach = true;
          const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.orientation);
          const angle = THREE.MathUtils.radToDeg(nose.angleTo(ship.targetRelative));
          assert(angle < 0.1, `station is ${angle}° off axis with a ${dt}s frame`);
        }
      }
      assert(enteredApproach);
      assert.equal(ship.warpPhase, "cooldown");
      assert.equal(ship.systemId, station.systemId);
      assert.equal(ship.target, station.id);
      const relative = ship.position.clone().sub(center);
      assert(Math.abs((relative.length() - station.radius) * world.unitsKm - 1100) < 1e-4);
      assert(relative.normalize().dot(portAxis) > 1 - 1e-8);
      assert(validateFlightState(ship.snapshot()));
    }
  });
}

test("a station approach parallel to the launch up axis stays stable across uneven frames", () => {
  const idle = emptyInput();
  const frames = [0.016, 0.008, 0.092, 0.04, 0.25, 0.24, 0.037, 0.008, 0.012, 0.25];
  for (const sign of [-1, 1]) {
    const up = new THREE.Vector3(0, 1, 0);
    const attitude = new THREE.Quaternion().setFromUnitVectors(up, portAxis.clone().multiplyScalar(sign));
    const ship = flyToStation("betelgeuse", attitude);
    for (let frame = 0; ship.warping && frame < 300; frame++) {
      const dt = frames[frame % frames.length];
      const before = ship.orientation.clone();
      ship.step(dt, idle);
      assert(Math.abs(ship.orientation.lengthSq() - 1) < 1e-8);
      assert(before.angleTo(ship.orientation) <= 1.8 * dt + 1e-6);
    }
    assert.equal(ship.warpPhase, "cooldown");
    const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.orientation);
    assert(THREE.MathUtils.radToDeg(nose.angleTo(ship.targetRelative)) < 0.1);
  }
});

test("cancelling a station transfer during pre-alignment leaves the ship in place", () => {
  const ship = flyToStation("miller");
  const idle = emptyInput();
  for (let frame = 0; frame < 300 && (ship.warpPhase !== "transit" || ship.warpProgress < 0.76); frame++) {
    ship.step(1 / 30, idle);
  }
  assert.equal(ship.warpPhase, "transit");
  assert(ship.warpProgress >= 0.76);
  const position = ship.position.clone();
  const orientation = ship.orientation.clone();
  ship.cancelWarp();
  assert.equal(ship.warpPhase, "cooldown");
  assert.equal(ship.warpSpeedKm, 0);
  assert(ship.position.equals(position));
  assert(ship.orientation.equals(orientation));
  assert(validateFlightState(ship.snapshot()));
});
