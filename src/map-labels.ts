import type { BodyId } from "./solar-system";

export type LabelPoint = {
  label: HTMLButtonElement;
  body: BodyId;
  x: number;
  y: number;
  size: number;
  hit: number;
  width: number;
  slot?: Slot;
};

const slots = ["bottom", "top", "right", "left"] as const;
type Slot = typeof slots[number] | "none";
type Rect = { x: number; y: number; w: number; h: number };
const near = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < a.w + b.w + 3 && Math.abs(a.y - b.y) < a.h + b.h + 2;

/**
 * Captions move with projected planets. Measure no DOM while rendering:
 * approximate glyph bounds from the label once, and clip text before letting
 * it cover a neighbouring body. The circular target remains actionable.
 */
export function placeMapLabels(points: LabelPoint[], width: number, height: number, mobile: boolean) {
  const occupied: Rect[] = [];
  for (const point of points) {
    const radius = point.size + (mobile ? 2 : 4);
    occupied.push({ x: point.x, y: point.y, w: radius, h: radius });
  }
  for (const point of points) {
    const { x, y, size, label } = point;
    let nearest = 46;
    for (const other of points) if (point !== other) {
      nearest = Math.min(nearest, Math.max(Math.abs(x - other.x), Math.abs(y - other.y)));
    }
    const hit = Math.max(18, nearest - 2);
    if (hit !== point.hit) {
      point.hit = hit;
      label.style.setProperty("--hit", hit + "px");
    }
    const w = Math.ceil(point.width * (mobile ? 5.75 : 6.75));
    const h = mobile ? 8 : 9;
    const gap = size + (mobile ? 5 : 9);
    let granted: Slot = "none";
    for (const slot of slots) {
      const rect = {
        x: x + (slot === "left" ? -w - gap : slot === "right" ? w + gap : 0),
        y: y + (slot === "top" ? -h - gap : slot === "bottom" ? h + gap : 0), w, h,
      };
      if (rect.x < w + 3 || rect.x + w > width - 3 || rect.y < h + 5 || rect.y + h > height - 5) continue;
      if (occupied.some(other => near(rect, other))) continue;
      occupied.push(rect);
      granted = slot;
      break;
    }
    if (granted !== point.slot) {
      label.dataset.slot = granted;
      point.slot = granted;
    }
  }
}
