import * as THREE from "three";
import { cloneHullFinish } from "./hull-geometry.ts";
import { ShipPanels } from "./ship-finish.ts";
import { createExhaust, ENGINE_X, ENGINE_Y } from "./ship-exhaust.ts";
import { LANDING_STRUTS, PAD_HALF_LENGTH, PAD_HALF_WIDTH } from "./landing-gear.ts";

export const SHIP_LENGTH_KM = 10;
type Point = [number, number, number];
type Paint = Parameters<ShipPanels["add"]>[1];
type HullSection = { z: number; width: number; top: number; bottom: number };
const hullSections: HullSection[] = [
  { z: -0.77, width: 0.018, top: 0.014, bottom: 0.018 },
  { z: -0.65, width: 0.082, top: 0.068, bottom: 0.05 },
  { z: -0.45, width: 0.14, top: 0.12, bottom: 0.092 },
  { z: -0.22, width: 0.177, top: 0.158, bottom: 0.13 },
  { z: 0.05, width: 0.19, top: 0.155, bottom: 0.145 },
  { z: 0.28, width: 0.173, top: 0.13, bottom: 0.135 },
  { z: 0.47, width: 0.133, top: 0.095, bottom: 0.105 },
];

/** Each panel joins two elliptical stations. Only angular subdivisions affect
 * curvature; intermediate rows along these straight generators are redundant. */
