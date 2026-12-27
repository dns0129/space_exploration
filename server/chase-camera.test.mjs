import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { ShipDynamics, emptyInput } from "../src/ship-dynamics.ts";
import { constrainChaseCamera, frameChaseClimb } from "../src/chase-camera.ts";
import { sampleSurface } from "../shared/spatial-frame.mjs";

test("a ridge between the ship and camera stays below the view on launch and while paused", () => {
  const sites = [
    ["mann", [0.14421594030512502, -0.7006397918525467, -0.6987886981303638]],
    ["edmunds", [-0.35076495550737996, 0.5778594711500725, -0.7369140910513682]],
    ["nereid", [-0.27001196387180915, 0.6490694283514644, -0.7111978743961429]],
    ["naiad", [-0.11676919421588493, -0.1625519965100486, -0.9797661984947073]],
  ];
  for (const [id, normal] of sites) for (const aspect of [1.5, 0.42]) {
    const ship = new ShipDynamics();
    assert.equal(ship.placeOnSurface(id, normal), null);
    const units = ship.scale.metresPerUnit;
    const heading = new THREE.Vector3(15, 26, 85).multiplyScalar(Math.max(1, 0.78 / aspect) / units);
    const camera = new THREE.Vector3();
    for (const dt of [0, 0.16, 0.5, 0.25, 1.25, 1 / 120]) {
      if (dt && ship.landingPhase === "landed") assert.equal(ship.takeOff(), null);
      ship.stepPilotFrame(dt, emptyInput());
      const env = ship.environment;
      const goal = heading.clone().applyQuaternion(ship.orientation);
      frameChaseClimb(goal, ship.orientation, env);
      camera.lerp(goal, dt ? 1 - Math.exp(-9 * Math.min(dt, 0.25)) : 1);
      const length = camera.length();
      constrainChaseCamera(camera, ship.orientation, ship, env);
      assert(Math.abs(camera.length() - length) * units < 0.01, "keep the camera at its intended distance");
      const radial = ship.bodyRadialM;
      for (let i = 1; i <= 32; i++) {
        const point = radial.clone().addScaledVector(camera, i * units / 32);
        const { clearanceM } = sampleSurface(ship.config, env.body, point.toArray());
        assert(clearanceM > 0, `${id} at aspect ${aspect}, dt ${dt}, sample ${i} crossed the ridge by ${-clearanceM} m`);
      }
      const paused = camera.clone();
      for (let i = 0; i < 16; i++) constrainChaseCamera(paused, ship.orientation, ship, env);
      assert(paused.distanceTo(camera) * units < 0.001, `${id} camera drifted at rest`);
    }
  }
});

test("vertical takeoff keeps the camera above its own footprint on rocky and atmospheric worlds", () => {
  for (const id of ["moon", "nereid", "earth", "miller", "mann", "edmunds"]) {
    const ship = new ShipDynamics();
    assert.equal(ship.placeOnSurface(id, [0, 0, -1]), null);
    const camera = new THREE.Vector3();
    const units = ship.scale.metresPerUnit;
    const heading = new THREE.Vector3(13, 22, 74).divideScalar(units);
    for (let frame = 0; frame < 360; frame++) {
      if (frame === 1) assert.equal(ship.takeOff(), null);
      if (frame) ship.step(1 / 60, emptyInput());
      const env = ship.environment;
      const goal = heading.clone().applyQuaternion(ship.orientation);
      frameChaseClimb(goal, ship.orientation, env);
      assert(Math.abs(goal.length() - heading.length()) < 1e-13, "framing changed the camera distance");
      camera.lerp(goal, frame ? 1 - Math.exp(-9 / 60) : 1);
      constrainChaseCamera(camera, ship.orientation, ship, env);
      const climb = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.orientation).dot(env.outward);
      if (climb >= 0.999 && frame > 90 && env.groundAltitudeKm < 10) {
        assert(camera.length() > heading.length() * 0.95, "damping collapsed the boom");
        assert(camera.dot(env.outward) >= -camera.length() * 0.11,
          `${id} chase view points too far above the horizon at frame ${frame}`);
      }
      const radial = ship.bodyRadialM.addScaledVector(camera, units);
      const { clearanceM } = sampleSurface(ship.config, env.body, radial.toArray());
      assert(clearanceM > 1.999, `${id} camera at frame ${frame}: ${clearanceM} m`);
    }
  }
});
