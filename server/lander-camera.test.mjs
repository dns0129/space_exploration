import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { LANDING_CLEARANCE_KM } from "../shared/surface.mjs";
import { ExplorerView } from "../src/explorer-view.ts";
import { emptyInput, ShipDynamics } from "../src/ship-dynamics.ts";
import { createShip } from "../src/ship-model.ts";
import { initializeWalkingPhysics, WalkingDynamics } from "../src/walking-dynamics.ts";

await initializeWalkingPhysics();

test("looking down during a lunar jump keeps the chase camera and near plane below the keel", () => {
  // Flat terrain, with the ship rotated away from all world axes.
  const ship = new ShipDynamics(), walker = new WalkingDynamics();
  assert.equal(ship.placeOnSurface("moon", [-0.3700871565, 0.2615384615, -0.8914219706]), null);
  const ground = new THREE.Vector3(0, -LANDING_CLEARANCE_KM * 1000, -2.8).applyQuaternion(ship.orientation);
  const up = ship.environment.outward;
  walker.restore({ bodyId: "moon", offsetM: ground.clone().addScaledVector(up, 0.04).toArray(),
    velocityMps: [0, 0, 0], orientation: ship.orientation.toArray(), pitch: -1.35, grounded: false }, ship);
  try {
    walker.step(0.25, emptyInput());
    assert(walker.grounded);
    const view = new ExplorerView(createShip());
    const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.03, 1e6);
    const lander = view.group.getObjectByName("Voyager surface lander");
    const suit = view.group.getObjectByName("Surface explorer");
    const eye = () => walker.localPositionM.clone().addScaledVector(walker.outward, 1.65);
    const height = point => point.clone().sub(ground).dot(up);
    const switchTo = mode => view.update(walker, ship, camera, mode, 0, true, true);
    switchTo("third");
    assert(suit.visible);
    const ceiling = new THREE.Raycaster(ground, up).intersectObject(lander, true)[0].distance;
    assert(ceiling > 4.2 && ceiling < 4.25);
    let switched = false;
    for (let frame = 0; frame < 180; frame++) {
      walker.step(1 / 60, { ...emptyInput(), brake: frame === 0 });
      view.update(walker, ship, camera, "third", 1 / 60, false);
      const boom = camera.position.distanceTo(eye());
      assert(height(eye()) + 0.2 < ceiling);
      assert(height(camera.position) + 0.2 < ceiling);
      camera.updateMatrixWorld(true);
      for (const x of [-1, 1]) for (const y of [-1, 1])
        assert(height(new THREE.Vector3(x, y, -1).unproject(camera)) < ceiling);
      if (boom < 0.6) assert(!suit.visible, "a retracted camera must not show the helmet interior");
      if (boom < 0.04 && !switched) {
        switched = true;
        const before = walker.snapshot();
        switchTo("first");
        assert(!suit.visible && camera.position.distanceTo(eye()) < 1e-6);
        switchTo("third");
        assert(!suit.visible && height(camera.position) + 0.2 < ceiling);
        const paused = camera.position.clone();
        view.update(walker, ship, camera, "third", 0, true);
        assert(paused.distanceTo(camera.position) < 1e-6);
        assert.deepEqual(walker.snapshot(), before);
      }
      if (walker.grounded) break;
    }
    assert(switched && walker.grounded && suit.visible, "landing restores the selected third-person view");
    // Walk past the nose, then check both viewpoints and the ordinary chase offset.
    for (let i = 0; i < 11; i++) walker.step(0.25, { ...emptyInput(), throttle: 1, boost: true });
    walker.pitch = 0;
    switchTo("first");
    assert(!suit.visible && camera.position.distanceTo(eye()) < 1e-6);
    switchTo("third");
    const expected = new THREE.Vector3(0, 0, 5).applyQuaternion(walker.orientation)
      .add(eye()).addScaledVector(walker.outward, 0.7);
    assert(suit.visible && camera.position.distanceTo(expected) < 1e-6);
    assert(suit.getObjectByProperty("castShadow", true));
  } finally { walker.reset(); }
});
