import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { LaunchPitch, flightDisplayOrientation } from "../src/chase-camera.ts";
import { ShipDynamics, emptyInput } from "../src/ship-dynamics.ts";
import { tidalLandingPoint } from "../src/tidal-worlds.ts";

const dt = 1 / 60;
const controls = emptyInput();
function start(id, normal) {
  const ship = new ShipDynamics(), launch = new LaunchPitch();
  assert.equal(ship.placeOnSurface(id, normal), null);
  const parked = ship.orientation.clone(), site = ship.bodyRadialM;
  const render = seconds => {
    const attitude = ship.orientation.clone();
    const pose = flightDisplayOrientation(ship, ship.environment.groundAltitudeKm, new THREE.Quaternion(), launch, seconds);
    assert(ship.orientation.equals(attitude), "the displayed attitude is independent of flight physics");
    return pose;
  };
  const step = (input = controls) => {
    ship.step(dt, input);
    return render(dt);
  };
  render(0);
  assert.equal(ship.takeOff(), null);
  return { ship, launch, parked, site, render, step };
}

test("aborting a low launch and re-landing retains azimuth, motion and the exact ground site", () => {
  for (const id of ["miller", "mann", "edmunds"]) {
    const { ship, parked, site, render, step } = start(id, tidalLandingPoint(id));
    for (let i = 0; i < 18; i++) assert(step().angleTo(parked) < 1e-6);
    assert(Math.abs(ship.bodyRadialM.distanceTo(site) - 4.5) < 1e-5);
    ship.cancelLanding();
    let previous;
    for (let i = 0; i < 6; i++) previous = step();
    assert(previous.angleTo(parked) > 0.09, "manual handoff has begun");
    assert.equal(ship.startLanding(), null);
    for (let i = 0; i < 3; i++) assert(render(0).angleTo(previous) < 1e-6);
    for (let i = 1; i <= 56 && !ship.landedBody; i++) {
      const pose = step();
      assert(ship.orientation.angleTo(parked) < 1e-6, id + " retains the takeoff heading");
      assert(pose.angleTo(previous) < 0.005, id + " eases back from the actual rendered pitch");
      assert(render(0).angleTo(pose) < 1e-6, "paused redraws cannot advance the transition");
      const remaining = Math.max(0, 4.5 - i * dt * 5);
      assert(Math.abs(ship.bodyRadialM.distanceTo(site) - remaining) < 1e-5);
      previous = pose;
    }
    assert.equal(ship.landedBody, id);
    assert(previous.equals(ship.orientation));
  }
});

test("both vertical approach directions return to the original horizontal heading at the poles", () => {
  for (const sign of [-1, 1]) for (const normal of [[0, 1, 0], [0, -1, 0], [0.32, -0.84, -0.45]]) {
    const { ship, launch, parked, site, render, step } = start("moon", normal);
    for (let i = 0; i < 24; i++) step();
    ship.cancelLanding();
    const horizontal = parked.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.91));
    ship.orientation.copy(horizontal).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), sign * Math.PI / 2));
    const before = ship.orientation.clone();
    // A fresh display has no launch correction, as after loading an airborne save.
    launch.reset();
    let previous = render(dt);
    assert(previous.equals(before));
    assert.equal(ship.startLanding(), null);
    for (let i = 0; i < 75 && !ship.landedBody; i++) {
      const pose = step();
      assert(ship.orientation.angleTo(horizontal) < 1e-6);
      assert(previous.angleTo(pose) < 0.065);
      previous = pose;
    }
    assert.equal(ship.landedBody, "moon");
    assert(ship.bodyRadialM.distanceTo(site) < 1e-5);
    assert(render(0).equals(ship.orientation));
  }
});

test("a very short descent finishes levelling before touchdown and releases correctly on a second cancellation", () => {
  for (const cancel of [false, true]) {
    const { ship, step, parked, render } = start("miller", tidalLandingPoint("miller"));
    for (let i = 0; i < 6; i++) step();
    ship.cancelLanding();
    for (let i = 0; i < 9; i++) step();
    assert.equal(ship.startLanding(), null);
    let previous = render(0);
    for (let i = 0; i < 24; i++) {
      if (cancel && i === 5) ship.cancelLanding();
      const pose = step(cancel && i >= 5 ? { ...controls, yaw: 0.3 } : controls);
      assert(previous.angleTo(pose) < 0.025);
      previous = pose;
    }
    assert(previous.equals(ship.orientation));
    assert.equal(ship.landingPhase, cancel ? "manual" : "landed");
    assert(cancel ? ship.orientation.angleTo(parked) > 0.04 : ship.orientation.angleTo(parked) < 1e-6);
  }
});
