import * as THREE from "three";
import { METRES_PER_KILOMETRE } from "../shared/spatial-frame.mjs";
import { surfaceProfile, unitTerrainSampler } from "../shared/surface.mjs";
import { groundFallbackShade } from "./ground-material";
import type { BodyId } from "./solar-system";
import type { WalkingTerrainPatch } from "./walking-physics";

/** Counterclockwise around the four edges of the actual Rapier grid. */
function squareVertex(i: number, cells: number) {
  const step = i % cells, stride = cells + 1;
  switch (Math.floor(i / cells)) {
    case 0: return step;
    case 1: return step * stride + cells;
    case 2: return cells * stride + cells - step;
    default: return (cells - step) * stride;
  }
}

/** Replace the polar cap underfoot with a watertight annulus. The globe and
 * physics grid recenter independently. Morph the square to a concentric circle
 * first, then move that circle to the offset globe ring without folding it. */
export function buildTerrainJoin(bodyId: BodyId, patch: WalkingTerrainPatch,
  globe: THREE.SphereGeometry, anchor: THREE.Vector3) {
  const { widthSegments: count, heightSegments } = globe.parameters;
  const points = globe.getAttribute("position"), stride = count + 1;
  const cells = Math.sqrt(patch.renderPositions.length / 3) - 1;
  const perimeter = 4 * cells, half = patch.halfExtentM;
  const center = patch.centerRadialM, offset = center.clone().sub(anchor);
  const axis = anchor.clone().normalize(), up = center.clone().normalize();
  const displacement = offset.clone().projectOnPlane(axis).length();
  const radius = anchor.length(), centerRadius = center.length();
  const circle = half * Math.SQRT2 + 6;
  const target = circle + displacement + 6;
  const point = new THREE.Vector3();
  // Use actual metre distances. A moon can need dozens more rings than Earth.
  let row = 1;
  const ringRadius = () => point.fromBufferAttribute(points, row * stride).projectOnPlane(axis).length();
  while (row < heightSegments - 1 && ringRadius() < target) row++;
  // SphereGeometry's pole is a fan, followed by two triangles per cell.
  const firstIndex = (2 * row - 1) * count * 3;
  const spacing = THREE.MathUtils.clamp(radius / 11000, 4, 10);
  const squareBands = Math.ceil((circle - half) / spacing);
  const bands = squareBands + Math.max(1, Math.ceil((ringRadius() + displacement - circle) / spacing));
  const outer = perimeter + (bands - 1) * count;
  const attribute = () => new THREE.BufferAttribute(new Float32Array((outer + count) * 3), 3);
  const positions = attribute(), directions = attribute(), colors = attribute();

  // Align the outer loop's phase to the first corner, independent of latitude.
  const corner = patch.right.clone().add(patch.forward).negate();
  let start = 0, best = -Infinity;
  for (let i = 0; i < count; i++) {
    const score = point.fromBufferAttribute(points, row * stride + i).projectOnPlane(axis).normalize().dot(corner);
    if (score > best) { start = i; best = score; }
  }
  const globeVertex = (i: number) => row * stride + (start + i) % count;
  const ground = new THREE.Color(surfaceProfile(bodyId).ground);
  const earthTint = new THREE.Color("#70834f"), color = new THREE.Color();
  const sample = unitTerrainSampler(bodyId);
  const normals = attribute();
  for (let i = 0; i < perimeter; i++) {
    const src = squareVertex(i, cells) * 3;
    point.fromArray(patch.renderPositions, src).toArray(positions.array, i * 3);
    point.fromArray(patch.renderRadials, src).toArray(directions.array, i * 3);
    point.fromArray(patch.renderColors, src).toArray(colors.array, i * 3);
  }
  const squareStep = (i: number) => Math.round(i * perimeter / count);
  for (let i = 0; i < count; i++) {
    const source = globeVertex(i);
    point.fromBufferAttribute(points, source).sub(offset);
    positions.setXYZ(outer + i, point.x, point.y, point.z);
    // Undo the spherical projection into the same tangent plane as the grid.
    const projection = centerRadius / (centerRadius + point.dot(up));
    const x1 = point.dot(patch.right) * projection, y1 = point.dot(patch.forward) * projection;
    point.fromBufferAttribute(globe.getAttribute("surfaceRadial"), source).toArray(directions.array, (outer + i) * 3);
    point.fromBufferAttribute(globe.getAttribute("color"), source).toArray(colors.array, (outer + i) * 3);
    const vertex = squareVertex(squareStep(i), cells);
    const x0 = half * (2 * (vertex % (cells + 1)) / cells - 1);
    const y0 = half * (2 * Math.floor(vertex / (cells + 1)) / cells - 1);
    const phase = -3 * Math.PI / 4 + i * 2 * Math.PI / count;
    const cx = circle * Math.cos(phase), cy = circle * Math.sin(phase);
    for (let j = 1; j < bands; j++) {
      const inner = j <= squareBands;
      const t = inner ? j / squareBands : (j - squareBands) / (bands - squareBands);
      const x = inner ? THREE.MathUtils.lerp(x0, cx, t) : THREE.MathUtils.lerp(cx, x1, t);
      const y = inner ? THREE.MathUtils.lerp(y0, cy, t) : THREE.MathUtils.lerp(cy, y1, t);
      const k = perimeter + (j - 1) * count + i;
      point.copy(center).addScaledVector(patch.right, x).addScaledVector(patch.forward, y).normalize();
      directions.setXYZ(k, point.x, point.y, point.z);
      const h = sample(point.x, point.y, point.z);
      point.multiplyScalar(radius + h * METRES_PER_KILOMETRE).sub(center);
      positions.setXYZ(k, point.x, point.y, point.z);
      color.copy(ground).multiplyScalar(groundFallbackShade(h));
      if (bodyId === "earth") color.lerp(earthTint, 0.16);
      colors.setXYZ(k, color.r, color.g, color.b);
    }
  }

  // Split the first strip into short fans so every grid edge is represented.
  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = squareStep(i), end = squareStep(i + 1), middle = Math.floor((a + end) / 2);
    const b = perimeter + i, d = perimeter + (i + 1) % count;
    for (let k = a; k < end; k++) indices.push(k, k < middle ? b : d, (k + 1) % perimeter);
    indices.push(middle, b, d);
    for (let u = b, v = d; u < outer; u += count, v += count)
      indices.push(u, u + count, v, v, u + count, v + count);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("normal", normals);
  geometry.setAttribute("surfaceRadial", directions);
  geometry.setAttribute("color", colors);
  geometry.computeVertexNormals();
  // Both shared edges must also agree in lighting, even before textures load.
  for (let i = 0; i < perimeter; i++)
    point.fromArray(patch.renderNormals, squareVertex(i, cells) * 3).toArray(normals.array, i * 3);
  for (let i = 0; i < count; i++)
    point.fromBufferAttribute(globe.getAttribute("normal"), globeVertex(i)).toArray(normals.array, (outer + i) * 3);
  return { geometry, firstIndex };
}
