import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { LANDING_CLEARANCE_KM, terrainHeightKm } from "../shared/surface.mjs";
import { emptyInput, ShipDynamics } from "../src/ship-dynamics";
import { SurfaceScene } from "../src/surface-scene";
import { tidalLandingPoint } from "../src/tidal-worlds";

for (const id of ["mann", "edmunds"] as const) {
  test(`${id} 高速掠过复用远景，减速与着陆时网格中心贴合真实地面`, () => {
    const scene = new SurfaceScene(), ship = new ShipDynamics();
    const camera = new THREE.PerspectiveCamera(), sun = new THREE.PointLight();
    ship.jump(id);
    const body = ship.config.bodies.find(b => b.id === id)!;
    const radiusM = body.radius * ship.scale.metresPerUnit;
    const start = new THREE.Vector3().fromArray(tidalLandingPoint(id)!);
    const right = new THREE.Vector3().fromArray(body.position).negate().cross(start).normalize();
    const site = (distanceM: number) => start.clone().addScaledVector(right, distanceM / radiusM).normalize();
    const draw = () => {
      camera.position.copy(ship.localPositionM);
      sun.position.copy(ship.position).negate();
      scene.update(ship, camera, sun);
    };
    const fly = (distanceM: number, altitudeM: number, lateralMps: number, descentMps = 0) => {
      const up = site(distanceM);
      const groundKm = terrainHeightKm(id, up.toArray()) + LANDING_CLEARANCE_KM;
      ship.position.fromArray(body.position).addScaledVector(up,
        body.radius + (groundKm + altitudeM / 1000) / ship.config.unitsKm);
      ship.velocity.copy(right).projectOnPlane(up).setLength(lateralMps / ship.scale.metresPerUnit)
        .addScaledVector(up, -descentMps / ship.scale.metresPerUnit);
      draw();
    };
    try {
      fly(0, 3000, 18);
      const globe = scene.group.getObjectByName("complete-surface-globe") as THREE.Mesh;
      const vertices = globe.geometry.getAttribute("position") as THREE.BufferAttribute;
      const initial = vertices.version;
      const checkCentre = () => {
        const { groundAltitudeKm, outward } = ship.environment;
        const contact = ship.localPositionM.addScaledVector(outward, -1000 * (groundAltitudeKm + LANDING_CLEARANCE_KM));
        const centre = new THREE.Vector3().fromBufferAttribute(vertices, 0).add(scene.group.position);
        expect(centre.distanceTo(contact)).toBeLessThan(0.001);
      };
      fly(1850, 3000, 18);
      expect(vertices.version).toBe(initial);
      fly(1850, 120, 1000);
      expect(vertices.version).toBe(initial);
      // A fast vertical component must not disguise slow lateral flight.
      fly(1850, 120, 18, 500);
      expect(vertices.version).toBe(initial + 1);
      checkCentre();
      // Even a small drift inside the walking threshold must be corrected
      // when vertical guidance takes over. Do not rebuild on every frame.
      fly(1870, 120, 18);
      expect(vertices.version).toBe(initial + 1);
      expect(ship.startLanding()).toBeNull();
      const input = emptyInput();
      for (let i = 0; i < 40 && ship.landingPhase === "descending"; i++) {
        ship.step(0.25, input);
        draw();
        checkCentre();
      }
      expect(ship.landingPhase).toBe("landed");
      draw();
      expect(vertices.version).toBe(initial + 2);
      // A direct placement or restore can skip all descent frames.
      expect(ship.placeOnSurface(id, site(1880).toArray())).toBeNull();
      draw();
      checkCentre();
      draw();
      expect(vertices.version).toBe(initial + 3);
    } finally {
      scene.dispose();
    }
  });
}

test("地表借用的地面图和云图独立解绑，换图与销毁场景不会留监听或回收他人的纹理", () => {
  const scene = new SurfaceScene(), ship = new ShipDynamics();
  const camera = new THREE.PerspectiveCamera(), sun = new THREE.PointLight();
  const ground = new THREE.Texture(), clouds = new THREE.Texture(), replacement = new THREE.Texture();
  const pose = new THREE.Matrix3(), fields = scene["terrainUniforms"];
  const watching = (map: THREE.Texture) => map.hasEventListener("dispose", scene["onHorizonMapDispose"]);
  const set = (day: THREE.Texture, sky: THREE.Texture) => scene.setHorizonMap("earth", day, pose, sky);
  const draw = () => scene.update(ship, camera, sun);
  const check = (day: THREE.Texture | null, sky: THREE.Texture | null) => {
    expect(fields.groundHorizonMap.value).toBe(day);
    expect(fields.groundHorizonCloudMap.value).toBe(sky);
    expect(fields.groundMapReady.value).toBe(Number(!!day));
    expect(fields.groundCloudMapReady.value).toBe(Number(!!sky));
  };
  let registrations = 0, returns = 0;
  const subscribe = ground.addEventListener.bind(ground);
  ground.addEventListener = (type, listener) => { registrations++; subscribe(type, listener); };
  try {
    expect(ship.placeOnSurface("earth", [0, 1, 0])).toBeNull();
    sun.position.set(0, 1, 0);
    set(ground, clouds);
    set(ground, clouds);
    draw();
    check(ground, clouds);
    clouds.dispose();
    expect(watching(clouds)).toBe(false);
    check(ground, null);
    draw();
    check(ground, null);

    // Three permits a released texture to be uploaded again by its owner.
    clouds.needsUpdate = true;
    set(ground, clouds);
    draw();
    expect(registrations).toBe(1);
    ground.dispose();
    expect(watching(ground)).toBe(false);
    check(null, clouds);

    set(replacement, replacement);
    draw();
    expect(watching(clouds)).toBe(false);
    clouds.dispose();
    check(replacement, replacement);
    replacement.dispose();
    check(null, null);
    expect(watching(replacement)).toBe(false);

    ground.needsUpdate = clouds.needsUpdate = true;
    set(ground, clouds);
    draw();
    check(ground, clouds);
    expect(watching(ground) && watching(clouds)).toBe(true);
    ground.addEventListener("dispose", () => returns++);
    clouds.addEventListener("dispose", () => returns++);
  } finally {
    scene.dispose();
  }
  check(null, null);
  expect(watching(ground) || watching(clouds)).toBe(false);
  expect(returns).toBe(0);
  ground.dispose();
  clouds.dispose();
});