function hullPanel(first: HullSection, last: HullSection, from: number, to: number, inset = 0) {
  const positions: number[] = [], indices: number[] = [];
  const columns = inset ? 6 : 40;
  for (let i = 0; i <= columns; i++) {
    const theta = THREE.MathUtils.lerp(from, to, i / columns);
    const vertical = Math.cos(theta);
    for (const s of [first, last]) {
      const height = vertical >= 0 ? s.top : s.bottom;
      positions.push(Math.sin(theta) * (s.width + inset), vertical * (height + inset), s.z);
    }
    const k = i * 2;
    if (i < columns) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function fuselage(parts: ShipPanels) {
  for (let section = 0; section < hullSections.length - 1; section++) {
    const start = hullSections[section], end = hullSections[section + 1];
    parts.add(hullPanel(start, end, 0, Math.PI * 2), "graphite");
    const first = { ...start, z: start.z + 0.002 };
    const last = { ...end, z: end.z - 0.002 };
    for (let sector = 0; sector < 8; sector++) {
      const band = Math.min(sector, 7 - sector);
      const paint = band === 3 ? "frame" : band === 2 ? "slate"
        : section === 0 ? "rescue" : band === 1 && section % 2 ? "frost" : "pearl";
      parts.add(hullPanel(first, last, sector * Math.PI / 4 + 0.015, (sector + 1) * Math.PI / 4 - 0.015, 0.003), paint);
    }
  }
  parts.add(new THREE.CircleGeometry(0.018, 16), "frame", [0, 0, -0.77], [0, Math.PI, 0]);
  parts.box([0.095, 0.027, 0.62], [0, -0.143, 0.025], "frame");
  parts.box([0.036, 0.012, 0.48], [0, -0.16, 0.045], "rescue");

  // A recessed boarding hatch, louvres and clearance lights break up the aft plate.
  const rearScale: Point = [1, 0.76, 1];
  parts.add(new THREE.CircleGeometry(0.136, 40), "graphite", [0, -0.004, 0.471], [0, 0, 0], rearScale);
  parts.add(new THREE.RingGeometry(0.109, 0.134, 40), "frost", [0, -0.004, 0.474], [0, 0, 0], rearScale);
  parts.add(new THREE.RingGeometry(0.098, 0.108, 32), "frame", [0, -0.004, 0.476], [0, 0, 0], rearScale);
  parts.box([0.137, 0.081, 0.02], [0, -0.006, 0.485], "steel");
  parts.box([0.124, 0.067, 0.01], [0, -0.006, 0.497], "graphite");
  for (let i = 0; i < 5; i++)
    parts.box([0.109, 0.005, 0.009], [0, -0.03 + i * 0.012, 0.504], "frame", [0.27, 0, 0]);
  parts.box([0.072, 0.009, 0.006], [0, 0.054, 0.484], "cool");

  // Recessed carbon-fibre canopy sill with a curved anti-glare spine.
  parts.add(new THREE.SphereGeometry(1, 32, 12), "graphite", [0, 0.127, -0.287],
    [-0.095, 0, 0], [0.133, 0.072, 0.254]);
  // End the glass inside the solid sill. The buried underside would be
  // shaded and included in camera ray tests even when it cannot be seen.
  parts.add(new THREE.SphereGeometry(1, 40, 12, 0, Math.PI * 2, 0, 2.05), "visor", [0, 0.162, -0.284],
    [-0.105, 0, 0], [0.114, 0.096, 0.231]);
  parts.rib([[0, 0.142, -0.515], [0, 0.215, -0.437], [0, 0.259, -0.28],
    [0, 0.252, -0.16], [0, 0.185, -0.053]], 0.005, "steel");
  for (const side of [-1, 1]) {
    parts.rib([[0, 0.14, -0.525], [side * 0.099, 0.161, -0.42], [side * 0.121, 0.163, -0.28],
      [side * 0.105, 0.175, -0.13], [side * 0.034, 0.178, -0.056]], 0.009, "frost");
    parts.rib([[side * 0.115, 0.177, -0.186], [side * 0.08, 0.232, -0.18],
      [0, 0.257, -0.175]], 0.006, "brass");
    parts.box([0.044, 0.032, 0.192], [side * 0.159, 0.07, -0.069], "rescue", [0, 0, -side * 0.36]);
    parts.box([0.029, 0.022, 0.092], [side * 0.125, 0.134, -0.217], "frame", [0, 0, -side * 0.36]);
    parts.box([0.019, 0.009, 0.075], [side * 0.13, 0.146, -0.217], "cool");
    parts.box([0.026, 0.024, 0.074], [side * 0.066, 0.038, -0.589], "frame");
    parts.box([0.021, 0.012, 0.004], [side * 0.066, 0.039, -0.628], "white");
    parts.box([0.021, 0.03, 0.015], [side * 0.109, -0.004, 0.483], "rescue");
    parts.box([0.007, 0.021, 0.006], [side * 0.109, -0.004, 0.494], "hot");

    // Raised shoulder fairings and two long service rails trace the fuselage taper.
    parts.box([0.049, 0.043, 0.306], [side * 0.106, 0.111, 0.157], "frame", [0.08, -side * 0.06, -side * 0.3]);
    parts.box([0.026, 0.012, 0.217], [side * 0.112, 0.134, 0.142], "rescue", [0.08, -side * 0.06, -side * 0.3]);
    parts.box([0.024, 0.014, 0.032], [side * 0.107, 0.126, 0.28], "cool", [0.08, 0, -side * 0.3]);
  }
  parts.box([0.139, 0.034, 0.356], [0, 0.137, 0.174], "graphite", [0.102, 0, 0]);
  for (let i = 0; i < 6; i++)
    parts.box([0.116, 0.007, 0.018], [0, 0.17 - i * 0.0055, 0.04 + i * 0.054], "steel", [0.16, 0, 0]);
  parts.box([0.039, 0.02, 0.413], [0, 0.166, 0.16], "ivory", [0.104, 0, 0]);
  parts.box([0.016, 0.005, 0.23], [0, 0.181, 0.131], "rescue", [0.104, 0, 0]);
  parts.box([0.09, 0.035, 0.081], [0, 0.113, 0.382], "rescue", [0.14, 0, 0]);
}

function wing(parts: ShipPanels, side: number) {
  const plate = (points: number[][], y: number, paint: Paint, depth = 0.015, bevel = 0.002) =>
    parts.panel(points.map(([x, z]) => [side * x, z]), paint, depth, [0, y, 0], [Math.PI / 2, 0, 0], bevel);
  plate([[0.12, -0.304], [0.98, 0.105], [0.999, 0.20], [0.909, 0.405],
    [0.655, 0.348], [0.54, 0.287], [0.142, 0.302]], -0.005, "frame", 0.039, 0.006);
  plate([[0.145, -0.27], [0.438, -0.131], [0.429, 0.211], [0.16, 0.258]], 0.018, "pearl", 0.029);
  plate([[0.169, -0.243], [0.387, -0.135], [0.302, -0.073], [0.171, -0.128]], 0.022, "frost", 0.005, 0.001);
  plate([[0.16, 0.272], [0.424, 0.222], [0.419, 0.281], [0.175, 0.284]], 0.008, "slate");
  // Split outboard flaps, registration stripes and navigation pods.
  plate([[0.56, -0.064], [0.965, 0.132], [0.888, 0.274], [0.561, 0.198]], 0.011, "pearl", 0.021);
  plate([[0.604, 0.218], [0.898, 0.287], [0.87, 0.375], [0.659, 0.324], [0.605, 0.293]], 0.009, "frost");
  plate([[0.688, 0.002], [0.814, 0.062], [0.767, 0.245], [0.646, 0.216]], 0.016, "rescue", 0.004, 0.001);
  plate([[0.826, 0.068], [0.849, 0.079], [0.802, 0.254], [0.779, 0.248]], 0.016, "slate", 0.004, 0);
  plate([[0.644, 0.233], [0.764, 0.261], [0.743, 0.342], [0.66, 0.321], [0.625, 0.303]], 0.013, "rescue", 0.004, 0);
  plate([[0.708, 0.057], [0.769, 0.164], [0.72, 0.14], [0.671, 0.169]], 0.019, "ivory", 0.003, 0);
  plate([[0.916, 0.087], [0.985, 0.125], [1.002, 0.225], [0.921, 0.422],
    [0.854, 0.395], [0.912, 0.225]], 0.026, "graphite", 0.059);
  parts.box([0.032, 0.044, 0.232], [side * 0.953, 0.021, 0.206], "steel", [0, -side * 0.20, 0]);
  parts.box([0.02, 0.015, 0.163], [side * 0.954, 0.048, 0.199], side < 0 ? "port" : "starboard", [0, -side * 0.2, 0]);
  parts.box([0.035, 0.012, 0.024], [side * 0.895, 0.015, 0.403], "white", [0, -side * 0.2, 0]);
  parts.box([0.08, 0.013, 0.026], [side * 0.28, -0.013, 0.291], "cool");
  // The graphite radiator bed sits in the wing root, below parallel metal fins.
  parts.box([0.145, 0.018, 0.222], [side * 0.302, 0.024, 0.108], "graphite");
  // A shallow fin angle leaves air gaps legible from the low aft camera.
  for (let vent = 0; vent < 5; vent++)
    parts.box([0.112, 0.005, 0.016], [side * 0.302, 0.036, 0.017 + vent * 0.045], "steel", [0.11, 0, 0]);
  for (const edge of [-1, 1])
    parts.box([0.01, 0.009, 0.215], [side * 0.302 + edge * 0.065, 0.036, 0.108], "frame");
  for (const [x, z] of [[0.23, -0.15], [0.35, -0.109], [0.611, 0.045], [0.866, 0.153], [0.818, 0.318]]) {
    parts.add(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 6), "frame", [side * x, x < 0.46 ? 0.024 : z > 0.3 ? 0.013 : 0.015, z]);
  }
}

function drive(parts: ShipPanels, side: number) {
  const x = side * ENGINE_X, y = ENGINE_Y;
  const center: Point = [x, y, 0];
  // Lipped intake, recessed turbine and a four-stage ceramic nacelle.
  parts.sleeve(center, [[0.067, -0.13], [0.079, -0.171], [0.087, -0.17],
    [0.1, -0.106], [0.112, 0.404], [0.1, 0.507]], "frame");
  parts.ring(0.083, 0.006, [x, y, -0.17], "steel");
  parts.add(new THREE.CircleGeometry(0.071, 32), "graphite", [x, y, -0.133], [0, Math.PI, 0]);
  for (let blade = 0; blade < 12; blade++) {
    const a = blade * Math.PI / 6;
    parts.box([0.009, 0.047, 0.012], [x + Math.sin(a) * 0.044, y + Math.cos(a) * 0.044, -0.142],
      "steel", [0, 0, -a + 0.38]);
  }
  parts.add(new THREE.SphereGeometry(1, 10, 6), "brass", [x, y, -0.149], [0, 0, 0], [0.023, 0.023, 0.025]);
  parts.sleeve(center, [[0.09, -0.164], [0.099, -0.14], [0.104, -0.08]], "rescue");
  parts.sleeve(center, [[0.104, -0.072], [0.108, -0.06], [0.112, 0.055], [0.109, 0.069]], "ivory");
  parts.sleeve(center, [[0.109, 0.079], [0.114, 0.088], [0.118, 0.315], [0.11, 0.326]], "frost");
  parts.sleeve(center, [[0.11, 0.338], [0.122, 0.354], [0.123, 0.421], [0.112, 0.43]], "pearl");
  parts.ring(0.115, 0.006, [x, y, 0.095], "steel");
  for (let rail = 0; rail < 8; rail++) {
    const angle = rail * Math.PI / 4;
    parts.box([0.021, 0.013, 0.181], [x + Math.sin(angle) * 0.115, y + Math.cos(angle) * 0.115, 0.209],
      "slate", [0, 0, -angle]);
  }
  // Inward-facing bell folds back to the luminous throat. The outer turbine
  // shroud is segmented, with a narrow amber inspection band under each lip.
  parts.sleeve(center, [[0.104, 0.404], [0.113, 0.443], [0.106, 0.561],
    [0.095, 0.568], [0.076, 0.519], [0.05, 0.506]], "graphite");
  parts.ring(0.107, 0.008, [x, y, 0.463], "brass");
  parts.ring(0.104, 0.009, [x, y, 0.568], "steel", 5);
  // The emissive throat lives in the exhaust pass. With the engines shut
  // down the aperture, igniter and heat-stained inner lip remain visible.
  parts.ring(0.082, 0.005, [x, y, 0.54], "brass");
  parts.add(new THREE.CircleGeometry(0.076, 32), "graphite", [x, y, 0.521]);
  parts.add(new THREE.RingGeometry(0.044, 0.056, 32), "frame", [x, y, 0.522]);
  parts.add(new THREE.RingGeometry(0.019, 0.029, 24), "steel", [x, y, 0.523]);
  parts.add(new THREE.CircleGeometry(0.011, 16), "brass", [x, y, 0.524]);
  for (let fin = 0; fin < 12; fin++) {
    const angle = fin * Math.PI / 6;
    parts.box([0.028, 0.02, 0.096], [x + Math.sin(angle) * 0.113, y + Math.cos(angle) * 0.113, 0.498],
      fin % 3 === 0 ? "steel" : "frame", [0, 0, -angle]);
    parts.box([0.018, 0.012, 0.004], [x + Math.sin(angle) * 0.113, y + Math.cos(angle) * 0.113, 0.546],
      fin % 3 === 0 ? "hot" : "brass", [0, 0, -angle]);
  }
  // Outward-canted twin tails maintain a legible silhouette from directly aft.
  const fin = (points: number[][], width: number, paint: Paint) => {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    const profile = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    profile.translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
    parts.add(profile, paint, [x, 0.121, 0.226], [0, 0, -side * 0.43]);
  };
  fin([[-0.157, 0], [0.038, 0.191], [0.142, 0.191], [0.173, 0.032], [0.136, 0]], 0.024, "frame");
  fin([[-0.112, 0.019], [0.039, 0.17], [0.122, 0.17], [0.152, 0.024]], 0.03, "pearl");
  fin([[0.003, 0.131], [0.044, 0.175], [0.126, 0.175], [0.136, 0.131]], 0.033, "rescue");
  fin([[0.052, 0.078], [0.074, 0.097], [0.149, 0.097], [0.155, 0.078]], 0.034, "slate");
  parts.box([0.012, 0.009, 0.071], [x + side * 0.081, 0.298, 0.314], "cool", [0, 0, -side * 0.43]);
}

function landingGear(parts: ShipPanels) {
  const gear = new THREE.Group();
  gear.name = "Hydraulic landing gear";
  const up = new THREE.Vector3(0, 1, 0);
  const pad = [[-0.044, -PAD_HALF_LENGTH], [0.044, -PAD_HALF_LENGTH], [PAD_HALF_WIDTH, -0.062], [PAD_HALF_WIDTH, 0.062],
    [0.044, PAD_HALF_LENGTH], [-0.044, PAD_HALF_LENGTH], [-PAD_HALF_WIDTH, 0.062], [-PAD_HALF_WIDTH, -0.062]];
  for (const [x, z] of LANDING_STRUTS) {
    parts.box([0.079, 0.109, 0.094], [x, -0.1, z], "frame");
    parts.add(new THREE.CylinderGeometry(0.029, 0.032, 0.105, 12, 1, true), "steel", [x, -0.19, z]);
    parts.add(new THREE.CylinderGeometry(0.019, 0.019, 0.149, 12, 1, true), "brass", [x, -0.294, z]);
    parts.add(new THREE.CylinderGeometry(0.037, 0.033, 0.028, 12), "rescue", [x, -0.234, z]);
    parts.add(new THREE.CylinderGeometry(0.03, 0.036, 0.037, 12), "frame", [x, -0.35, z]);
    for (const side of [-1, 1]) {
      // Splay the stays across both axes, from the lower collar to separate
      // airframe mounts. Each sleeve overlaps its piston at the centre.
      const lower = new THREE.Vector3(x + side * 0.016, -0.341, z + side * 0.012);
      const mount = new THREE.Vector3(x + side * 0.076, -0.094, z + side * 0.071);
      const axis = mount.clone().sub(lower);
      const length = axis.length();
      const angle = new THREE.Quaternion().setFromUnitVectors(up, axis.normalize());
      parts.add(new THREE.CylinderGeometry(0.009, 0.009, length * 0.57, 8, 1, true).applyQuaternion(angle),
        "steel", lower.clone().lerp(mount, 0.285).toArray());
      parts.add(new THREE.CylinderGeometry(0.015, 0.013, length * 0.45, 8).applyQuaternion(angle),
        "frame", lower.clone().lerp(mount, 0.775).toArray());
      parts.box([0.044, 0.078, 0.042], [mount.x, -0.073, mount.z], "graphite");
      parts.box([0.087, 0.013, 0.013], [x, -0.376, z + side * 0.075], "amber");
      parts.box([0.029, 0.014, 0.014], [x, -0.376, z + side * 0.076], "seal");
    }
    parts.panel(pad, "steel", 0.023, [x, -0.368, z], [Math.PI / 2, 0, 0], 0.002);
    parts.box([0.103, 0.01, 0.142], [x, -0.398, z], "graphite");
  }
  parts.flush(gear);
  gear.visible = false;
  return gear;
}

function buildHull() {
  const group = new THREE.Group();
  group.name = "Voyager survey ship";
  const parts = new ShipPanels();
  fuselage(parts);
  for (const side of [-1, 1]) {
    wing(parts, side);
    drive(parts, side);
  }
  parts.flush(group);
  // Only permanent structure contributes to the 10 km / 24 m scaling contract.
  const bounds = new THREE.Box3().setFromObject(group);
  const hullLength = bounds.max.z - bounds.min.z;
  const gear = landingGear(parts);
  const landingFootOffset = -new THREE.Box3().setFromObject(gear).min.y;
  group.add(gear);
  return { group, gear, hullLength, landingFootOffset };
}

export function createShip() {
  const hull = buildHull();
  const { exhaust, updateEngines: updatePlume } = createExhaust();
  // A single vertex uniform also reaches the parked material clone. Use the
  // lamp positions to select the circuit without another pass or vertex buffer.
  const levels = new THREE.Vector3(0.4, 0.35, 0.6);
  for (const mesh of hull.group.children) {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshBasicMaterial)) continue;
    mesh.material.onBeforeCompile = shader => {
      shader.uniforms.signalLevels = { value: levels };
      shader.vertexShader = "uniform vec3 signalLevels;\n" + shader.vertexShader.replace("#include <color_vertex>",
        /* glsl */ `#include <color_vertex>
          // Aft white strobes, approach lamps and injector indicators.
          // Port red and starboard green remain steady for orientation.
          if (abs(position.x) > 0.8 && position.z > 0.36) vColor.rgb *= signalLevels.x;
          else if (position.z < -0.58 || (position.y < 0.0 && position.z < 0.34)) vColor.rgb *= signalLevels.y;
          else if (position.z > 0.54) vColor.rgb *= signalLevels.z;
        `);
    };
  }
  const updateEngines = (elapsed: number) => {
    updatePlume(elapsed);
    const pulse = Math.max(0, 1 - Math.abs(elapsed % 1.8 - 0.16) / 0.16);
    levels.set(exhaust.visible ? 0.23 + pulse * pulse * (3 - 2 * pulse) : 0.44,
      hull.gear.visible ? 1 : 0.35, exhaust.visible ? Math.min(1, 0.5 + exhaust.scale.z * 0.23) : 0.18);
  };
  hull.group.add(exhaust);
  return { ...hull, exhaust, updateEngines };
}

/** Share the immutable geometry until the scene owner disposes both layers.
 * Local surface compositing requires independent materials and no exhaust. */
export function createLander(flight?: ReturnType<typeof createShip>) {
  if (!flight) return buildHull();
  const { hullLength, landingFootOffset } = flight;
  const group = new THREE.Group();
  group.name = "Voyager surface lander";
  for (const part of flight.group.children) {
    if (part !== flight.gear && part !== flight.exhaust) group.add(part.clone());
  }
  const gear = flight.gear.clone();
  group.add(gear);
  const copies = new Map<THREE.Material, THREE.Material>();
  group.traverse(part => {
    if (!(part instanceof THREE.Mesh)) return;
    const source: THREE.Material = part.material;
    let local = copies.get(source);
    if (!local) {
      local = cloneHullFinish(source);
      copies.set(source, local);
    }
    part.material = local;
  });
  return { group, gear, hullLength, landingFootOffset };
}
