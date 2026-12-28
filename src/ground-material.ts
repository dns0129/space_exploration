import * as THREE from "three";
import { BOOT_RADIUS_SQ, MAX_FOOTFALLS, RIPPLE_RADIUS_SQ } from "./ground-tracks.ts";

/**
 * One small, seamless material sampler shared by the globe and the exact
 * collision triangles. RG stores a slope, B stores the height of the grain,
 * A the distance from a cell boundary. It never displaces collision vertices.
 */
export function createGroundGrain() {
  const size = 256, mask = size - 1;
  const samples = new Float32Array(size * size);
  const channels = new Uint8Array(size * size * 4);
  let seed = 0x9ce1d19;
  const random = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const smooth = (x: number) => x * x * (3 - 2 * x);
  const byte = (x: number) => Math.min(255, Math.max(0, Math.round(x * 255)));
  // Each nested lattice wraps exactly, including the derivative at the edges.
  for (let n = 4, weight = 0.56; n <= size; n *= 2, weight *= 0.62) {
    const grid = Float32Array.from({ length: n * n }, () => random() - 0.5);
    const wrap = n - 1;
    for (let y = 0; y < size; y++) {
      const t = y * n / size, row = Math.floor(t), v = smooth(t - row);
      const lo = row * n, hi = ((row + 1) & wrap) * n;
      for (let x = 0; x < size; x++) {
        const s = x * n / size, a = Math.floor(s), b = (a + 1) & wrap, u = smooth(s - a);
        const lower = grid[lo + a] + u * (grid[lo + b] - grid[lo + a]);
        const upper = grid[hi + a] + u * (grid[hi + b] - grid[hi + a]);
        samples[y * size + x] += weight * (lower + v * (upper - lower));
      }
    }
  }
  const cells = 8;
  const jitter = Float32Array.from({ length: cells * cells * 2 }, () => 0.07 + random() * 0.86);
  for (let y = 0; y < size; y++) {
    const down = ((y - 1) & mask) * size, up = ((y + 1) & mask) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = samples[y * size + ((x + 1) & mask)] - samples[y * size + ((x - 1) & mask)];
      const dy = samples[up + x] - samples[down + x];
      const px = x * cells / size, py = y * cells / size;
      let nearest = 8, second = 8;
      for (let cy = Math.floor(py) - 1; cy <= Math.floor(py) + 1; cy++) {
        for (let cx = Math.floor(px) - 1; cx <= Math.floor(px) + 1; cx++) {
          const k = ((cy & (cells - 1)) * cells + (cx & (cells - 1))) * 2;
          const ax = cx + jitter[k] - px, ay = cy + jitter[k + 1] - py;
          const d = ax * ax + ay * ay;
          if (d < nearest) { second = nearest; nearest = d; }
          else if (d < second) second = d;
        }
      }
      channels[4 * i] = byte(0.5 + dx * 6.4);
      channels[4 * i + 1] = byte(0.5 + dy * 6.4);
      channels[4 * i + 2] = byte(0.5 + samples[i]);
      channels[4 * i + 3] = byte((Math.sqrt(second) - Math.sqrt(nearest)) * 1.55);
    }
  }
  const grain = new THREE.DataTexture(channels, size, size);
  grain.name = "surface-slope-grain";
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.anisotropy = 2;
  grain.needsUpdate = true;
  return grain;
}

export function groundMaterialKind(id: string) {
  return id === "miller" ? 1 : id === "mann" ? 2 : id === "edmunds" ? 3 : 0;
}

/** Keep the walking mesh and the rest of the globe identical while the map loads. */
export function groundFallbackShade(heightKm: number) {
  return 0.72 + Math.min(heightKm * 1.2, 0.65);
}

/** RepeatWrapping filters across the meridian, but the implicit derivative
 * across U = 1/0 still selects the coarsest mip. Use the short arc in U
 * for both screen axes and preserve the actual north-south footprint. */
