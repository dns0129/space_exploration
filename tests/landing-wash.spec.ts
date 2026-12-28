import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { emptyInput, ShipDynamics } from "../src/ship-dynamics";
import { SurfaceScene } from "../src/surface-scene";
import { lightingQuality } from "../src/lighting-quality";
import { tidalLandingPoint } from "../src/tidal-worlds";
import { LANDING_CLEARANCE_KM } from "../shared/surface.mjs";

test("起降尾流定位在脚下的真实地面，停泊、手动飞行和低画质不绘制粒子", () => {
  const surface = new SurfaceScene(), ship = new ShipDynamics();
  const camera = new THREE.PerspectiveCamera(58, 1.5, 0.03, 3e7), sun = new THREE.PointLight();
  const spray = () => surface.group.getObjectByName("landing-spray") as
    THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> | undefined;
  const update = () => {
    camera.position.copy(ship.localPositionM).addScaledVector(ship.environment.outward, 40);
    sun.position.copy(ship.position).negate();
    surface.update(ship, camera, sun);
  };
  const step = (seconds: number) => {
    ship.stepPilotFrame(seconds, emptyInput());
    update();
  };
  const sky = surface.sky.material as THREE.ShaderMaterial;
  const field = sky.uniforms.atmosphericField.value as THREE.Texture;
  let imageDisposals = 0, geometryDisposals = 0, materialDisposals = 0;
  field.addEventListener("dispose", () => imageDisposals++);
  try {
    for (const id of ["miller", "mann", "edmunds"] as const) {
      surface.configureLighting(lightingQuality("standard"));
      expect(ship.placeOnSurface(id, tidalLandingPoint(id)!)).toBeNull();
      update();
      expect(spray()).toBeUndefined();
      expect(ship.takeOff()).toBeNull();
      step(0.4);
      expect(spray()).toBeUndefined();
      surface.configureLighting(lightingQuality("high"));
      update();
      const plume = spray()!;
      expect(plume.visible).toBe(true);
      expect(plume.geometry.instanceCount).toBe(128);
      const uniforms = plume.material.uniforms;
      expect(uniforms.sprayField.value).toBe(field);
      expect(uniforms.sprayKind.value).toBe({ miller: 1, mann: 2, edmunds: 3 }[id]);
      const env = ship.environment;
      const point = ship.localPositionM.clone().addScaledVector(env.outward,
        -1000 * (env.groundAltitudeKm + LANDING_CLEARANCE_KM));
      expect(plume.position.clone().add(surface.group.position).distanceTo(point)).toBeLessThan(0.001);
      const time = uniforms.sprayTime.value;
      update();
      expect(uniforms.sprayTime.value).toBe(time);
      surface.configureLighting(lightingQuality("ultra"));
      step(0.1);
      expect(spray()).toBe(plume);
      expect(plume.geometry.instanceCount).toBe(224);
      expect(uniforms.sprayTime.value).not.toBe(time);
      surface.configureLighting(lightingQuality("standard"));
      expect(plume.visible).toBe(false);
      surface.configureLighting(lightingQuality("high"));
      ship.cancelLanding();
      update();
      expect(plume.visible).toBe(false);
      expect(ship.startLanding()).toBeNull();
      step(0.2);
      expect(plume.visible).toBe(true);
      step(1.25);
      step(0.25);
      expect(ship.landingPhase).toBe("landed");
      expect(plume.visible).toBe(false);
      expect(ship.takeOff()).toBeNull();
      step(1.25);
      step(1.25);
      expect(ship.environment.groundAltitudeKm).toBeGreaterThan(0.036);
      expect(plume.visible).toBe(false);
      plume.geometry.addEventListener("dispose", () => geometryDisposals++);
      plume.material.addEventListener("dispose", () => materialDisposals++);
      surface.releaseIdleSurface();
      expect(spray()).toBeUndefined();
      expect(imageDisposals).toBe(0);
    }
  } finally { surface.dispose(); }
  expect(geometryDisposals).toBe(3);
  expect(materialDisposals).toBe(3);
  expect(imageDisposals).toBe(1);
});

