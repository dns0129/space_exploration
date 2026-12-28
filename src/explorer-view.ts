import * as THREE from "three";
import { createExplorerSuit } from "./explorer-suit.ts";
import { createLander, type createShip } from "./ship-model.ts";
import type { ShipDynamics } from "./ship-dynamics";
import type { WalkingDynamics } from "./walking-dynamics";
import { METRES_PER_KILOMETRE } from "../shared/spatial-frame.mjs";
import { LANDING_CLEARANCE_KM } from "../shared/surface.mjs";

const hullCameraGapM = 0.25;

/** Metre-scale surface assets share the terrain depth buffer and the floating metre origin used by Rapier. */
export class ExplorerView {
  readonly group = new THREE.Group();
  private readonly astronaut = new THREE.Group();
  private poseSuit?: ReturnType<typeof createExplorerSuit>;
  private readonly lander: ReturnType<typeof createLander>;
  private readonly landerRadiusM: number;
  private readonly landerBounds: THREE.Box3;
  private readonly inverseHull = new THREE.Quaternion();
  private readonly localUp = new THREE.Vector3();
  private approachPlume?: THREE.Group;
  private readonly beacon: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private stride = 0;
  private photoMode = false;
  private onFoot = false;
  private readonly cameraRay = new THREE.Raycaster();
  private readonly cameraHits: THREE.Intersection[] = [];
  private readonly previousShipLocalM = new THREE.Vector3();
  private hasLocalCamera = false;
  private readonly movementHeading = new THREE.Quaternion();
  private readonly motion = new THREE.Vector3();
  private readonly localShift = new THREE.Vector3();
  private readonly ground = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly destination = new THREE.Vector3();
  private readonly ray = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly look = new THREE.Quaternion();
  private readonly pitchRotation = new THREE.Quaternion();
  private readonly headingMatrix = new THREE.Matrix4();
  private readonly origin = new THREE.Vector3();
  private readonly axisX = new THREE.Vector3(1, 0, 0);
  private readonly axisZ = new THREE.Vector3(0, 0, 1);

