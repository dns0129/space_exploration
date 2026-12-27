import * as THREE from "three";

/** A 256 KiB, repeatable 3D lattice. Hardware interpolation supplies all
 * eight neighbours in one fetch. Colour, wind and scale vary per planet. */
let lattice: Uint8Array | undefined;
export function weatherVolume() {
  const size = 64;
  if (!lattice) {
    let seed = 6311129;
    lattice = new Uint8Array(size ** 3);
    for (let i = 0; i < lattice.length; i++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      lattice[i] = seed >>> 24;
    }
  }
  const volume = new THREE.Data3DTexture(lattice, size, size, size);
  volume.name = "atmospheric-circulation";
  volume.format = THREE.RedFormat;
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
  volume.needsUpdate = true;
  return volume;
}

/** Inertial coordinates avoid a longitude seam. The same wind field paints
 * the cloud sphere and the distant globe when the local scene takes over. */
export const weatherShader = /* glsl */ `
  uniform highp sampler3D atmosphericField;
  float weatherNoise(vec3 p) {
    vec3 f = fract(p);
    return textureLod(atmosphericField, (floor(p)+f*f*(3.0-2.0*f)+0.5)*(1.0/64.0),0.0).r;
  }
  float weatherCover(vec3 radial, float weatherKind, float seconds) {
    float ice = 1.0 - step(0.5, abs(weatherKind - 2.0));
    float dust = step(2.5,weatherKind);
    float age = seconds * 0.00018;
    float latitude = radial.y;
    vec3 p = radial * (4.6 + 1.6 * weatherKind);
    p.y *= 1.6 + ice + 0.6*dust;
    p += vec3(11.7*weatherKind + age, latitude*latitude*4.8, -age*2.3);
    float jet = weatherNoise(p * 0.76);
    float front = weatherNoise(p.yzx * 1.61 + 13.0);
    vec3 q = p + vec3(front-0.5,jet-0.5,front-jet)*1.35;
    float belt = weatherNoise(q * 2.1 + vec3(2.1,5.7,1.8));
    q += vec3(jet, belt, front)*0.28;
    float billow = weatherNoise(q*6.3);
    float wisp = weatherNoise(q*vec3(16.0,28.0,16.0) + billow*0.72);
    float veil = 0.32*jet+0.2*front+0.24*belt+0.14*billow+0.10*wisp;
    float cover = smoothstep(0.48+0.048*ice+0.076*dust,0.77,veil);
    return cover * (0.73 - 0.15*ice - 0.30*dust);
  }
`;