export const groundMapSampling = /* glsl */ `
  vec2 groundCoordinates(vec3 direction) {
    vec3 p = normalize(direction);
    // At the first 8K texel near a pole p.y can round to +/-1, even
    // though the horizontal component still resolves the latitude.
    float r = length(p.xz);
    float longitude = r < 1e-8 ? 0.5 : fract(atan(p.z, -p.x) / 6.28318530718);
    return vec2(longitude, 0.5 + atan(p.y, max(r, 1e-8)) / 3.14159265359);
  }
  vec4 sampleGroundMap(sampler2D sourceMap, vec3 direction) {
    vec2 uv = groundCoordinates(direction);
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x + 0.5);
    dy.x -= floor(dy.x + 0.5);
    return textureGrad(sourceMap, uv, dx, dy);
  }
`;

export const groundGrainUniforms = /* glsl */ `
  uniform vec3 fieldEast, fieldNorth;
  uniform vec2 fieldOffset;
  uniform sampler2D fieldGrain;
  uniform float fieldTime, fieldClose, fieldDay;
  #if GROUND_KIND == 1
    uniform float fieldShadowAngle;
    uniform int fieldReflections;
    uniform vec4 fieldExplorer;
  #endif
  #if GROUND_KIND > 0
    uniform vec2 fieldRegionOffset;
    uniform vec4 fieldWash;
    uniform int trailCount;
    uniform vec4 trailBounds;
    uniform vec4 trailFeet[${MAX_FOOTFALLS}];
    uniform float trailAges[${MAX_FOOTFALLS}];
  #endif
`;

/** Meter-space coordinates are phase-locked on floating-origin shifts.
 * All frequencies are integer multiples of 1/2048; the double-precision
 * anchor offset can therefore wrap every 2048 m with no visible jump.
 */
