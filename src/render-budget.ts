import { maximumEffectLevel } from "./lighting-quality.ts";
import type { EffectSettings } from "./lighting-quality.ts";

// Keep a full high-quality frame eligible for exact sky reuse at 100% scale.
export const HIGH_FRAME_PIXELS = 2_100_000;

/** Adaptive resolution with a sharpness floor and steady recovery, targeting a 60 Hz frame budget. */
export class RenderBudget {
  ratio = 1;
  effectLevel = 2;
  private maximumEffectLevel = 2;
  private ceiling = 1;
  private deviceLimit = 1;
  private pixelLimit = 1_200_000;
  private renderScale = 1;
  private averageMs = 16.7;
  private windowSeconds = 0;
  private healthySeconds = 0;
  private slowFrames = 0;
  private severeFrames = 0;
  private recentStall = 0;
  private sampledFrames = 0;
  private minimumRatio = 0.5;
  private moving?: { ratio: number; effectLevel: number };
  private holdSeconds = 0;
  private targetMs = 16.7;
  private adaptive = false;
  configure(quality: boolean | "standard" | "high" | "ultra", deviceRatio: number, width: number, height: number, minimumRatio = 0.5,
    options?: EffectSettings & { renderScale: number; maxFps: number; adaptive: boolean }, compact = false) {
    const base = typeof quality === "boolean" ? quality ? "high" : "standard" : quality;
    this.maximumEffectLevel = maximumEffectLevel(base, compact, options);
    this.effectLevel = this.maximumEffectLevel;
    this.adaptive = options?.adaptive ?? false;
    this.targetMs = 1000 / Math.min(options?.maxFps || 60, 60);
    this.renderScale = options?.renderScale ?? 1;
    // When a software renderer saturates, let the slider trade some speed
    // for detail. Never lower either device's original sharpness floor.
    this.minimumRatio = minimumRatio < 0.5 ? minimumRatio * Math.max(1, this.renderScale) : minimumRatio;
    const ultra = quality === "ultra", high = quality === true || quality === "high" || ultra;
    this.deviceLimit = ultra ? 2 : high ? 1.5 : 1;
    this.pixelLimit = ultra ? 8_300_000 : high ? HIGH_FRAME_PIXELS : 1_200_000;
    this.ratio = this.ceiling = this.selectedRatio(deviceRatio, width, height);
    this.moving = undefined;
    this.resetSamples();
  }
  private selectedRatio(deviceRatio: number, width: number, height: number) {
    const dpr = this.deviceLimit === 1 ? 1 : Math.min(deviceRatio, this.deviceLimit);
    return Math.min(dpr, Math.sqrt(this.pixelLimit / Math.max(1, width * height))) * this.renderScale;
  }
  /** Reframing a photo can hide the header and footer. Only the pixel cap
   * changes. Keep the active budget and any live settings saved by rest(). */
  resize(deviceRatio: number, width: number, height: number) {
    const next = this.selectedRatio(deviceRatio, width, height);
    const fit = (ratio: number) => ratio >= this.ceiling ? next : Math.min(next, ratio);
    this.ratio = fit(this.ratio);
    if (this.moving) this.moving.ratio = fit(this.moving.ratio);
    this.ceiling = next;
  }
  private resetSamples() {
    this.averageMs = this.targetMs;
    this.windowSeconds = -1.5;
    this.healthySeconds = 0;
    this.holdSeconds = 0;
    this.slowFrames = this.sampledFrames = this.severeFrames = this.recentStall = 0;
  }
  /** A still image needs no frame budget. Never join stalls across a pause or photograph. */
  rest() {
    this.resetSamples();
    if (this.adaptive) this.moving ??= { ratio: this.ratio, effectLevel: this.effectLevel };
    if (this.ratio >= this.ceiling && this.effectLevel === this.maximumEffectLevel) return false;
    this.ratio = this.ceiling;
    this.effectLevel = this.maximumEffectLevel;
    return true;
  }
  /** Ignore frames briefly, e.g. while a large texture uploads, so one stall doesn't blur the view. */
  hold(seconds: number) {
    this.holdSeconds = Math.max(this.holdSeconds, seconds);
    this.severeFrames = this.recentStall = 0;
  }
  sample(seconds: number) {
    if (!this.adaptive || !Number.isFinite(seconds) || seconds < 0) return false;
    // The elapsed interval belonged to the high-resolution still image.
    // Resume the live scene immediately, without counting it as a stall.
    if (this.moving) {
      const changed = this.moving.ratio !== this.ratio || this.moving.effectLevel !== this.effectLevel;
      this.ratio = this.moving.ratio;
      this.effectLevel = this.moving.effectLevel;
      this.moving = undefined;
      return changed;
    }
    if (seconds === 0) return false;
    if (this.holdSeconds > 0) {
      this.holdSeconds -= seconds;
      return false;
    }
    seconds = Math.min(seconds, 1);
    const ms = seconds * 1000;
    this.sampledFrames++;
    if (ms > this.targetMs * 1.44) this.slowFrames++;
    this.severeFrames = ms >= Math.max(80, this.targetMs * 4) ? this.severeFrames + 1 : 0;
    // Software rendering uses a sub-0.5 floor. Two half-second stalls in
    // three frames are enough, even if the browser delivered a quick RAF
    // between them while previously submitted GPU work was still pending.
    const stalled = this.minimumRatio < 0.5 && ms >= 500 && this.recentStall > 0;
    this.recentStall = ms >= 500 ? 2 : Math.max(0, this.recentStall - 1);
    const severe = this.severeFrames >= 3;
    // Count isolated spikes as misses, but don't let one long frame consume
    // the entire window, poison the moving average or reset the severe streak.
    this.windowSeconds += Math.min(seconds, 0.25);
    if (this.severeFrames && !severe && !stalled) return false;
    this.averageMs += (ms - this.averageMs) * (1 - Math.exp(-seconds * 2));
    if (this.windowSeconds < 1 && !severe && !stalled) return false;
    this.windowSeconds = 0;
    const missedFraction = this.slowFrames / this.sampledFrames;
    this.slowFrames = this.sampledFrames = 0;
    const previous = this.ratio;
    const previousEffect = this.effectLevel;
    if (stalled || severe || this.averageMs > this.targetMs * 1.14 || missedFraction > 0.045) {
      if (this.effectLevel > 0 && !stalled) this.effectLevel--;
      else {
        this.effectLevel = 0;
        // Pixel work scales with the square of the drawing-buffer ratio.
        const scale = stalled ? Math.sqrt(this.targetMs / ms) * 1.3
          : severe ? Math.max(0.52, Math.min(0.82, Math.sqrt(this.targetMs / this.averageMs) * 1.2)) : 0.82;
        this.ratio = Math.max(Math.min(this.minimumRatio, this.ceiling), this.ratio * scale);
      }
      if (severe || stalled) this.averageMs = this.targetMs;
      this.severeFrames = this.recentStall = 0;
      this.healthySeconds = 0;
    } else if (this.averageMs < this.targetMs * 1.032 && missedFraction <= 0.02) {
      // Recover sharpness steadily once frames are healthy again.
      if (++this.healthySeconds >= 3) {
        this.ratio = Math.min(this.ceiling, this.ratio * 1.08);
        if (previous >= this.ceiling) this.effectLevel = Math.min(this.maximumEffectLevel, this.effectLevel + 1);
        this.healthySeconds = 0;
      }
    } else this.healthySeconds = 0;
    return previousEffect !== this.effectLevel || Math.abs(previous - this.ratio) > 0.001;
  }
}
