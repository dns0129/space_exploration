import { test, expect } from "@playwright/test";
import { fitFlightTarget } from "../src/flight-target";
import { dragEngineSlider, earthPosition, flightFixture, holdFlightInput, hudNumber,
  launchPaused, saveFlight, seedFlight } from "./flight-propulsion-helpers";

test("竖屏与横屏的返舱文字留在操控区之外，锁定框保持真实投影", () => {
  for (const [width, height, view] of [
    [320, 480, { left: 0, right: 320, top: 195, bottom: 252 }],
    [320, 500, { left: 0, right: 320, top: 195, bottom: 268 }],
    [320, 568, { left: 0, right: 320, top: 187, bottom: 340 }],
    [568, 320, { left: 149, right: 419, top: 49, bottom: 187 }],
    [1440, 960, { left: 275, right: 1150, top: 74, bottom: 840 }],
  ] as const) {
    for (const x of [width * 0.08, width / 2, width * 0.92]) {
      for (const y of [height * 0.14, (view.top + view.bottom) / 2, height / 2, height * 0.61, height * 0.86]) {
        for (const inView of [true, false]) {
          const marker = fitFlightTarget(x, y, inView, view, { width, height });
          if (inView) expect([marker.x, marker.y]).toEqual([x, y]);
          const cx = marker.x + marker.labelX, cy = marker.y + marker.labelY;
          // Include the largest 112 × 24 CSS caption and the arrow head.
          expect(cx - 56).toBeGreaterThan(view.left);
          expect(cx + 56).toBeLessThan(view.right);
          expect(cy - 12).toBeGreaterThan(view.top);
          expect(cy + 12).toBeLessThan(view.bottom);
          // Allow for the rotated 44 px diamond or the 28 px arrow backing.
          const gap = Math.max(Math.abs(marker.labelX) - 56, Math.abs(marker.labelY) - 12);
          expect(gap).toBeGreaterThan(inView ? 32 : 14);
          if (!inView && width === 320 && height <= 500) {
            expect(cy + 12).toBeLessThan(height / 2 - 4);
            expect(Math.hypot(marker.x - width / 2, marker.y - height / 2)).toBeGreaterThan(20);
          }
          else if (!inView) expect(Math.abs(marker.labelY)).toBeGreaterThanOrEqual(33);
        }
      }
    }
  }
});

test("短竖屏追尾视角让星名避开机翼，座舱和人物保留原始定位", () => {
  for (const [width, height, top, bottom] of [
    [320, 480, 201, 296], [320, 500, 98, 310], [375, 540, 201, 344], [390, 620, 98, 405],
  ]) {
    const view = { left: 0, right: width, top, bottom };
    const half = Math.min(56, width / 8);
    const failures = [];
    for (let i = 0; i < 360; i += 3) {
      const angle = i * Math.PI / 180;
      const x = width * (.5 + .44 * Math.sin(angle)), y = height * (.5 - .36 * Math.cos(angle));
      for (const inView of [false, true]) {
        const p = fitFlightTarget(x, y, inView, view, { width, height, chase: true });
        const cx = p.x + p.labelX, cy = p.y + p.labelY;
        const gap = Math.max(Math.abs(p.labelX) - half, Math.abs(p.labelY) - 12);
        if (cx - half < 0 || cx + half > width || cy - 12 < top || cy + 12 > bottom ||
            gap <= (inView ? 32 : 14) || (inView && (p.x !== x || p.y !== y)) ||
            (cy + 12 > .4 * height && cy - 12 < .7 * height && Math.abs(cx - width / 2) < half + .22 * width))
          failures.push({ width, height, i, inView, p });
      }
    }
    expect(failures.slice(0, 3)).toEqual([]);
    const at = (dx: number, chase?: boolean) =>
      fitFlightTarget(width / 2 + dx, height * .86, false, view, { width, height, chase });
    expect(at(-1, true)).toEqual(at(1, true));
    expect(at(0, false)).toEqual(at(0));
  }
});

