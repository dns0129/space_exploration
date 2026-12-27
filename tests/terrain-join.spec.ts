import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { world } from "../shared/flight-state.mjs";
import { ShipDynamics } from "../src/ship-dynamics";
import { SurfaceScene } from "../src/surface-scene";
import { tidalLandingPoint } from "../src/tidal-worlds";
import type { WalkingDynamics } from "../src/walking-dynamics";
import type { WalkingTerrainPatch } from "../src/walking-physics";
import { buildWalkingTerrain, PATCH_HALF_EXTENT_M, terrainTopology } from "../src/walking-terrain";

function checkJoin(scene: SurfaceScene, patch: WalkingTerrainPatch) {
  const globe = scene.group.getObjectByName("complete-surface-globe") as THREE.Mesh<THREE.SphereGeometry>;
  const ground = scene.group.getObjectByName("rapier-collision-ground") as THREE.Mesh;
  const join = scene.group.getObjectByName("walking-terrain-join") as THREE.Mesh;
  expect(ground.material).toBe(join.material);
  expect(ground.geometry.getAttribute("position").array).toBe(patch.renderPositions);
  expect(ground.geometry.index!.array).toBe(patch.indices);
  const { widthSegments: segments } = globe.geometry.parameters;
  const { start, count } = globe.geometry.drawRange;
  expect(start).toBeGreaterThan(0);
  expect(start + count).toBe(globe.geometry.index!.count);
  const globeIndices = globe.geometry.index!.array;
  const first = Math.min(globeIndices[start], globeIndices[start + 1], globeIndices[start + 2]);
  const size = Math.sqrt(patch.renderPositions.length / 3);
  const pos = join.geometry.getAttribute("position");
  const outer = pos.count - segments;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const up = patch.centerRadialM.clone().normalize();
  // Cancel opposite edges. Any surviving edge must belong to one of the two seams.
  const edges = new Set<number>();
  const edge = (i: number, j: number) => {
    if (!edges.delete(j * pos.count + i)) edges.add(i * pos.count + j);
  };
  const indices = join.geometry.index!.array;
  let minArea = Infinity;
  for (let k = 0; k < indices.length; k += 3) {
    const i = indices[k], j = indices[k + 1], l = indices[k + 2];
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j).sub(a);
    c.fromBufferAttribute(pos, l).sub(a);
    minArea = Math.min(minArea, b.cross(c).dot(up));
    edge(i, j); edge(j, l); edge(l, i);
  }
  expect(minArea).toBeGreaterThan(0);
  const perimeter = (size - 1) * 4;
  expect(edges.size).toBe(perimeter + segments);
  let firstColumn = 0, nearest = Infinity, maxGap = 0, shadeGap = 0;
  a.fromBufferAttribute(pos, outer).add(join.position);
  for (let i = 0; i < segments; i++) {
    const gap = a.distanceTo(b.fromBufferAttribute(globe.geometry.getAttribute("position"), first + i));
    if (gap < nearest) { nearest = gap; firstColumn = i; }
  }
  const compare = (target: number, source: THREE.Mesh, vertex: number) => {
    a.fromBufferAttribute(pos, target).add(join.position);
    b.fromBufferAttribute(source.geometry.getAttribute("position"), vertex).add(source.position);
    maxGap = Math.max(maxGap, a.distanceTo(b));
    for (const attr of ["color", "surfaceRadial", "normal"]) {
      a.fromBufferAttribute(join.geometry.getAttribute(attr), target);
      b.fromBufferAttribute(source.geometry.getAttribute(attr), vertex);
      shadeGap = Math.max(shadeGap, a.distanceTo(b));
    }
  };
  for (let i = 0; i < segments; i++) {
    edges.delete((outer + i) * pos.count + outer + (i + 1) % segments);
    compare(outer + i, globe, first + (firstColumn + i) % segments);
  }
  const corners = [0, size - 1, size * size - 1, size * (size - 1)];
  const step = [1, size, -1, -size];
  for (let i = 0; i < perimeter; i++) {
    edges.delete(((i + 1) % perimeter) * pos.count + i);
    const side = Math.floor(i / (size - 1));
    const vertex = corners[side] + i % (size - 1) * step[side];
    compare(i, ground, vertex);
    a.fromBufferAttribute(pos, i).add(join.position).add(scene.group.position);
    maxGap = Math.max(maxGap, a.distanceTo(b.fromArray(patch.vertices, vertex * 3)));
  }
  expect(edges.size).toBe(0);
  expect(maxGap).toBeLessThan(0.0001);
  expect(shadeGap).toBe(0);
  return join.geometry;
}

