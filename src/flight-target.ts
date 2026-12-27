import * as THREE from "three";

export interface FlightTargetStats {
  targetX: number;
  targetY: number;
  inView: boolean;
  angle: number;
}

export interface FlightViewBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Keep the diamond on its true projection. Only offscreen arrows and the
 * caption get moved into the part of the view left free by the HUD. */
export function fitFlightTarget(x: number, y: number, inView: boolean, view: FlightViewBounds) {
  const { left, right, top, bottom } = view;
  const halfWidth = Math.min(60, Math.max(0, (right - left) / 2));
  const halfHeight = Math.max(0, (bottom - top) / 2);
  const edge = Math.min(16, halfHeight);
  const captionX = THREE.MathUtils.clamp(x, left + halfWidth, right - halfWidth);
  const markerX = inView ? x : captionX;
  const markerY = inView ? y : THREE.MathUtils.clamp(y, top + edge, bottom - edge);
  // Count the marker radius, gap and half of the caption's line box.
  const spacing = inView ? 22 + 13 + 12 : 9 + 13 + 12;
  const above = markerY > Math.min(top + (bottom - top) * 0.62, bottom - edge - spacing);
  const captionY = THREE.MathUtils.clamp(markerY + (above ? -spacing : spacing), top + edge, bottom - edge);
  return { x: markerX, y: markerY, labelX: captionX - markerX, labelY: captionY - markerY };
}
const local = new THREE.Vector3();

/** Project after the current camera transform; behind-camera targets stay at an edge. */
export function projectFlightTarget(relative: THREE.Vector3, camera: THREE.PerspectiveCamera): FlightTargetStats {
  camera.updateMatrixWorld();
  local.copy(relative).applyMatrix4(camera.matrixWorldInverse);
  const depth = Math.max(Math.abs(local.z), 1e-9);
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let x = local.x / (depth * halfHeight * camera.aspect);
  let y = -local.y / (depth * halfHeight);
  const inView = local.z < 0 && Math.abs(x) <= 0.88 && Math.abs(y) <= 0.72;
  if (!inView) {
    if (Math.abs(x) + Math.abs(y) < 1e-9) y = 1;
    const edge = Math.min(0.88 / Math.max(Math.abs(x), 1e-12), 0.72 / Math.max(Math.abs(y), 1e-12));
    x *= edge;
    y *= edge;
  }
  return { targetX: (x + 1) * 50, targetY: (y + 1) * 50, inView,
    angle: Math.atan2(y, x) * 180 / Math.PI + 90 };
}
