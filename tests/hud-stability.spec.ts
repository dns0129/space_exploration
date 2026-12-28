import { expect, test } from "@playwright/test";

test("对接、舱内和地表仪表只改动有变化的读数", async ({ page }) => {
  await page.goto("/api/world");
  const samples = await page.evaluate(async () => {
    const { FlightInterface } = await import("/src/flight-ui.ts");
    document.body.innerHTML = '<main class="main"></main>';
    const hud = new FlightInterface(() => {}, () => {});
    const scene = {
      inStation: false, walking: false, walkingCamera: "third", aboardStarship: false,
      target: "earth-station", x: 0, z: 24,
      flightState() {
        return { target: this.target, camera: "chase", assist: true, stationVisit: { positionM: [this.x, 0, this.z] } };
      },
    };
    Object.assign(hud, { active: true, scene });
    const sample = (distanceKm = 18) => (hud as any).update({
      target: scene.target, nearest: "earth", systemId: "solar",
      landingPhase: scene.walking && !scene.inStation ? "landed" : "manual",
      elapsed: 1, distanceKm, heading: 0, speedKm: 0, cruiseSpeedKm: 100, lowFlightSpeedMps: 10,
      warpPhase: "ready", warpProgress: 0,
      environment: { profile: { solid: true, gravity: 9.80665 }, body: { id: "earth" }, lowFlight: true, groundAltitudeKm: 0 },
      station: scene.inStation ? { zone: "驾驶室" } : null,
      walking: scene.walking ? { bodyId: "earth", gravity: 9.80665, speedMps: 0, distanceToShipM: 8, grounded: true } : null,
    });
    const count = () => {
      sample();
      const observer = new MutationObserver(() => {});
      observer.observe(document.querySelector("#flight-ui")!, { subtree: true, attributes: true, childList: true, characterData: true });
      for (let i = 0; i < 20; i++) sample();
      const writes = observer.takeRecords();
      observer.disconnect();
      return writes.length;
    };
    const docking = count();
    sample(11);
    const range = document.querySelector("#flight-surface-altitude")!.textContent;
    scene.walking = scene.inStation = scene.aboardStarship = true;
    const aboard = count();
    scene.x = 2;
    scene.z = -6;
    sample();
    const dot = document.querySelector("#station-map-position")!;
    const coords = [dot.getAttribute("cx"), dot.getAttribute("cy")];
    scene.inStation = scene.aboardStarship = false;
    scene.target = "earth";
    const walking = count();
    const gravity = document.querySelector("#walking-gravity")!.textContent;
    return { docking, aboard, walking, range, coords, gravity };
  });
  expect(samples).toEqual({ docking: 0, aboard: 0, walking: 0, range: "距星舰 11 km", coords: ["2", "-6"], gravity: "9.807 m/s²" });
});

test("短竖屏切换座舱时立即重排星名，连续相同的飞行帧不重写标记", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await page.route("**/flight-hud-test", route => route.fulfill({
    contentType: "text/html",
    body: '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<div class="observatory flight-mode"><main class="main"></main></div>',
  }));
  await page.goto("/flight-hud-test");
  const result = await page.evaluate(async () => {
    await import("/src/style.css");
    await import("/src/panel-layout.css");
    const { FlightInterface } = await import("/src/flight-ui.ts");
    const { SOLAR_SYSTEM } = await import("/src/solar-system.ts");
    const hud = new FlightInterface(() => {}, () => {});
    Object.assign(hud, { active: true });
    document.querySelector<HTMLElement>("#flight-ui")!.hidden = false;
    const marker = document.querySelector<HTMLElement>("#flight-marker")!;
    const label = marker.querySelector("span")!;
    const bounds = { left: 0, right: 320, top: 98, bottom: 310 };
    hud.setViewBounds(bounds);
    const stats = { width: 320, height: 500, chase: true, angle: 180, inView: false,
      target: "edmunds", targetX: 50, targetY: 86, deceleration: 0, aimX: 0, aimY: 0, steering: false };
    const track = (changes = {}) => (hud as any).updateTracking({ ...stats, ...changes });
    const sample = () => {
      const rect = marker.getBoundingClientRect(), caption = label.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
        left: caption.left, right: caption.right, bottom: caption.bottom, top: caption.top,
        angle: marker.style.getPropertyValue("--target-angle"), text: label.textContent,
        chase: marker.classList.contains("chase"), clipped: label.scrollWidth > label.clientWidth };
    };
    track();
    const chase = sample();
    const observer = new MutationObserver(() => {});
    observer.observe(marker, { attributes: true, childList: true, subtree: true, characterData: true });
    for (let i = 0; i < 30; i++) track();
    const writes = observer.takeRecords().length;
    observer.disconnect();
    track({ chase: false });
    const cockpit = sample();
    track();
    const restored = sample();
    hud.setViewBounds({ ...bounds, top: 201, bottom: 296 });
    const failures = [];
    for (const { id } of SOLAR_SYSTEM) {
      track({ target: id });
      const rect = sample();
      if (rect.left < 0 || rect.right >= 96 || rect.top < 201 || rect.bottom > 296 ||
          (rect.clipped && getComputedStyle(label).textOverflow !== "ellipsis")) failures.push(id);
    }
    track({ inView: true, targetY: 50 });
    return { writes, chase, cockpit, restored, failures, projected: sample() };
  });
  expect(result.chase).toMatchObject({ chase: true, text: "埃德蒙斯星", clipped: false, angle: "180deg" });
  expect(result.chase.right).toBeLessThan(96);
  expect(result.cockpit).toMatchObject({ chase: false, x: 160, angle: "180deg" });
  expect(result.restored).toEqual(result.chase);
  expect(result.writes).toEqual(0);
  expect(result.failures).toEqual([]);
  expect(result.projected).toMatchObject({ x: 160, y: 250 });
  expect(result.projected.right).toBeLessThan(96);
});
