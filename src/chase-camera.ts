import * as THREE from "three";
import { unitTerrainSampler } from "../shared/surface.mjs";
import type { ShipDynamics } from "./ship-dynamics";

const pitchAxis = new THREE.Vector3(1, 0, 0);
const pitchReleaseSeconds = 0.65;

/** Only retain the visual pitch offset, never the previous orientation.
 * Manual steering then takes effect even while the launch pose eases out. */
export class LaunchPitch {
  private correction = 0;
  private elapsed = 0;

  reset() { this.correction = this.elapsed = 0; }

  update(ship: ShipDynamics, guided: number, dt: number) {
    if (this.correction && ship.landingPhase === "manual" && !ship.warping) {
      this.elapsed += dt;
      if (this.elapsed < pitchReleaseSeconds)
        return this.correction * (1 - THREE.MathUtils.smoothstep(this.elapsed, 0, pitchReleaseSeconds));
    }
    this.elapsed = 0;
    return this.correction = guided;
  }
}

/** Guidance aims vertically as soon as contact ends. The 24 m hull first
 * lifts clear of the ground on its landing axis, then follows that heading.
 * Both cameras use this pose. It never changes the pilot's saved attitude. */
export function flightDisplayOrientation(
  ship: ShipDynamics, heightKm: number, out: THREE.Quaternion, launch?: LaunchPitch, dt = 0,
) {
  const guided = ship.landingPhase === "ascending" && !ship.landedBody
    ? (THREE.MathUtils.smoothstep(heightKm, 0.010, 0.045) - 1) * Math.PI / 2 : 0;
  const pitch = launch?.update(ship, guided, dt) ?? guided;
  return pitch ? out.setFromAxisAngle(pitchAxis, pitch).premultiply(ship.orientation) : out.copy(ship.orientation);
}

function clampVertical(
  offset: THREE.Vector3, attitude: THREE.Quaternion, outward: THREE.Vector3, limit: number,
) {
  const radialOffset = offset.dot(outward);
  if (Math.abs(radialOffset) > limit) {
    const distanceSq = offset.lengthSq();
    offset.addScaledVector(outward, -radialOffset);
    if (offset.lengthSq() < distanceSq * 1e-12) {
      offset.set(1, 0, 0).applyQuaternion(attitude).projectOnPlane(outward);
    }
    const radial = THREE.MathUtils.clamp(radialOffset, -limit, limit);
    offset.setLength(Math.sqrt(Math.max(0, distanceSq - radial * radial))).addScaledVector(outward, radial);
  }
}

/** Frame the horizon during steep climbs. Apply this to the desired offset
 * before damping. Clamping only the interpolated camera would shorten its
 * boom on every frame, bringing it inside the ship at high frame rates. */
export function frameChaseClimb(
  offset: THREE.Vector3, attitude: THREE.Quaternion, env: ShipDynamics["environment"],
  portrait = 0,
) {
  if (!env.profile.solid || env.groundAltitudeKm >= 90 || offset.dot(env.outward) >= 0) return;
  const climb = new THREE.Vector3(0, 0, -1).applyQuaternion(attitude).dot(env.outward);
  const horizon = THREE.MathUtils.smoothstep(climb, 0.24, 0.82)
    * (1 - THREE.MathUtils.smoothstep(env.groundAltitudeKm, 15, 90));
  // A narrow frame has less room to put the sky beside the hull.
  // Keep the horizon higher in that case while preserving boom length.
  if (horizon > 0) clampVertical(offset, attitude, env.outward, offset.length() * (1 - (0.9 + 0.1 * portrait) * horizon));
}

// An unobstructed camera footprint can still leave a ridge between the
// camera and the ship. Sample at fixed distances along the boom's azimuth.
// They depend on its length, never its pitch, so a second pass at rest gives
// the same angle. Keep the length when rotating above the steepest sightline.
function clearRidges(
  offset: THREE.Vector3, up: THREE.Vector3, shipM: THREE.Vector3, units: number, radiusM: number,
  terrain: ReturnType<typeof unitTerrainSampler>,
) {
  const lengthM = offset.length() * units;
  const verticalM = offset.dot(up) * units;
  const horizontalM = Math.sqrt(Math.max(0, lengthM * lengthM - verticalM * verticalM));
  // Long-range orbital cameras do not follow the 24 m lander.
  if (horizontalM < 0.01 || lengthM > 350) return false;
  const dx = (offset.x * units - up.x * verticalM) / horizontalM;
  const dy = (offset.y * units - up.y * verticalM) / horizontalM;
  const dz = (offset.z * units - up.z * verticalM) / horizontalM;
  // The same angular relief is much more tightly spaced on small moons.
  const steps = radiusM < 100_000 ? 12 : 6;
  const marginM = radiusM < 50_000 ? 12 : 3;
  let slope = -Infinity;
  const shipRadius = shipM.length();
  for (let i = 1; i <= steps; i++) {
    const run = lengthM * i / steps;
    const x = shipM.x + dx * run, y = shipM.y + dy * run, z = shipM.z + dz * run;
    const distance = Math.sqrt(x * x + y * y + z * z);
    const surface = radiusM + terrain(x / distance, y / distance, z / distance) * 1000 + marginM;
    // Project this radial terrain point into the ship's tangent plane.
    slope = Math.max(slope, (surface - distance) * shipRadius / (surface * run));
  }
  const run = lengthM / Math.sqrt(1 + slope * slope);
  const heightM = run * slope;
  if (heightM <= verticalM) return false;
  offset.set(dx * run, dy * run, dz * run).addScaledVector(up, heightM).multiplyScalar(1 / units);
  return true;
}

/**
 * Keep the chase camera inside the local sky and above the relief at its
 * own footprint. Offsets are ship-relative in universe units, heights in m.
 * The return value controls horizon stabilization during vertical flight.
 */
export function constrainChaseCamera(
  offset: THREE.Vector3, attitude: THREE.Quaternion, ship: ShipDynamics, env: ShipDynamics["environment"],
): number {
  const { body, outward, altitudeKm } = env;
  const band = body.atmosphereKm || (env.profile.solid ? 10 : 0);
  if (!band || altitudeKm >= band * 4) return 0;
  const near = 1 - THREE.MathUtils.smoothstep(altitudeKm, band, band * 4);
  const maxOffsetKm = THREE.MathUtils.lerp(1200, Math.max(0.02, altitudeKm * 0.15), near);
  clampVertical(offset, attitude, outward, maxOffsetKm / ship.config.unitsKm);
  const units = ship.scale.metresPerUnit;
  const relative = env.profile.solid && ship.localFrame.bodyId === body.id
    ? ship.bodyRadialM
    : ship.position.clone().sub(new THREE.Vector3().fromArray(body.position)).multiplyScalar(units);
  const radius = body.radius * units;
  const terrain = env.profile.solid && env.groundAltitudeKm < 10 ? unitTerrainSampler(body.id) : undefined;
  const raised = terrain && env.groundAltitudeKm < 0.12 && clearRidges(offset, outward, relative, units, radius, terrain);
  // Reuse the output vector for the camera radial in metres.
  offset.multiplyScalar(units).add(relative);
  const distance = offset.length() || 1;
  const floor = radius + 1000 * (terrain
    ? terrain(offset.x / distance, offset.y / distance, offset.z / distance)
    : env.groundHeightKm);
  const min = Math.max(floor + 2, radius + (altitudeKm - maxOffsetKm) * 1000);
  const max = raised ? distance : radius + (altitudeKm + maxOffsetKm) * 1000;
  offset.clampLength(min, Math.max(min, max)).sub(relative).multiplyScalar(1 / units);
  return near;
}
