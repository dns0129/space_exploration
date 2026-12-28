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
