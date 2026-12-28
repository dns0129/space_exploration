/** Kilometre-scale local cloud volume. Coordinates stay in the planet's collision frame. */
export const entryClouds = /* glsl */ `
  uniform vec3 up, sun, cloudColor;
  uniform vec4 boundaryAir;
  uniform float altitude, radius, cloudVolume, cloudScale, cloudCoverage, cloudKind, time, showSolarDisk;
  uniform float cumulusEdge;
  // The three tidal skies share a compiled volume sampler. Keep the uniform
  // path for mixed terrain materials and the remaining planetary skies.
  #ifndef TIDAL_CLOUDS
    #define TIDAL_CLOUDS (cloudKind > 0.5)
  #endif
  // A shallow layer of suspended water, ice or dust. The height and path are
  // in kilometres. Cap a grazing ray's path at the curved horizon and stop
  // at any nearer solid surface, with no extra noise lookups or ray steps.
  vec4 scatterBoundaryAir(vec3 ray, float stopKm) {
    float elevation = abs(dot(ray,up));
    float pathKm = min(max(0.0, stopKm - 0.035), 0.058 / (elevation + 0.009));
    float opacity = (1.0 - exp(-boundaryAir.a * pathKm))
      * (1.0 - smoothstep(0.08, 0.19, elevation));
    float forward = max(0.0,dot(ray,sun));
    forward *= forward;
    forward *= forward;
    vec3 tint = vec3(1.0) + vec3(0.36, 0.16, 0.035) * forward * forward;
    return vec4(boundaryAir.rgb * tint, opacity);
  }
  #ifndef CLOUD_STEPS
    #define CLOUD_STEPS 8
  #endif
  float entryHash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  // The eight corner hashes produce both value and analytic gradient; normals
  // therefore reuse the existing billow sample instead of adding noise calls.
  vec4 entryNoiseGradient(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    vec3 derivative = 6.0 * f * (1.0 - f);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = entryHash(i), n100 = entryHash(i + vec3(1, 0, 0));
    float n010 = entryHash(i + vec3(0, 1, 0)), n110 = entryHash(i + vec3(1, 1, 0));
    float n001 = entryHash(i + vec3(0, 0, 1)), n101 = entryHash(i + vec3(1, 0, 1));
    float n011 = entryHash(i + vec3(0, 1, 1)), n111 = entryHash(i + vec3(1, 1, 1));
    float x00 = mix(n000, n100, f.x), x10 = mix(n010, n110, f.x);
    float x01 = mix(n001, n101, f.x), x11 = mix(n011, n111, f.x);
    float low = mix(x00, x10, f.y), high = mix(x01, x11, f.y);
    float dx = mix(mix(n100 - n000, n110 - n010, f.y),
      mix(n101 - n001, n111 - n011, f.y), f.z);
    float dy = mix(x10 - x00, x11 - x01, f.z);
    return vec4(mix(low, high, f.z), vec3(dx, dy, high - low) * derivative);
  }
  float entryNoise(vec3 p) { return entryNoiseGradient(p).x; }
  // Compress along a prevailing wind in the planetary frame. A rotating
  // camera and a rebased walking origin must not move the cloud field.
  vec3 windShear(vec3 p, float amount) {
    vec3 jet = cloudKind > 2.5 ? vec3(0.96,0.0,0.28) : vec3(-0.6,0.0,0.8);
    return p - jet * (dot(p,jet) * amount);
  }
  vec4 scatterEntryClouds(vec3 up, float altitude, vec3 ray, float radius,
      vec3 sunDirection, float time, float cloudScale, float coverage, vec3 cloudTint, float stopKm) {
    // Two separated decks share one march. Low cumulus is visible
    // from the ground, while the higher entry banks retain their spatial depth.
    // The intervening clear air never becomes an opaque white blanket.
    float top = 16.0 * cloudScale, base = 1.6 * cloudScale;
    float radial = radius + altitude;
    float b = radial * dot(up, ray);
    float c = (altitude - top) * (2.0 * radius + altitude + top);
    float d = b * b - c;
    if (d <= 0.0) return vec4(0.0);
    float entry = max(0.0, -b - sqrt(d));
    // On a ground ray, the fragment's distance is the first visible surface.
    // Clip the interval before distributing samples, including on steep ridges.
    float exitPoint = min(stopKm, -b + sqrt(d));
    float baseC = (altitude - base) * (2.0 * radius + altitude + base);
    float baseD = b * b - baseC;
    if (baseD > 0.0) {
      float baseRoot = sqrt(baseD);
      // Sample only the near cloud shell, skipping empty air below the deck.
      if (altitude < base) entry = max(entry, -b + baseRoot);
      else if (-b - baseRoot > entry) exitPoint = min(exitPoint, -b - baseRoot);
    }
    float groundC = altitude * (2.0 * radius + altitude);
    float groundD = b * b - groundC;
    if (b < 0.0 && groundD > 0.0) {
      exitPoint = min(exitPoint, groundC / (-b + sqrt(groundD)));
    }
    // A fixed horizon range bounds fragment work in the independent local scene.
    exitPoint = min(exitPoint, entry + 420.0 * cloudScale);
    if (exitPoint <= entry) return vec4(0.0);
    float stepLength = (exitPoint - entry) / float(CLOUD_STEPS);
    float transmission = 1.0;
    vec3 light = vec3(0.0);
    float forward = pow(max(dot(ray, sunDirection), 0.0), 14.0);
    bool polar = cloudKind > 1.5 && cloudKind < 2.5;
    bool arid = cloudKind > 2.5;
    float shear = polar ? 0.46 : arid ? 0.46 : 0.0;
    vec3 lightStep = windShear(sunDirection, shear) * 0.32;
    for (int i = 0; i < CLOUD_STEPS; i++) {
      // At most 2.5% of the remaining light can contribute beyond a dense bank.
      if (transmission < 0.025) break;
      float t = entry + (float(i) + 0.5) * stepLength;
      vec3 point = up * radial + ray * t;
      float h = (groundC + 2.0 * b * t + t * t) / (length(point) + radius) / cloudScale;
      if (h > 1.6 && h < 16.0) {
        // The upper deck begins at 7.8. For the unsheared low deck billow
        // is at most 1.5, giving a top below 3.6 + 2.2 + 1.5 * 0.7 = 6.85.
        if (h < 7.8 && h > (TIDAL_CLOUDS ? 7.2 : 6.9)) continue;
        vec3 p = point * (0.065 / cloudScale) + vec3(time * 0.0007, 0.0, time * 0.0003);
        // Nearby cumulus needs gaps across the pilot's field of view. Entry
        // banks use broader weather, but reusing that domain below 6 km made
        // every ray encounter the same dense bank and erased the blue sky.
        if (h < 7.8) p *= 1.6;
        if (polar || arid) {
          p = windShear(p, shear);
          p += vec3(0.14, -0.04, 0.18) * h;
        }
        float weather = TIDAL_CLOUDS ? weatherNoise(p) : entryNoise(p);
        if (!TIDAL_CLOUDS && h < 7.8 && h > 4.67 + weather * 2.2) continue;
        vec3 tuft = p * 3.9 + vec3(17.2, 4.1, 11.8);
        vec4 billowSample = TIDAL_CLOUDS
          ? vec4(weatherNoise(tuft),0.0,0.0,0.0) : entryNoiseGradient(tuft);
        float billow = billowSample.x;
        // The volume contains no longitude cut or fixed direction of stripes.
        // Wind and erosion run in the same continuous frame on approach.
        float wisp = weatherNoise(p * 10.8 + billow * 2.5);
        if (TIDAL_CLOUDS) {
          float curl = weatherNoise(p.zxy * 2.3 + vec3(1.54, 0.38, 8.1));
          float detail = weatherNoise(p * 38.0 + wisp * 1.8);
          billow += (wisp - 0.5) * 0.58 + (detail - 0.5) * 0.42;
          weather += (curl - 0.5) * 0.28;
        } else if (cumulusEdge > 0.0 && h < 7.8) {
          // Reuse the same wind-advected sample at every quality. Keep the
          // base soft overhead and suppress subpixel detail at the horizon.
          float rangeKm = t / cloudScale;
          float resolved = smoothstep(2.5, 8.0, rangeKm) * (1.0 - smoothstep(35.0, 105.0, rangeKm));
          billow += (wisp - 0.5) * min(cumulusEdge, 1.0) * resolved;
        }
        float localTop = 10.5 + weather * 4.0 + billow;
        float shape = smoothstep(7.8, 8.9, h)
          * (1.0 - smoothstep(localTop - 1.2, localTop, h));
        float lowTop = 3.6 + weather * 2.2 + billow * 0.7;
        float lowShape = smoothstep(1.6, 2.2, h)
          * (1.0 - smoothstep(lowTop - 0.9, lowTop, h));
        float density = smoothstep(0.55, 0.78, weather * 0.60 + billow * 0.31 + wisp * 0.09 + coverage) * shape;
        density += smoothstep(0.59, 0.82, weather * 0.65 + billow * 0.35 + coverage) * lowShape * 0.68;
        // Moist cumulus rolls over the water. In cold, dry air the lower
        // deck thins, leaving the faster upper winds visible through it.
        float extinction = h < 7.8 ? 0.28 : 0.42;
        if (TIDAL_CLOUDS) {
          extinction = h < 7.8 ? (polar ? 0.12 : arid ? 0.18 : 0.53)
                               : (polar ? 0.28 : arid ? 0.32 : 0.38);
          if (density < 0.0001) continue;
        } else if (density == 0.0) continue;
        float alpha = 1.0 - exp(-density * stepLength * (extinction / cloudScale));
        vec3 radialUp = normalize(point);
        float solarElevation = dot(radialUp, sunDirection);
        float day = smoothstep(-0.13, 0.16, solarElevation);
        float sunHeight = (solarElevation + 0.02) * 8.0;
        float sunset = exp(-sunHeight * sunHeight);
        float topLight = h < 7.8 ? smoothstep(1.6, lowTop, h) : smoothstep(7.8, localTop, h);
        float diffuse;
        if (TIDAL_CLOUDS) {
          // Only the slope toward the disk affects the lighting. Compare two
          // hardware-filtered values instead of hashing eight lattice corners.
          float slope = billowSample.x - weatherNoise(tuft + lightStep);
          diffuse = clamp(solarElevation * 0.85 + slope * 2.6, 0.0, 1.0);
        } else {
          vec3 cloudNormal = normalize(radialUp * 0.82 - billowSample.yzw * 0.65);
          diffuse = max(dot(cloudNormal, sunDirection), 0.0);
        }
        float sculpted = (0.42 + diffuse * 0.58) * (0.62 + topLight * 0.38);
        vec3 color = mix(vec3(0.009, 0.014, 0.026), vec3(0.87, 0.93, 1.0), day);
        color *= sculpted + (1.0 - density) * forward * 0.62;
        if (TIDAL_CLOUDS) {
          float rim = (1.0 - min(1.0,density)) * (0.35 + diffuse) * day;
          color *= 0.74 + 0.46 * topLight + 0.38 * (wisp - 0.5);
          color += vec3(0.82,0.92,1.0) * rim * (0.32 + forward * 0.78);
        }
        color = mix(color, vec3(1.0, 0.48, 0.2) * (0.15 + day * 0.65), sunset * 0.64);
        color *= cloudTint;
        light += color * alpha * transmission;
        transmission *= 1.0 - alpha;
      }
    }
    float opacity = 1.0 - transmission;
    return vec4(light / max(opacity, 0.00001), opacity);
  }

  // A single thin sheet adds long, broken cirrus strands without another march.
  vec4 scatterHighClouds(vec3 up, float altitude, vec3 ray, float radius,
      vec3 sunDirection, float time, float cloudScale, float coverage, vec3 cloudTint, float stopKm) {
    float layer = 21.0 * cloudScale;
    float radial = radius + altitude;
    float b = radial * dot(up, ray);
    float c = (altitude - layer) * (2.0 * radius + altitude + layer);
    float d = b * b - c;
    if (d <= 0.0) return vec4(0.0);
    float t = altitude < layer ? -b + sqrt(d) : -b - sqrt(d);
    if (t <= 0.0 || t > stopKm || t > 700.0 * cloudScale) return vec4(0.0);
    // From inside the shell, a downward ray can see the far side until the
    // actual limb enters the sightline. Horizontal is not the horizon.
    if (b < 0.0 && altitude < layer && b * b > altitude * (2.0 * radius + altitude)) return vec4(0.0);
    vec3 point = up * radial + ray * t;
    vec3 p = point * (0.011 / cloudScale) + vec3(time * 0.0002, 0.0, time * 0.0005);
    float opacity;
    if (TIDAL_CLOUDS) {
      // Fine, wind-combed cirrus. Use the same interpolated volume as the
      // cumulus rather than marching a third cloud deck or hashing a grid.
      bool polar = cloudKind > 1.5 && cloudKind < 2.5;
      vec3 jet = windShear(p, polar ? 0.85 : 0.70);
      float curl = weatherNoise(p * 2.2);
      vec3 q = jet * 22.0 + vec3(2.6,-1.4,1.7) * curl;
      float veil = weatherNoise(q);
      float filament = weatherNoise(q * 3.7 + veil * 1.3);
      float strand = smoothstep(0.43,0.86,veil * 0.68 + filament * 0.32);
      opacity = (0.08 + curl * 0.92) * strand * (polar ? 0.72 : cloudKind > 2.5 ? 0.47 : 0.12);
    } else {
      // Wind stretches a broken veil into soft strands. A repeating wave
      // here traced concentric arcs across the denser skies of Venus.
      float band = weatherNoise(p);
      float curl = weatherNoise(p * 3.1 + vec3(4.9,0.71,11.8));
      vec3 q = windShear(p,0.84) * 18.0 + vec3(2.2,-1.5,2.9) * curl;
      float veil = weatherNoise(q);
      float plume = weatherNoise(q * 3.5 + veil * 1.8);
      float strand = smoothstep(0.44,0.86,veil * 0.63 + plume * 0.37);
      opacity = smoothstep(0.39,0.8,band + coverage) * strand * 0.32;
    }
    float solarElevation = dot(normalize(point), sunDirection);
    float day = smoothstep(-0.13, 0.16, solarElevation);
    float sunHeight = (solarElevation + 0.02) * 8.0;
    float sunset = exp(-sunHeight * sunHeight);
    vec3 color = mix(vec3(0.007, 0.011, 0.021), vec3(0.82, 0.89, 1.0), day);
    color = mix(color, vec3(1.0, 0.52, 0.27) * (0.12 + day * 0.74), sunset * 0.65);
    return vec4(color * cloudTint, opacity);
  }
  // At orbital handover, sample the same sphere as the visible cloud shell.
  // The stable near root also works for steep, near-vertical views at a pole.
  float projectedWeatherCover(vec3 toTerrainM, float kind) {
    float layer = kind > 2.5 ? 14.0 : 8.0;
    float radial = radius + altitude;
    float stopKm = length(toTerrainM) * 0.001;
    vec3 ray = toTerrainM / max(stopKm * 1000.0, 0.001);
    float b = radial * dot(up, ray);
    float c = (altitude - layer) * (2.0 * radius + altitude + layer);
    float d = b * b - c;
    if (b >= 0.0 || d <= 0.0 || c <= 0.0) return 0.0;
    float hitKm = c / (-b + sqrt(d));
    if (hitKm > stopKm) return 0.0;
    return weatherCover(normalize(up * radial + ray * hitKm), kind, time);
  }

  // One weather field and one radiance calculation for both sides of the
  // silhouette. The sky has an open ray, terrain supplies a finite endpoint.
  vec4 scatterViewClouds(vec3 ray, float stopKm) {
    vec4 cirrus = scatterHighClouds(up, altitude, ray, radius, sun, time, cloudScale, cloudCoverage, cloudColor, stopKm);
    vec4 cloud = scatterEntryClouds(up, altitude, ray, radius, sun, time, cloudScale, cloudCoverage, cloudColor, stopKm);
    cirrus.rgb *= lightTint * stellarEnergy * stellarVisibility;
    cloud.rgb *= lightTint * stellarEnergy * stellarVisibility;
    cloud.rgb = mix(cirrus.rgb, cloud.rgb, cloud.a / max(cloud.a + cirrus.a * (1.0 - cloud.a), 0.001));
    cloud.a += cirrus.a * (1.0 - cloud.a);
    cloud.a *= cloudVolume;
    // Fade unresolved distant cumulus into mist near a grazing horizon.
    // Above the layer the camera is looking down and sees the full bank.
    float lowSky = smoothstep(4.0,11.0,altitude / cloudScale);
    float grazing = smoothstep(-0.012,0.14,dot(ray,up));
    cloud.a *= mix(0.06 + 0.94*grazing,1.0,lowSky);
    if (showSolarDisk < 0.5) {
      float towardDisk = dot(ray,sun);
      float forwardScatter = smoothstep(0.76,0.999,towardDisk);
      cloud.a *= 1.0 - 0.27*forwardScatter - 0.51*smoothstep(0.971,0.998,towardDisk);
      cloud.rgb += vec3(0.34,0.19,0.09)*forwardScatter*(1.0-cloud.a)*stellarVisibility;
    }
    return cloud;
  }
`;

