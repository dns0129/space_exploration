import assert from "node:assert/strict";
import { test } from "node:test";
import { graphicsPreset } from "../src/graphics-settings.ts";
import { lightingQuality } from "../src/lighting-quality.ts";
import { RenderBudget } from "../src/render-budget.ts";

const adaptive = { ...graphicsPreset("high"), preset: "custom", adaptive: true };

function configure(settings = adaptive, compact = false, minimum = 0.125) {
  const budget = new RenderBudget();
  const viewport = compact ? [2.625, 412, 915] : [1, 1440, 960];
  budget.configure(settings.baseQuality, ...viewport, minimum, settings, compact);
  return budget;
}

test("a pair of multi-second software frames lowers pixel work immediately on desktop and phone", () => {
  for (const compact of [false, true]) {
    const budget = configure(adaptive, compact);
    const selected = budget.ratio;
    assert.equal(budget.effectLevel, 1);
    assert.equal(budget.sample(2.8), false);
    assert.equal(budget.sample(1), true); // the scene caps long RAF gaps at 1 s
    assert.equal(budget.effectLevel, 0);
    assert(budget.ratio >= 0.125 && budget.ratio <= selected * 0.25);
    budget.sample(1);
    budget.sample(1);
    assert.equal(budget.ratio, 0.125);
    assert(budget.rest());
    assert.equal(budget.ratio, selected);
    assert.equal(budget.effectLevel, 1);
  }
});

test("resume the running resolution after repeated stills, but discard it on a settings change", () => {
  for (const minimum of [0.5, 0.125]) {
    const budget = configure(adaptive, false, minimum);
    for (let i = 0; i < 6; ++i) budget.sample(0.18);
    const live = budget.ratio;
    assert(live < 1);
    assert(budget.rest());
    assert.equal(budget.rest(), false);
    assert.equal(budget.ratio, 1);
    assert.equal(budget.effectLevel, 1);
    assert(budget.sample(1));
    assert.equal(budget.ratio, live);
    assert.equal(budget.effectLevel, 0);
    assert.equal(budget.sample(0.8), false); // no stall from the photograph
    assert(budget.rest());
    budget.configure("high", 1, 1280, 720, minimum, { ...adaptive, renderScale: 0.9 });
    assert.equal(budget.sample(0.017), false);
    assert.equal(budget.ratio, 0.9);
    assert.equal(budget.effectLevel, 1);
  }
});

test("an isolated stall, a pause or a texture upload cannot complete a previous slow streak", () => {
  const budget = configure();
  for (let i = 0; i < 240; ++i) assert.equal(budget.sample(1 / 60), false);
  assert.equal(budget.sample(1), false);
  for (let i = 0; i < 120; ++i) assert.equal(budget.sample(1 / 60), false);
  assert.equal(budget.sample(0.8), false);
  assert.equal(budget.rest(), false); // already at full resolution when paused
  assert.equal(budget.sample(0.8), false);
  budget.hold(1.5);
  for (const seconds of [1, 0.5, 1]) assert.equal(budget.sample(seconds), false);
  assert.equal(budget.effectLevel, 1);
  assert.equal(budget.ratio, 1);
  assert.equal(budget.sample(0.8), true);
  assert(budget.ratio < 1);
});

test("photo framing, resizing and a zero-time first frame preserve a reduced live budget", () => {
  const budget = configure();
  budget.sample(1);
  budget.sample(1);
  const live = budget.ratio;
  assert(live < 1);
  budget.resize(1, 1440, 1050);
  assert.equal(budget.ratio, live);
  assert.equal(budget.effectLevel, 0);
  assert(budget.rest());
  budget.resize(2, 1200, 900);
  assert.equal(budget.ratio, Math.sqrt(2_100_000 / (1200 * 900)));
  assert.equal(budget.effectLevel, 1);
  assert(budget.sample(0));
  assert.equal(budget.ratio, live);
  assert.equal(budget.effectLevel, 0);
  assert.equal(budget.sample(0), false);
  const fixed = configure(graphicsPreset("high"));
  fixed.resize(2, 1200, 900);
  assert.equal(fixed.ratio, Math.sqrt(2_100_000 / (1200 * 900)));
  fixed.resize(1, 1440, 960);
  assert.equal(fixed.ratio, 1);
});

