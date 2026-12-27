import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { ShipDynamics, emptyInput } from "../src/ship-dynamics.ts";

const ahead = new THREE.Vector3(0, 0, -1);
const up = new THREE.Vector3(0, 1, 0);

test("cancelling before the first liftoff step preserves the parked pose and save", () => {
  for (const id of ["earth", "moon", "miller", "mann", "edmunds"]) {
    const ship = new ShipDynamics();
    assert.equal(ship.placeOnSurface(id, [0, 0, -1]), null);
    const parked = ship.snapshot();
    assert.equal(ship.takeOff(), null);
    const restored = new ShipDynamics();
    assert(restored.restore(ship.snapshot()));
    assert.equal(restored.landingPhase, "landed", id);
    assert.deepEqual(restored.snapshot(), parked);
    ship.cancelLanding();
    assert.equal(ship.landingPhase, "landed", id);
    assert.deepEqual(ship.snapshot(), parked);
    for (const dt of [1 / 60, 1.25]) {
      assert.equal(ship.takeOff(), null);
      ship.stepPilotFrame(dt, { ...emptyInput(), brake: true });
      assert.equal(ship.landingPhase, "landed", id);
      assert.deepEqual(ship.snapshot(), { ...parked, elapsed: ship.elapsed });
    }
    ship.stepPilotFrame(0.25, { ...emptyInput(), lift: 1, brake: true });
    assert.equal(ship.landingPhase, "landed", "brake takes precedence over held lift");
  }
});

test("manual input after even a millimetre of ascent hands control to the pilot", () => {
  for (const id of ["earth", "miller"]) {
    const ship = new ShipDynamics();
    ship.placeOnSurface(id, [0, 0, -1]);
    ship.setLowFlightSpeed(1);
    assert.equal(ship.takeOff(), null);
    ship.stepPilotFrame(0.001, emptyInput());
    assert.equal(ship.landedBody, null);
    assert.equal(ship.snapshot().landedBody, undefined);
    const airborne = ship.orientation.clone();
    ship.stepPilotFrame(1.25, { ...emptyInput(), brake: true });
    assert.equal(ship.landingPhase, "manual");
    assert.equal(ship.landedBody, null);
    assert(ship.environment.groundAltitudeKm > 0);
    assert(ship.orientation.angleTo(airborne) < 1e-6);
  }
});

test("slow pilot frames catch up guided motion without replaying manual input", () => {
  const slow = new ShipDynamics(), regular = new ShipDynamics();
  for (const phase of ["warp", "ascent", "cancel", "manual"]) {
    for (const ship of [slow, regular]) {
      ship.jump("miller");
      if (phase === "warp") {
        ship.target = "mann";
        assert.equal(ship.startWarp(), null);
      } else if (phase !== "manual") {
        assert.equal(ship.placeOnSurface("miller", [0, 0, -1]), null);
        assert.equal(ship.takeOff(), null);
      }
    }
    const manual = phase === "cancel" || phase === "manual";
    const input = { ...emptyInput(), throttle: manual ? 1 : 0 };
    slow.stepPilotFrame(4, input);
    for (let i = 0; i < (manual ? 1 : 5); i++) regular.step(0.25, input);
    assert.deepEqual(slow.snapshot(), regular.snapshot(), phase);
    assert.equal(slow.landingPhase, regular.landingPhase);
  }
});

for (const id of ["earth", "moon", "miller", "mann", "edmunds"]) {
  test(`vertical liftoff on ${id} keeps the landing heading after pitch-up, including at both poles`, () => {
    for (const radial of [[0, 0, -1], [0, 1, 0], [0, -1, 0], [0.35, -0.51, 0.72]]) {
      const ship = new ShipDynamics();
      assert.equal(ship.placeOnSurface(id, radial), null);
      const normal = ship.environment.outward;
      const initialHeading = ahead.clone().applyQuaternion(ship.orientation);
      assert(Math.abs(initialHeading.dot(normal)) < 1e-7);
      assert.equal(ship.takeOff(), null);
      const idle = emptyInput();
      ship.step(1 / 60, idle);
      const ascent = ship.orientation.clone();
      assert(ahead.clone().applyQuaternion(ascent).dot(normal) > 1 - 1e-7, "nose points away from the surface");
      assert(up.clone().applyQuaternion(ascent).dot(initialHeading) < -1 + 1e-7, "pitch preserves the landing azimuth");
      for (let frame = 2; frame <= 32; frame++) {
        ship.step(1 / 60, idle);
        assert.equal(ship.landingPhase, "ascending");
        const turn = ascent.angleTo(ship.orientation);
        assert(turn < 1e-5, `${id} at [${radial}] rolled ${THREE.MathUtils.radToDeg(turn)}° by frame ${frame}`);
      }
    }
  });
}
