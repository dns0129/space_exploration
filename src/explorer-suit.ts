import * as THREE from "three";
import { ShipPanels } from "./ship-finish.ts";

type Point = [number, number, number];
type Paint = Parameters<ShipPanels["add"]>[1];

/** The pressure suit is assembled on first use. Every articulated segment
 * batches its fabric, trim and seals into one vertex-coloured mesh. */
export function createExplorerSuit(astronaut: THREE.Group) {
  const parts = new ShipPanels();
  const limbs: { hip: THREE.Group; knee: THREE.Group; boot: THREE.Group; shoulder: THREE.Group; side: number }[] = [];
  const shell = (at: Point, radii: Point, paint: Paint, segments = 12) =>
    parts.add(new THREE.SphereGeometry(1, segments, segments / 2), paint, at, [0, 0, 0], radii);
  const seal = (radius: number, height: number, y: number, paint: Paint, z = 0) =>
    parts.add(new THREE.CylinderGeometry(radius, radius, height, 12), paint, [0, y, z]);
  const profile = (shape: [number, number][], depth: number, paint: Paint) =>
    parts.add(new THREE.LatheGeometry(shape.map(([r, y]) => new THREE.Vector2(r, y)), 14),
      paint, [0, 0, 0], [0, 0, 0], [1, 1, depth]);
  const joint = (name: string, parent: THREE.Group, offset: Point) => {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(...offset);
    parent.add(group);
    return group;
  };

  // Helmet, neck locks and visor aligned with the 1.65 m eye line.
  shell([0, 1.635, 0], [0.23, 0.241, 0.23], "pearl", 20);
  shell([0, 1.645, -0.083], [0.224, 0.192, 0.176], "seal", 20);
  shell([0, 1.645, -0.118], [0.208, 0.164, 0.181], "visor", 24);
  seal(0.195, 0.061, 1.456, "seal");
  seal(0.201, 0.021, 1.438, "rescue");
  parts.box([0.145, 0.046, 0.027], [0, 1.646, 0.225], "slate");
  parts.box([0.108, 0.016, 0.018], [0, 1.646, 0.242], "cool");
  for (const side of [-1, 1]) {
    parts.add(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12), "slate", [0.222 * side, 1.63, 0], [0, 0, Math.PI / 2]);
    parts.add(new THREE.CylinderGeometry(0.057, 0.057, 0.055, 12), "amber", [0.232 * side, 1.63, 0], [0, 0, Math.PI / 2]);
  }

  profile([[0.18, 0.83], [0.222, 0.96], [0.246, 1.08], [0.266, 1.33], [0.19, 1.44]], 0.75, "pearl");
  profile([[0.13, 0.751], [0.228, 0.835], [0.239, 0.939], [0.216, 0.972]], 0.74, "seal");
  parts.box([0.29, 0.19, 0.089], [0, 1.245, -0.162], "slate");
  parts.box([0.246, 0.11, 0.032], [0, 1.265, -0.211], "rescue");
  parts.box([0.155, 0.026, 0.015], [0, 1.265, -0.232], "cool");
  // Chamfered life-support pack with the same rescue chevron as the wings.
  const pack = [[-0.205, -0.195], [-0.205, 0.204], [-0.156, 0.258], [0.156, 0.258],
    [0.205, 0.204], [0.205, -0.195], [0.159, -0.249], [-0.159, -0.249]];
  parts.panel(pack, "seal", 0.163, [0, 1.179, 0.14], [0, 0, 0], 0.017);
  parts.panel(pack, "frost", 0.045, [0, 1.179, 0.311], [0, 0, 0], 0.007);
  parts.box([0.27, 0.33, 0.041], [0, 1.187, 0.367], "slate");
  parts.box([0.217, 0.181, 0.014], [0, 1.243, 0.393], "rescue");
  parts.panel([[0, 0.072], [0.069, -0.05], [0, -0.021], [-0.069, -0.05]], "ivory", 0.009,
    [0, 1.237, 0.4], [0, 0, 0]);
  for (let i = 0; i < 3; i++) parts.box([0.194, 0.012, 0.018], [0, 1.055 + i * 0.03, 0.391], "seal");
  for (const side of [-1, 1]) {
    parts.box([0.022, 0.145, 0.01], [side * 0.169, 1.214, 0.365], "cool");
    parts.box([0.099, 0.086, 0.168], [side * 0.218, 0.907, 0], "frost");
    parts.box([0.042, 0.283, 0.119], [side * 0.221, 1.192, 0.229], "frost");
    parts.box([0.011, 0.184, 0.04], [side * 0.244, 1.192, 0.236], "slate");
    parts.rib([[side * 0.155, 1.39, 0.257], [side * 0.186, 1.44, 0.14],
      [side * 0.2, 1.415, 0.008], [side * 0.174, 1.326, -0.131]], 0.022, "slate");
  }
  const torso = joint("Pressure suit", astronaut, [0, 0, 0]);
  parts.flush(torso);

  const thigh = 0.395, calf = 0.315;
  for (const side of [-1, 1]) {
    const hip = joint("Hip", astronaut, [side * 0.125, 0.839, 0]);
    const knee = joint("Knee", hip, [0, -thigh, 0]);
    const boot = joint("Boot", knee, [0, -calf, 0]);
    const shoulder = joint("Shoulder", torso, [side * 0.312, 1.325, 0]);
    limbs.push({ hip, knee, boot, shoulder, side });
    profile([[0.091, -0.359], [0.107, -0.312]], 1.09, "pearl");
    profile([[0.107, -0.312], [0.111, -0.28]], 1.09, "rescue");
    profile([[0.111, -0.28], [0.118, -0.134], [0.101, 0.028]], 1.09, "pearl");
    parts.box([0.063, 0.16, 0.136], [side * 0.096, -0.186, 0], "frost");
    parts.box([0.014, 0.032, 0.119], [side * 0.13, -0.14, 0], "slate");
    parts.flush(hip);
    shell([0, 0, 0], [0.109, 0.101, 0.113], "seal");
    shell([0, 0, -0.081], [0.094, 0.094, 0.077], "slate", 8);
    profile([[0.094, -0.231], [0.104, -0.082], [0.099, -0.041]], 1.06, "pearl");
    profile([[0.097, -0.263], [0.094, -0.231]], 1.06, "rescue");
    seal(0.102, 0.091, -0.301, "seal");
    parts.flush(knee);
    shell([0, -0.034, -0.043], [0.114, 0.09, 0.177], "slate");
    parts.box([0.198, 0.05, 0.296], [0, -0.104, -0.046], "seal");
    parts.box([0.143, 0.028, 0.065], [0, -0.034, 0.092], "frost");
    parts.flush(boot);
    shell([0, 0, 0], [0.128, 0.123, 0.138], "rescue");
    profile([[0.105, -0.109], [0.103, -0.058]], 1.05, "pearl");
    profile([[0.102, -0.143], [0.105, -0.109]], 1.05, "slate");
    profile([[0.09, -0.241], [0.102, -0.143]], 1.05, "pearl");
    seal(0.095, 0.098, -0.287, "seal");
    shell([0, -0.398, -0.025], [0.09, 0.15, 0.098], "frost");
    seal(0.084, 0.033, -0.476, "rescue", -0.04);
    shell([0, -0.567, -0.065], [0.082, 0.105, 0.096], "seal");
    shell([-side * 0.053, -0.549, -0.128], [0.04, 0.068, 0.036], "slate", 8);
    parts.flush(shoulder);
  }
  return (stride: number, speed: number, grounded: boolean) => {
    const amplitude = Math.min(0.62, speed * 0.1);
    const step = grounded ? Math.sin(stride) * amplitude : 0.18;
    const lift = Math.cos(stride) * amplitude;
    torso.rotation.y = step * 0.16;
    for (const { hip, knee, boot, shoulder, side } of limbs) {
      const bend = grounded ? Math.max(0, -side * lift) * 1.14 : 0.32;
      hip.rotation.x = -side * step + calf / (thigh + calf) * bend;
      knee.rotation.x = -bend;
      boot.rotation.x = grounded ? -hip.rotation.x - knee.rotation.x : -0.22;
      shoulder.rotation.x = grounded ? side * step * 0.72 : -0.45;
      shoulder.rotation.z = side * (grounded ? 0.05 : 0.26);
    }
    // Set the support sole on the physics plane at every stride phase.
    return grounded ? (thigh + calf) * (1 - Math.cos(step)) : 0;
  };
}
