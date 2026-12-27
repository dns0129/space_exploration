import assert from "node:assert/strict";
import { test } from "node:test";
import { RenderBudget } from "../src/render-budget.ts";

function budgetFor(adaptive, minimum = 0.5) {
  const budget = new RenderBudget();
  budget.configure("high", 1, 1440, 960, minimum, { preset: "high", renderScale: 1, maxFps: 60, adaptive });
  return budget;
}

test("sustained stalls lower effects before pixels and respect the selected hardware floor", () => {
  for (const floor of [0.125, 0.5]) {
    const budget = budgetFor(true, floor);
    for (let i = 0; i < 3; i++) budget.sample(0.18);
    assert.equal(budget.effectLevel, 0);
    assert.equal(budget.ratio, 1);
    for (let i = 0; i < 3; i++) budget.sample(0.18);
    assert(budget.ratio < 0.75 && budget.ratio >= floor);
    for (let i = 0; i < 48; i++) budget.sample(0.18);
    assert.equal(budget.ratio, floor);
    assert(budget.rest());
    assert.equal(budget.ratio, 1);
    assert.equal(budget.effectLevel, 1);
  }
});

test("fixed resolution, upload holds and isolated stalls do not trigger emergency adaptation", () => {
  const fixed = budgetFor(false);
  for (let i = 0; i < 100; ++i) assert.equal(fixed.sample(0.25), false);
  const budget = budgetFor(true);
  budget.hold(1.25);
  for (let i = 0; i < 5; ++i) assert.equal(budget.sample(0.25), false);
  for (const seconds of [0.14, 0.14, 0.016, 0.14, 0.14]) assert.equal(budget.sample(seconds), false);
  assert.equal(budget.ratio, 1);
  assert.equal(budget.effectLevel, 1);
});
