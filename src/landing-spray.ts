import * as THREE from "three";

const highCount = 128, ultraCount = 224;
const vertical = new THREE.Vector3(0, 1, 0);

/** The first 128 lanes are a complete distribution. Ultra adds mostly
 * individual droplets and grains, so the veil stays translucent. */
function sprayGeometry() {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([
    -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
  ], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const lanes = new Float32Array(4 * ultraCount), shapes = new Float32Array(4 * ultraCount);
  let seed = 0x3a4b1587;
  const random = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  for (let i = 0; i < ultraCount; i++) {
    const fine = i % (i < highCount ? 2 : 4) !== 0;
    const angle = i * 2.39996323 + random() * 0.35;
    lanes.set([angle % (2 * Math.PI), random(), random(), random()], i * 4);
    shapes.set([random(), random(), random(), Number(fine)], i * 4);
  }
  geometry.setAttribute("lane", new THREE.InstancedBufferAttribute(lanes, 4));
  geometry.setAttribute("shape", new THREE.InstancedBufferAttribute(shapes, 4));
  // CPU bounds must include shader motion, wind drift and the full extent
  // of each parcel. A cockpit looking up can cull the whole batch.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 30);
  return geometry;
}

/** Metre-scale downwash at the foot of the lander. The parent owns both
 * the ground anchor and the atmospheric noise texture. */
export class LandingSpray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  constructor(atmosphericField: THREE.Data3DTexture) {
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: true,
      uniforms: {
        sprayField: { value: atmosphericField },
        spraySun: { value: new THREE.Vector3() },
        sprayLight: { value: 0 }, sprayKind: { value: 0 },
        sprayTime: { value: 0 }, sprayHeight: { value: 0 }, sprayStrength: { value: 0 },
      },
      vertexShader: /* glsl */ `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 lane, shape;
        uniform vec3 spraySun;
        uniform float sprayKind, sprayTime, sprayLight, sprayHeight, sprayStrength;
        varying vec4 parcel, tint, field;
        void main() {
          bool water = sprayKind < 1.5, dust = sprayKind > 2.5;
          bool fine = shape.w > 0.5;
          // Whole cycles over 64 seconds keep the clock precise in long
          // voyages. Every trajectory starts and ends at zero opacity.
          float cycles = floor((water ? 55.0 : dust ? 32.0 : 39.0) + 26.0 * lane.z);
          float age = fract(sprayTime * cycles + lane.y + sprayKind * shape.x);
          float envelope = smoothstep(0.0, 0.15, age) * (1.0 - smoothstep(0.47, 1.0, age));
          float bend = sin(lane.x * 3.0 + sprayTime * 6.2831853 * 11.0);
          float angle = lane.x + 0.14 * bend + (shape.y - 0.5) * age * 0.37;
          vec2 radial = vec2(cos(angle), sin(angle));
          float travel = age * (1.46 - 0.46 * age);
          float start = 2.4 + 3.3 * lane.w + sprayHeight * 2.2;
          float radius = mix(start, 11.0 + 6.8 * shape.z, travel);
          float rise = (0.23 + shape.x * shape.x) * (water ? 2.15 : dust ? 1.15 : 1.88);
          float lift = 0.09 + 4.0 * rise * age * (1.0 - age);
          if (!water && !fine) lift += age * (dust ? 0.77 : 0.44);
          // The exhaust dominates near the ship. Crosswind takes over as
          // the snow, spray or sand disperses, strongest on the ice world.
          vec2 wind = water ? vec2(0.8, -0.6) : dust ? vec2(-1.8, -0.5) : vec2(2.9, 1.4);
          vec2 drift = radial * radius + wind * age * age * (0.75 + 0.5 * shape.y);
          vec3 point = vec3(drift.x, lift, drift.y);
          vec3 center = (modelViewMatrix * vec4(point, 1.0)).xyz;
          float fade = smoothstep(2.5, 8.0, -center.z);
          if (fade <= 0.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          // Align each volume with its trajectory. Project its silhouette
          // by facing the eye in unit-sphere space, then undoing the scale.
          // The depth of the tilted section lets nearby terrain occlude it.
          float slope = 4.0 * rise * (1.0 - 2.0 * age) / max(radius - start + 5.0, 7.0);
          vec3 path = normalize(vec3(radial.x, slope, radial.y));
          vec3 across = vec3(radial.y, 0.0, -radial.x);
          vec3 upright = cross(path, across);
          mat3 axes = mat3(modelViewMatrix) * mat3(path, across, upright);
          vec3 radii = fine
            ? vec3(water ? 0.28 : 0.14, 0.06, 0.064) * (0.58 + 0.85 * shape.y)
            : vec3(2.95 + 1.5 * shape.y, 1.22 + 0.85 * lane.w, dust ? 1.42 : 1.24)
              * (0.72 + 0.75 * age);
          vec3 eye = normalize((-center * axes) / radii);
          vec3 basis = abs(eye.z) > 0.98 ? vec3(0,1,0) : vec3(0,0,1);
          vec3 x = normalize(cross(basis, eye));
          vec3 local = x * position.x + cross(eye, x) * position.y;
          vec3 offset = local * radii;
          gl_Position = projectionMatrix * vec4(center + axes * offset, 1.0);
          parcel = vec4(local, lift + path.y * offset.x + upright.y * offset.z);
          field = vec4((57.0 * lane.yzw + local * vec3(2.1, 1.7, 2.9)
            + age * vec3(-1.2, 0.75, 1.8)) / 64.0, shape.w);
          float facing = max(0.0, dot(normalize(center), mat3(viewMatrix) * spraySun));
          float rim = facing * facing * facing * facing;
          vec3 mineral = water ? vec3(0.48, 0.72, 0.80) :
            dust ? vec3(0.74, 0.39, 0.19) : vec3(0.71, 0.84, 0.97);
          vec3 light = mineral * (0.018 + sprayLight * (0.64 + 1.55 * rim));
          float opacity = fine ? (dust ? 0.48 : 0.66) : (dust ? 0.41 : 0.46);
          tint = vec4(light, opacity * sprayStrength * envelope * fade * (0.65 + 0.5 * shape.y));
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <logdepthbuf_pars_fragment>
        uniform highp sampler3D sprayField;
        varying vec4 parcel, tint, field;
        void main() {
          float edge = 1.0 - dot(parcel.xyz, parcel.xyz);
          if (edge <= 0.0 || parcel.w <= 0.0) discard;
          float alpha = tint.a * edge * edge * smoothstep(0.0, 0.18, parcel.w);
          if (field.w < 0.5) {
            float drift = textureLod(sprayField, field.xyz, 0.0).r;
            float wisp = textureLod(sprayField, field.zxy * 3.65 + drift * 0.017, 0.0).r;
            alpha *= smoothstep(0.15, 0.74, mix(drift, wisp, 0.35));
          }
          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(tint.rgb, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(sprayGeometry(), material);
    this.mesh.name = "landing-spray";
    this.mesh.visible = false;
    this.mesh.renderOrder = -10;
  }

  update(kind: number, level: number, elapsed: number, strength: number, heightM: number,
    up: THREE.Vector3, sun: THREE.Vector3, daylight: number): void {
    const mesh = this.mesh;
    mesh.visible = level >= 1 && kind >= 1 && kind <= 3 && strength > 0;
    if (!mesh.visible) return;
    mesh.geometry.instanceCount = level >= 2 ? ultraCount : highCount;
    mesh.quaternion.setFromUnitVectors(vertical, up);
    const uniforms = mesh.material.uniforms;
    uniforms.spraySun.value.copy(sun);
    uniforms.sprayKind.value = kind;
    uniforms.sprayLight.value = daylight;
    uniforms.sprayTime.value = (elapsed % 64) / 64;
    uniforms.sprayHeight.value = THREE.MathUtils.clamp(heightM / 36, 0, 1);
    uniforms.sprayStrength.value = strength * (level >= 2 ? 0.80 : 1);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
