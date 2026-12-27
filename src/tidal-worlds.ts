import * as THREE from "three";
import { world } from "../shared/flight-state.mjs";
import type { BodyId } from "./solar-system";

/** The tidal flats and southern valleys face the disk at low elevation. Keep the local
 * horizon parallel to the accretion plane, including on inclined orbits. */
export function tidalLandingPoint(id: BodyId): [number, number, number] | undefined {
  const body = world.bodies.find(candidate => candidate.id === id);
  if (body?.hostStarId !== "gargantua") return;
  const source = world.bodies.find(candidate => candidate.id === body.hostStarId)!;
  const ray = new THREE.Vector3().fromArray(source.position).sub(new THREE.Vector3().fromArray(body.position));
  const elevation = THREE.MathUtils.degToRad(id === "miller" ? 10.5 : id === "mann" ? 9.25 : 9.785);
  const parallax = Math.asin(body.radius * Math.cos(elevation) / ray.length());
  ray.normalize();
  const north = new THREE.Vector3(0, 1, 0).projectOnPlane(ray).normalize();
  // The southern sites look out between the ice ridges and along the shelf.
  if (id !== "miller") north.applyAxisAngle(ray, THREE.MathUtils.degToRad(id === "mann" ? 180 : 178.7));
  return north.multiplyScalar(Math.cos(elevation + parallax)).addScaledVector(ray, Math.sin(elevation + parallax)).toArray();
}
