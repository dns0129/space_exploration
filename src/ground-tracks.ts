import * as THREE from "three";
import type { WalkingDynamics } from "./walking-dynamics";

export const MAX_FOOTFALLS = 10;
// The suit's hips alternate every half cycle. Space the impressions by
// distance, so the same walk is drawn at high frame rates and on slow devices.
const strideM = Math.PI / 2.3;

/** Only a short history of physical contacts. No decals or per-step objects.
 * Store projected body coordinates in doubles, then upload anchor-relative
 * metres. The prints stay still through terrain rebuilds and origin shifts. */
export class GroundTracks {
  readonly uniforms = {
    trailCount: { value: 0 },
    trailFeet: { value: Array.from({ length: MAX_FOOTFALLS }, () => new THREE.Vector4()) },
    trailAges: { value: new Float32Array(MAX_FOOTFALLS) },
  };
  private readonly marks = new Float64Array(MAX_FOOTFALLS * 5);
  private readonly heading = new THREE.Vector3();
  private body: WalkingDynamics["bodyId"] = null;
  private lastX = 0;
  private lastY = 0;
  private lastTime = 0;
  private next = 0;
  private count = 0;
  private remaining = 0;
  private side = 1;
  private onGround = false;

  private stamp(x: number, y: number, dx: number, dy: number, time: number) {
    const i = this.next * 5;
    this.marks[i] = x + this.side * dy * 0.132;
    this.marks[i + 1] = y - this.side * dx * 0.132;
    this.marks[i + 2] = dx;
    this.marks[i + 3] = dy;
    this.marks[i + 4] = time;
    this.side = -this.side;
    this.next = (this.next + 1) % MAX_FOOTFALLS;
    this.count = Math.min(MAX_FOOTFALLS, this.count + 1);
  }

  update(walker: WalkingDynamics | undefined, time: number, anchor: THREE.Vector3,
    east: THREE.Vector3, north: THREE.Vector3) {
    const { trailFeet, trailAges, trailCount } = this.uniforms;
    trailCount.value = 0;
    if (!walker?.active) {
      this.body = null;
      return;
    }
    const feet = walker.bodyRadialM;
    const x = feet.dot(east), y = feet.dot(north);
    const distance = Math.hypot(x - this.lastX, y - this.lastY);
    const water = walker.bodyId === "miller";
    if (this.body !== walker.bodyId || time < this.lastTime || distance > 8) {
      this.body = walker.bodyId;
      this.next = this.count = 0;
      this.side = 1;
      this.onGround = false;
    }
    if (walker.grounded) {
      if (!this.onGround) {
        this.heading.set(0, 0, -1).applyQuaternion(walker.orientation);
        const dx = this.heading.dot(east), dy = this.heading.dot(north);
        const length = Math.max(0.001, Math.hypot(dx, dy));
        this.stamp(x, y, dx / length, dy / length, time);
        if (!water) this.stamp(x, y, dx / length, dy / length, time);
        this.remaining = strideM * 0.5;
      } else if (distance > 1e-5) {
        const dx = (x - this.lastX) / distance, dy = (y - this.lastY) / distance;
        while (this.remaining <= distance) {
          const age = (1 - this.remaining / distance) * (time - this.lastTime);
          this.stamp(this.lastX + dx * this.remaining, this.lastY + dy * this.remaining, dx, dy, time - age);
          this.remaining += strideM;
        }
        this.remaining -= distance;
      }
    }
    this.onGround = walker.grounded;
    this.lastX = x;
    this.lastY = y;
    this.lastTime = time;
    const ox = anchor.dot(east), oy = anchor.dot(north);
    for (let ageIndex = 0; ageIndex < this.count; ageIndex++) {
      const i = ((this.next + MAX_FOOTFALLS - 1 - ageIndex) % MAX_FOOTFALLS) * 5;
      const age = time - this.marks[i + 4];
      if (age >= (water ? 2.4 : 32)) break;
      const n = trailCount.value++;
      trailFeet.value[n].set(this.marks[i] - ox, this.marks[i + 1] - oy, this.marks[i + 2], this.marks[i + 3]);
      trailAges.value[n] = age;
    }
  }
}