export const groundGrainColour = /* glsl */ `
  float groundDistance = length(groundPosition - groundCamera);
  float fieldWeight = fieldClose * (1.0 - smoothstep(7200.0, 22000.0, groundDistance));
  vec2 fieldSlope = vec2(0.0);
  float fieldGloss = 0.0;
  float crest = 0.0;
  vec2 fieldPoint = vec2(dot(groundPosition, fieldEast), dot(groundPosition, fieldNorth));
  if (fieldWeight > 0.001) {
    vec2 p = fieldPoint + fieldOffset;
    const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    vec2 across = turn * p;
    #if GROUND_KIND == 1
      // Crossed long swells and short capillaries have different directions
      // and speeds. Their mip chains integrate distant ripples at the horizon.
      vec2 flow = fieldTime * vec2(0.84,0.19);
      vec4 sea = texture2D(fieldGrain, (p + flow * 2.6) * vec2(1.0 / 128.0, 1.0 / 64.0));
      vec4 swell = texture2D(fieldGrain, (across - flow) * vec2(5.0 / 128.0, 5.0 / 32.0) + sea.b * 0.16);
      vec4 waves = texture2D(fieldGrain, (p + flow * 0.34) * vec2(0.25, 0.5) + swell.b * 0.34);
      vec4 ripples = texture2D(fieldGrain, (across - flow * 0.18) * vec2(1.25, 2.5) + sea.b);
      fieldSlope = (sea.rg - 0.5) * vec2(0.14,0.25) + ((swell.rg - 0.5) * turn) * vec2(0.22,0.35)
        + (waves.rg - 0.5) * 0.21 + ((ripples.rg - 0.5) * turn) * 0.13;
      crest = smoothstep(0.59,0.74,swell.b * 0.64 + waves.b * 0.36) * smoothstep(0.4,0.72,ripples.b);
      vec3 water = mix(vec3(0.016,0.081,0.116), vec3(0.047,0.32,0.35), smoothstep(0.14,0.82,sea.b));
      water = mix(water,clamp(diffuseColor.rgb,vec3(0.012,0.08,0.10),vec3(0.16,0.44,0.49)),0.25);
      water *= 0.64 + 0.68 * swell.b;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(water,vec3(0.76,0.92,0.97),crest*0.72), fieldWeight);
      fieldGloss = 0.55 - crest * 0.42;
    #else
      // Nested domains and a low-frequency warp keep near repeats from
      // aligning. The distant photographic colour survives all four bands.
      vec4 land = texture2D(fieldGrain, p / 512.0);
      vec4 rock = texture2D(fieldGrain, across * (5.0 / 128.0) + land.b * 0.73);
      vec4 grit = texture2D(fieldGrain, p / 4.0 + rock.b * 0.23);
      vec4 dust = texture2D(fieldGrain, across * 1.25 + grit.b * 0.22);
      float grain = 0.52*(grit.b-0.5) + 0.48*(dust.b-0.5);
      fieldSlope = ((rock.rg-0.5)*turn)*0.25 + (grit.rg-0.5)*0.43 + ((dust.rg-0.5)*turn)*0.24;
      float mottling = (land.b-0.5)*0.3 + (rock.b-0.5)*0.6 + grain*0.85;
      vec3 bed = diffuseColor.rgb;
      #if GROUND_KIND == 2
        // Sheared ice plates under intermittent powder snow. Two levels of
        // fractures expose colder, smoother blue ice below the white rind.
        // Skew both axes and warp broad patches with the existing snow
        // grain so a grazing camera sees broken plates instead of stripes.
        // Integer coefficients preserve both 2048 m anchor periods.
        vec2 shear = vec2(rock.b,grit.b) * vec2(0.09,0.035);
        vec4 slab = texture2D(fieldGrain, mat2(36.0,-9.0,11.0,41.0) * (p / 2048.0)
          + shear + (land.b-0.5) * vec2(0.13,-0.16));
        float fissure = (1.0 - smoothstep(0.012,0.078,slab.a)) * smoothstep(0.18,0.54,rock.b);
        float vein = (1.0 - smoothstep(0.012,0.094,rock.a)) * smoothstep(0.36,0.65,grit.b);
        float clearIce = smoothstep(0.42,0.88,mix(slab.b,rock.b,0.40)
          + (land.b-0.5) * 0.67 + (grit.b-0.5)*0.21);
        vec3 snow = mix(bed,vec3(0.67,0.82,0.97),0.50);
        bed = mix(snow,vec3(0.12,0.39,0.52),clearIce*0.61);
        bed = mix(bed,vec3(0.035,0.18,0.25),clamp(fissure*0.9+vein*0.58,0.0,1.0));
        fieldGloss = 0.23 + clearIce*0.42;
        fieldSlope *= 0.6 + fissure;
        mottling += 0.2*(slab.b-0.5);
      #elif GROUND_KIND == 3
        // The aeolian ridges break up over exposed sandstone. Suppress the
        // fine periodic component before it aliases into stripes at grazing angles.
        float phase = across.y * (6.2831853*2.5) + 7.2*grit.b + 16.0*rock.b;
        float rippled = (1.0-smoothstep(0.55,2.8,fwidth(phase))) * smoothstep(0.22,0.63,rock.b);
        float drift = sin(phase)*rippled;
        fieldSlope += vec2(0.6,0.8)*drift*0.115;
        float shale = smoothstep(0.58,0.78,grit.b + (rock.b-0.5)*0.8);
        bed = mix(bed, vec3(0.53,0.24,0.12),0.24);
        bed = mix(bed, vec3(0.12,0.05,0.033),shale*0.65);
        mottling += cos(phase)*0.075*rippled + 0.36*(rock.b-0.5);
      #else
        fieldSlope *= 0.68;
        mottling *= 0.62;
      #endif
      diffuseColor.rgb = mix(diffuseColor.rgb, bed * max(0.35, 1.0 + mottling), fieldWeight);
    #endif
    #if GROUND_KIND > 0
      // Jet wash is centred on the ship in local metres, independent of the
      // wrapped grain coordinates and of the boot contact history.
      if (fieldWash.w > 0.0) {
        vec2 offsetM = fieldPoint - fieldWash.xy;
        // Take derivatives before neighbouring fragments diverge at the rim.
        vec2 pixelX = dFdx(fieldPoint), pixelY = dFdy(fieldPoint);
        float radiusSq = dot(offsetM,offsetM);
        if (radiusSq < 484.0 && groundDistance < 340.0) {
          float r = sqrt(radiusSq);
          float spread = smoothstep(0.0,30.0,fieldWash.z);
          float pressure = fieldWash.w * (1.0 - smoothstep(166.0,340.0,groundDistance));
          #if GROUND_KIND == 1
            // Two offset fronts travel across the existing wind-driven swells.
            pressure *= 1.0 - smoothstep(9.0+spread*3.0,22.0,r+3.5*(1.0-swell.b));
            vec2 lobe = vec2(0.92,0.39) * (3.4+spread*1.35);
            vec2 a = offsetM-lobe, b = offsetM+lobe;
            vec2 lengths = vec2(length(a),length(b));
            vec2 bendA = vec2(-0.09,0.24), bendB = vec2(-0.20,-0.14);
            vec2 axisA = a/max(0.7,lengths.x)+bendA, axisB = b/max(0.7,lengths.y)+bendB;
            vec2 freq = vec2(1.68,2.38);
            vec2 phase = freq*(lengths+vec2(dot(offsetM,bendA),dot(offsetM,bendB)))
              + mat2(4.7,-3.2,1.4,2.6)*(vec2(swell.b,waves.b)-0.5) - fieldTime*vec2(5.4,6.8);
            // Fade unresolved fronts independently at glancing angles.
            vec2 widthWash = freq*vec2(length(vec2(dot(axisA,pixelX),dot(axisA,pixelY))),
              length(vec2(dot(axisB,pixelX),dot(axisB,pixelY))));
            vec2 resolved = vec2(1.0)-smoothstep(vec2(1.1),vec2(3.1),widthWash);
            vec2 pulse = sin(phase)*resolved;
            fieldSlope += pressure * (axisA*pulse.x*0.060 + axisB*pulse.y*0.044);
            vec2 breakers = cos(phase)*resolved;
            float foam = pressure * smoothstep(0.88,1.80,breakers.x+breakers.y)
              * smoothstep(0.31,0.70,swell.b*0.63+waves.b*0.37);
            crest = max(crest,foam*0.74);
            fieldGloss = max(0.0,fieldGloss - pressure*0.042 - foam*0.17);
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.61,0.83,0.88),foam*0.53);
          #else
            // Stretch the grain into short radial streaks. Suppress the
            // loose powder over exposed ice fractures and shale.
            vec2 radial = offsetM / max(r,1.0);
            pressure *= smoothstep(0.4,3.0,r)
              * (1.0 - smoothstep(8.0+spread*3.0,22.0,r+4.0*(1.0-rock.b)));
            float stream = dot(radial,vec2(0.54,-0.84)) + 0.48*radial.x*radial.y;
            vec2 flowUv = vec2(0.05*r-fieldTime*(GROUND_KIND == 2 ? 0.23 : 0.16),stream*1.57)
              + 0.12*vec2(rock.b,grit.b);
            float footprint = max(length(pixelX),length(pixelY));
            float lod = log2(max(1.0,footprint*max(14.0,340.0/max(r,2.0))));
            float moving = textureLod(fieldGrain,flowUv,lod).b;
            float powder = pressure * smoothstep(0.33,0.75,moving+0.22*(grit.b-0.5));
            #if GROUND_KIND == 2
              powder *= 1.0 - 0.74*fissure;
              diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.70,0.84,0.93),powder*0.21);
              fieldGloss *= 1.0 - powder*0.16;
            #else
              // Loose grains catch more grazing light than the exposed bed.
              // Keep metre-scale motion when the fine grain reaches its mip tail.
              float gust = sin(r * 1.3 + 6.4 * stream + 3.1 * moving - fieldTime * 7.2);
              float sand = powder * (0.33 + 0.12 * gust) * (1.0 - 0.72 * shale);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.81,0.47,0.22), sand);
            #endif
          #endif
        }
      }
      // Short contact history evaluated only at walking distances. The
      // shader touches neither the height field nor the Rapier triangles.
      if (trailCount > 0 && groundDistance < 25.0
        && all(greaterThanEqual(fieldPoint, trailBounds.xy)) && all(lessThanEqual(fieldPoint, trailBounds.zw))) {
        float nearby = 1.0 - smoothstep(13.0, 25.0, groundDistance);
        for (int i = 0; i < ${MAX_FOOTFALLS}; ++i) {
          if (i >= trailCount) break;
          vec4 foot = trailFeet[i];
          float age = trailAges[i];
          vec2 d = fieldPoint - foot.xy;
          #if GROUND_KIND == 1
            float distanceSq = dot(d,d);
            if (distanceSq > ${RIPPLE_RADIUS_SQ.toFixed(1)}) continue;
            float radius = sqrt(distanceSq);
            float phase = radius - (0.11 + age * 1.35) + (swell.b-0.5)*0.10;
            float pulse = (1.0-smoothstep(0.02,0.25,abs(phase)))
              * (1.0-smoothstep(0.0,2.4,age))*nearby;
            fieldSlope += d / max(0.05,radius) * sin(phase*27.0) * pulse * 0.32;
            float foam = smoothstep(0.12,0.92,pulse) * (0.5 + 0.5*cos(phase*29.0))
              * smoothstep(0.13,0.79,ripples.b + (waves.b-0.5)*0.37);
            crest = max(crest,foam);
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.7,0.91,0.95),foam*0.53);
          #else
            if (dot(d,d) > ${BOOT_RADIUS_SQ}) continue;
            // Rounded toe, narrower heel and staggered sole grooves.
            vec2 right = vec2(foot.w,-foot.z);
            vec2 sole = vec2(dot(right,d),dot(foot.zw,d));
            float width = mix(0.052,0.073,smoothstep(-0.08,0.07,sole.y));
            vec2 q = abs(sole - vec2(0.0,0.012)) - vec2(width-0.039,0.127);
            float edge = length(max(q,vec2(0.0))) + min(0.0,max(q.x,q.y)) - 0.039;
            float aa = max(0.004,groundDistance*0.0019);
            float pressed = 1.0-smoothstep(-aa,aa,edge);
            float rim = 1.0-smoothstep(0.004,aa+0.014,abs(edge-0.005));
            float tread = 0.5 + 0.5*cos(142.0*(sole.y-abs(sole.x)*0.4));
            float trace = nearby*(1.0-smoothstep(14.0,32.0,age));
            float depth = pressed*(0.39+0.16*tread);
            diffuseColor.rgb *= 1.0 + (0.29*rim-depth)*trace;
            fieldSlope += d*(rim*trace*2.0);
            fieldGloss += pressed*trace*0.09;
          #endif
        }
      }
    #endif
  }
  fieldSlope *= fieldWeight;
  #if GROUND_KIND > 0
    // Bridge the gap between centimetre grain and a ~5 km orbital texel.
    // Integer transforms preserve phase when the 65536 m anchor wraps.
    // Use the existing filtered grain so this costs no extra texture memory.
    float regional = fieldClose * smoothstep(90.0,650.0,groundDistance)
      * (1.0-smoothstep(19000.0,52000.0,groundDistance));
    if (regional > 0.001) {
      vec2 region = (fieldPoint + fieldRegionOffset) / 65536.0;
      vec4 basin = texture2D(fieldGrain, mat2(5.0,2.0,-2.0,5.0)*region);
      // Convert slopes back to east/north with the normalized rows of
      // each sampling transform. Anisotropic relief keeps its own strength.
      vec2 basinSlope = (basin.rg-0.5)*mat2(0.9285,0.3714,-0.3714,0.9285);
      #if GROUND_KIND == 1
        // Long, crossed trains of wind-driven water retain glints when
        // the individual ripples have become smaller than a pixel.
        vec4 front = texture2D(fieldGrain, mat2(13.0,-33.0,5.0,89.0)*region
          + basin.b*vec2(0.28,0.24) + fieldTime*vec2(-0.0007,0.004));
        float shallows = smoothstep(0.25,0.81,basin.b+0.36*(front.b-0.5));
        float foamLine = smoothstep(0.68,0.89,front.b)*smoothstep(0.31,0.63,basin.b);
        vec3 waterBand = mix(vec3(0.012,0.064,0.10),vec3(0.095,0.48,0.47),shallows);
        diffuseColor.rgb = mix(diffuseColor.rgb,waterBand,0.58*regional);
        diffuseColor.rgb += vec3(0.42,0.51,0.54)*foamLine*regional;
        vec2 waveSlope = ((front.rg-0.5)*vec2(0.063,0.14))*mat2(0.9333,-0.3477,0.3590,0.9376);
        fieldSlope += regional*(waveSlope+basinSlope*0.057);
      #elif GROUND_KIND == 2
        vec4 ice = texture2D(fieldGrain,mat2(19.0,8.0,-12.0,37.0)*region+basin.b*0.26);
        float pressure = smoothstep(0.5,0.84,ice.b+(basin.b-0.5)*0.64);
        float fault = (1.0-smoothstep(0.006,0.07,basin.a))*smoothstep(0.24,0.60,ice.b);
        vec3 blueIce = mix(vec3(0.29,0.54,0.68),vec3(0.037,0.20,0.30),fault);
        diffuseColor.rgb = mix(diffuseColor.rgb,blueIce,regional * min(0.82,0.56*pressure+0.71*fault));
        vec2 iceSlope = (ice.rg-0.5)*mat2(0.8455,0.2113,-0.5340,0.9774);
        fieldSlope += regional*(iceSlope*0.15+basinSlope*0.088);
      #else
        vec4 ridge = texture2D(fieldGrain,mat2(11.0,34.0,-6.0,63.0)*region+basin.b*0.53);
        float channel = smoothstep(0.48,0.81,ridge.b+(basin.b-0.5)*0.69);
        diffuseColor.rgb *= 1.0 + regional * (0.28*(basin.b-0.5)-channel*0.24);
        fieldSlope += regional*((ridge.rg-0.5)*vec2(0.045,0.13))*mat2(0.8779,0.4749,-0.4789,0.8800);
      #endif
    }
  #endif
`;

