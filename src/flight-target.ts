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
export function fitFlightTarget(x: number, y: number, inView: boolean, view: FlightViewBounds,
  viewport?: { width: number; height: number; chase?: boolean }, lastCaptionX?: number) {
  const { left, right, top, bottom } = view;
  const halfWidth = Math.min(60, Math.max(0, (right - left) / 2));
  const halfHeight = Math.max(0, (bottom - top) / 2);
  const edge = Math.min(16, halfHeight);
  const captionX = THREE.MathUtils.clamp(x, left + halfWidth, right - halfWidth);
  const markerX = inView ? x : captionX;
  const markerY = inView ? y : THREE.MathUtils.clamp(y, top + edge, bottom - edge);
  // The rotated 44 px diamond reaches 31.1 px from centre. The arrow
  // sits on a 28 px disc. Reserve the full 112 × 24 px caption for both.
  const radius = inView ? 32 : 14;
  const clearance = radius + (inView ? 3 : 8);
  const spacing = clearance + 12;
  // The short portrait flight HUD can leave only 95 px between the docks.
  // Reserve the centre for the chase-view hull. Captions fit in 25vw at
  // either edge. Keep a projected diamond on target and move only its text.
  if (viewport?.chase && viewport.height <= 620 && viewport.width <= viewport.height
      && right - left >= Math.max(280, viewport.width - 1) && halfHeight >= 44) {
    const halfCaption = Math.min(56, viewport.width / 8);
    const inset = halfCaption + 4, middle = (left + right) / 2;
    // Tiny direction changes directly aft should not swap sides.
    const wasRight = lastCaptionX !== undefined && lastCaptionX > middle;
    const useLeft = x <= middle + (wasRight ? -12 : 12);
    const lane = useLeft ? left + inset : right - inset;
    // When the diamond forces a caption into the opposite lane, wait for
    // another 8 px of clearance before returning it. Otherwise a 1 px
    // movement around the boundary can flip the caption across the screen.
    const returning = lastCaptionX !== undefined && useLeft === wasRight ? 8 : 0;
    const dy = markerY < (top + bottom) / 2 ? spacing : -spacing;
    const cy = THREE.MathUtils.clamp(markerY + dy, top + edge, bottom - edge);
    const available = dy > 0 ? bottom - edge - y : y - top - edge;
    if (!inView) {
      // Keep the original camera bearing. In a taller opening a vertical
      // arrow and its text can stay together above or below the ship.
      if (Math.max(markerY, cy) + edge >= viewport.height * .38 &&
          Math.min(markerY, cy) - edge <= viewport.height * .72)
        return { x: lane, y: markerY, labelX: 0, labelY: cy - markerY };
    } else if (Math.abs(lane - x) >= halfCaption + clearance + returning) {
      return { x, y, labelX: lane - x, labelY: THREE.MathUtils.clamp(y, top + edge, bottom - edge) - y };
    } else if (available >= radius + 13 + returning) {
      return { x, y, labelX: lane - x, labelY: cy - y };
    } else {
      return { x, y, labelX: left + right - lane - x, labelY: THREE.MathUtils.clamp(y, top + edge, bottom - edge) - y };
    }
  }
  // In a short strip use one stable row for the edge arrows, clear of the
  // central reticle. A projected diamond only needs it if neither side fits.
  if ((!inView && halfHeight < edge + spacing) ||
      (markerY - spacing < top + edge && markerY + spacing > bottom - edge)) {
    const side = markerX - left < right - markerX ? 1 : -1;
    const sideX = THREE.MathUtils.clamp(markerX + side * (clearance + 56), left + halfWidth, right - halfWidth);
    if (Math.abs(sideX - markerX) > radius + 56) {
      // The centre of a short, uneven opening need not be the reticle.
      // Ease the offscreen arrow up as it approaches the centre line.
      let arrowY = markerY;
      if (!inView && viewport) {
        const clearY = Math.max(top + edge, viewport.height / 2 - 24);
        const away = THREE.MathUtils.smoothstep(Math.abs(markerX - viewport.width / 2), 24, 52);
        arrowY = THREE.MathUtils.lerp(Math.min(markerY, clearY), markerY, away);
      }
      return { x: markerX, y: arrowY, labelX: sideX - markerX, labelY: top + edge - arrowY };
    }
  }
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
