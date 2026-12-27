import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createShip } from "../src/ship-model.ts";
import { createPilotedHull, createStarshipHull } from "../src/starship-hull.ts";
import { ExplorerView } from "../src/explorer-view.ts";
import { LANDING_CLEARANCE_KM } from "../shared/surface.mjs";

function meshes(group, visibleOnly = false) {
  const result = [];
  const collect = object => { if (object.isMesh) result.push(object); };
  if (visibleOnly) group.traverseVisible(collect);
  else group.traverse(collect);
  return result;
}

test("the survey craft batches its physical finishes and twin exhaust within the geometry budget", () => {
  const ship = createShip();
  const flying = meshes(ship.group, true);
  assert(flying.length <= 5, "four hull finishes plus the twin jet pass");
  assert.equal(meshes(ship.exhaust).length, 1);
  assert.equal(ship.gear.visible, false);
  const nozzle = meshes(ship.exhaust)[0].material;
  ship.exhaust.scale.z = 2.4;
  ship.updateEngines(7.25);
  assert.equal(nozzle.uniforms.power.value, 2.4);
  assert.equal(nozzle.uniforms.time.value, 7.25);
  assert.equal(nozzle.depthWrite, false);
  ship.exhaust.visible = false;
  ship.gear.visible = true;
  assert(meshes(ship.group, true).length <= 6);
  let bytes = 0, triangles = 0;
  for (const { geometry, material } of meshes(ship.group)) {
    assert(!Array.isArray(material));
    const { position, normal, color } = geometry.attributes;
    assert(geometry.index && geometry.index.count % 3 === 0);
    assert(geometry.index.array.every(i => i < position.count));
    assert(position.array.every(Number.isFinite));
    if (normal) assert(normal.array.every(Number.isFinite));
    if (material.vertexColors) assert.equal(color.count, position.count);
    triangles += geometry.index.count / 3;
    bytes += geometry.index.array.byteLength;
    for (const attribute of Object.values(geometry.attributes)) bytes += attribute.array.byteLength;
  }
  assert(triangles < 16_000, "including exhaust and landing gear");
  assert(bytes < 600 * 1024, "indexed geometry and vertex attributes");
});

test("the surface lander shares buffers but keeps independent materials, gear, pose and ground contact", () => {
  const flight = createShip();
  const explorer = new ExplorerView(flight);
  const source = meshes(flight.group);
  const lander = explorer.group.getObjectByName("Voyager surface lander");
  assert(lander && lander !== flight.group);
  const parts = meshes(lander, true);
  assert.equal(parts.length, source.length - meshes(flight.exhaust).length);
  const explorerSuit = explorer.group.getObjectByName("Surface explorer");
  assert.equal(meshes(explorerSuit).length, 0, "the suit is built only for visible third-person exploration");
  for (const mesh of parts) {
    const original = source.find(part => part.geometry === mesh.geometry);
    assert(original, "the same immutable buffer is used in both scenes");
    assert.notEqual(mesh, original);
    assert.notEqual(mesh.material, original.material);
    assert.equal(mesh.material.onBeforeCompile, original.material.onBeforeCompile);
    assert(mesh.material.transparent && !original.material.transparent);
  }
  const up = new THREE.Vector3(0, 1, 0);
  const walker = {
    active: true, outward: up, velocity: new THREE.Vector3(), orientation: new THREE.Quaternion(),
    localPositionM: new THREE.Vector3(0, 0, 20), localShipPositionM: up.clone().multiplyScalar(1000 * LANDING_CLEARANCE_KM),
    pitch: 0, speedMps: 0, grounded: true, groundClearanceM: 0, constrainCamera: (_, camera) => camera,
  };
  const ship = { orientation: new THREE.Quaternion(), environment: { outward: up }, localPositionM: walker.localShipPositionM };
  explorer.updateParked(ship, up);
  explorer.setPhotoMode(true);
  explorer.setPhotoMode(false);
  assert.deepEqual(explorer.group.children.filter(object => object.visible), [lander], "no pedestrian or boarding marker while aboard");
  const parked = lander.position.clone();
  const camera = new THREE.PerspectiveCamera();
  explorer.update(walker, ship, camera, "third", 0, true, true);
  assert(lander.position.equals(parked), "no jump when leaving the ship");
  assert(explorer.group.children.every(object => object.visible), "the pedestrian, shadow and beacon reappear on exit");
  const bounds = new THREE.Box3().setFromObject(lander, true);
  assert(Math.abs(bounds.min.y) < 1e-6, "the feet touch ground at the reference plane");
  assert(Math.abs(bounds.max.z - bounds.min.z - 24) < 1e-5, "24 m surface airlock");
  assert(flight.group.position.equals(new THREE.Vector3()));
  assert(flight.group.scale.equals(new THREE.Vector3(1, 1, 1)));
  assert.equal(flight.gear.visible, false);
  assert.equal(flight.exhaust.visible, true);
  assert(meshes(explorerSuit).length <= 11);
  walker.speedMps = 6.3;
  walker.gravity = 9.81;
  for (let i = 0; i < 32; i++) {
    explorer.update(walker, ship, camera, "third", 2 * Math.PI / (32 * 2.3 * walker.speedMps), false);
    const sole = new THREE.Box3().setFromObject(explorerSuit, true).min.y;
    assert(Math.abs(sole) < 1e-6, `support sole at height ${sole} during stride phase ${i}`);
  }
  explorer.update(walker, ship, camera, "first", 0, true);
  assert.equal(explorerSuit.visible, false, "hide the helmet in first person");
});

