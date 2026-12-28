import * as THREE from "three";
import { LANDER_FOOT_DROP_M, LANDER_METRES_PER_UNIT } from "./landing-gear.ts";

// The helmet extends to 1.876 m and the visor projects 0.30 m from the
// centre line. Include a small gap for skin details and the camera near plane.
const headM = 1.91;
const margin = 0.32 / LANDER_METRES_PER_UNIT;
const intakeBottomM = LANDER_FOOT_DROP_M + (0.025 - 0.10) * LANDER_METRES_PER_UNIT;
export const INTAKE_JUMP_CLEARANCE_M = intakeBottomM - headM;

// Lower envelope of the survey hull in ship-model.ts, in model units.
// Each fuselage station gives longitudinal position, half width and depth.
const stations = [
  [-0.77, 0.018, 0.018], [-0.65, 0.082, 0.05], [-0.45, 0.14, 0.092],
  [-0.22, 0.177, 0.13], [0.05, 0.19, 0.145], [0.28, 0.173, 0.135], [0.478, 0.136, 0.108],
];

function underside(x: number, z: number) {
  x = Math.abs(x);
  let ceiling = Infinity;
  // Longitudinal keel, its narrower centre rail and the curved fuselage.
  if (x < 0.193 + margin && z > -0.77 - margin && z < 0.478 + margin) {
    if (x < 0.018 + margin && z > -0.195 - margin && z < 0.285 + margin) return -0.166;
    if (x < 0.0475 + margin && z > -0.285 - margin && z < 0.335 + margin) return -0.1565;
    // Sample the widest station touched by the helmet's footprint.
    const along = z + THREE.MathUtils.clamp(0.05 - z, -margin, margin);
    for (let i = 1; i < stations.length; i++) {
      const [end, width, depth] = stations[i];
      if (along > end) continue;
      const [start, w, d] = stations[i - 1];
      const t = (along - start) / (end - start);
      const across = Math.max(0, x - margin) / (THREE.MathUtils.lerp(w, width, t) + 0.003);
      if (across < 1) ceiling = -(THREE.MathUtils.lerp(d, depth, t) + 0.003) * Math.sqrt(1 - across * across);
      break;
    }
  }
  // Aft hatch and its projecting trim.
  if (z > 0.47 && z < 0.51 + margin && x < 0.125 + margin) ceiling = Math.min(ceiling, -0.047);
  // Mirrored intakes, engine shrouds and swept wing panels.
  if (z > -0.175 - margin && z < 0.578 + margin) {
    const across = Math.max(0, Math.abs(x - 0.49) - margin);
    const radius = 0.104 + 0.02 * THREE.MathUtils.smoothstep(z + margin, -0.11, 0.10);
    if (across < radius) ceiling = Math.min(ceiling, 0.025 - Math.sqrt(radius * radius - across * across));
  }
  if (x > 0.114 - margin && x < 1.01 + margin
    && z > -0.312 + 0.475 * (x - 0.12) - margin * 1.5
    && z < Math.max(0.308, 0.322 + 0.35 * (x - 0.54)) + margin * 1.5
    && x + 0.42 * (z - 0.225) < 1.01 + margin * 1.5) ceiling = Math.min(ceiling, -0.05);
  return ceiling;
}

/** One-way overhead clearance. The hull must never act as an extra terrain
 * floor, or invalidate a saved walk on a slope that overlaps the ship. */
export class LanderClearance {
  private readonly inverse: THREE.Quaternion;
  private readonly origin: THREE.Vector3;
  private readonly head = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();

  constructor(groundOffsetM: THREE.Vector3, radial: THREE.Vector3, orientation: THREE.Quaternion) {
    // Both offsets are relative to the parked ship, independent of rebases.
    this.origin = groundOffsetM.clone().addScaledVector(radial, LANDER_FOOT_DROP_M);
    this.inverse = orientation.clone().invert();
  }

  limitJump(feet: THREE.Vector3, up: THREE.Vector3, movement: THREE.Vector3, velocity: THREE.Vector3) {
    if (feet.distanceToSquared(this.origin) > 24 * 24) return;
    const head = this.head.copy(feet).sub(this.origin).addScaledVector(up, headM).applyQuaternion(this.inverse)
      .multiplyScalar(1 / LANDER_METRES_PER_UNIT);
    // Include a full substep below the keel. A lunar jump from outside the
    // wing can still carry the suit sideways into a nacelle at its apex.
    if (head.y < -0.20 || head.y > 0.17) return;
    const d = this.delta.copy(movement).applyQuaternion(this.inverse).multiplyScalar(1 / LANDER_METRES_PER_UNIT);
    if (head.y + d.y < -0.166 || head.y + d.y < underside(head.x + d.x, head.z + d.z)) return;
    // A legacy save inside the hull must be able to fall or walk out.
    if (head.y >= underside(head.x, head.z)) return;
    // Only on contact, shorten this substep to the last clear point. Include
    // lateral travel so a running jump cannot enter the side of a low wing.
    let lo = 0, hi = 1;
    for (let i = 0; i < 10; i++) {
      const t = (lo + hi) * 0.5;
      if (head.y + d.y * t < underside(head.x + d.x * t, head.z + d.z * t)) lo = t;
      else hi = t;
    }
    const rise = movement.dot(up);
    movement.multiplyScalar(lo);
    if (rise > 0) velocity.projectOnPlane(up);
    else {
      // Continue falling if lateral motion alone would re-enter the hull.
      movement.addScaledVector(up, rise * (1 - lo));
      velocity.projectOnVector(up);
    }
  }
}
