import * as THREE from "three";
import type { ShipDynamics } from "./ship-dynamics";
import type { BodyId } from "./solar-system";
import type { WalkingDynamics } from "./walking-dynamics";
import { atmosphereCloudProfile, atmosphereEntry, atmosphereScattering, atmosphereStrength, cloudShell, groundAir } from "./atmosphere";
import { entryClouds, groundEntryClouds, projectedCloudMap } from "./entry-clouds";
import { weatherShader, weatherVolume } from "./weather-volume";
import { LANDING_CLEARANCE_KM, unitTerrainSampler } from "../shared/surface.mjs";
import { METRES_PER_KILOMETRE } from "../shared/spatial-frame.mjs";
import { echoSurfaceColor, echoTerrainTexture } from "./echo-surface";
import { sampleStellarLighting, stellarShader, stellarUniforms, type StellarSample } from "./stellar-light";
import { createGroundGrain, groundAerialLight, groundFallbackShade, groundGrainColour, groundGrainNormals,
  groundGrainUniforms, groundMapSampling, groundMaterialKind } from "./ground-material";
import type { LightingQuality } from "./lighting-quality";
import { GroundTracks } from "./ground-tracks";
import { GroundScatter } from "./ground-scatter";
import { LandingSpray } from "./landing-spray";
import { GroundShadow } from "./ground-shadow";
import { VisibleGround } from "./visible-ground";
import { buildTerrainJoin } from "./terrain-join";

const meridians = 192, rings = 160;
const detailAltitudeKm = 0.13, detailSpeedMps = 35;
const grainLimitKm = 14;

/** The outer rings can miss steep ridges by tens of metres. Keep the dense
 * centre over the landing site before switching to the walking patch. */
function anchorLimitM(ship: ShipDynamics, env: ShipDynamics["environment"], walking: boolean) {
  if (walking) return 32;
  // Guided descent is radial. Ignore centimetre-scale roundoff so the same
  // mesh lasts through touchdown and subsequent parked frames.
  if (ship.landingPhase === "descending" || ship.landingPhase === "landed") return 0.01;
  if (!env.profile.solid || env.groundAltitudeKm >= 2) return 2000;
  // A vertical dive needs the same accuracy as a hover. Only lateral speed
  // should widen the update interval for fast, low passes.
  const radial = ship.velocity.dot(env.outward);
  const lateralMps = Math.sqrt(Math.max(0, ship.velocity.lengthSq() - radial * radial)) * ship.scale.metresPerUnit;
  const far = THREE.MathUtils.smoothstep(env.groundAltitudeKm, detailAltitudeKm, 2);
  const fast = THREE.MathUtils.smoothstep(lateralMps, detailSpeedMps, 1000);
  return THREE.MathUtils.lerp(32, 2000, Math.max(far, fast));
}

let ringOffsets: Float64Array | undefined;
/** A closed sphere with dense rings near the camera. Its topology is independent
 * of planet and anchor, so all recenter operations share these directions. */
function horizonTemplate() {
  if (ringOffsets) return ringOffsets;
  const offsets = new Float64Array((meridians + 1) * (rings + 1) * 3);
  for (let row = 0; row <= rings; row++) {
    const angle = Math.PI * Math.sinh(row * 12 / rings) / Math.sinh(12);
    const horizontal = row === rings ? 0 : Math.sin(angle);
    for (let column = 0; column <= meridians; column++) {
      const longitude = (column % meridians) * (2 * Math.PI / meridians);
      const i = (row * (meridians + 1) + column) * 3;
      offsets[i] = -horizontal * Math.cos(longitude);
      offsets[i + 1] = Math.cos(angle);
      offsets[i + 2] = horizontal * Math.sin(longitude);
    }
  }
  ringOffsets = offsets;
  return offsets;
}

/** SphereGeometry splits the meridian into two vertex columns and duplicates
 * each pole across an entire row. Restore one lighting normal per point. */
function updateHorizonNormals(geometry: THREE.BufferGeometry) {
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute("normal");
  const sum = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let row = 0; row <= rings; row++) {
    const start = row * (meridians + 1);
    const step = row === 0 || row === rings ? 1 : meridians;
    sum.set(0, 0, 0);
    for (let i = start; i <= start + meridians; i += step)
      sum.add(normal.fromBufferAttribute(normals, i));
    sum.normalize();
    for (let i = start; i <= start + meridians; i += step)
      normals.setXYZ(i, sum.x, sum.y, sum.z);
  }
}