/** The image fades in only once the camera is above the photographed cloud
 * layer. Every visible terrain ray crosses it before reaching the ground.
 * Preserve parallax and use the orbital UV orientation at that crossing. */
export const projectedCloudMap = /* glsl */ `
  if (groundCloudMapReady * groundCloudMapBlend > 0.0) {
    float radial = radius + altitude;
    vec3 ray = normalize(groundPosition - groundCamera);
    float b = radial * dot(up, ray);
    float c = (altitude - cloudPhotoHeight) * (2.0 * radius + altitude + cloudPhotoHeight);
    float t = c / max(0.001, -b + sqrt(max(0.0, b * b - c)));
    vec3 cloudRadial = up * radial + ray * t;
    vec3 photo = sampleGroundMap(groundHorizonCloudMap, groundCloudRotation * cloudRadial).rgb;
    if (opaqueCloudPhoto) {
      diffuseColor.rgb = mix(diffuseColor.rgb, photo * groundMapTint, groundCloudMapBlend);
    } else {
      horizonCover = photo.r * groundCloudMapBlend;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), horizonCover * 0.82);
    }
  }
`;

/** Runs before tone mapping on solid worlds with local weather. */
export const groundEntryClouds = /* glsl */ `
  // A short camera-to-rock segment cannot reach the cloud base. Skip it
  // entirely, including the local contact patch when walking in a valley.
  float stopKm = groundDistance * 0.001;
  if (cloudVolume > 0.0 && stopKm > max(0.1, 1.6 * cloudScale - altitude)) {
    vec3 rayToSurface = (groundPosition - groundCamera) / groundDistance;
    vec4 cloud = scatterViewClouds(rayToSurface, stopKm);
    outgoingLight = mix(outgoingLight, cloud.rgb, cloud.a * smoothstep(0.1, 0.25, stopKm));
  }
  if (boundaryAir.a > 0.0 && stopKm > 0.035) {
    vec4 mist = scatterBoundaryAir((groundPosition - groundCamera) / groundDistance, stopKm);
    outgoingLight = mix(outgoingLight, mist.rgb, mist.a);
  }
`;