  constructor(flightShip?: ReturnType<typeof createShip>) {
    this.lander = createLander(flightShip);
    this.group.name = "Surface explorer and boarding beacon";
    this.astronaut.name = "Surface explorer";
    const lamp = new THREE.MeshBasicMaterial({ color: "#8ee8db" });
    this.beacon = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.035, 6, 64), lamp);
    this.beacon.rotation.x = -Math.PI / 2;
    // Directional maps own the projected silhouette. Keep only faint foot contact.
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24),
      new THREE.MeshBasicMaterial({ color: "#111c20", transparent: true, opacity: 0.08, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.lander.group.scale.setScalar(24 / this.lander.hullLength);
    this.lander.gear.visible = true;
    const bounds = this.landerBounds = new THREE.Box3().setFromObject(this.lander.group);
    this.landerRadiusM = bounds.min.clone().negate().max(bounds.max).length();
    this.group.add(this.astronaut, this.lander.group, this.beacon, this.shadow);
    // The local sky and terrain composite in the transparent pass. Draw the
    // explorer after them, retaining depth writes so the terrain still occludes feet.
    this.configureSurface(this.group);
    this.group.visible = false;
  }

  private configureSurface(group: THREE.Group) {
    group.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      object.receiveShadow = object.castShadow = materials.some(material => !(material instanceof THREE.MeshBasicMaterial));
      materials.forEach(material => { material.transparent = true; });
    });
  }

  setPhotoMode(active: boolean) {
    this.photoMode = active;
    this.beacon.visible = this.onFoot && !active;
  }

  private placeLander(ship: ShipDynamics, up: THREE.Vector3, local: THREE.Vector3) {
    // Raycasts for a walking camera should never hit an inactive plume.
    this.approachPlume?.removeFromParent();
    const ground = this.ground.copy(local).addScaledVector(up, -LANDING_CLEARANCE_KM * METRES_PER_KILOMETRE);
    // The enlarged orbital hull is replaced by a 24 m lander in both surface views.
    this.lander.group.quaternion.copy(ship.orientation);
    this.lander.group.position.copy(ground).addScaledVector(up, this.lander.landingFootOffset * this.lander.group.scale.y);
    return ground;
  }

  private showLanderOnly() {
    this.group.visible = true;
    this.onFoot = this.hasLocalCamera = false;
    this.astronaut.visible = this.shadow.visible = this.beacon.visible = false;
  }

  updateParked(ship: ShipDynamics, outward: THREE.Vector3, local = ship.localPositionM) {
    this.showLanderOnly();
    this.placeLander(ship, outward, local);
  }

  /** A very low manual bank or a cancelled climb can put a wing or nozzle
   * below the tangent plane. Project the existing hull box onto local up.
   * Apply the correction only to the visual offset, before camera framing. */
  clearFlightHull(hull: THREE.Group, up: THREE.Vector3, heightKm: number) {
    const scale = this.lander.group.scale.y;
    const clearance = (heightKm + LANDING_CLEARANCE_KM) * METRES_PER_KILOMETRE + hull.position.dot(up) * scale;
    if (clearance >= this.landerRadiusM) return;
    const { x, y, z } = this.localUp.copy(up).applyQuaternion(this.inverseHull.copy(hull.quaternion).invert());
    const { min, max } = this.landerBounds;
    const lowest = x * (x > 0 ? min.x : max.x) + y * (y > 0 ? min.y : max.y) + z * (z > 0 ? min.z : max.z);
    if (lowest + clearance < 0) hull.position.addScaledVector(up, -(lowest + clearance) / scale);
  }

  /** In the last kilometre use the same geometry, lights, depth buffer and
   * terrain shadow as the parked craft. Keep the flight engine uniforms live. */
  updateApproach(ship: ShipDynamics, flight: ReturnType<typeof createShip>) {
    this.showLanderOnly();
    const hull = this.lander.group;
    hull.quaternion.copy(flight.group.quaternion);
    hull.position.copy(ship.localPositionM).addScaledVector(flight.group.position, hull.scale.y);
    const plume = this.approachPlume ??= flight.exhaust.clone();
    if (!plume.parent) hull.add(plume);
    plume.visible = flight.exhaust.visible;
    plume.scale.copy(flight.exhaust.scale);
  }

  update(walker: WalkingDynamics, ship: ShipDynamics, camera: THREE.PerspectiveCamera,
      view: "first" | "third", dt: number, paused: boolean, immediate = false, outward?: THREE.Vector3) {
    this.onFoot = this.group.visible = walker.active;
    if (!walker.active) return;
    const up = walker.outward;
    const feet = walker.localPositionM;
    const shipLocal = walker.localShipPositionM;
    // Translate the follow camera in the same operation as every physics body.
    // Interpolating across a rebase would otherwise draw a one-frame camera jump.
    if (this.hasLocalCamera && !immediate)
      camera.position.add(this.localShift.copy(shipLocal).sub(this.previousShipLocalM));
    this.previousShipLocalM.copy(shipLocal);
    this.hasLocalCamera = true;
    // Leave a little hysteresis as the follow camera clears the helmet.
    const suitClearanceM = this.astronaut.visible || immediate ? 0.6 : 0.75;
    this.astronaut.visible = view === "third";
    if (!paused) this.stride += dt * walker.speedMps * (walker.gravity < 3 ? 1.5 : 2.3);
    if (this.astronaut.visible) {
      if (!this.poseSuit) {
        this.poseSuit = createExplorerSuit(this.astronaut);
        this.configureSurface(this.astronaut);
      }
      const motion = this.motion.copy(walker.velocity).projectOnPlane(up);
      if (motion.lengthSq() > 0.04) {
        this.movementHeading.setFromRotationMatrix(this.headingMatrix.lookAt(this.origin, motion, up));
        this.astronaut.quaternion.slerp(this.movementHeading, immediate ? 1 : 1 - Math.exp(-dt * 12));
      } else this.astronaut.quaternion.copy(walker.orientation);
      const hipDrop = this.poseSuit(this.stride, walker.speedMps, walker.grounded);
      this.astronaut.position.copy(feet).addScaledVector(up, -hipDrop);
    }
    const shipUp = outward ?? ship.environment.outward;
    const ground = this.placeLander(ship, shipUp, shipLocal);
    this.beacon.visible = !this.photoMode;
    this.beacon.position.copy(ground).addScaledVector(shipUp, 0.08);
    this.beacon.quaternion.setFromUnitVectors(this.axisZ, shipUp);
    this.shadow.position.copy(feet).addScaledVector(up, (0.035 - walker.groundClearanceM));
    this.shadow.quaternion.setFromUnitVectors(this.axisZ, up);
    this.shadow.visible = walker.grounded && walker.groundClearanceM < 0.15;

    const look = this.look.copy(walker.orientation).multiply(this.pitchRotation.setFromAxisAngle(this.axisX, walker.pitch));
    const forward = this.forward.set(0, 0, -1).applyQuaternion(look);
    const eye = this.eye.copy(feet).addScaledVector(up, 1.65);
    const destination = this.destination.copy(eye);
    if (view === "third") {
      // Portrait touch pads straddle the bottom quarter of the view. Frame
      // the boots above them before shortening the boom for real obstacles.
      const portrait = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.40, 0.70);
      destination.addScaledVector(forward, -5 - portrait * 1.08).addScaledVector(up, 0.7);
    }
    camera.position.lerp(destination, immediate || view === "first" ? 1 : 1 - Math.exp(-dt * 12));
    // A long walk no longer needs to update or raycast the distant hull.
    const distance = camera.position.distanceTo(eye);
    const reach = this.landerRadiusM + distance + hullCameraGapM;
    const nearLander = view === "third" && eye.distanceToSquared(this.lander.group.position) <= reach * reach;
    if (nearLander && distance > 1e-6) {
      // Retract the follow camera before a landing strut or hull can cover the explorer.
      this.lander.group.updateWorldMatrix(true, true);
      const ray = this.ray.copy(camera.position).sub(eye);
      this.cameraRay.set(eye, ray.normalize());
      // Include the clearance in the query even on interpolated frames when
      // the camera centre is still just short of the underside.
      this.cameraRay.far = distance + hullCameraGapM;
      // The surface instance contains only the solid hull and deployed gear.
      this.cameraHits.length = 0;
      const hit = this.cameraRay.intersectObject(this.lander.group, true, this.cameraHits)[0];
      if (hit) camera.position.copy(eye).addScaledVector(ray, Math.max(0, hit.distance - hullCameraGapM));
    }
    // Resolve the final interpolated camera against the exact visible Rapier
    // triangles, including hills along the eye-to-camera boom. A separate
    // analytical floor cannot detect an intervening ridge or its triangle edges.
    camera.position.copy(walker.constrainCamera(eye, camera.position));
    // A jump under the keel may leave only centimetres behind the eye.
    // Temporarily omit the suit without changing the selected camera mode.
    if (nearLander && camera.position.distanceToSquared(eye) < suitClearanceM * suitClearanceM)
      this.astronaut.visible = false;
    camera.up.copy(up);
    camera.lookAt(this.lookTarget.copy(eye).addScaledVector(forward, 8));
    if (Math.abs(camera.fov - 65) > 0.01 || camera.near !== 0.03) {
      camera.fov = 65; camera.near = 0.03; camera.updateProjectionMatrix();
    }
  }
}