test("三处起降点的真实水波、粉雪和砂尘只影响船下区域，喷雾只多一次绘制", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/site.html");
  const results = await page.evaluate(async () => {
    const { SolarScene } = await import("/src/planet-scene.ts");
    const { world } = await import("/shared/flight-state.mjs");
    const { tidalLandingPoint } = await import("/src/tidal-worlds.ts");
    const { graphicsPreset, writeGraphics } = await import("/src/graphics-settings.ts");
    const { lightingQuality } = await import("/src/lighting-quality.ts");
    const { emptyInput } = await import("/src/ship-dynamics.ts");
    writeGraphics(graphicsPreset("high"));
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;width:384px;height:240px";
    document.body.replaceChildren(host);
    const scene = new SolarScene(host, () => {}, (message: string) => { throw Error(message); });
    const results = [];
    const surface = scene.surfaceScene, info = scene.renderer.info;
    const gl = scene.renderer.getContext();
    try {
      for (const id of ["miller", "mann", "edmunds"]) {
        await scene.enterFlight(id, world, () => {}, { kind: "ship", normal: tidalLandingPoint(id) });
        cancelAnimationFrame(scene.frame);
        scene.setPhotoMode(true);
        await scene.touchSurfaceMap(id, id)?.loading;
        const ship = scene.dynamics;
        ship.camera = "chase";
        scene.flightControls.read = () => emptyInput();
        surface.configureLighting(lightingQuality("high"));
        scene.updateFlightCamera(1);
        if (ship.takeOff()) throw Error(id);
        for (let i = 1; i <= 10; ++i) scene.animateFlight(.04, i * 40, .04);
        const wash = surface.terrainUniforms.fieldWash.value;
        const power = wash.w, spray = surface.group.getObjectByName("landing-spray");
        const active = spray?.visible;
        const draw = (strength: number, mist: boolean) => {
          wash.w = strength;
          spray.visible = mist;
          info.autoReset = false;
          info.reset();
          scene.renderFlightWorld(ship.environment);
          const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
          gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          info.autoReset = true;
          return { pixels, calls: info.render.calls, triangles: info.render.triangles };
        };
        const control = draw(0, false), ground = draw(power, false), all = draw(power, true);
        let groundPixels = 0, airbornePixels = 0, sky = 0;
        for (let i = 0; i < all.pixels.length; i += 4) {
          let a = 0, b = 0;
          for (let c = 0; c < 3; c++) {
            a = Math.max(a, Math.abs(control.pixels[i+c] - ground.pixels[i+c]));
            b = Math.max(b, Math.abs(all.pixels[i+c] - ground.pixels[i+c]));
          }
          if (a > 2) groundPixels++;
          if (b > 2) airbornePixels++;
          // readPixels starts at the lower left.
          if (i > all.pixels.length * .75 && (a || b)) sky++;
        }
        results.push({ id, active, groundPixels, airbornePixels, sky, groundCalls: ground.calls - control.calls,
          sprayCalls: all.calls - ground.calls, extraTriangles: all.triangles - ground.triangles, error: gl.getError() });
      }
    } finally { scene.dispose(); }
    return results;
  });
  expect(errors).toEqual([]);
  for (const result of results) {
    const label = JSON.stringify(result);
    expect(result.active, label).toBe(true);
    expect(result.error, label).toBe(0);
    expect(result.groundPixels, label).toBeGreaterThan(25);
    expect(result.airbornePixels, label).toBeGreaterThan(25);
    expect(result.sky, label).toBe(0);
    expect(result.groundCalls, label).toBe(0);
    expect(result.sprayCalls, label).toBe(1);
    expect(result.extraTriangles, label).toBe(256);
  }
});
