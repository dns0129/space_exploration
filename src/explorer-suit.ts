import * as THREE from "three";
import { ShipPanels } from "./ship-finish.ts";

type Point = [number, number, number];
type Paint = Parameters<ShipPanels["add"]>[1];
type Seam = [radius: number, height: number, light?: number, bias?: number];

/** A continuous heel and a raised toe cap share the sole's contact outline.
 * The taper ends below the ankle to leave clearance for the articulated cuff. */
function fieldBoot(parts: ShipPanels) {
  type Outline = [height: number, width: number, toe: number, heel: number];
  const layer = (bottom: Outline, top: Outline, paint: Paint, open = false) => {
    const geometry = new THREE.CylinderGeometry(1, 1, top[0] - bottom[0], 10, 1, open, Math.PI);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const [, width, toe, heel] = position.getY(i) > 0 ? top : bottom;
      const z = THREE.MathUtils.clamp(position.getZ(i) * 1.25, -1, 1);
      position.setX(i, THREE.MathUtils.clamp(position.getX(i) * 1.12, -1, 1) * width);
      position.setZ(i, z * (z < 0 ? toe : heel));
    }
    geometry.computeVertexNormals();
    parts.add(geometry, paint, [0, (bottom[0] + top[0]) / 2, 0]);
  };
  const rim: Outline = [-0.093, 0.106, 0.222, 0.121];
  const instep: Outline = [-0.078, 0.102, 0.214, 0.114];
  layer([-0.129, 0.106, 0.217, 0.121], rim, "seal");
  layer(rim, instep, "webbing", true);
  layer(instep, [0.022, 0.1, 0.117, 0.114], "slate");
  parts.box([0.096, 0.015, 0.008], [0, -0.049, 0.116], "frost");
}

/** The pressure suit is assembled on first use. Every articulated segment
 * batches its fabric, trim and seals into one vertex-coloured mesh. */
