import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createExplorerSuit } from "../src/explorer-suit.ts";
import { createLander, createShip } from "../src/ship-model.ts";

test("the articulated suit keeps the heel strip clear and the original surface budget", () => {
  const suit = new THREE.Group();
  const pose = createExplorerSuit(suit);
  pose(0, 0, true);
  suit.updateMatrixWorld(true);
  let meshes = 0, triangles = 0, bytes = 0, boots = 0;
  suit.traverse(mesh => {
    if (!mesh.isMesh) return;
    const { index, attributes } = mesh.geometry;
    meshes++;
    triangles += index.count / 3;
    bytes += index.array.byteLength;
    for (const attribute of Object.values(attributes)) bytes += attribute.array.byteLength;
    assert.deepEqual(Object.keys(attributes).sort(), ["color", "normal", "position"]);
    assert(attributes.position.array.every(Number.isFinite) && attributes.normal.array.every(Number.isFinite));
    if (mesh.parent.name !== "Boot") return;
    boots++;
    // Cast across the reflective heel strip. A curved upper poking through
    // the centre used to split the strip into two jagged flashes of white.
    const heel = [];
    for (const x of [-0.038, 0, 0.038]) {
      const origin = mesh.localToWorld(new THREE.Vector3(x, -0.049, 0.3));
      const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, 0, -1));
      heel.push(ray.intersectObject(mesh, false)[0].distance);
    }
    assert(Math.max(...heel) - Math.min(...heel) < 1e-6);
  });
  assert.equal(boots, 2);
  assert(meshes <= 11 && triangles <= 4800 && bytes <= 156294);
  const bounds = new THREE.Box3().setFromObject(suit, true);
  assert(Math.abs(bounds.min.y) < 1e-6 && Math.abs(bounds.max.y - 1.876) < 1e-6);
});

test("wing strobes, approach lamps and engine indicators share the simulation clock and one draw", () => {
  const ship = createShip(), lander = createLander(ship);
  function signals(model) {
    const lamps = model.group.children.filter(mesh => mesh.material?.isMeshBasicMaterial);
    assert.equal(lamps.length, 1);
    const shader = { vertexShader: THREE.ShaderLib.basic.vertexShader, uniforms: {} };
    lamps[0].material.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /vColor\.rgb \*= signalLevels/);
    return shader.uniforms.signalLevels.value;
  }
  const levels = signals(ship);
  assert.equal(signals(lander), levels);
  ship.updateEngines(0);
  const steady = levels.clone();
  ship.updateEngines(0.16);
  assert(levels.x > steady.x);
  ship.exhaust.scale.z = 2.4;
  ship.updateEngines(0.16);
  assert(levels.z > steady.z);
  ship.gear.visible = true;
  ship.exhaust.visible = false;
  ship.updateEngines(0.16);
  assert(levels.y > steady.y && levels.z < steady.z);
  const parked = levels.clone();
  ship.updateEngines(4.7);
  assert(levels.equals(parked), "a parked hull keeps steady lights");
});
