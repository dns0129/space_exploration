import type { RenderQuality } from "./earth-detail";
import type { GraphicsSettings, GraphicsLevel } from "./graphics-settings";

export type EffectSettings = { preset: string } & Partial<Pick<GraphicsSettings,
  "adaptive" | "shadows" | "atmosphere" | "clouds" | "reflections" | "bloom" | "antialias">>;

const rank = (value?: GraphicsLevel) => value === 'high' ? 2 : value === 'medium' ? 1 : value === 'low' ? 0 : -1;

/** Toggling adaptive mode makes a preset custom. It should not also increase
 * bloom and ground detail, or spend a step above the device's effect cap. */
export function maximumEffectLevel(quality: RenderQuality, compact = false, settings?: EffectSettings) {
  let level = quality === "standard" ? 0 : quality === "high" ? 1 : 2;
  if (settings?.preset === "custom") {
    // Keep the original full range for fixed custom settings. With adaptive
    // enabled, honour explicit increases over the preset and enabled filters.
    level = !settings.adaptive ? 2 : Math.max(level, rank(settings.shadows), rank(settings.atmosphere),
      rank(settings.clouds), rank(settings.reflections), settings.bloom || settings.antialias ? 1 : 0);
  }
  return compact ? Math.min(1, level) : level;
}

/** Effect costs are independent of canvas resolution and texture fidelity. */
export function lightingQuality(quality: RenderQuality, compact = false, effectLevel = 2, settings?: GraphicsSettings) {
  const level = Math.min(effectLevel, maximumEffectLevel(quality, compact, settings));
  const shadow = settings ? Math.min(level, rank(settings.shadows)) : level;
  const atmosphere = settings ? Math.min(level, rank(settings.atmosphere)) : level;
  const cloud = settings ? Math.min(level, rank(settings.clouds)) : level;
  const reflection = settings ? Math.min(level, rank(settings.reflections)) : level;
  return {
    level,
    shadowsEnabled: shadow >= 0,
    reflectionLevel: reflection + 1,
    shadowSize: shadow === 2 ? 2048 : shadow === 1 ? 1024 : 512,
    atmosphereSteps: atmosphere === 2 ? 12 : atmosphere === 1 ? 8 : 6,
    cloudSteps: cloud === 2 ? 8 : cloud === 1 ? 6 : 4,
    bloomStrength: settings?.bloom === false ? 0 : level === 2 ? 0.055 : level === 1 ? 0.025 : 0,
    bloomScale: level === 2 ? 0.5 : 0.25,
  };
}
export type LightingQuality = ReturnType<typeof lightingQuality>;