test("步行地形在陡坡、小卫星和原点重置时连续接合地平线，登船后恢复整球", () => {
  const scene = new SurfaceScene(), camera = new THREE.PerspectiveCamera();
  const sun = new THREE.PointLight(), ship = new ShipDynamics();
  try {
    for (const id of ["mann", "edmunds", "naiad"] as const) {
      const body = world.bodies.find(b => b.id === id)!;
      const radius = body.radius * ship.scale.metresPerUnit;
      const up = new THREE.Vector3().fromArray(tidalLandingPoint(id) ?? [0, 1, 0]);
      const right = new THREE.Vector3().fromArray(body.position).negate().cross(up).normalize();
      // 900 m across the valley, the old square fragment cutout left ~0.9 m cracks.
      if (id !== "naiad") up.addScaledVector(right, 900 / radius).normalize();
      expect(ship.placeOnSurface(id, up.toArray())).toBeNull();
      const origin = ship.bodyRadialM.clone();
      const makePatch = (center: THREE.Vector3): WalkingTerrainPatch => {
        const result = buildWalkingTerrain(world, id, center.toArray(), origin.toArray());
        const centerRadialM = new THREE.Vector3().fromArray(result.centerRadialM);
        return { ...result, indices: terrainTopology(), centerRadialM, revision: 1,
          centerLocalM: centerRadialM.clone().sub(origin), right: new THREE.Vector3().fromArray(result.right),
          forward: new THREE.Vector3().fromArray(result.forward), halfExtentM: PATCH_HALF_EXTENT_M, radiusM: PATCH_HALF_EXTENT_M };
      };
      const walker = { active: true, bodyId: id, grounded: false, bodyRadialM: origin.clone(),
        outward: up.clone(), localShipPositionM: new THREE.Vector3(), localPositionM: new THREE.Vector3(),
        terrainPatch: makePatch(origin) };
      const update = () => scene.update(ship, camera, sun, walker as unknown as WalkingDynamics);
      sun.position.copy(ship.position).negate();
      update();
      const first = checkJoin(scene, walker.terrainPatch);
      // A worker replacement can lead the player before the globe recenters.
      walker.terrainPatch = makePatch(origin.clone().addScaledVector(right, 24));
      update();
      const second = checkJoin(scene, walker.terrainPatch);
      expect(second).not.toBe(first);
      walker.outward.addScaledVector(right, 38 / radius).normalize();
      update();
      const third = checkJoin(scene, walker.terrainPatch);
      expect(third).not.toBe(second);
      expect(scene.group.getObjectByName("rapier-collision-ground")!.position.length()).toBeGreaterThan(0);
      // A floating-origin change moves the local collider, never its render vertices.
      const shift = new THREE.Vector3(-256, 12, 100);
      walker.terrainPatch.revision++;
      walker.terrainPatch.centerLocalM.add(shift);
      walker.localShipPositionM.add(shift);
      walker.localPositionM.add(shift);
      const vertices = walker.terrainPatch.vertices;
      for (let i = 0; i < vertices.length; i += 3) {
        vertices[i] += shift.x; vertices[i + 1] += shift.y; vertices[i + 2] += shift.z;
      }
      update();
      expect(checkJoin(scene, walker.terrainPatch)).toBe(third);
      scene.update(ship, camera, sun);
      expect(scene.group.getObjectByName("walking-terrain-join")).toBeUndefined();
      expect(scene.group.getObjectByName("rapier-collision-ground")).toBeUndefined();
      const globe = scene.group.getObjectByName("complete-surface-globe") as THREE.Mesh;
      expect(globe.geometry.drawRange).toEqual({ start: 0, count: Infinity });
    }
  } finally {
    scene.dispose();
  }
});