test("追尾视角轻微俯仰或摆动时星名不会在左右两侧反复跳动", () => {
  const view = { left: 0, top: 201, right: 320, bottom: 296 };
  const viewport = { width: 320, height: 480, chase: true };
  for (const x of [64, 256]) {
    const sameSide = x < 160 ? 44 : 276;
    let last = sameSide;
    const lane = (y: number) => {
      const p = fitFlightTarget(x, y, true, view, viewport, last);
      return last = p.x + p.labelX;
    };
    expect(lane(235)).toBe(sameSide);
    for (const y of [236, 235, 237, 234, 233, 236, 231]) expect(lane(y)).toBe(320 - sameSide);
    expect(lane(227)).toBe(sameSide);
  }
  let last = 44;
  for (const x of [173, 172, 171, 169, 160, 152, 156, 161]) {
    const p = fitFlightTarget(x, 400, false, view, viewport, last);
    last = p.x + p.labelX;
    expect(last).toBe(276);
  }
});

async function launch(page: any) {
  await page.goto("/#planet=earth");
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-ready", "true");
  await page.getByRole("button", { name: "自由航行", exact: true }).click();
  await expect(page.locator("#canvas-host")).toHaveAttribute("data-mode", "flight");
  await expect(page.locator("#loading-overlay")).toBeHidden();
  await page.getByRole("combobox", { name: "航行画质" }).selectOption("standard");
}

test("锁定标识居中对齐天体，转向逐帧跟随，鼠标指向转向、触屏持续操纵后释放", async ({ page }, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await launch(page);
  await page.locator("#flight-align").click();
  await expect(page.locator("#flight-marker")).not.toHaveClass(/offscreen/);
  const offset = await page.evaluate(() => {
    const marker = document.querySelector("#flight-marker")!.getBoundingClientRect();
    const canvas = document.querySelector("canvas")!.getBoundingClientRect();
    return [marker.x + marker.width / 2 - canvas.x - canvas.width / 2,
      marker.y + marker.height / 2 - canvas.y - canvas.height / 2];
  });
  expect(Math.abs(offset[0])).toBeLessThan(2);
  expect(Math.abs(offset[1])).toBeLessThan(2);
  await expect(page.locator("#flight-jump")).toBeEnabled();
  await page.keyboard.down("ArrowRight");
  const frames = await page.evaluate(async () => {
    const positions: string[] = [];
    const canvas = document.querySelector("canvas")!;
    let rendered = canvas.dataset.worldRenderCount;
    const deadline = performance.now() + 10000;
    for (let i = 0; i < 12; i++) {
      // A 120/144 Hz display can issue several RAF callbacks per capped
      // 60 FPS render. Inspect the marker once per actual rendered frame.
      do {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (performance.now() > deadline) throw new Error("Flight rendering stopped");
      } while (canvas.dataset.worldRenderCount === rendered);
      rendered = canvas.dataset.worldRenderCount;
      positions.push((document.querySelector("#flight-marker") as HTMLElement).style.transform);
    }
    return new Set(positions).size;
  });
  await page.keyboard.up("ArrowRight");
  expect(frames, "锁定标识应跟随每个渲染帧，而不是慢速仪表刷新").toBeGreaterThanOrEqual(10);
  const box = (await page.locator("canvas").boundingBox())!;
  if (info.project.name === "mobile") {
    const cdp = await page.context().newCDPSession(page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 0 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, x: point.x + 60 }] });
    await expect(page.locator("#flight-aim")).toBeVisible();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  } else {
    await page.locator("#flight-align").click();
    await page.mouse.move(box.x + box.width * 0.65, box.y + box.height / 2);
    await expect(page.locator("#flight-aim")).toBeVisible();
    await expect.poll(async () => {
      const marker = (await page.locator("#flight-marker").boundingBox())!;
      return marker.x + marker.width / 2 - box.x - box.width / 2;
    }).toBeLessThan(-10);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator("#flight-aim")).toBeHidden();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.4);
    await expect(page.locator("#flight-aim")).toBeVisible();
    await page.locator("#flight-align").hover();
  }
  await expect(page.locator("#flight-aim")).toBeHidden();
  await page.locator("#flight-align").click();
  await page.getByRole("button", { name: "切换外部视角" }).click();
  await page.screenshot({ path: info.outputPath("explorer-chase.png") });
  expect(errors).toEqual([]);
});