test("the local craft clears the landing plane through steep banks without moving the simulation", () => {
  const flight = createShip();
  const explorer = new ExplorerView(flight);
  const lander = explorer.group.getObjectByName("Voyager surface lander");
  const scale = 24 / flight.hullLength;
  const ship = { localPositionM: new THREE.Vector3(24, 31, -43), orientation: new THREE.Quaternion() };
  const centre = ship.localPositionM.clone();
  const up = new THREE.Vector3(.54, -.45, .31).normalize();
  const box = new THREE.Box3().setFromObject(lander);
  const vertex = new THREE.Vector3();
  for (const h of [0, .002, .012, .25]) {
    for (let i = 0; i < 40; ++i) {
      flight.group.quaternion.setFromEuler(new THREE.Euler(i*.35, i*.63, i*.76));
      flight.group.position.set(0, flight.landingFootOffset - 6 / scale, 0).applyQuaternion(flight.group.quaternion);
      const before = flight.group.position.clone();
      explorer.clearFlightHull(flight.group, up, h);
      if (h >= .25) assert(before.equals(flight.group.position));
      explorer.updateApproach(ship, flight);
      assert(centre.equals(ship.localPositionM));
      assert(lander.quaternion.equals(flight.group.quaternion));
      assert(lander.getObjectByName("Twin ion exhaust").children[0].material === flight.exhaust.children[0].material);
      for (const x of [box.min.x,box.max.x]) for (const y of [box.min.y,box.max.y]) for (const z of [box.min.z,box.max.z]) {
        vertex.set(x,y,z).applyQuaternion(lander.quaternion).add(lander.position).sub(centre);
        assert(vertex.dot(up) + (h + LANDING_CLEARANCE_KM) * 1000 >= -1e-6);
      }
    }
  }
  explorer.updateParked(ship, up);
  assert.equal(lander.getObjectByName("Twin ion exhaust"), undefined);
  assert.equal(flight.exhaust.parent, flight.group);
});

test("the piloted ring ship reuses station vertices without inheriting its orbital frame", () => {
  const { group: station } = createStarshipHull();
  station.position.set(1234, -51, 72);
  station.rotation.set(0.3, 1.2, -0.7);
  station.scale.setScalar(0.04);
  station.userData.celestialRank = 6;
  station.visible = false;
  const piloted = createPilotedHull(station);
  piloted.updateMatrixWorld();
  assert(piloted.visible && piloted.matrixWorld.equals(new THREE.Matrix4()));
  assert.equal(piloted.userData.celestialRank, undefined);
  assert.equal(piloted.children.length, station.children.length);
  let triangles = 0, bytes = 0;
  for (const [i, mesh] of piloted.children.entries()) {
    const original = station.children[i];
    assert.equal(mesh.geometry, original.geometry);
    assert.notEqual(mesh.material, original.material);
    assert.equal(mesh.material.onBeforeCompile, original.material.onBeforeCompile);
    assert.equal(mesh.material.customProgramCacheKey(), original.material.customProgramCacheKey());
    assert(!mesh.material.map);
    assert(mesh.geometry.index);
    triangles += mesh.geometry.index.count / 3;
    bytes += mesh.geometry.index.array.byteLength;
    for (const attribute of Object.values(mesh.geometry.attributes)) bytes += attribute.array.byteLength;
  }
  assert(triangles > 0 && triangles < 220_000, "count the submitted triangles through the index buffers");
  assert(bytes < 4 * 1024 * 1024);
  piloted.rotation.y = Math.PI / 2;
  piloted.scale.setScalar(4);
  assert.equal(station.scale.x, 0.04);
  assert.equal(station.rotation.y, 1.2);
});
