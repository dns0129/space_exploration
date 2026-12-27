import * as THREE from "three";
import { mergeHullParts } from "./hull-geometry.ts";

type Point = [number, number, number];
type Finish = "ceramic" | "alloy" | "glass" | "lamp";

// RGB is baked into each panel. Painted stripes, hinges and running lights of
// different colours can share one draw and one shader per physical finish.
const palette = {
  pearl: ["ceramic", 0xe0e7e6],
  frost: ["ceramic", 0xb1c5cf],
  canvas: ["ceramic", 0xd4d9d3],
  webbing: ["ceramic", 0x7893a6],
  ivory: ["ceramic", 0xfff4da],
  rescue: ["ceramic", 0xf57524],
  amber: ["ceramic", 0xffac3c],
  slate: ["ceramic", 0x436279],
  seal: ["ceramic", 0x1c3141],
  graphite: ["alloy", 0x243242],
  frame: ["alloy", 0x53687c],
  steel: ["alloy", 0xa0b6c0],
  brass: ["alloy", 0xcf8844],
  visor: ["glass", 0x104365],
  cool: ["lamp", 0x5cceff],
  white: ["lamp", 0xdceefe],
  hot: ["lamp", 0xff7d2a],
  port: ["lamp", 0xff2919],
  starboard: ["lamp", 0x1dff94],
} as const;
type Paint = keyof typeof palette;
const inks = new Map<string, THREE.Color>();
for (const [name, [, hex]] of Object.entries(palette)) inks.set(name, new THREE.Color(hex));

/** Use the actual direct lights and shadows for the main response. A restrained
 * sky/ground reflection fills unlit metal edges, without a per-vessel cube map.
 * Strength follows the active illuminant, including occlusion by a planet. */
function makeFinish(type: Finish) {
  if (type === "lamp") {
    return new THREE.MeshBasicMaterial({
      vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2), toneMapped: false,
    });
  }
  const material = type === "glass"
    ? new THREE.MeshPhysicalMaterial({
      vertexColors: true, metalness: 0.49, roughness: 0.13, clearcoat: 0.42, clearcoatRoughness: 0.09,
    })
    : new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: type === "alloy" ? 0.65 : 0.18, roughness: type === "alloy" ? 0.33 : 0.43,
    });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", /* glsl */ `
      float sunlight = 0.0;
      #if NUM_DIR_LIGHTS > 0
        sunlight = saturate(dot(directionalLights[0].color, vec3(0.12, 0.18, 0.08)));
      #endif
      vec3 skyReflection = reflect(-geometryViewDir, normal);
      float fresnel = pow(1.0 - saturate(dot(geometryViewDir, normal)), 3.0);
      float horizon = abs(skyReflection.y + 0.18 * skyReflection.x - 0.08);
      vec3 ambient = mix(vec3(0.13, 0.19, 0.28), vec3(0.53, 0.75, 1.0),
        smoothstep(-0.24, 0.25, skyReflection.y));
      #ifdef USE_CLEARCOAT
        float highlight = 1.0 - smoothstep(0.0, 0.14, horizon);
        vec3 glint = vec3(0.35, 0.79, 1.0) * highlight
          * smoothstep(0.0, 0.9, abs(skyReflection.x));
        outgoingLight += (ambient * (0.07 + 0.7 * fresnel) + 0.38 * glint) * (0.15 + sunlight);
        outgoingLight += vec3(0.0, 0.015, 0.029);
      #else
        vec3 finish = mix(vec3(0.24), diffuseColor.rgb, metalnessFactor);
        outgoingLight += ambient * finish * (0.10 + fresnel * 0.42) * (0.28 + sunlight);
        outgoingLight += diffuseColor.rgb * (0.033 + 0.085 * sunlight);
      #endif
      #include <opaque_fragment>
    `);
  };
  return material;
}

type Part = { geometry: THREE.BufferGeometry; color: THREE.Color; shade?: (vertex: number) => number };
const origin: Point = [0, 0, 0];
const unit: Point = [1, 1, 1];

export class ShipPanels {
  private readonly finishes = new Map<Finish, THREE.Material>();
  private readonly batches = new Map<Finish, Part[]>();
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  add(geometry: THREE.BufferGeometry, paint: Paint, at: Point = origin, rotation: Point = origin,
      scale: Point = unit, shade?: (vertex: number) => number) {
    if (at !== origin || rotation !== origin || scale !== unit) {
      this.quaternion.setFromEuler(new THREE.Euler(...rotation));
      geometry.applyMatrix4(this.matrix.compose(this.position.set(...at), this.quaternion, this.scale.set(...scale)));
    }
    const type = palette[paint][0];
    let batch = this.batches.get(type);
    if (!batch) this.batches.set(type, batch = []);
    batch.push({ geometry, color: inks.get(paint)!, shade });
  }

  box(size: Point, position: Point, paint: Paint, rotation: Point = origin) {
    this.add(new THREE.BoxGeometry(...size), paint, position, rotation);
  }

  ring(radius: number, thickness: number, position: Point, paint: Paint, sides = 4) {
    this.add(new THREE.TorusGeometry(radius, thickness, sides, 32), paint, position);
  }

  /** Radii and offsets from the engine axis, ordered front to back. */
  sleeve(center: Point, profile: [number, number][], paint: Paint) {
    const points = profile.map(([r, z]) => new THREE.Vector2(r, z));
    this.add(new THREE.LatheGeometry(points, 32), paint, center, [Math.PI / 2, 0, 0]);
  }

  rib(points: Point[], radius: number, paint: Paint) {
    const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
    this.add(new THREE.TubeGeometry(curve, 16, radius, 6, false), paint);
  }

  /** Bevels catch the key light on the leading edges. Keep flat inlays cheap. */
  panel(points: number[][], paint: Paint, depth: number, at: Point, rotation: Point, bevel = 0) {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    this.add(new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1,
    }), paint, at, rotation);
  }

  flush(group: THREE.Group) {
    for (const [type, parts] of this.batches) {
      let material = this.finishes.get(type);
      if (!material) this.finishes.set(type, material = makeFinish(type));
      const geometry = mergeHullParts(parts);
      // Bake seam occlusion into the existing RGB bytes, with no extra GPU
      // attributes or fragment cost. The merge preserves input vertex order.
      if (parts.some(part => part.shade)) {
        const colors = geometry.attributes.color.array;
        let base = 0;
        for (const part of parts) {
          const count = part.geometry.attributes.position.count;
          if (part.shade) for (let i = 0; i < count; i++) {
            const light = part.shade(i);
            const offset = (base + i) * 3;
            for (let c = offset; c < offset + 3; c++) colors[c] = Math.round(colors[c] * light);
          }
          base += count;
        }
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${group.name} · ${type}`;
      group.add(mesh);
    }
    this.batches.clear();
  }
}