test("新版引擎：十公里上方大气内使用太空档，目标加减速渐进且刹车可停稳", async ({ page }, info) => {
  test.setTimeout(180000);
  const world = await (await page.request.get("/api/world")).json();
  const mobile = info.project.name === "mobile";
  await seedFlight(page, flightFixture(world, { position: earthPosition(world, 11),
    orientation: [0, 1, 0, 0], velocity: [0, 0, 1000 / world.unitsKm], cruiseSpeedKm: 1000 }));
  await launchPaused(page);
  const panel = page.locator("#flight-propulsion");
  const speed = async () => hudNumber(await page.locator("#flight-speed").innerText());
  const target = async () => hudNumber(await page.locator("#flight-target-speed").innerText());
  await expect(page.locator("#flight-ui")).toHaveAttribute("data-environment", "atmosphere");
  await expect(panel).toHaveAttribute("data-mode", "space");
  await expect(panel).toHaveAttribute("data-band", "transfer");
  await expect(page.locator("#flight-speed-unit")).toHaveText("km/s");
  await expect.poll(speed).toBe(1000);
  await dragEngineSlider(page, 50, mobile);
  await expect(panel).toHaveAttribute("data-band", "maneuver");
  const lowerTarget = await target();
  expect(lowerTarget).toBeGreaterThan(1);
  expect(lowerTarget).toBeLessThan(100);
  await expect.poll(speed).toBe(1000);
  const beforeSlowing = await saveFlight(page);
  expect(Math.hypot(...beforeSlowing.velocity) * world.unitsKm).toBeCloseTo(1000, 5);
  expect(beforeSlowing.cruiseSpeedKm).toBeCloseTo(lowerTarget, 1);
  await page.locator("#flight-pause").click();
  const slow = await holdFlightInput(page, "KeyW", mobile);
  try {
    await expect.poll(speed).toBeLessThan(990);
    expect(await speed()).toBeGreaterThan(lowerTarget + 5);
    await page.locator("#flight-pause").click();
  } finally { await slow(); }
  const slowing = await saveFlight(page);
  const intermediate = Math.hypot(...slowing.velocity) * world.unitsKm;
  expect(intermediate).toBeLessThan(990);
  expect(intermediate).toBeGreaterThan(lowerTarget + 5);
  expect(slowing.cruiseSpeedKm).toBeCloseTo(lowerTarget, 1);
  await dragEngineSlider(page, 350, mobile);
  await expect(panel).toHaveAttribute("data-band", "planetary");
  const higherTarget = await target();
  expect(higherTarget).toBeGreaterThan(10000);
  expect(higherTarget).toBeLessThan(50000);
  const beforeAccelerating = await saveFlight(page);
  expect(Math.hypot(...beforeAccelerating.velocity) * world.unitsKm).toBeCloseTo(intermediate, 5);
  await page.locator("#flight-pause").click();
  const accelerate = await holdFlightInput(page, "KeyW", mobile);
  try {
    await expect.poll(speed).toBeGreaterThan(intermediate + 5);
    expect(await speed()).toBeLessThan(higherTarget - 5);
    await page.locator("#flight-pause").click();
  } finally { await accelerate(); }
  const accelerating = await saveFlight(page);
  const accelerated = Math.hypot(...accelerating.velocity) * world.unitsKm;
  expect(accelerated).toBeGreaterThan(intermediate + 5);
  expect(accelerated).toBeLessThan(higherTarget - 5);
  expect(accelerating.cruiseSpeedKm).toBeCloseTo(higherTarget, 1);
  await page.locator("#flight-pause").click();
  const brake = await holdFlightInput(page, "Space", mobile);
  try { await expect.poll(speed).toBeLessThan(0.1); }
  finally { await brake(); }
  await page.locator("#flight-pause").click();
  const stopped = await saveFlight(page);
  expect(Math.hypot(...stopped.velocity) * world.unitsKm).toBeLessThan(0.15);
  expect(stopped.cruiseSpeedKm).toBeCloseTo(higherTarget, 1);
  expect(stopped.lowFlightSpeedMps).toBe(1000);
  await page.screenshot({ path: info.outputPath("progressive-propulsion.png") });
});