export function createExplorerSuit(astronaut: THREE.Group) {
  const parts = new ShipPanels();
  const limbs: { hip: THREE.Group; knee: THREE.Group; boot: THREE.Group; shoulder: THREE.Group; side: number }[] = [];
  const shell = (at: Point, radii: Point, paint: Paint, segments = 10, rings = segments / 2) => {
    const geometry = new THREE.SphereGeometry(1, segments, rings, 0, Math.PI * 2, 0, rings * 2 * Math.PI / segments);
    const normal = geometry.attributes.normal;
    parts.add(geometry, paint, at, [0, 0, 0], radii,
      i => 0.72 + 0.28 * normal.getY(i) - 0.12 * Math.abs(normal.getX(i)));
  };
  const seal = (radius: number, height: number, y: number, paint: Paint) =>
    parts.add(new THREE.CylinderGeometry(radius, radius, height, 12, 1, true), paint, [0, y, 0]);
  const profile = (shape: Seam[], depth: number, paint: Paint, segments = 12) => {
    const geometry = new THREE.LatheGeometry(shape.map(([r, y]) => new THREE.Vector2(r, y)), segments);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const bias = shape[i % shape.length][3];
      if (bias) position.setY(i, position.getY(i) + bias * position.getX(i));
    }
    parts.add(geometry, paint, [0, 0, 0], [0, 0, 0], [1, 1, depth],
      i => (shape[i % shape.length][2] ?? 1) * (1 - 0.22 * Math.abs(geometry.attributes.normal.getX(i))));
  };
  const joint = (name: string, parent: THREE.Group, offset: Point) => {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(...offset);
    parent.add(group);
    return group;
  };

  // Helmet, neck locks and visor aligned with the 1.65 m eye line.
  shell([0, 1.635, 0], [0.23, 0.241, 0.23], "pearl", 24, 7);
  // The back halves of the visor and gasket would be inside the helmet.
  const face = (segments: number, extent: number) =>
    new THREE.SphereGeometry(1, segments, 5, 0, 2 * Math.PI, 0, extent).rotateX(-Math.PI / 2);
  parts.add(face(20, 1.88), "seal", [0, 1.645, -0.083], [0, 0, 0], [0.224, 0.192, 0.176]);
  parts.add(face(24, 1.68), "visor", [0, 1.645, -0.118], [0, 0, 0], [0.208, 0.164, 0.181]);
  seal(0.195, 0.061, 1.456, "seal");
  seal(0.201, 0.021, 1.438, "rescue");
  // Use the exact last latitude of the helmet so the trim meets the shell
  // without the alternating bright intersections of two overlapping spheres.
  const rim = Math.PI * 7 / 12;
  profile([[0.19, 1.482], [0.207, 1.506], [0.218, 1.552]], 1, "webbing", 24);
  profile([[0.218, 1.552], [0.23 * Math.sin(rim), 1.635 + 0.241 * Math.cos(rim)]], 1, "frost", 24);
  parts.box([0.145, 0.046, 0.027], [0, 1.646, 0.225], "slate");
  parts.box([0.108, 0.016, 0.018], [0, 1.646, 0.242], "cool");
  for (const side of [-1, 1]) {
    parts.add(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12), "slate", [0.222 * side, 1.63, 0], [0, 0, Math.PI / 2]);
    parts.add(new THREE.CylinderGeometry(0.057, 0.057, 0.055, 10), "amber", [0.232 * side, 1.63, 0], [0, 0, Math.PI / 2]);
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
  parts.box([0.285, 0.36, 0.041], [0, 1.184, 0.367], "slate");
  parts.box([0.256, 0.338, 0.014], [0, 1.184, 0.39], "seal");
  parts.panel([[-0.113, -0.082], [0.113, -0.082], [0.113, 0.053], [0.087, 0.079],
    [-0.087, 0.079], [-0.113, 0.053]], "rescue", 0.01, [0, 1.249, 0.397], [0, 0, 0], 0.004);
  parts.panel([[0, 0.061], [0.062, -0.046], [0, -0.021], [-0.062, -0.046]], "ivory", 0.006,
    [0, 1.245, 0.411], [0, 0, 0]);
  for (let i = 0; i < 4; i++) parts.box([0.205, 0.013, 0.021], [0, 1.044 + i * 0.03, 0.399], "webbing", [0.36, 0, 0]);
  parts.box([0.212, 0.026, 0.014], [0, 1.388, 0.363], "slate");
  parts.box([0.098, 0.011, 0.008], [-0.041, 1.388, 0.373], "cool");
  parts.box([0.035, 0.011, 0.008], [0.072, 1.388, 0.373], "amber");
  for (const side of [-1, 1]) {
    parts.box([0.045, 0.251, 0.018], [side * 0.176, 1.193, 0.366], "webbing");
    parts.box([0.016, 0.14, 0.01], [side * 0.176, 1.22, 0.378], "cool");
    for (const y of [1.063, 1.324])
      parts.box([0.052, 0.023, 0.028], [side * 0.176, y, 0.371], "slate");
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
    profile([[0.091, -0.359, 0.5], [0.107, -0.312, 0.88]], 1.09, "canvas");
    profile([[0.107, -0.312], [0.111, -0.28]], 1.09, "rescue");
    profile([[0.111, -0.28, 0.85], [0.114, -0.256, 1, side * 0.06], [0.108, -0.235, 0.58, -side * 0.09],
      [0.116, -0.218, 0.93, -side * 0.06], [0.118, -0.134], [0.101, 0.028, 0.5]], 1.09, "canvas");
    parts.box([0.063, 0.16, 0.136], [side * 0.096, -0.186, 0], "frost");
    parts.box([0.014, 0.032, 0.119], [side * 0.13, -0.14, 0], "slate");
    parts.flush(hip);
    shell([0, 0, 0], [0.109, 0.101, 0.113], "seal");
    shell([0, 0, -0.081], [0.094, 0.094, 0.077], "slate", 8);
    profile([[0.094, -0.231, 0.7], [0.097, -0.21], [0.093, -0.196, 0.66, side * 0.06],
      [0.105, -0.171, 0.94, side * 0.11], [0.106, -0.111], [0.097, -0.083, 0.46],
      [0.099, -0.041, 0.5]], 1.06, "canvas");
    profile([[0.1, -0.263], [0.094, -0.231]], 1.06, "rescue");
    profile([[0.087, -0.316], [0.1, -0.263]], 1.06, "seal");
    parts.flush(knee);
    fieldBoot(parts);
    parts.flush(boot);
    shell([0, 0, 0], [0.128, 0.123, 0.138], "rescue", 12);
    profile([[0.105, -0.109], [0.103, -0.058]], 1.05, "pearl");
    profile([[0.102, -0.143], [0.105, -0.109]], 1.05, "slate");
    profile([[0.09, -0.241, 0.58], [0.105, -0.211, 0.93], [0.1, -0.177, 1],
      [0.102, -0.143, 0.72]], 1.05, "canvas");
    profile([[0.086, -0.331], [0.094, -0.31], [0.09, -0.241]], 1.05, "seal");
    profile([[0.082, -0.459, 0.8], [0.092, -0.418], [0.086, -0.331, 0.69]], 1.05, "frost");
    profile([[0.08, -0.487], [0.082, -0.459]], 1.05, "rescue");
    profile([[0.003, -0.67], [0.063, -0.646], [0.084, -0.592], [0.08, -0.487]], 1.05, "seal");
    shell([-side * 0.053, -0.549, -0.069], [0.04, 0.068, 0.036], "slate", 8);
    parts.flush(shoulder);
  }
  // The fabric and hard fittings use the same batch. Retain the dedicated
  // clearcoat only on the visor, leaving the textile diffuse in strong light.
  astronaut.traverse(part => {
    if (part instanceof THREE.Mesh && part.material.type === "MeshStandardMaterial") {
      part.material.roughness = 0.67;
      part.material.metalness = 0.04;
    }
  });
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