/** Metre-space ground: a closed distant globe and the exact nearby Rapier triangles. */
export class SurfaceScene {
  readonly group = new THREE.Group();
  readonly sky: THREE.Mesh;
  spaceVisibility = 1;
  private horizon?: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private readonly visibleGround = new VisibleGround();
  private clipGround = false;
  private collisionGround?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private terrainJoin?: THREE.Mesh;
  private joinDirty = false;
  private collisionPatch?: WalkingDynamics["terrainPatch"];
  private readonly patchVertexOffset = { value: new THREE.Vector3() };
  private echoTerrain?: THREE.DataTexture;
  private horizonBodyId = "";
  private horizonMapBodyId = "";
  private anchor = new THREE.Vector3();
  private readonly fieldUp = new THREE.Vector3();
  private readonly fieldPhase = new THREE.Vector2();
  private readonly skyRotation = new THREE.Matrix4();
  private readonly vacuum = new THREE.Color(0, 0, 0);
  private readonly neutral = new THREE.Color(0xffffff);
  private readonly zero = new THREE.Vector3();
  private readonly cloudUniforms = {
    ...stellarUniforms(), atmosphericField: { value: weatherVolume() },
    up: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3() },
    altitude: { value: 0 }, radius: { value: 6371 }, time: { value: 0 },
    cloudVolume: { value: 0 }, cloudScale: { value: 1 }, cloudCoverage: { value: 0 }, cloudKind: { value: 0 },
    cloudColor: { value: new THREE.Color() }, cumulusEdge: { value: 0 }, showSolarDisk: { value: 1 },
    boundaryAir: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  private readonly tracks = new GroundTracks();
  private scatter?: GroundScatter;
  private scatterLevel = 0;
  private spray?: LandingSpray;
  private readonly washPoint = new THREE.Vector3();
  private readonly terrainUniforms = {
    ...this.tracks.uniforms,
    groundCloudSteps: { value: 8 },
    groundAtmosphereSteps: { value: 12 },
    fieldWash: { value: new THREE.Vector4(0, 0, 0, 0) },
    fieldOffset: { value: new THREE.Vector2() },
    fieldRegionOffset: { value: new THREE.Vector2() },
    fieldEast: { value: new THREE.Vector3() },
    fieldNorth: { value: new THREE.Vector3() },
    fieldTime: { value: 0 },
    fieldShadowAngle: { value: 0 },
    fieldReflections: { value: 2 },
    fieldExplorer: { value: new THREE.Vector4() },
    fieldClose: { value: 0 },
    fieldDay: { value: 0 },
    fieldGrain: { value: null as THREE.DataTexture | null },
    groundVertexOffset: { value: new THREE.Vector3() },
    groundCamera: { value: new THREE.Vector3() },
    groundFog: { value: new THREE.Color() },
    groundSun: { value: new THREE.Vector3() },
    groundLightTint: { value: new THREE.Color(0xffffff) },
    groundNightFloor: { value: 0.015 },
    groundAtmosphere: { value: 0 },
    groundHorizonMap: { value: null as THREE.Texture | null },
    groundHorizonCloudMap: { value: null as THREE.Texture | null },
    groundMapRotation: { value: new THREE.Matrix3() },
    groundMapTint: { value: new THREE.Vector3(1, 1, 1) },
    groundCloudRotation: { value: new THREE.Matrix3() },
    groundMapReady: { value: 0 },
    groundCloudMapReady: { value: 0 },
    groundMapBlend: { value: 0 },
    groundCloudMapBlend: { value: 0 },
  };
  private readonly light = new THREE.DirectionalLight(0xffffff, 2.2);
  private readonly groundShadow: GroundShadow;
  private readonly shadowOrigin = new THREE.Vector3();
  private readonly shadowTarget = new THREE.Vector3();
  private readonly shadowPosition = new THREE.Vector3();
  private readonly shadowShip = new THREE.Vector3();
  private readonly shadowUp = new THREE.Vector3();
  private readonly shadowAttitude = new THREE.Quaternion();
  private shadowBody?: BodyId;
  private readonly secondaryLight = new THREE.DirectionalLight(0xffffff, 0);
  private readonly ambient = new THREE.HemisphereLight(0xd9d9d9, 0x323232, 0.8);
  private readonly skyTurn = new THREE.Quaternion();
  private readonly approachTurn = new THREE.Quaternion();
  private readonly skyMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false,
    uniforms: { ...this.cloudUniforms, rotation: { value: new THREE.Matrix3() },
      sunColor: { value: new THREE.Color() }, color: { value: new THREE.Color() },
      height: { value: 160 }, strength: { value: 1.5 }, terrainClouds: { value: 0 }, diskHaze: { value: 0 },
      preserveAlbedo: { value: 1 },
      aspect: { value: 1 }, fov: { value: 1 }, stellarDiskRadius: { value: 0 } },
    vertexShader: `varying vec2 screen; void main() { screen = uv * 2.0 - 1.0; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
    fragmentShader: `
      ${stellarShader}
      uniform mat3 rotation; uniform vec3 sunColor, color;
      uniform float height, strength, aspect, fov, stellarDiskRadius, terrainClouds, diskHaze, preserveAlbedo;
      varying vec2 screen;
      ${atmosphereScattering}
      ${weatherShader}
      ${entryClouds}
      void main() {
        vec3 ray = normalize(rotation * vec3(screen.x * aspect * fov, screen.y * fov, -1.0));
        // Local terrain provides its own clouds and aerial perspective.
        // Leave a margin at the limb for the globe's polygonal silhouette.
        float horizonDip = sqrt(max(altitude * (2.0 * radius + altitude), 0.0)) / (radius + altitude);
        // This pass only blends radiance and never writes depth. Transparent
        // black leaves the target untouched and permits early depth tests.
        if (terrainClouds > 0.5 && dot(ray,up) < -horizonDip - 0.01) {
          gl_FragColor = vec4(0.0);
          return;
        }
        // At grazing angles the last row of triangles can fall just below the
        // reference sphere. Use full extinction there, as on the terrain ray.
        vec4 atmosphere = scatterAirSegment(up, altitude, ray, radius, height,
          sun, color, strength, 1.0e12, preserveAlbedo);
        atmosphere.rgb *= lightTint * stellarEnergy * stellarVisibility;
        // An extended disk is a much less concentrated emitter than a sun.
        // Temper forward scattering in its direction, leaving a clear view
        // through the high, thin air without drawing a second solar disc.
        if (diskHaze > 0.0) {
          float forwardSky = smoothstep(0.54,1.0,dot(ray,sun));
          float upperAir = smoothstep(-0.02,0.21,dot(ray,up));
          vec3 skyTint = mix(vec3(0.87,0.93,1.0),color,0.28);
          atmosphere.rgb *= mix(vec3(1.0), skyTint * mix(0.81,0.34,forwardSky), diskHaze);
          atmosphere.a *= mix(1.0, mix(0.89,0.43,upperAir*forwardSky), diskHaze);
        }
        if (dot(secondaryIrradiance, secondaryIrradiance) > 0.00001)
          atmosphere.rgb += scatterAtmosphere(up, altitude, ray, radius, height,
            secondarySunDirection, color, strength).rgb * secondaryIrradiance;
        float solarTransmission = 1.0;
        if (cloudVolume > 0.0) {
          vec4 cloud = scatterViewClouds(ray, 1.0e7);
          solarTransmission = 1.0 - cloud.a * 0.96;
          float combined = atmosphere.a + cloud.a * (1.0 - atmosphere.a);
          // Composite radiance, so opaque cloud banks retain their own light.
          atmosphere.rgb = (cloud.rgb * cloud.a + atmosphere.rgb * atmosphere.a * (1.0 - cloud.a))
            / max(combined, 0.00001);
          atmosphere.a = combined;
        }
        if (boundaryAir.a > 0.0) {
          vec4 mist = scatterBoundaryAir(ray, 1.0e7);
          float through = atmosphere.a * (1.0 - mist.a);
          atmosphere.a = through + mist.a;
          atmosphere.rgb = (atmosphere.rgb * through + mist.rgb * mist.a) / max(atmosphere.a, 0.00001);
        }
        // The local sky owns its sun, so it needs no solar-system sphere layer.
        float sunlight = smoothstep(-horizonDip - 0.01, -horizonDip + 0.01, dot(up, sun));
        float disk = (stellarDiskRadius > 0.0
          ? smoothstep(cos(stellarDiskRadius * 1.025), cos(stellarDiskRadius * 0.975), dot(ray, sun))
          : smoothstep(0.999972, 0.999987, dot(ray, sun))) * sunlight * solarTransmission * showSolarDisk;
        float sunset = 1.0 - smoothstep(-0.02, 0.18, dot(up, sun));
        vec3 solarColor = mix(vec3(3.4, 3.15, 2.55), vec3(3.6, 1.35, 0.36), sunset * min(strength, 1.0))
          * lightTint * stellarEnergy * stellarVisibility;
        atmosphere.rgb = mix(atmosphere.rgb, solarColor, disk);
        atmosphere.a = max(atmosphere.a, disk);
        gl_FragColor = atmosphere;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  constructor(private readonly shadowCaster?: THREE.Object3D) {
    this.groundShadow = new GroundShadow(this.light, shadowCaster);
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.skyMaterial);
    this.sky.frustumCulled = false;
    // Composite the sky before local terrain so mountain silhouettes occlude it.
    this.sky.renderOrder = -20;
    this.sky.visible = false;
    this.light.castShadow = true;
    this.light.shadow.bias = -0.00015;
    this.light.shadow.normalBias = 0.04;
    Object.assign(this.light.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 0.1, far: 400 });
    this.group.add(this.light, this.light.target, this.secondaryLight, this.secondaryLight.target, this.ambient);
    this.group.visible = false;
  }
  usesAtmosphere(ship: ShipDynamics, env = ship.environment) {
    return !!env.body.atmosphereKm && env.altitudeKm < env.body.atmosphereKm * 4 && !ship.warping;
  }
  configureLighting(quality: LightingQuality) {
    this.scatterLevel = quality.level;
    if (!quality.level) this.scatter?.hide();
    if (!quality.level && this.spray) this.spray.mesh.visible = false;
    if (!quality.shadowsEnabled) { this.light.shadow.map?.dispose(); this.light.shadow.map = null; }
    if (this.light.shadow.mapSize.x !== quality.shadowSize) {
      this.light.shadow.map?.dispose(); this.light.shadow.map = null;
      this.light.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    }
    if (!this.light.shadow.map) this.invalidateLanderShadow();
    this.terrainUniforms.groundCloudSteps.value = quality.cloudSteps;
    this.terrainUniforms.groundAtmosphereSteps.value = quality.atmosphereSteps;
    this.terrainUniforms.fieldReflections.value = quality.reflectionLevel;
    const defines = this.skyMaterial.defines;
    if (defines.ATMOSPHERE_STEPS !== quality.atmosphereSteps || defines.CLOUD_STEPS !== quality.cloudSteps) {
      defines.ATMOSPHERE_STEPS = quality.atmosphereSteps; defines.CLOUD_STEPS = quality.cloudSteps;
      this.skyMaterial.needsUpdate = true;
    }
  }
  // These images belong to the streaming cache. A disposed Three texture still
  // holds its source and can be uploaded again if a shader keeps sampling it.
  private readonly onHorizonMapDispose = ({ target }: THREE.Event<"dispose", THREE.Texture>) => {
    const { groundHorizonMap, groundHorizonCloudMap } = this.terrainUniforms;
    this.bindHorizonMaps(groundHorizonMap.value === target ? null : groundHorizonMap.value,
      groundHorizonCloudMap.value === target ? null : groundHorizonCloudMap.value);
  };
  private bindHorizonMaps(texture: THREE.Texture | null, cloudMap: THREE.Texture | null) {
    const fields = this.terrainUniforms;
    const ground = fields.groundHorizonMap, clouds = fields.groundHorizonCloudMap;
    if (ground.value === texture && clouds.value === cloudMap) return;
    // One listener per texture, even if both samplers share the same image.
    const previous = new Set([ground.value, clouds.value]), next = new Set([texture, cloudMap]);
    for (const map of previous) if (map && !next.has(map)) map.removeEventListener("dispose", this.onHorizonMapDispose);
    for (const map of next) if (map && !previous.has(map)) map.addEventListener("dispose", this.onHorizonMapDispose);
    ground.value = texture;
    clouds.value = cloudMap;
    if (!texture) fields.groundMapReady.value = 0;
    if (!cloudMap) fields.groundCloudMapReady.value = 0;
  }
  get hasHorizonPhoto() {
    const maps = this.terrainUniforms;
    return !!(maps.groundHorizonMap.value || maps.groundHorizonCloudMap.value);
  }

  /** Reuse a resident base image at entry without streaming or updating orbital models. */
  setHorizonMap(bodyId: string, texture: THREE.Texture | null, worldToSurfaceRotation: THREE.Matrix3,
      cloudMap: THREE.Texture | null = null, worldToCloudRotation = worldToSurfaceRotation,
      mapTint = new THREE.Vector3(1, 1, 1)) {
    this.horizonMapBodyId = bodyId;
    this.bindHorizonMaps(texture, cloudMap);
    this.terrainUniforms.groundMapRotation.value.copy(worldToSurfaceRotation);
    this.terrainUniforms.groundCloudRotation.value.copy(worldToCloudRotation);
    this.terrainUniforms.groundMapTint.value.copy(mapTint);
  }
  /** Space transitions only update the inexpensive sky, never local geometry. */
  updateSky(ship: ShipDynamics, camera: THREE.PerspectiveCamera, sunlight: THREE.PointLight,
    env: ShipDynamics["environment"], local = false, walker?: WalkingDynamics, illumination?: StellarSample[],
    orbitalLight?: StellarSample) {
    this.sky.visible = (this.usesAtmosphere(ship, env) || local && env.profile.solid) && !ship.warping;
    if (!this.sky.visible) { this.spaceVisibility = 1; return; }
    const center = new THREE.Vector3().fromArray(env.body.position);
    const sun = sunlight.position.clone().normalize();
    const day = THREE.MathUtils.smoothstep(env.outward.dot(sun), -0.18, 0.12);
    const scale = ship.scale;
    const cameraRadial = ship.localFrame.bodyId === env.body.id ? ship.bodyRadialM
      : new THREE.Vector3().fromArray(scale.universeDeltaToMetres(ship.position.toArray(), center.toArray()));
    if (local) cameraRadial.add(camera.position).sub(walker?.active ? walker.localShipPositionM : ship.localPositionM);
    else cameraRadial.addScaledVector(camera.position, scale.metresPerUnit);
    const cameraAltitudeKm = Math.max(0, (cameraRadial.length() - env.body.radius * scale.metresPerUnit) / METRES_PER_KILOMETRE);
    const depth = env.body.atmosphereKm ? 1 - cameraAltitudeKm / env.body.atmosphereKm : 0;
    this.spaceVisibility = this.sky.visible ? 1 - day * THREE.MathUtils.smoothstep(depth, 0, 0.65) * 0.98 : 1;
    const uniforms = this.skyMaterial.uniforms;
    uniforms.rotation.value.setFromMatrix4(this.skyRotation.makeRotationFromQuaternion(camera.quaternion));
    uniforms.up.value.copy(cameraRadial).normalize();
    uniforms.sun.value.copy(sun);
    uniforms.sunColor.value.copy(sunlight.color);
    const tidal = ship.systemId === "black-hole";
    uniforms.showSolarDisk.value = Number(!tidal);
    // The surface pass puts air in front of the disk and orbital cloud
    // shells. Preserve that order when they move into the same scene.
    this.sky.renderOrder = !local && (tidal || env.body.id in cloudShell) ? 2 : -20;
    const height = env.body.atmosphereKm ?? 1;
    const orbital = tidal && !local ? THREE.MathUtils.smoothstep(cameraAltitudeKm / height, 1.1, 3.8) : 0;
    uniforms.diskHaze.value = tidal ? 1 - orbital : 0;
    const samples = illumination ?? sampleStellarLighting(ship.activeBodies, ship.position, ship.config.unitsKm);
    const primary = samples[0];
    uniforms.lightTint.value.copy(primary?.color ?? this.neutral);
    uniforms.stellarEnergy.value = primary?.energy ?? 0;
    uniforms.stellarVisibility.value = primary?.visibility ?? 0;
    // At four atmosphere heights the analytic shell takes over. Blend its
    // planet-centred sample into the actual ship view before that boundary.
    // The difference is most visible when the disk grazes the terminator.
    if (orbital && orbitalLight) {
      uniforms.sun.value.lerp(orbitalLight.direction, orbital).normalize();
      uniforms.stellarVisibility.value = THREE.MathUtils.lerp(uniforms.stellarVisibility.value, orbitalLight.visibility, orbital);
    }
    uniforms.secondarySunDirection.value.copy(samples[1]?.direction ?? this.zero);
    uniforms.secondaryIrradiance.value.copy(samples[1]?.color ?? this.vacuum)
      .multiplyScalar((samples[1]?.energy ?? 0) * (samples[1]?.visibility ?? 0));
    const source = env.body.systemId === "barnard"
      ? ship.activeBodies.find(body => body.id === "barnard-star") : undefined;
    uniforms.stellarDiskRadius.value = source
      ? Math.asin(Math.min(1, source.radius / Math.max(sunlight.position.length(), source.radius))) : 0;
    uniforms.color.value.set(env.profile.sky);
    uniforms.altitude.value = cameraAltitudeKm;
    uniforms.cloudKind.value = groundMaterialKind(env.body.id);
    // Compile out procedural noise gradients on the three wind-swept
    // worlds. Their different weather and light remain uniforms.
    const tidalSky = uniforms.cloudKind.value > 0;
    if (!!this.skyMaterial.defines.TIDAL_CLOUDS !== tidalSky) {
      if (tidalSky) this.skyMaterial.defines.TIDAL_CLOUDS = true;
      else delete this.skyMaterial.defines.TIDAL_CLOUDS;
      this.skyMaterial.needsUpdate = true;
    }
    const terrain = local ? uniforms.cloudKind.value : 0;
    const weather = atmosphereCloudProfile(env.body.id, env.body.atmosphereKm ?? 0);
    uniforms.terrainClouds.value = Number(local && env.profile.solid && weather.opacity > 0);
    uniforms.preserveAlbedo.value = uniforms.terrainClouds.value && !terrain ? 0 : 1;
    const mist = uniforms.boundaryAir.value;
    if (terrain && env.groundAltitudeKm < 2) {
      const tint = uniforms.color.value;
      const light = 0.012 + 0.76 * day * (primary?.visibility ?? 0);
      const density = terrain === 1 ? 0.23 : terrain === 2 ? 0.072 : 0.126;
      const nearGround = 1 - THREE.MathUtils.smoothstep(env.groundAltitudeKm, 0.04, 0.75);
      mist.set((tint.r * 0.77 + 0.11) * light, (tint.g * 0.77 + 0.12) * light,
        (tint.b * 0.77 + 0.13) * light, density * nearGround);
    } else mist.w = 0;
    uniforms.radius.value = env.body.radius * ship.config.unitsKm;
    uniforms.height.value = height;
    uniforms.strength.value = env.body.atmosphereKm ? atmosphereStrength(env.body.id) : 0;
    uniforms.aspect.value = camera.aspect;
    uniforms.fov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    uniforms.cloudVolume.value = weather.opacity * (1 - THREE.MathUtils.smoothstep(cameraAltitudeKm, 18 * weather.scale, 36 * weather.scale));
    uniforms.cloudScale.value = weather.scale;
    uniforms.cloudCoverage.value = weather.coverage;
    uniforms.cumulusEdge.value = weather.cumulusEdge ?? 0;
    uniforms.cloudColor.value.set(weather.tint);
    uniforms.time.value = ship.elapsed;
  }
  invalidateLanderShadow() {
    this.light.shadow.autoUpdate = true;
    this.shadowBody = undefined;
  }

  releaseLocalDraw() {
    this.clipGround = false;
    this.terrainUniforms.fieldWash.value.w = 0;
    if (this.spray) this.spray.mesh.visible = false;
    this.visibleGround.dispose();
    this.invalidateLanderShadow();
  }

  /** Leaving flight retires the walker's mesh and shadow targets. Keep the
   * globe and its materials available for returning to the same landing site. */
  releaseIdleSurface() {
    this.releaseLocalDraw();
    this.spray?.dispose();
    this.spray = undefined;
    this.disposeCollisionGround();
    const shadow = this.light.shadow;
    shadow.dispose();
    // LightShadow.dispose() frees the targets but keeps both references.
    // Three allocates fresh targets on the next render only when null.
    shadow.map = shadow.mapPass = null;
  }

  renderLocal(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    // Only the colour pass of the two close grids can be clipped. Neither
    // Rapier nor terrain stitching should ever see the reduced index ranges.
    const canClip = this.clipGround && renderer.shadowMap.type !== THREE.VSMShadowMap;
    if (!this.group.visible || !canClip) {
      if (!canClip) this.visibleGround.dispose();
      renderer.render(scene, camera);
      return;
    }
    // The three tidal surfaces already include the air and cloud radiance
    // along each ray. Draw their opaque pixels before the distant sky, but
    // keep the original order during the translucent orbital handoff.
    const sky = this.skyMaterial;
    const depthSky = this.sky.visible && this.cloudUniforms.cloudKind.value > 0
      && sky.uniforms.terrainClouds.value === 1 && this.horizon?.material.opacity === 1
      && renderer.getRenderTarget?.()?.depthBuffer;
    const order = this.sky.renderOrder, depthTest = sky.depthTest;
    this.visibleGround.update(camera, this.horizon, this.collisionGround);
    try {
      if (depthSky) {
        this.sky.renderOrder = -13.5; // After the walking grid and before contact shadows.
        sky.depthTest = true;
      }
      renderer.render(scene, camera);
    } finally {
      this.sky.renderOrder = order;
      sky.depthTest = depthTest;
      this.visibleGround.restore();
    }
  }

  /** The last kilometre is drawn in the terrain pass. Match its sky and
   * daylight in the independent hull pass before handing off the geometry. */
  blendApproachLight(up: THREE.Vector3, blend: number, primary: THREE.DirectionalLight,
    secondary: THREE.DirectionalLight, ambient: THREE.HemisphereLight) {
    primary.intensity = THREE.MathUtils.lerp(primary.intensity, this.light.intensity, blend);
    secondary.intensity = THREE.MathUtils.lerp(secondary.intensity, this.secondaryLight.intensity, blend);
    ambient.intensity = THREE.MathUtils.lerp(ambient.intensity, this.ambient.intensity, blend);
    ambient.color.lerp(this.ambient.color, blend);
    ambient.groundColor.lerp(this.ambient.groundColor, blend);
    // Rotate the hemisphere instead of interpolating through a zero vector
    // on approach to the south pole.
    this.skyTurn.setFromUnitVectors(ambient.position, up);
    ambient.position.applyQuaternion(this.approachTurn.identity().slerp(this.skyTurn, blend));
  }

  /** With only the parked lander casting, waves, clouds and the viewing
   * camera can change without changing a single shadow-map texel. */
  private updateLanderShadow(ship: ShipDynamics, env: ShipDynamics["environment"], shipLocal: THREE.Vector3, staticLander: boolean) {
    if (!staticLander || !this.light.castShadow) {
      this.invalidateLanderShadow();
      return;
    }
    const shadow = this.light.shadow;
    shadow.autoUpdate = false;
    if (shadow.map && this.shadowBody === env.body.id && this.shadowOrigin.equals(this.group.position)
      && this.shadowTarget.equals(this.light.target.position) && this.shadowPosition.equals(this.light.position)
      && this.shadowShip.equals(shipLocal) && this.shadowUp.equals(env.outward)
      && this.shadowAttitude.equals(ship.orientation)) return;
    this.shadowBody = env.body.id;
    this.shadowOrigin.copy(this.group.position);
    this.shadowTarget.copy(this.light.target.position);
    this.shadowPosition.copy(this.light.position);
    this.shadowShip.copy(shipLocal);
    this.shadowUp.copy(env.outward);
    this.shadowAttitude.copy(ship.orientation);
    // Keep the dirty flag set until WebGLShadowMap has actually rendered.
    shadow.needsUpdate = true;
  }

  update(ship: ShipDynamics, camera: THREE.PerspectiveCamera, sunlight: THREE.PointLight,
    walker?: WalkingDynamics, env = ship.environment,
    samples = sampleStellarLighting(ship.activeBodies, ship.position, ship.config.unitsKm), staticLander = false,
    orbitalWeight = 0, groundMapBlend = 1) {
    this.updateSky(ship, camera, sunlight, env, true, walker, samples);
    this.terrainUniforms.fieldWash.value.w = 0;
    if (this.spray) this.spray.mesh.visible = false;
    const tidal = ship.systemId === "black-hole";
    // The sky still has to attenuate the part of the orbital globe showing
    // through the translucent terrain. Skip the near mesh at full altitude.
    if (orbitalWeight > 0) {
      const sky = this.skyMaterial.uniforms;
      sky.terrainClouds.value = 0;
      sky.preserveAlbedo.value = Math.max(sky.preserveAlbedo.value, orbitalWeight);
    }
    if (orbitalWeight === 1) {
      // Avoid uploading the same grid on short oscillations at the upper edge.
      this.clipGround = this.clipGround && this.horizonBodyId === env.body.id
        && env.altitudeKm < (env.body.atmosphereKm ?? 0) * atmosphereEntry.upper + 2;
      this.group.visible = false;
      return;
    }
    const center = new THREE.Vector3().fromArray(env.body.position);
    const sun = sunlight.position.clone().normalize();
    const day = THREE.MathUtils.smoothstep(env.outward.dot(sun), -0.18, 0.12);
    this.group.visible = (env.profile.solid || !!env.body.atmosphereKm) && !ship.warping;
    if (!this.group.visible) return;
    const walking = !!walker?.active;
    const scale = ship.scale;
    const shipLocal = walking ? walker!.localShipPositionM : ship.localPositionM;
    const shipRadialM = ship.localFrame.bodyId === env.body.id ? ship.bodyRadialM
      : new THREE.Vector3().fromArray(scale.universeDeltaToMetres(ship.position.toArray(), center.toArray()));
    const outward = walking ? walker!.outward : env.outward;
    const surfacePoint = outward.clone().multiplyScalar(env.body.radius * scale.metresPerUnit);
    // Subtract the radial anchor in double precision BEFORE uploading Float32 vertices.
    if (!this.horizon || this.horizonBodyId !== env.body.id
      || this.anchor.distanceToSquared(surfacePoint) > anchorLimitM(ship, env, walking) ** 2) {
      this.anchor.copy(surfacePoint);
      this.rebuildHorizon(ship, env, outward);
      this.joinDirty = true;
    }
    this.group.position.copy(shipLocal).add(this.anchor).sub(shipRadialM);
    this.horizon!.position.set(0, 0, 0);
    this.horizon!.material.opacity = 1 - orbitalWeight;
    this.terrainUniforms.groundCamera.value.copy(camera.position).sub(this.group.position);
    this.updateCollisionGround(env.body.id, walker);
    this.terrainUniforms.fieldTime.value = ship.elapsed;
    this.terrainUniforms.fieldClose.value = env.profile.solid
      ? 1 - THREE.MathUtils.smoothstep(env.groundAltitudeKm, 2, grainLimitKm) : 0;
    // The tidal worlds already need the clipped mesh during orbital entry.
    // Reuse it down to the landing site. Other bodies only need the near grid.
    this.clipGround = env.profile.solid && (tidal || env.groundAltitudeKm < grainLimitKm + (this.clipGround ? 2 : 0));
    this.terrainUniforms.fieldDay.value = day * (samples[0]?.visibility ?? 0);
    if (env.body.id === "miller" && samples[0]) {
      this.terrainUniforms.fieldShadowAngle.value = samples[0].body.radius / Math.max(sunlight.position.length(), 1e-6);
      const suit = this.terrainUniforms.fieldExplorer.value;
      if (walking) {
        const feet = walker!.localPositionM, origin = this.group.position;
        suit.set(feet.x - origin.x, feet.y - origin.y, feet.z - origin.z, 1);
      } else suit.w = 0;
    }
    this.terrainUniforms.groundSun.value.copy(sun);
    const barnard = env.body.systemId === "barnard";
    this.tracks.update(tidal ? walker : undefined, ship.elapsed, this.anchor,
      this.terrainUniforms.fieldEast.value, this.terrainUniforms.fieldNorth.value);
    this.terrainUniforms.groundLightTint.value.set(0xffffff);
    if (barnard || tidal) this.terrainUniforms.groundLightTint.value.copy(sunlight.color);
    // Match orbital albedo at the atmosphere boundary. Diffuse skylight
    // builds up below it as the column of air above the observer thickens.
    const airDepth = tidal && env.body.atmosphereKm
      ? 1 - THREE.MathUtils.smoothstep(env.altitudeKm / env.body.atmosphereKm, 0.15, 1) : 1;
    this.terrainUniforms.groundNightFloor.value = barnard ? 0.0035 : 0.009 + 0.006 * airDepth;
    this.terrainUniforms.groundFog.value.set(env.profile.sky).multiplyScalar(0.035 + day * 0.7);
    this.terrainUniforms.groundAtmosphere.value = env.body.atmosphereKm ? day : 0;
    this.terrainUniforms.groundMapReady.value = Number(this.horizonMapBodyId === env.body.id && !!this.terrainUniforms.groundHorizonMap.value);
    this.terrainUniforms.groundCloudMapReady.value = Number(this.horizonMapBodyId === env.body.id && !!this.terrainUniforms.groundHorizonCloudMap.value);
    this.terrainUniforms.groundMapBlend.value = groundMapBlend;
    const cloudScale = this.cloudUniforms.cloudScale.value;
    const cover = THREE.MathUtils.smoothstep(this.cloudUniforms.altitude.value,
      (tidal ? 16 : 18) * cloudScale, 36 * cloudScale);
    this.terrainUniforms.groundCloudMapBlend.value = env.body.id === "venus" ? cover * groundMapBlend : cover;
    const focus = (walker?.active ? walker.localPositionM : shipLocal).clone().sub(this.group.position);
    if (tidal && !walking && env.groundAltitudeKm < 0.036
      && (ship.landingPhase === "descending" || ship.landingPhase === "ascending"))
      this.updateWash(ship, env, focus, sun);
    // At rest Rapier can settle by micrometres on each turn. Hold both ends
    // of the directional light at the last projection until the accumulated
    // drift reaches 1 mm (less than 1/39 of a texel at 2048). Never move the camera.
    if (walking && staticLander && this.shadowBody === env.body.id && this.shadowOrigin.equals(this.group.position)
      && this.shadowTarget.distanceToSquared(focus) < 1e-6) focus.copy(this.shadowTarget);
    this.light.target.position.copy(focus);
    this.light.position.copy(focus).addScaledVector(sun, 150);
    this.light.color.copy(samples[0]?.color ?? this.terrainUniforms.groundLightTint.value);
    this.light.intensity = 3.4 * day * (samples[0]?.energy ?? 0) * (samples[0]?.visibility ?? 0);
    // The explorer group owns the only shadow casters in the surface pass.
    // In a parked cockpit it is hidden. On foot it still contains the lander.
    const visible = this.shadowCaster?.visible
      ?? (!!walker?.active || (ship.landingPhase === "landed" && ship.camera === "chase"));
    this.light.castShadow = visible && this.light.intensity > 0;
    this.updateLanderShadow(ship, env, shipLocal, staticLander);
    // Three expands the physical lighting loop by visible light count.
    // Keep that count stable through eclipses and skip absent companions.
    this.secondaryLight.visible = !!samples[1];
    this.secondaryLight.target.position.copy(focus);
    this.secondaryLight.position.copy(focus).addScaledVector(samples[1]?.direction ?? sun, 150);
    this.secondaryLight.color.copy(samples[1]?.color ?? this.light.color);
    const secondaryDay = samples[1] ? THREE.MathUtils.smoothstep(env.outward.dot(samples[1].direction), -0.18, 0.12) : 0;
    this.secondaryLight.intensity = 3.4 * secondaryDay * (samples[1]?.energy ?? 0) * (samples[1]?.visibility ?? 0);
    // Low-angle disc illumination leaves the leeward faces in skylight.
    this.ambient.color.set(tidal ? "#bfdcf3" : "#d9d9d9");
    this.ambient.groundColor.set(tidal ? env.profile.ground : "#323232");
    this.ambient.intensity = airDepth * ((barnard ? 0.01 : 0.015) + day * (tidal ? 1.25 : env.body.atmosphereKm ? 0.39 : 0.075));
    // Three.js takes a HemisphereLight's direction from its world position.
    // Cancel the moving terrain anchor, including the walker's origin shift.
    this.ambient.position.copy(outward).sub(this.group.position);
    if (env.body.id === "mann" || env.body.id === "edmunds") {
      if (!this.scatterLevel || (!walking && env.groundAltitudeKm > detailAltitudeKm)) {
        this.scatter?.hide();
      } else {
        const speed = walking ? 0 : ship.velocity.length() * scale.metresPerUnit;
        if (!this.scatter && speed < detailSpeedMps) {
          this.scatter = new GroundScatter(env.body.id, this.terrainUniforms);
          this.group.add(this.scatter.chips, this.scatter.contacts);
        }
        this.scatter?.update(this.scatterLevel, speed, camera, this.anchor, this.horizon!, this.collisionGround, this.terrainJoin);
      }
    }
  }
  /** Both the terrain and the airborne layer follow the same point directly
   * under the hull, in the moving terrain frame. No wall clock or history. */
  private updateWash(ship: ShipDynamics, env: ShipDynamics["environment"], focus: THREE.Vector3, sun: THREE.Vector3) {
    const kind = groundMaterialKind(env.body.id);
    const height = env.groundAltitudeKm * METRES_PER_KILOMETRE;
    if (!kind || height <= 0) return;
    const rate = Math.abs(ship.velocity.dot(env.outward)) * ship.scale.metresPerUnit;
    const power = THREE.MathUtils.smoothstep(height, 0, ship.landingPhase === "ascending" ? 3 : 2)
      * (1 - THREE.MathUtils.smoothstep(height, 6, 36)) * (0.78 + 0.22 * THREE.MathUtils.smoothstep(rate, 0, 15));
    if (power < 0.001) return;
    const point = this.washPoint.copy(focus).addScaledVector(env.outward, -height - LANDING_CLEARANCE_KM * METRES_PER_KILOMETRE);
    const fields = this.terrainUniforms;
    fields.fieldWash.value.set(point.dot(fields.fieldEast.value), point.dot(fields.fieldNorth.value), height, power);
    if (!this.scatterLevel) return;
    if (!this.spray) {
      this.spray = new LandingSpray(this.cloudUniforms.atmosphericField.value);
      this.group.add(this.spray.mesh);
    }
    this.spray.mesh.position.copy(point);
    this.spray.update(kind, this.scatterLevel, ship.elapsed, power, height, env.outward, sun, fields.fieldDay.value);
  }

  private rebuildHorizon(ship: ShipDynamics, env: ShipDynamics["environment"], outward: THREE.Vector3) {
    const fields = this.terrainUniforms;
    if (!fields.fieldGrain.value) fields.fieldGrain.value = createGroundGrain();
    const east = fields.fieldEast.value, north = fields.fieldNorth.value;
    if (this.horizonBodyId !== env.body.id) {
      // Start on a stable local grid. An exactly perpendicular tangent
      // frame would sample (0,0) at every first touchdown on the planet.
      this.fieldUp.copy(outward);
      if (groundMaterialKind(env.body.id)) this.fieldUp.multiplyScalar(32).round().normalize();
      if (Math.abs(this.fieldUp.y) < 0.97) east.set(0, 1, 0); else east.set(0, 0, 1);
      east.cross(this.fieldUp).normalize();
      north.crossVectors(this.fieldUp, east).normalize();
      this.fieldPhase.set(0, 0);
    } else if (this.fieldUp.dot(outward) < 0.94) {
      // On a long traverse transport the local axes and preserve both
      // texture phases directly underneath the moving observer.
      this.fieldPhase.x = (this.fieldPhase.x + this.anchor.dot(east)) % 65536;
      this.fieldPhase.y = (this.fieldPhase.y + this.anchor.dot(north)) % 65536;
      east.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(this.fieldUp, outward)).normalize();
      this.fieldUp.copy(outward);
      north.crossVectors(outward, east).normalize();
    }
    const eastM = this.anchor.dot(east) + this.fieldPhase.x;
    const northM = this.anchor.dot(north) + this.fieldPhase.y;
    fields.fieldOffset.value.set(eastM % 2048, northM % 2048);
    fields.fieldRegionOffset.value.set(eastM % 65536, northM % 65536);
    const retained = this.horizonBodyId === env.body.id ? this.horizon : undefined;
    if (!retained) {
      this.clipGround = false;
      this.disposeCollisionGround();
      this.scatter?.dispose();
      this.scatter = undefined;
      this.echoTerrain?.dispose();
      this.echoTerrain = undefined;
      if (this.horizon) {
        this.group.remove(this.horizon);
        this.horizon.geometry.dispose();
        (this.horizon.material as THREE.Material).dispose();
      }
      this.horizonBodyId = env.body.id;
    }
    const geometry = retained?.geometry ?? new THREE.SphereGeometry(1, meridians, rings);
    const position = geometry.getAttribute("position");
    if (!retained) {
      geometry.setAttribute("surfaceRadial", new THREE.BufferAttribute(new Float32Array(position.count * 3), 3));
      geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(position.count * 3), 3));
    }
    const directions = geometry.getAttribute("surfaceRadial"), colors = geometry.getAttribute("color");
    const offsets = horizonTemplate();
    const pose = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), outward);
    const normal = new THREE.Vector3(), point = new THREE.Vector3();
    const ground = new THREE.Color(env.profile.solid ? env.profile.ground : env.profile.sky);
    const earthTint = new THREE.Color("#70834f"), color = new THREE.Color();
    const radiusM = ship.scale.universeDistanceToMeters(env.body.radius);
    const sample = unitTerrainSampler(env.body.id);
    for (let i = 0; i < position.count; i++) {
      normal.fromArray(offsets, i * 3).applyQuaternion(pose);
      directions.setXYZ(i, normal.x, normal.y, normal.z);
      const height = sample(normal.x, normal.y, normal.z);
      point.copy(normal).multiplyScalar(radiusM + height * METRES_PER_KILOMETRE).sub(this.anchor);
      position.setXYZ(i, point.x, point.y, point.z);
      const shade = env.profile.solid ? groundFallbackShade(height)
        : 0.78 + Math.sin(normal.y * 55 + Math.sin(normal.x * 10 + normal.z * 8) * 1.3) * 0.12;
      color.copy(ground).multiplyScalar(shade);
      if (env.body.id === "earth") color.lerp(earthTint, 0.16);
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    position.needsUpdate = directions.needsUpdate = colors.needsUpdate = true;
    updateHorizonNormals(geometry);
    geometry.boundingSphere = null;
    if (retained) return;
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, transparent: true });
    const kind = groundMaterialKind(env.body.id);
    const localClouds = env.profile.solid && atmosphereCloudProfile(env.body.id, env.body.atmosphereKm ?? 0).opacity > 0;
    const airAtHorizon = localClouds && !kind;
    const echoMoon = env.body.id === "echo-thalassa" || env.body.id === "cinder";
    material.customProgramCacheKey = () => (echoMoon ? "echo-globe" : `surface-globe-${kind}-${localClouds}`) + "-bounded-shadow-v1";
    if (echoMoon) this.echoTerrain = echoTerrainTexture(env.body.id);
    material.onBeforeCompile = shader => {
      this.groundShadow.patch(shader);
      Object.assign(shader.uniforms, this.terrainUniforms);
      if (localClouds) Object.assign(shader.uniforms, this.cloudUniforms);
      if (airAtHorizon) {
        const id = env.body.id;
        const shell = id === "earth" || id === "venus" ? cloudShell[id] : 0;
        shader.uniforms.cloudPhotoHeight = { value: radiusM * shell / METRES_PER_KILOMETRE };
        shader.uniforms.opaqueCloudPhoto = { value: id === "venus" };
        shader.uniforms.airTint = this.skyMaterial.uniforms.color;
        shader.uniforms.airHeight = this.skyMaterial.uniforms.height;
        shader.uniforms.airStrength = this.skyMaterial.uniforms.strength;
      }
      if (echoMoon) {
        shader.uniforms.echoTerrain = { value: this.echoTerrain };
        shader.uniforms.oceanMoon = { value: env.body.id === "echo-thalassa" ? 1 : 0 };
      }
      shader.vertexShader = shader.vertexShader.replace("#include <common>",
        "#include <common>\nvarying vec3 groundPosition, groundRadial; attribute vec3 surfaceRadial; uniform vec3 groundVertexOffset;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>\ngroundPosition = position + groundVertexOffset; groundRadial = surfaceRadial;`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
        #define GROUND_KIND ${kind}
        varying vec3 groundPosition, groundRadial; uniform vec3 groundCamera, groundFog, groundSun, groundMapTint, groundLightTint;
        uniform float groundNightFloor;
        uniform sampler2D groundHorizonMap, groundHorizonCloudMap;
        uniform mat3 groundMapRotation, groundCloudRotation;
        uniform float groundAtmosphere, groundMapReady, groundCloudMapReady, groundMapBlend, groundCloudMapBlend;
        ${groundGrainUniforms}
        ${localClouds ? `
          uniform int groundCloudSteps;
          #define CLOUD_STEPS groundCloudSteps
          ${stellarShader}
          ${weatherShader}
          ${entryClouds}` : ""}
        ${airAtHorizon ? `
          uniform vec3 airTint;
          uniform float airHeight, airStrength, cloudPhotoHeight;
          uniform bool opaqueCloudPhoto;
          uniform int groundAtmosphereSteps;
          #define ATMOSPHERE_STEPS groundAtmosphereSteps
          ${atmosphereScattering}` : ""}
        ${echoMoon ? `uniform sampler2D echoTerrain; uniform float oceanMoon; ${echoSurfaceColor}` : ""}
        ${groundMapSampling}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec3 horizonPhoto = diffuseColor.rgb;
          float horizonCover = 0.0;
          ${echoMoon ? `
            vec3 echoRadial = normalize(groundMapRotation * groundRadial);
            vec2 echoField = sampleGroundMap(echoTerrain, echoRadial).rg;
            diffuseColor.rgb = echoLandColor(echoRadial, echoField.r, echoField.g, oceanMoon);
            horizonPhoto = diffuseColor.rgb;` : ""}
          if (groundMapReady * groundMapBlend > 0.0) {
            horizonPhoto = sampleGroundMap(groundHorizonMap, groundMapRotation * groundRadial).rgb * groundMapTint;
            diffuseColor.rgb = mix(diffuseColor.rgb, horizonPhoto, groundMapBlend);
          }
          ${airAtHorizon ? projectedCloudMap : ""}
          #if GROUND_KIND > 0
            if (groundCloudMapBlend > 0.001) {
              horizonCover = projectedWeatherCover(groundPosition - groundCamera, float(GROUND_KIND))
                * groundCloudMapBlend;
              vec3 cloudAlbedo = GROUND_KIND == 3 ? vec3(0.98,0.68,0.45) : vec3(0.78,0.88,1.0);
              diffuseColor.rgb = mix(diffuseColor.rgb,cloudAlbedo,horizonCover);
            }
          #endif
          ${groundGrainColour}`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          ${groundGrainNormals}`)
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
          // Keep photographic albedo inside the BRDF: real slope normals and
          // shadow maps survive map loading, including the Rapier ground mesh.
          reflectedLight.directDiffuse *= (1.0 - horizonCover * 0.26);
          reflectedLight.directSpecular *= (1.0 - horizonCover * 0.26);
          #if GROUND_KIND == 1
            // Water reflects an extended disk, not a point emitter.
            reflectedLight.directSpecular *= 1.0 - (fieldReflections > 0 ? 0.96 : 1.0) * fieldWeight;
          #endif
        `)
        .replace("#include <opaque_fragment>", `${groundAerialLight}
          ${airAtHorizon ? groundAir : ""}
          ${localClouds ? groundEntryClouds : ""}
          #include <opaque_fragment>`);
    };
    this.horizon = new THREE.Mesh(geometry, material);
    this.horizon.name = "complete-surface-globe";
    this.horizon.frustumCulled = false;
    this.horizon.receiveShadow = true;
    this.horizon.renderOrder = -15;
    this.horizon.onBeforeRender = this.groundShadow.beforeRender;
    this.group.add(this.horizon);
  }
  private disposeCollisionGround() {
    if (!this.collisionGround) return;
    this.group.remove(this.collisionGround, this.terrainJoin!);
    this.collisionGround.geometry.dispose();
    this.terrainJoin!.geometry.dispose();
    this.collisionGround.material.dispose(); // shared by both near meshes
    this.terrainJoin = this.collisionGround = this.collisionPatch = undefined;
    this.horizon?.geometry.setDrawRange(0, Infinity);
  }
  private updateCollisionGround(bodyId: BodyId, walker?: WalkingDynamics) {
    const patch = walker?.active ? walker.terrainPatch : undefined;
    if (!patch) return this.disposeCollisionGround();
    const globe = this.horizon!;
    if (!this.collisionGround) {
      const source = globe.material;
      const material = source.clone();
      material.onBeforeCompile = (shader, renderer) => {
        source.onBeforeCompile(shader, renderer);
        shader.uniforms.groundVertexOffset = this.patchVertexOffset;
      };
      material.customProgramCacheKey = () => `rapier-ground-${bodyId}-bounded-shadow-v1`;
      const createMesh = (name: string) => {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
        mesh.name = name;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.renderOrder = -14;
        mesh.onBeforeRender = this.groundShadow.beforeRender;
        this.group.add(mesh);
        return mesh;
      };
      this.collisionGround = createMesh("rapier-collision-ground");
      this.terrainJoin = createMesh("walking-terrain-join");
    }
    // Origin shifts revise the collider, but retain the patch-local render data.
    // Only a replacement patch or a new globe anchor needs new bridge samples.
    if (this.collisionPatch !== patch) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(patch.renderPositions, 3));
      geometry.setAttribute("surfaceRadial", new THREE.BufferAttribute(patch.renderRadials, 3));
      geometry.setAttribute("color", new THREE.BufferAttribute(patch.renderColors, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(patch.renderNormals, 3));
      geometry.setIndex(new THREE.BufferAttribute(patch.indices, 1));
      this.collisionGround.geometry.dispose();
      this.collisionGround.geometry = geometry;
      this.collisionPatch = patch;
      this.joinDirty = true;
    }
    if (this.joinDirty) {
      const join = buildTerrainJoin(bodyId, patch, globe.geometry, this.anchor);
      globe.geometry.setDrawRange(join.firstIndex, globe.geometry.index!.count - join.firstIndex);
      this.terrainJoin!.geometry.dispose();
      this.terrainJoin!.geometry = join.geometry;
      this.joinDirty = false;
    }
    this.collisionGround.position.copy(patch.centerLocalM).sub(this.group.position);
    this.terrainJoin!.position.copy(this.collisionGround.position);
    this.patchVertexOffset.value.copy(this.collisionGround.position);
  }
  dispose() {
    this.releaseIdleSurface();
    this.bindHorizonMaps(null, null);
    this.scatter?.dispose();
    this.cloudUniforms.atmosphericField.value.dispose();
    this.terrainUniforms.fieldGrain.value?.dispose();
    this.echoTerrain?.dispose();
    this.horizon?.geometry.dispose();
    (this.horizon?.material as THREE.Material | undefined)?.dispose();
    this.sky.geometry.dispose();
    this.skyMaterial.dispose();
  }
}