test("an already full-resolution still never counts as a live software stall", () => {
  const budget = configure();
  assert.equal(budget.rest(), false);
  assert.equal(budget.rest(), false);
  assert.equal(budget.sample(1), false);
  assert.equal(budget.sample(1 / 60), false);
  assert.equal(budget.sample(0.6), false);
  assert.equal(budget.effectLevel, 1);
  assert.equal(budget.ratio, 1);
  assert.equal(budget.sample(0.6), true);
  assert(budget.ratio < 1);
});

test("a quick browser callback between expensive frames cannot hide sustained stalls", () => {
  const software = configure();
  assert.equal(software.sample(1), false);
  assert.equal(software.sample(1 / 60), false);
  assert(software.sample(1));
  assert(software.ratio < 0.25);
  const separated = configure();
  for (const frame of [1, 1 / 60, 1 / 60, 1]) assert.equal(separated.sample(frame), false);
  const uneven = configure();
  for (let i = 0; i < 18; ++i) {
    uneven.sample(0.3);
    uneven.sample(1 / 60);
  }
  assert(uneven.ratio < 1);
});

test("the custom preset respects effect overrides, compact limits and unchanged fixed settings", () => {
  const lighting = (settings, compact = false) => {
    const budget = configure(settings, compact);
    const actual = lightingQuality(settings.baseQuality, compact, budget.effectLevel, settings);
    assert.equal(actual.level, budget.effectLevel);
    return actual;
  };
  for (const base of ["standard", "high", "ultra"]) {
    const preset = graphicsPreset(base);
    for (const compact of [false, true]) {
      assert.deepEqual(lighting({ ...preset, preset: "custom", adaptive: true }, compact), lighting(preset, compact));
    }
  }
  const custom = { ...adaptive, clouds: "high", reflections: "off", bloom: false };
  assert.equal(lighting(custom).cloudSteps, 8);
  assert.equal(lighting(custom).reflectionLevel, 0);
  assert.equal(lighting(custom).bloomStrength, 0);
  assert.equal(lighting(custom, true).cloudSteps, 6);
  const fixed = { ...adaptive, adaptive: false, renderScale: 0.85 };
  assert.equal(lighting(fixed).bloomStrength, 0.055);
  assert.equal(lighting(fixed).reflectionLevel, 2);
  const budget = configure(fixed);
  for (let i = 0; i < 20; ++i) assert.equal(budget.sample(2.8), false);
  assert.equal(budget.ratio, 0.85);
  assert.equal(budget.effectLevel, 2);
});

test("the software floor follows explicit increases to render scale, never decreases", () => {
  for (const scale of [0.5, 0.95, 1, 1.25, 1.5]) {
    for (const minimum of [0.125, 0.5]) {
      const budget = configure({ ...adaptive, renderScale: scale }, true, minimum);
      const selected = budget.ratio;
      for (let i = 0; i < 45; ++i) budget.sample(0.9);
      const floor = minimum === 0.125 ? minimum * Math.max(1, scale) : minimum;
      assert.equal(budget.ratio, floor);
      assert(budget.rest());
      assert.equal(budget.ratio, selected);
      assert(budget.sample(0.02));
      assert.equal(budget.ratio, floor);
    }
  }
});

test("hardware keeps its effect-first order and a capped 30 Hz stream remains sharp", () => {
  const budget = configure({ ...graphicsPreset("ultra"), adaptive: true }, false, 0.5);
  for (let i = 0; i < 3; ++i) budget.sample(0.9);
  assert.equal(budget.effectLevel, 1);
  assert.equal(budget.ratio, 1);
  const capped = configure({ ...adaptive, maxFps: 30 });
  for (let i = 0; i < 300; ++i) assert.equal(capped.sample(1 / 30), false);
  assert.equal(capped.effectLevel, 1);
  assert.equal(capped.ratio, 1);
});