export const groundGrainNormals = /* glsl */ `
  vec3 slope = fieldEast * fieldSlope.x + fieldNorth * fieldSlope.y;
  normal = normalize(normal - mat3(viewMatrix) * slope);
  roughnessFactor = clamp(roughnessFactor - fieldGloss * fieldWeight, 0.18, 1.0);
`;

export const groundAerialLight = /* glsl */ `
  outgoingLight += diffuseColor.rgb * groundNightFloor;
  #if GROUND_KIND == 1
    if (fieldReflections > 0 && fieldWeight > 0.001 && fieldDay > 0.001) {
      vec3 towardEye = normalize(groundCamera - groundPosition);
      vec3 surfaceNormal = inverseTransformDirection(normal, viewMatrix);
      vec3 bounce = reflect(-towardEye, surfaceNormal);
      float rim = pow(1.0-clamp(dot(towardEye,surfaceNormal),0.0,1.0),4.0);
      float skyHeight = smoothstep(0.0,0.68,dot(bounce,normalize(groundRadial)));
      vec3 reflection = mix(vec3(0.43,0.57,0.61),vec3(0.077,0.21,0.32),skyHeight);
      float alignment = max(dot(bounce,groundSun),0.0);
      if (fieldReflections >= 2) reflection += groundLightTint * (0.17 * pow(alignment,18.0));
      if (fieldReflections >= 2 && alignment > 0.91 && fieldShadowAngle > 0.0001) {
        // Filter the ring and hot inner band in reflected angular space.
        // Wet normals and the boot waves perturb the same direction. This
        // avoids another camera, planar render pass or environment map.
        // Match diskRight = cross(+Y, eye) in the sky. groundSun points
        // towards the source, opposite to the observer in disk space.
        vec3 axis = normalize(vec3(-groundSun.z,0.0,groundSun.x));
        vec2 uv = vec2(dot(bounce,axis),dot(bounce,cross(groundSun,axis))) / fieldShadowAngle;
        float r = length(uv);
        float arc = (1.0 - smoothstep(0.08,0.55,abs(r-1.18))) * smoothstep(0.77,1.05,r);
        float band = (1.0-smoothstep(0.18,0.57,abs(uv.y)))
          * (1.0-smoothstep(1.45,4.1,abs(uv.x))) * smoothstep(0.38,0.92,r);
        float hot = 1.0-smoothstep(1.2,3.7,r);
        float shadow = (1.0-smoothstep(0.6,1.12,r))*(1.0-band);
        vec3 plasma = mix(vec3(0.86,0.24,0.046),vec3(1.0,0.78,0.49),hot);
        float side = 1.0 + 0.26*clamp(uv.x,-1.0,1.0);
        reflection *= 1.0-0.80*shadow;
        reflection += plasma*(arc*1.4+band*2.65)*side;
      }
      // Nearby ripples interrupt the reflected suit. Intersect a tapered,
      // metre-scale capsule rather than drawing the astronaut a second time.
      if (fieldReflections >= 2 && fieldExplorer.w > 0.5 && groundDistance < 14.0) {
        vec3 toBoots = fieldExplorer.xyz-groundPosition;
        float nearSuit = 1.0-smoothstep(16.0,49.0,dot(toBoots,toBoots));
        if (nearSuit > 0.0) {
          vec3 upWater = normalize(groundRadial);
          vec3 mirrorRay = normalize(mix(reflect(-towardEye,upWater),bounce,0.46));
          float vertical = dot(mirrorRay,upWater);
          float t = dot(toBoots,mirrorRay-upWater*vertical) / max(0.001,1.0-vertical*vertical);
          float h = clamp(t*vertical-dot(toBoots,upWater),0.08,1.57);
          vec3 centre = toBoots+upWater*h;
          float rayDistance = max(0.0,dot(centre,mirrorRay));
          float d = length(centre-rayDistance*mirrorRay);
          float halfWidth = 0.19 + 0.15*smoothstep(0.26,0.92,h)*(1.0-smoothstep(1.24,1.56,h));
          float suit = nearSuit * (1.0-smoothstep(halfWidth-0.08,halfWidth+0.09,d))
            * smoothstep(0.01,0.17,vertical);
          float shoulders = smoothstep(0.9,1.17,h)*(1.0-smoothstep(1.22,1.4,h));
          vec3 suitTint = mix(vec3(0.036,0.075,0.11),vec3(0.25,0.12,0.07),shoulders);
          reflection = mix(reflection,suitTint,suit*0.96);
          outgoingLight *= 1.0-0.34*suit;
        }
      }
      outgoingLight = mix(outgoingLight, reflection,
        (0.11 + 0.66*rim) * (1.0-0.55*crest) * fieldDay * fieldWeight);
    }
  #endif
  // The local sky is drawn behind opaque ground; account for air between
  // the pilot and a distant ridge even after the orbital image has loaded.
  float air = (1.0 - exp(-groundDistance / 17500.0)) * groundAtmosphere;
  float groundPhotoWeight = groundMapReady * groundMapBlend;
  float haze = air * mix(0.56, mix(0.055,0.49,fieldClose), groundPhotoWeight);
  #if GROUND_KIND == 0
    // Satellite albedo already carries a little skylight. Blend in the
    // local aerosol contribution gradually to avoid tinting dark terrain
    // blue in the last few hundred metres of a vertical descent.
    haze *= mix(1.0, 0.10 + 0.90*smoothstep(65.0,1800.0,groundDistance), groundPhotoWeight);
  #endif
  outgoingLight = mix(outgoingLight, groundFog, haze);
`;
