import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const ENGINE_X = 0.49;
export const ENGINE_Y = 0.025;

/** Integrate both ion jets in one additive draw. The cylinders only bound
 * the rays. Dense cores, shock cells and the blue envelope occupy their
 * interiors, so a rear view can see down the full length of each plume. */
export function createExhaust() {
  const exhaust = new THREE.Group();
  exhaust.name = "Twin ion exhaust";
  exhaust.position.z = 0.538;
  exhaust.scale.z = 0.42;
  const radius = 0.145;
  const bounds = [-1, 1].map(side => new THREE.CylinderGeometry(radius, radius, 1, 16)
    .rotateX(Math.PI / 2).translate(side * ENGINE_X, ENGINE_Y, 0.5));
  const geometry = mergeGeometries(bounds)!;
  bounds.forEach(part => part.dispose());
  geometry.deleteAttribute("normal");
  geometry.deleteAttribute("uv");
  const uniforms = { time: { value: 0 }, power: { value: exhaust.scale.z } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 point, ray;
      void main() {
        point = position - vec3(sign(position.x) * ${ENGINE_X}, ${ENGINE_Y}, 0.0);
        ray = position - inverse(modelViewMatrix)[3].xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 point, ray;
      uniform float time, power;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 dir = normalize(ray);
        float a = max(0.000001, dot(dir.xy, dir.xy));
        float b = dot(point.xy, dir.xy);
        float c = dot(point.xy, point.xy) - ${radius * radius};
        float edge = (sqrt(max(0.0, b * b - a * c)) - b) / a;
        float cap = (dir.z > 0.0 ? 1.0 - point.z : point.z) / max(0.00001, abs(dir.z));
        float path = max(0.0, min(cap, edge));
        float energy = smoothstep(0.1, 1.8, power);
        float phase = 0.35 * sin(time * 7.0);
        vec3 light = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          vec3 p = point + dir * (path * (float(i) + 0.5) / 8.0);
          float z = clamp(p.z, 0.0, 1.0);
          float shock = 0.5 + 0.5 * cos(z * 43.0 - phase);
          float r2 = dot(p.xy, p.xy) * (1.0 + z * 1.9);
          float halo = exp2(-400.0 * r2);
          float core = exp2(-(1450.0 + shock * 490.0) * r2);
          float wake = 0.92 + 0.08 * sin(z * 76.0 - time * 23.0 + p.x * 70.0);
          float hot = (0.5 + shock * shock * 1.7) * wake;
          light += (1.0 - z) * (1.0 - z * 0.74) *
            (vec3(0.025, 0.30, 1.05) * halo + vec3(0.72, 1.95, 2.9) * core * hot);
        }
        // Path length in the stretched jet is longer when seen head-on.
        float depth = path * length(vec3(dir.xy, dir.z * power));
        light *= (1.12 + 0.48 * energy) * min(depth, 0.22);
        if (dir.z < -0.001) {
          float radius = length(point.xy - dir.xy * (point.z / dir.z));
          float throat = 1.0 - smoothstep(0.035, 0.059, radius);
          float ring = 1.0 - smoothstep(0.002, 0.008, abs(radius - 0.075));
          light += vec3(0.37, 1.2, 2.45) * (ring + 1.8 * throat)
            * (0.88 + 0.25 * energy + phase * 0.08) * smoothstep(0.2, 0.7, -dir.z);
        }
        gl_FragColor = vec4(light, 1.0);
      }`,
  });
  exhaust.add(new THREE.Mesh(geometry, material));
  const updateEngines = (elapsed: number) => {
    uniforms.time.value = elapsed;
    uniforms.power.value = exhaust.scale.z;
  };
  return { exhaust, updateEngines };
}
