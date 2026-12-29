import * as THREE from "three";
import { createAsteroidBelt } from "./orbital-structures";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EARTH, getBody, STAR_SYSTEMS } from "./solar-system";
import type { BodyId, Layer, SystemId } from "./solar-system";
import { EarthVisibility } from "./earth-visibility";
import { createPlanetModel, atmosphereFragment, mapSampling, noise, setSurfaceMap } from "./planet-models";
import { SURFACE_MAPS } from "./body-textures";
import type { PlanetModel } from "./planet-models";
import { bodySystem, systemConfig } from "../shared/world-navigation.mjs";
import { ShipDynamics, emptyInput } from "./ship-dynamics";
import { constrainChaseCamera, flightDisplayOrientation, frameChaseClimb, LaunchPitch } from "./chase-camera";
import { FlightControls } from "./flight-controls";
import { WalkingDynamics } from "./walking-dynamics";
import { initializeWalkingPhysics, walkingPhysicsReady } from "./walking-physics";
import { prepareTerrainFields } from "../shared/terrain-fields.mjs";
import { SpatialScale } from "../shared/spatial-frame.mjs";
import { ExplorerView } from "./explorer-view";
import { createPilotedHull, createStarshipReflection } from "./starship-hull";
import { StationInterior } from "./station-interior";
import { STATION_SPAWN } from "../shared/station-layout.mjs";
import { validateFlightState, world } from "../shared/flight-state.mjs";
import { createShip, SHIP_LENGTH_KM } from "./ship-model";
import { createWarpEffect } from "./warp-effect";
import { FlightLight } from "./flight-light";
import { GalaxySky, selectGalaxyFile } from "./galaxy-sky";
import { SkyFrameCache } from "./sky-frame-cache";
import { SurfaceScene } from "./surface-scene";
import { sampleStellarLighting, stellarShader, stellarUniforms } from "./stellar-light";
import type { StellarSample } from "./stellar-light";
import { HdrPipeline } from "./hdr-pipeline";
import { publishAttribute, publishMetric, RenderMetrics } from "./render-metrics";
import { lightingQuality } from "./lighting-quality";
import { bridgeEarthState, Earthshine } from "./bridge-lighting";
import { atmosphereEntry, atmosphereStrength, cloudShell } from "./atmosphere";
import { surfaceProfile, LANDING_CLEARANCE_KM } from "../shared/surface.mjs";
import { projectFlightTarget } from "./flight-target";
import type { FlightTargetStats } from "./flight-target";
import type { FlightState, WorldConfig } from "../shared/flight-state.mjs";
import { RenderBudget } from "./render-budget";
import { EarthDetail, earthDetailSampling } from "./earth-detail";
import type { RenderQuality } from "./earth-detail";
import { GRAPHICS_EVENT, FrameLimiter, readGraphics, writeGraphics, graphicsPreset, textureBudgetBytes } from "./graphics-settings";
import type { GraphicsSettings } from "./graphics-settings";
import { SceneTextures, surfaceIdleMs } from "./scene-textures";
import { FlightRenderPolicy } from "./render-mode";
import type { FlightRenderMode } from "./render-mode";
import { surfaceMapRotation } from "./surface-map-pose";
import { StarMapScene } from "./star-map-scene";
import type { MapSelection, MapTarget } from "./star-map-data";

export type View = "overview" | "close" | "night";
export type SurfacePlacement = { kind: "ship" | "person"; normal: [number, number, number] };

export interface SceneStats {
  altitudeKm: number;
  fps: number;
}

export interface FlightStats {
  systemId: SystemId;
  renderMode: FlightRenderMode | "station";
  engine: ShipDynamics["engine"];
  cruiseSpeedKm: number;
  lowFlightSpeedMps: number;
  engineMode: ShipDynamics["engineMode"];
  environment: ShipDynamics["environment"];
  warpBlockReason: string | null;
  warpPhase: ShipDynamics["warpPhase"];
  warpProgress: number;
  speedKm: number;
  speedLimitKm: number;
  altitudeKm: number;
  nearest: BodyId;
  distanceKm: number;
  target: BodyId;
  heading: number;
  elapsed: number;
  boosting: boolean;
  collision: BodyId | null;
  landingPhase: ShipDynamics["landingPhase"];
  landingBlockReason: string | null;
  walking: null | { gravity: number; speedMps: number; grounded: boolean; distanceToShipM: number; bodyId: BodyId; camera: "first" | "third" };
  station: null | { zone: string };
}

type FlightEnvironment = FlightStats["environment"];
export interface FlightTrackingStats extends FlightTargetStats {
  target: BodyId;
  chase: boolean;
  deceleration: number;
  aimX: number;
  aimY: number;
  steering: boolean;
  width: number;
  height: number;
}

const surfaceVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying vec3 vNormal;
  varying vec3 vLocalPosition;
  varying vec3 vAxisX;
  varying vec3 vAxisY;
  varying vec3 vAxisZ;
  void main() {
    vUv = uv;
    vLocalPosition = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPosition = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vAxisX = normalize(mat3(modelMatrix)[0]);
    vAxisY = normalize(mat3(modelMatrix)[1]);
    vAxisZ = normalize(mat3(modelMatrix)[2]);
    gl_Position = projectionMatrix * viewMatrix * world;
    #include <logdepthbuf_vertex>
  }
`;

const earthSurfaceVertex = surfaceVertex
  .replace("void main()", "uniform sampler2D terrainMap; uniform float terrainDetail; uniform float elevationStrength; void main()")
  .replace("vec4 world = modelMatrix * vec4(position, 1.0);", /* glsl */ `
    float elevation = max(textureLod(terrainMap, uv, 0.0).r - 40.0 / 255.0, 0.0) * (255.0 / 215.0);
    vec3 displaced = position * (1.0 + elevation * 0.00142 * terrainDetail * elevationStrength);
    vec4 world = modelMatrix * vec4(displaced, 1.0);
  `);

const surfaceFragment = /* glsl */ `
  ${stellarShader}
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform sampler2D terrainMap;
  uniform sampler2D cloudMap;
  uniform vec2 mapSize;
  uniform vec2 terrainSize;
  uniform vec2 cloudSize;
  uniform vec2 nightSize;
  uniform float cloudsEnabled;
  uniform float cloudOffset;
  uniform float flatClouds;
  uniform float terrainDetail;
  uniform vec3 sunDirection;
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying vec3 vNormal;
  varying vec3 vLocalPosition;
  varying vec3 vAxisX;
  varying vec3 vAxisY;
  varying vec3 vAxisZ;
  ${noise}
  ${mapSampling}
  ${earthDetailSampling}
  float elevation(float value) { return max(value - 40.0 / 255.0, 0.0) * (255.0 / 215.0); }
  void main() {
    vec3 normal = normalize(vNormal);
    vec3 p = normalize(vLocalPosition);
    vec2 gx, gy;
    bool seam = seamGradients(vUv, gx, gy);
    float texels = max(length(gx * mapSize), length(gy * mapSize));
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
    float magnify = 1.0 - smoothstep(0.6, 1.4, texels);
    vec3 terrainNormal = normal;
    float terrain = sampleMap(terrainMap, vUv, terrainSize, gx, gy, seam).r;
    float water = 1.0 - smoothstep(0.015, 40.0 / 255.0, terrain), landGrain = 0.0;
    float ring = length(p.xz);
    vec3 eastward = vec3(p.z, 0.0, -p.x) / max(ring, 0.0001);
    vec3 northward = cross(p, eastward);
    if(terrainDetail>0.5) {
      // Relief differenced in texture space keeps mountains smooth at any zoom, without texel facets.
      float stepTexels = max(1.0, max(length(gx * terrainSize), length(gy * terrainSize)));
      vec2 du = vec2(stepTexels / terrainSize.x, 0.0), dv = vec2(0.0, stepTexels / terrainSize.y);
      float reliefLod = log2(stepTexels);
      float east = elevation(textureLod(terrainMap, vUv + du, reliefLod).r) - elevation(textureLod(terrainMap, vUv - du, reliefLod).r);
      float north = elevation(textureLod(terrainMap, vUv + dv, reliefLod).r) - elevation(textureLod(terrainMap, vUv - dv, reliefLod).r);
      vec3 slope = 0.00142 * (east * terrainSize.x / (12.566 * max(ring, 0.15) * stepTexels) * eastward
        + north * terrainSize.y / (6.2832 * stepTexels) * northward);
      vec4 grain = surfaceGrain(p, 2600.0, footprint, magnify, vec3(1.0), 3.7);
      float land = 1.0 - water;
      slope += grain.yzw * 0.035 * land;
      landGrain = grain.x * land;
      slope -= p * dot(slope, p);
      terrainNormal = normalize(normal - mat3(vAxisX, vAxisY, vAxisZ) * slope);
    }
    float daylight = dot(normal, sunDirection);
    float diffuse = max(dot(terrainNormal, sunDirection), 0.0) * smoothstep(-0.12, 0.04, daylight);
    // The deep-blue day map stays the colour layer at every distance; land grain only adds texture.
    vec3 day = earthDay(vUv, gx, gy, seam);
    // Open ocean holds faint 8x8 JPEG blocks; when magnified, read it from the block-averaged mip.
    float smoothOcean = water * (1.0 - smoothstep(0.25, 0.6, texels));
    if(smoothOcean > 0.0) day = mix(day, sampleMapLod(dayMap, vUv, mapSize, 3.0).rgb, smoothOcean);
    day *= 1.0 + landGrain * 0.12;
    // Satellite mosaics have nearly black open water; retain its natural deep-blue scattering.
    day += vec3(0.002, 0.012, 0.035) * water;
    float cityLight = daylight<0.12 ? sampleMap(nightMap, vUv, nightSize, gx, gy, seam).r : 0.0;
    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    vec3 halfwayDirection = normalize(sunDirection + viewDirection);
    float specular = pow(max(dot(terrainNormal, halfwayDirection), 0.0), 72.0);
    float nightWeight = 1.0 - smoothstep(-0.15, 0.12, daylight);
    float cloudCover = 0.0;
    if (cloudsEnabled > 0.5) {
      vec3 localSun = transpose(mat3(vAxisX, vAxisY, vAxisZ)) * sunDirection;
      // Intersect the light ray with the spherical 11 km cloud shell.
      float localDay = dot(p, localSun);
      float shellRadius = 1.0 + 11.0 / 6371.0;
      float cloudDistance = -localDay + sqrt(localDay*localDay + shellRadius*shellRadius - 1.0);
      vec3 shadowPoint = normalize(p + localSun * cloudDistance);
      float shadowRadial = length(shadowPoint.xz);
      vec2 shadowUv = vec2((shadowRadial < 1e-8 ? 0.5 : fract(atan(shadowPoint.z, -shadowPoint.x)/6.28318530718)) + cloudOffset,
        0.5+atan(shadowPoint.y, max(shadowRadial, 1e-8))/3.14159265359);
      cloudCover = sampleMap(cloudMap, shadowUv, cloudSize, gx, gy, seam).r;
    }
    vec3 color = day * (vec3(0.015) + stellarDiffuse(terrainNormal, normal, sunDirection) * 1.08 * (1.0-cloudCover*0.26));
    // Isolate the warm city lights from the blue-tinted night-map terrain.
    color += vec3(1.0, 0.65, 0.32) * pow(cityLight, 1.15) * nightWeight * 2.4 * (1.0-cloudCover*0.6);
    float fresnel = 0.02 + 0.98 * pow(1.0-max(dot(terrainNormal,viewDirection),0.0),5.0);
    color += lightTint * vec3(0.75, 0.87, 1.0) * specular * water * smoothstep(0.0, 0.15, daylight) * (0.12+fresnel*0.35) * stellarEnergy * stellarVisibility;
    // Nearby clouds already have their own lit sphere. Only distant Earth
    // needs the extra colour sample on the ground itself.
    if (cloudsEnabled > 0.5 && flatClouds > 0.5) {
      vec2 cloudUv = vec2(vUv.x + cloudOffset, vUv.y);
      float visibleCloud = sampleMap(cloudMap, cloudUv, cloudSize, gx, gy, seam).r;
      color = mix(color,vec3(0.92,0.96,1.0)*(vec3(0.035)
        + stellarDiffuse(normal,normal,sunDirection)*1.1),visibleCloud*0.82);
    }
    #include <logdepthbuf_fragment>
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Separate cloud shell, shaded exactly like the merged distant clouds so Earth's colours never shift. */
const earthCloudFragment = /* glsl */ `
  ${stellarShader}
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D cloudMap;
  uniform vec2 mapSize;
  uniform vec3 sunDirection;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vLocalPosition;
  varying vec3 vWorldPosition;
  ${noise}
  ${mapSampling}
  void main() {
    vec3 p = normalize(vLocalPosition);
    vec2 gx, gy;
    bool seam = seamGradients(vUv, gx, gy);
    float texels = max(length(gx * mapSize), length(gy * mapSize));
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
    float magnify = 1.0 - smoothstep(0.6, 1.4, texels);
    vec4 cloud = sampleMap(cloudMap, vUv, mapSize, gx, gy, seam);
    float cover = cloud.r;
    if(magnify > 0.0) {
      // Sub-texel wisps sharpen partly covered texels instead of showing soft magnified blobs.
      vec4 grain = surfaceGrain(p, mapSize.x / 6.2832, footprint, magnify, vec3(1.0, 1.6, 1.0), 9.1);
      cover = clamp(cover + grain.x * 2.0 * cover * (1.0 - cover), 0.0, 1.0);
    }
    float daylight = max(dot(normalize(vNormal), sunDirection), 0.0);
    #include <logdepthbuf_fragment>
    float silver = pow(max(dot(normalize(cameraPosition-vWorldPosition), sunDirection),0.0),12.0) * (1.0-cover) * 0.2;
    gl_FragColor = vec4(vec3(0.92,0.96,1.0) * (vec3(0.035)
      + stellarDiffuse(normalize(vNormal), normalize(vNormal), sunDirection) * 1.1
      + lightTint * silver * stellarEnergy * stellarVisibility), cover * 0.82);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const EARTH_BASE_FILES = ["earth-day.jpg", "earth-night.jpg", "earth-terrain-4k.png", "earth-clouds-4k.jpg"];
// On descent the hull reaches its true length, then its lighting catches
// up with the terrain before gear deployment and the local depth pass.
const LANDER_SIZE_ALTITUDE_KM = 2;
const GEAR_ALTITUDE_KM = 1;
const flightSkyTint = new THREE.Color(0xc1e6ee);
const flightGroundTint = new THREE.Color(0x233643);

/** Owns rendering and GPU resources; UI consumes its public controls and metrics. */
export class SolarScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly hdr: HdrPipeline;
  private readonly renderMetrics: RenderMetrics;
  private readonly spaceScene = new THREE.Scene();
  private readonly surfaceWorldScene = new THREE.Scene();
  private readonly surfaceCelestialScene = new THREE.Scene();
  private readonly renderPolicy = new FlightRenderPolicy();
  private readonly spaceWorkWaiters = new Set<() => void>();
  private readonly pendingSurfaceMaps = new Set<string>();
  private pendingSurfaceSelection?: { version: number; file: string };
  private spaceUpdates = 0;
  private flightFrameDirty = true;
  private worldRenderCount = 0;
  private readonly drawnCameraPosition = new THREE.Vector3();
  private readonly drawnCameraQuaternion = new THREE.Quaternion();
  private drawnCameraFov = 0;
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200);
  private readonly controls: OrbitControls;
  private starMap?: StarMapScene;
  private readonly surfacePicker = new THREE.Raycaster();
  private photoCapture?: { resolve: (blob: Blob) => void; reject: (error: Error) => void };
  private photoMode = false;
  private bridgeEarthShot = false;
  private readonly earthshine = new Earthshine();
  private readonly planet = new THREE.Group();
  private readonly galaxySky: GalaxySky;
  private readonly skyFrame = new SkyFrameCache();
  private readonly surfaceGalaxySky: GalaxySky;
  private currentModel?: PlanetModel;
  private observedDisk?: PlanetModel;
  private observationView: View | null = "overview";
  private readonly flightRoot = new THREE.Group();
  private asteroidBelt?: THREE.Group;
  private readonly flightSun = new THREE.PointLight(0xfff3e5, 2.5, 0, 0);
  private readonly observeSun = new THREE.DirectionalLight(0xfff3e5, 2.5);
  private readonly ship = createShip();
  private readonly idleExhaust = this.ship.exhaust.scale.z;
  private readonly shipScene = new THREE.Scene();
  private readonly shipCamera = new THREE.PerspectiveCamera(58, 1, 0.01, 200);
  private readonly localRenderCamera = new THREE.PerspectiveCamera();
  private readonly shipSun = new THREE.DirectionalLight(0xfff3e5, 2.5);
  private readonly secondaryShipSun = new THREE.DirectionalLight(0xffffff, 0);
  private stellarSamples: StellarSample[] = [];
  private readonly earthVisibility = new WeakMap<PlanetModel, EarthVisibility>();
  private readonly opticalSteps = new WeakMap<PlanetModel, number>();
  private readonly orbitalLightCache = new WeakMap<PlanetModel, {
    config: WorldConfig; position: number[]; samples: StellarSample[];
  }>();
  private readonly shipAmbient = new THREE.HemisphereLight(flightSkyTint, flightGroundTint, 0.85);
  private readonly shipRim = new THREE.DirectionalLight(0x77bfff, 0.45);
  private shipScale = SHIP_LENGTH_KM / (6371 * this.ship.hullLength);
  private renderedShipScale = this.shipScale;
  private readonly warpEffect = createWarpEffect();
  private readonly flightLight = new FlightLight();
  private surfaceMapBody: BodyId | null = null;
  // A cold restore may show the ground before a globe has ever been created.
  // Track only the texture ID, so a discarded 8K image is never held here.
  private groundFade?: { body: BodyId; textureId?: number; value: number };
  private galaxy?: THREE.Texture;
  private backgroundSystem: SystemId = "solar";
  private starsEnabled = true;
  private spacePromise?: Promise<void>;
  private readonly mapFades = new Set<PlanetModel>();
  private mapCheck = 0;
  private stillSeconds = 0;
  private readonly lastCameraPosition = new THREE.Vector3();
  private readonly lastCameraQuaternion = new THREE.Quaternion();
  private readonly compactTextures = window.matchMedia("(pointer: coarse)").matches
    || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  private flightModels: PlanetModel[] = [];
  private readonly flightModelById = new Map<BodyId, PlanetModel>();
  private readonly distantSphere = new THREE.SphereGeometry(1, 32, 24);
  private readonly mediumSphere = new THREE.SphereGeometry(1, 64, 48);
  private readonly tinySphere = new THREE.SphereGeometry(1, 16, 12);
  private readonly largeSphere = new THREE.SphereGeometry(1, 128, 80);
  private readonly renderBudget = new RenderBudget();
  private graphics = readGraphics();
  private quality: RenderQuality = this.graphics.baseQuality;
  private readonly frameLimiter = new FrameLimiter();
  private textureRevision = 0;
  private textureReloading = false;
  private readonly releaseGraphicsInput = () => this.flightControls?.clear();
  private readonly graphicsChanged = (event: Event) => {
    const next = (event as CustomEvent<GraphicsSettings>).detail;
    const previous = this.graphics;
    this.graphics = next; this.quality = next.baseQuality;
    this.frameLimiter.reset(); this.lastTime = 0;
    this.galaxySky.setDetailed(next.textures !== 'low' && !this.compactTextures
      && this.renderer.domElement.dataset.softwareRenderer !== 'true');
    this.textures.updateAnisotropy();
    this.configureRenderBudget();
    this.renderer.domElement.dataset.maxFps = String(next.maxFps);
    this.renderer.domElement.dataset.graphicsPreset = next.preset;
    this.renderer.domElement.dataset.textureQuality = next.textures;
    if (next.textures !== previous.textures) void this.reloadTextureQuality();
    else this.releaseSurfaceMaps();
  };
  private reflectionStrength() {
    return [0, 0.25, 0.6, 0.8][lightingQuality(this.quality, this.compactTextures, this.renderBudget.effectLevel, this.graphics).reflectionLevel];
  }
  retryTextureQuality() {
    if (this.destroyed || this.textureReloading) return;
    const data = this.renderer.domElement.dataset;
    if (data.textureError === "true" || data.earthFallback === "true") {
      void this.reloadTextureQuality();
    } else if (data.earthUpgrade === "failed") {
      this.earthUpgradeAt = 0;
      data.earthUpgrade = "idle";
      this.flightFrameDirty = true;
    }
  }
  /** Detach orbital and ground samplers before returning the 8K set to the
   * driver. A later visit can use the base maps without waiting on a reload. */
  private releaseEarthUpgrade() {
    this.earthObservationExpires = undefined;
    this.earthUpgrade?.abort();
    this.earthUpgrade = undefined;
    this.earthUpgradeAt = 0;
    this.renderer.domElement.dataset.earthUpgrade = "idle";
    if (!this.earthHighMaps) return;
    const base = this.earthMaps!;
    for (const [model, detail] of this.earthDetails) {
      detail.setFallback(base[0]);
      this.applyEarthMaps(model, base);
    }
    if (!this.surfaceMapBody || this.surfaceMapBody === "earth") {
      this.surfaceScene.setHorizonMap("", null, new THREE.Matrix3());
      this.surfaceMapBody = null;
    }
    this.renderer.domElement.dataset.earthMaps = base[0].image.width >= 4096 ? "4k" : "2k";
    this.earthHighMaps.forEach(texture => this.textures.release(texture));
    this.earthHighMaps = undefined;
    this.releaseSurfaceMaps();
  }
  private async reloadTextureQuality() {
    const revision = ++this.textureRevision;
    // An initial Earth request follows this revision itself. Only replace an
    // existing complete batch, even if initial loading beats the new sky.
    const replaceEarth = !!this.earthMaps;
    this.earthBatch?.abort();
    this.releaseEarthUpgrade();
    this.textureReloading = true;
    this.resumeSpaceWork();
    this.renderer.domElement.dataset.textureLoading = 'true';
    this.earthDetails.forEach(detail => detail.clearTiles());
    for (const model of this.allModels()) if (model.mapUniforms) setSurfaceMap(model, null, 0);
    this.textures.clearSurfaceMaps();
    this.mapFades.clear();
    this.pendingSurfaceMaps.clear();
    this.surfaceMapBody = null;
    const loaded: THREE.Texture[] = [];
    try {
      const galaxy = await this.textures.loadSky(this.chooseGalaxyFile());
      loaded.push(galaxy);
      let earth: THREE.Texture[] | undefined;
      if (replaceEarth && !this.destroyed && revision === this.textureRevision) {
        earth = await this.loadEarthTextureBatch();
        loaded.push(...earth);
      }
      if (this.destroyed || revision !== this.textureRevision) {
        loaded.forEach(map => this.textures.release(map));
        return;
      }
      const oldGalaxy = this.galaxy;
      this.galaxy = galaxy;
      this.starMap?.setSky(galaxy);
      this.galaxySky.setTexture(galaxy); this.surfaceGalaxySky.setTexture(galaxy);
      if (oldGalaxy) this.textures.release(oldGalaxy);
      if (earth) {
        const old = this.earthMaps!; this.earthMaps = earth;
        for (const [model, detail] of this.earthDetails) { detail.setFallback(earth[0]); this.applyEarthMaps(model, earth); }
        old.forEach(map => this.textures.release(map));
        this.renderer.domElement.dataset.earthMaps = earth[0].image.width >= 4096 ? '4k' : '2k';
        this.renderer.domElement.dataset.earthFallback = "false";
      }
      this.surfaceMapBody = null;
      // Both the previous observation and the last flight survive mode changes.
      // Resolve the visible owner after loading. The atlas binds its own compact
      // maps below, and an incoming selection retries against this revision.
      if (!this.loadingView && !this.starMap?.active) {
        const ground = this.flying && this.renderPolicy.mode === "surface"
          ? this.dynamics?.environment.body.id : undefined;
        const id = this.flying ? ground ?? this.dynamics?.target : this.currentModel?.body.id;
        if (id) this.touchSurfaceMap(id, ground);
      }
      this.useSystemBackground(this.backgroundSystem);
      this.flightFrameDirty = true;
      this.renderer.domElement.dataset.textureError = 'false';
    } catch {
      loaded.forEach(map => this.textures.release(map));
      if (revision === this.textureRevision) this.renderer.domElement.dataset.textureError = 'true';
    } finally {
      if (!this.destroyed && revision === this.textureRevision) {
        this.textureReloading = false;
        this.starMap?.refreshMaterials();
        this.renderer.domElement.dataset.textureLoading = 'false';
      }
    }
  }
  private minimumRenderRatio = 0.5;
  private readonly flightGeometries = new Map<THREE.Mesh, THREE.BufferGeometry>();
  private readonly flightSpheres = new Map<PlanetModel, THREE.Mesh[]>();
  private dynamics?: ShipDynamics;
  private walker?: WalkingDynamics;
  private stationInterior?: StationInterior;
  private starshipHull?: THREE.Group;
  private readonly starshipHullMaterials = new Set<THREE.MeshStandardMaterial>();
  private starshipReflection?: THREE.WebGLRenderTarget;
  private readonly stationSpaceRotation = new THREE.Quaternion();
  private readonly stationSpaceOrigin = new THREE.Vector3();
  private readonly stationLocalOrigin = new THREE.Vector3().fromArray(STATION_SPAWN);
  private readonly explorerView = new ExplorerView(this.ship);
  private readonly surfaceScene = new SurfaceScene(this.explorerView.group);
  private explorerCamera: "first" | "third" = "third";
  private flightControls?: FlightControls;
  private flying = false;
  private flightPaused = false;
  // Loading a save or changing helm control can reuse both simulation objects.
  // Commands waiting on terrain or physics must still belong to this pilot.
  private pilotRevision = 0;
  private flightMetrics = 0;
  private flightHandler?: (stats: FlightStats) => void;
  private flightTargetHandler?: (stats: FlightTrackingStats) => void;
  private flightWidth = 1;
  private flightHeight = 1;
  private displayRatio = 0;
  private readonly flightRelative = new THREE.Vector3();
  private readonly streamDirection = new THREE.Vector3();
  private readonly flightForward = new THREE.Vector3();
  private flightBoost = 0;
  private readonly bankRotation = new THREE.Quaternion();
  private readonly displayOrientation = new THREE.Quaternion();
  private readonly launchPitch = new LaunchPitch();
  private readonly flightAxis = new THREE.Vector3(0, 0, 1);
  private readonly models = new Map<BodyId, PlanetModel>();
  private earthChart?: PlanetModel;
  private earthChartLoading?: Promise<THREE.Texture>;
  private readonly sunDirection = new THREE.Vector3(-3, 1.8, 4).normalize();
  private readonly textures: SceneTextures;
  private earthMaps?: THREE.Texture[];
  private earthPromise?: Promise<THREE.Texture[]>;
  private earthBatch?: AbortController;
  private readonly earthDetails = new Map<PlanetModel, EarthDetail>();
  private earthHighMaps?: THREE.Texture[];
  private earthObservationExpires?: number;
  private earthUpgrade?: AbortController;
  private earthInDetailRange = false;
  private earthUpgradeAt = 0;
  private selectionVersion = 0;
  // Flight placement also loads maps before flying becomes true.
  private observationTarget?: BodyId;
  private readonly resizeObserver: ResizeObserver;
  private targetPosition: THREE.Vector3 | null = null;
  private paused = window.matchMedia("(prefers-reduced-motion: reduce)")
    .matches;
  private speed = 1;
  private lastTime = 0;
  private metricsStart = 0;
  private frames = 0;
  private frame = 0;
  private destroyed = false;
  private hidden = document.hidden;
  private loadingView = false;

  /** Retain the last frame behind the loader. Resource requests can progress
   * without competing with unrelated draws or advancing the previous view. */
  setLoadingView(active: boolean) {
    if (this.loadingView === active) return;
    this.loadingView = active;
    this.lastTime = 0;
    this.frameLimiter.reset();
  }
  private readonly visibilityHandler = () => {
    this.hidden = document.hidden;
    if (this.hidden && this.photoCapture) {
      this.photoCapture.reject(new Error("摄影已中止，请回到游戏画面后重试"));
      this.photoCapture = undefined;
    }
    this.flightFrameDirty = true;
    if (this.hidden) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else if (!this.frame && (this.currentModel || this.starMap?.active || this.flying) && !this.destroyed) {
      this.frameLimiter.reset();
      this.frame = requestAnimationFrame(this.animate);
    }
    this.lastTime = 0;
    this.metricsStart = 0;
    this.frames = 0;
  };

  constructor(
    private readonly container: HTMLElement,
    private readonly onStats: (stats: SceneStats) => void,
    private readonly onError: (message: string) => void,
  ) {
    // MSAA smooths planet limbs and atmosphere edges; software rasterizers skip it to stay responsive.
    this.renderer = new THREE.WebGLRenderer({
      logarithmicDepthBuffer: true,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    // Restrict per-body ordering to transparent items. Opaque surfaces should
    // fill depth before the far-plane galaxy, independently of layer rank.
    const celestialOwner = (object: THREE.Object3D) => {
      let parent: THREE.Object3D | null = object;
      while (parent && parent.userData.celestialRank === undefined) parent = parent.parent;
      return parent;
    };
    this.renderer.setTransparentSort((a, b) => {
      const ownerA = celestialOwner(a.object), ownerB = celestialOwner(b.object);
      const categoryA = ownerA ? 0 : a.renderOrder < 0 ? -1 : 1;
      const categoryB = ownerB ? 0 : b.renderOrder < 0 ? -1 : 1;
      if (categoryA !== categoryB) return categoryA - categoryB;
      if (ownerA && ownerB && ownerA !== ownerB) return ownerA.userData.celestialRank - ownerB.userData.celestialRank;
      return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || b.z - a.z || a.id - b.id;
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const gl = this.renderer.getContext();
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const graphicsRenderer = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "unavailable";
    const software = /swiftshader|llvmpipe|software/i.test(graphicsRenderer);
    this.renderer.domElement.dataset.graphicsRenderer = graphicsRenderer;
    if (software) this.minimumRenderRatio = 0.125;
    this.textures = new SceneTextures(this.renderer.capabilities, this.compactTextures,
      () => this.graphics, (file, signal) => this.waitForSpaceWork(file, signal));
    this.renderer.domElement.dataset.softwareRenderer = String(software);
    this.galaxySky = new GalaxySky(this.compactTextures || software);
    this.surfaceGalaxySky = new GalaxySky(true);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.shipSun.castShadow = true;
    this.shipSun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.shipSun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 7, far: 13 });
    this.shipSun.shadow.bias = -0.00015;
    this.shipSun.shadow.normalBias = 0.003;
    this.ship.group.traverse(object => {
      if (object instanceof THREE.Mesh && !object.material.transparent) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.hdr = new HdrPipeline(this.renderer);
    this.renderMetrics = new RenderMetrics(this.renderer);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.domElement.setAttribute(
      "aria-label",
      "交互式 3D 天体：拖动旋转视角，滚轮或双指缩放",
    );
    this.renderer.domElement.setAttribute("role", "img");
    publishMetric(this.renderer.domElement, "renderMode", "observation");
    this.spaceScene.name = "space-world";
    this.surfaceWorldScene.name = "planet-environment";
    this.container.append(this.renderer.domElement);
    this.renderer.domElement.addEventListener(
      "webglcontextlost",
      this.contextLost,
    );
    this.camera.position.set(0, 0.3, 3.9);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.25;
    this.controls.maxDistance = 7;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.65;
    this.controls.addEventListener("start", () => {
      this.targetPosition = null;
      this.observationView = null;
    });
    this.spaceScene.add(this.planet);
    this.spaceScene.add(this.galaxySky.mesh);
    this.surfaceWorldScene.add(this.surfaceScene.group, this.surfaceScene.sky, this.explorerView.group);
    this.surfaceCelestialScene.add(this.surfaceGalaxySky.mesh, new THREE.AmbientLight(0x9dbde8, 0.09));
    this.observeSun.position.set(-3, 1.8, 4);
    this.flightRoot.visible = false;
    this.flightSun.visible = false;
    this.shipScene.add(
      this.ship.group,
      this.shipSun,
      this.secondaryShipSun,
      this.shipAmbient,
      this.shipRim,
    );
    this.spaceScene.add(
      this.observeSun,
      this.flightSun,
      this.flightRoot,
      this.warpEffect.mesh,
      this.flightLight.mesh,
      new THREE.AmbientLight(0x9dbde8, 0.09),
    );
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(container);
    document.addEventListener("visibilitychange", this.visibilityHandler);
    window.addEventListener(GRAPHICS_EVENT, this.graphicsChanged);
    window.addEventListener('voyager-graphics-open', this.releaseGraphicsInput);
    this.resize();
  }

  private finishStarshipHull(group: THREE.Group) {
    this.starshipReflection ??= createStarshipReflection(this.renderer);
    group.traverse(object => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
        object.material.envMap = this.starshipReflection!.texture;
        object.material.envMapIntensity = this.reflectionStrength();
        object.material.needsUpdate = true;
      }
    });
  }

  /** Map and flight links don't need to compile or display a temporary
   * close-up or fetch its terrain. Each mode loads its own visible bodies. */
  async prepareNavigation(progressive = false) {
    this.hideStarMap();
    this.leaveFlight();
    const version = ++this.selectionVersion;
    // The chart already has procedural stars and can accept input while
    // the panorama downloads. Explicit close-ups still wait for their sky.
    const sky = this.loadSpaceTextures();
    if (progressive) {
      const revision = this.textureRevision;
      void sky.catch(() => {
        if (!this.destroyed && revision === this.textureRevision && !this.galaxy)
          this.renderer.domElement.dataset.textureError = "true";
      });
    } else await sky;
    return !this.destroyed && version === this.selectionVersion;
  }

  async selectBody(
    id: BodyId,
    onProgress: (percent: number) => void,
  ): Promise<boolean> {
    this.hideStarMap();
    this.leaveFlight();
    const version = ++this.selectionVersion;
    this.observationTarget = id;
    // Stop the old close-up before waiting for the next body's downloads.
    if (id !== "earth") {
      if (this.earthUpgrade) this.releaseEarthUpgrade();
      if (this.currentModel?.body.id === "earth")
        for (const detail of this.earthDetails.values()) detail.clearTiles();
    }
    if (SURFACE_MAPS[id]) onProgress(40);
    const [maps, lazyMap] = await Promise.all([
      id === "earth" ? this.loadEarthTextures(p => onProgress(Math.round(p * 0.8))) : undefined,
      id !== "earth" ? this.loadSurfaceMap(id, version) : null,
      prepareTerrainFields([id]),
      this.loadSpaceTextures(),
    ]);
    if (this.pendingSurfaceSelection?.version === version) this.pendingSurfaceSelection = undefined;
    if (this.destroyed || version !== this.selectionVersion) return false;
    let model = this.models.get(id);
    if (!model) {
      model =
        id === "earth"
          ? this.createEarthModel(maps!)
          : createPlanetModel(getBody(id), this.sunDirection, undefined, lazyMap ?? undefined);
      if (model.body.kind === "station") this.finishStarshipHull(model.group);
      this.models.set(id, model);
    } else if (lazyMap) {
      // onReady can bind an evicted model at zero blend before it becomes
      // current. Finish that handoff even when the texture already matches.
      setSurfaceMap(model, lazyMap, 1);
    }
    this.mapFades.delete(model);
    this.planet.clear();
    this.planet.add(model.group);
    this.currentModel = model;
    if (id === "earth") this.earthObservationExpires = undefined;
    else if (model.body.systemId && model.body.systemId !== "solar") this.releaseEarthUpgrade();
    else if (this.earthHighMaps) this.earthObservationExpires ??= performance.now() + surfaceIdleMs;
    this.releaseSurfaceMaps();
    if (model.body.hostStarId === "gargantua" && model.body.orbitRadiusKm) {
      // In body radii, place the same 3D source along the observation light.
      // A separate instance preserves the black-hole observation's scale and pose.
      const source = getBody("gargantua");
      const disk = this.observedDisk ??= createPlanetModel(source, this.sunDirection);
      disk.group.scale.setScalar(source.radiusKm / model.body.radiusKm);
      disk.group.position.copy(this.sunDirection).multiplyScalar(model.body.orbitRadiusKm / model.body.radiusKm);
      this.planet.add(disk.group);
    }
    this.flightFrameDirty = true;
    this.publishSurfaceResolution(model);
    this.useSystemBackground(getBody(id).systemId ?? "solar");
    this.controls.minDistance = id === "gargantua" ? 6 : 1.25;
    this.observationView = "overview";
    this.setObservationLimits();
    this.targetPosition = null;
    this.controls.reset();
    this.camera.position.copy(this.viewPosition("overview"));
    this.controls.update();
    this.renderer.domElement.setAttribute(
      "aria-label",
      `交互式 3D ${model.body.name}：拖动旋转视角，滚轮或双指缩放`,
    );
    // Rendering compiles visible materials. A separate compile(scene) also
    // traverses hidden flight models and compiles the wrong target variants.
    this.renderObservation();
    onProgress(100);
    if (!this.frame) this.animate(0);
    return true;
  }

  showStarMap(selection: MapSelection, labels: HTMLElement, onSelect: (target: MapTarget) => void) {
    this.leaveFlight();
    this.earthObservationExpires = undefined;
    this.starMap ??= new StarMapScene(this.renderer, this.hdr, this.skyFrame, labels, this.galaxy ?? null,
      id => this.modelForStarMap(id), onSelect);
    if (!this.starMap.active) this.frameLimiter.reset();
    this.controls.enabled = false;
    this.starMap.resize(this.flightWidth, this.flightHeight);
    this.starMap.show(selection);
    // The atlas never needs close-up Earth tiles. Keep a completed global
    // set only where the chart actually shows Earth, and never finish an
    // expensive partial upload behind the atlas.
    for (const detail of this.earthDetails.values()) detail.clearTiles();
    if (this.earthUpgrade || (!this.starMap.hasBody("earth") && this.earthHighMaps)) this.releaseEarthUpgrade();
    this.releaseSurfaceMaps();
    this.renderer.setPixelRatio(Math.max(0.75 * this.graphics.renderScale, this.renderBudget.ratio));
    this.renderer.domElement.setAttribute("aria-label", "交互式星图：点击天体探索，拖动环绕，滚轮或双指缩放");
    if (!this.frame) this.animate(0);
  }

  hideStarMap() {
    if (this.starMap?.active) {
      this.renderer.setPixelRatio(this.renderBudget.ratio);
      publishMetric(this.renderer.domElement, "renderMode", "observation");
    }
    this.starMap?.hide();
    if (!this.flying) this.controls.enabled = true;
  }

  get mapView() { return this.starMap; }

  private async modelForStarMap(id: BodyId): Promise<PlanetModel> {
    if (id === "earth" && !this.models.has("earth")) {
      if (this.earthChart) return this.earthChart;
      this.earthChartLoading ??= this.textures.loadEarthPreview().finally(() => { this.earthChartLoading = undefined; });
      const map = await this.earthChartLoading;
      if (this.destroyed) throw new Error("星图已关闭");
      if (!this.earthChart) {
        const group = new THREE.Group();
        group.rotation.z = THREE.MathUtils.degToRad(EARTH.axialTiltDeg);
        const surface = new THREE.Mesh(this.mediumSphere, new THREE.MeshLambertMaterial({ map }));
        group.add(surface);
        this.earthChart = { body: EARTH, group, surface, layers: {}, spinning: [], timeUniforms: [] };
      }
      return this.earthChart;
    }
    const atlas = this.textures.atlasMap(id);
    const entry = atlas && this.requestSurfaceMap(atlas.key, atlas.file, true);
    await entry?.loading;
    let model = this.models.get(id);
    if (!model) {
      if (this.destroyed) throw new Error("星图已关闭");
      model = createPlanetModel(getBody(id), this.sunDirection);
      this.configureModelLighting(model);
      this.updateModelLighting(model);
      this.models.set(id, model);
    }
    if (atlas && this.starMap?.hasBody(id)) {
      const texture = this.textures.surface(atlas.key);
      if (!texture) throw new Error("星图材质未加载");
      setSurfaceMap(model, texture, 1);
      this.releaseSurfaceMaps();
    }
    return model;
  }

  private publishSurfaceResolution(model: PlanetModel) {
    const texture = model.mapUniforms?.detailMap.value;
    if (texture) {
      this.renderer.domElement.dataset.surfaceMap = texture.name;
      this.renderer.domElement.dataset.surfaceResolution = `${texture.image.width}x${texture.image.height}`;
    } else {
      delete this.renderer.domElement.dataset.surfaceMap;
      delete this.renderer.domElement.dataset.surfaceResolution;
    }
  }

  private chooseGalaxyFile() {
    return selectGalaxyFile(this.textures.maximumWidth,
      this.compactTextures, this.renderer.domElement.dataset.softwareRenderer === "true");
  }

  private loadSpaceTextures(): Promise<void> {
    if (this.galaxy) return Promise.resolve();
    if (this.spacePromise) return this.spacePromise;
    this.spacePromise = this.textures.loadSky(this.chooseGalaxyFile()).then(texture => {
      if (this.destroyed || this.galaxy) {
        this.textures.release(texture);
        return;
      }
      this.galaxy = texture;
      this.starMap?.setSky(texture);
      this.useSystemBackground(this.backgroundSystem);
      this.surfaceGalaxySky.setTexture(texture);
    }).finally(() => { this.spacePromise = undefined; });
    return this.spacePromise;
  }

  /** Locally, only finish the current ground and explicit destination loads. */
  private async waitForSpaceWork(file?: string, signal?: AbortSignal) {
    const source = file?.replace(/^low\//, "");
    while (!this.destroyed && this.flying && !this.inStation && this.renderPolicy.mode === "surface") {
      const map = SURFACE_MAPS[this.dynamics!.environment.body.id];
      // Restoring a solar save or opening a bridge shot from another surface
      // must prepare the base Earth before the existing scene is replaced.
      if (this.earthPromise && source && EARTH_BASE_FILES.includes(source)) return;
      if (this.textureReloading || (source && (source === map?.file || source === map?.compactFile))) return;
      signal?.throwIfAborted();
      await new Promise<void>(resolve => {
        const wake = () => {
          this.spaceWorkWaiters.delete(wake);
          signal?.removeEventListener("abort", wake);
          resolve();
        };
        this.spaceWorkWaiters.add(wake);
        signal?.addEventListener("abort", wake, { once: true });
      });
      signal?.throwIfAborted();
    }
  }

  private resumeSpaceWork() {
    this.spaceWorkWaiters.forEach(resolve => resolve());
    this.spaceWorkWaiters.clear();
  }

  /** Marks a body's map as in use and starts loading it if it isn't resident. */
  private touchSurfaceMap(id: BodyId, activeSurface?: BodyId, retry = false) {
    if (this.flying && this.renderPolicy.mode === "surface"
      && id !== (activeSurface ?? this.dynamics!.environment.body.id)) return;
    const surfaceMap = SURFACE_MAPS[id];
    if (!surfaceMap) return;
    const foreground = this.flying
      ? id === (activeSurface ?? this.dynamics?.environment.body.id) || id === this.dynamics?.target
      : id === this.currentModel?.body.id;
    return this.requestSurfaceMap(surfaceMap.file, surfaceMap.file, retry, foreground);
  }

  private requestSurfaceMap(key: string, file: string, retry = false, foreground = false) {
    return this.textures.requestSurface(key, file, () => {
      // Atlas discs share the observation model's uniforms. A late flight
      // image can stay in the cache, but must not replace the atlas binding
      // or trigger a full-resolution upload while the chart is open.
      if (this.starMap?.active || key.startsWith("atlas/")) {
        if (!this.starMap?.active) this.flightFrameDirty = true;
        this.releaseSurfaceMaps();
        return;
      }
      // A cancelled request may finish after two other close-ups. It has
      // no sampler yet, so retire it before uploading or evicting a backtrack.
      if (this.observationTarget && key !== SURFACE_MAPS[this.observationTarget]?.file
        && key !== this.currentModel?.surfaceMap?.file && this.textures.dropLateLargeSurface(key)) return;
      this.pendingSurfaceMaps.add(key);
      this.flightFrameDirty = true;
      if (!this.flying || this.renderPolicy.mode === "space") this.applyPendingSurfaceMaps();
      else {
        if (this.surfaceMapBody && SURFACE_MAPS[this.surfaceMapBody]?.file === key) this.surfaceMapBody = null;
        this.releaseSurfaceMaps();
      }
    }, retry, foreground);
  }

  private applyPendingSurfaceMaps() {
    if (!this.pendingSurfaceMaps.size) return;
    const models = this.allModels();
    for (const file of this.pendingSurfaceMaps) {
      const texture = this.textures.surface(file);
      if (!texture) continue;
      this.renderer.initTexture(texture);
      this.renderBudget.hold(0.75);
      for (const model of models)
        if (model.surfaceMap?.file === file && model.mapUniforms?.detailMap.value !== texture) {
          const immediate = !!model.mapUniforms?.detailMap.value || (!this.flying && model === this.currentModel);
          setSurfaceMap(model, texture, immediate ? 1 : 0);
          if (immediate && !this.flying && model === this.currentModel) this.publishSurfaceResolution(model);
          if (!immediate) this.mapFades.add(model);
        }
    }
    this.pendingSurfaceMaps.clear();
    this.surfaceMapBody = null;
    this.releaseSurfaceMaps();
  }

  private async loadSurfaceMap(id: BodyId, version: number): Promise<THREE.Texture | null> {
    const file = SURFACE_MAPS[id]?.file;
    if (!file || this.destroyed || version !== this.selectionVersion) return null;
    // onReady trims the cache before the caller can install its new model.
    this.pendingSurfaceSelection = { file, version };
    // A chart can still hold a freshly completed flight request. Even on
    // a cache hit, trim while the two actual close-ups are both pinned.
    if (this.observationTarget && this.textures.maximumWidth > 4096) this.releaseSurfaceMaps();
    while (!this.destroyed && version === this.selectionVersion) {
      const revision = this.textureRevision;
      await this.touchSurfaceMap(id, undefined, true)?.loading;
      if (revision === this.textureRevision) return this.textures.surface(file) ?? null;
    }
    return null;
  }

  private allModels() {
    return [...this.flightModels, ...this.models.values()];
  }

  private releaseSurfaceMaps() {
    const budget = textureBudgetBytes(this.graphics, this.compactTextures);
    const active = this.flying ? this.dynamics?.environment.body.id : this.currentModel?.body.id;
    const pinned = this.starMap?.active
      ? new Set(this.starMap.visibleBodies().map(id => this.textures.atlasMap(id)?.key))
      : new Set([SURFACE_MAPS[active!]?.file, this.flying ? SURFACE_MAPS[this.dynamics?.target!]?.file : undefined]);
    if (this.pendingSurfaceSelection?.version === this.selectionVersion) pinned.add(this.pendingSurfaceSelection.file);
    const mode = this.starMap?.active ? "atlas" : this.observationTarget ? "observation" : "flight";
    const { used, count } = this.textures.trimSurfaceMaps(budget, pinned, mode, texture => {
      for (const model of this.allModels()) if (model.mapUniforms?.detailMap.value === texture) {
        setSurfaceMap(model, null, 0);
        this.mapFades.delete(model);
      }
    });
    const canvas = this.renderer.domElement;
    publishMetric(canvas, "textureMemoryMiB", (used / 1048576).toFixed(1));
    publishMetric(canvas, "textureBudgetMiB", (budget / 1048576).toFixed(0));
    publishMetric(canvas, "textureCacheCount", String(count));
  }

  private advanceMapBlend(value: number, delta: number) {
    if (value < 1) this.flightFrameDirty = true;
    return Math.min(1, value + delta / 0.7);
  }

  private advanceMapFade(model: PlanetModel, delta: number) {
    const ready = model.mapUniforms!.mapReady;
    ready.value = this.advanceMapBlend(ready.value, delta);
    if (ready.value >= 1) this.mapFades.delete(model);
  }

  /** Only the shared globe can still be fading while orbital work is suspended. */
  private surfaceMapFade() {
    if (!this.mapFades.size || !this.surfaceMapBody) return;
    const model = this.flightModelById.get(this.surfaceMapBody);
    return model && this.mapFades.has(model) ? model : undefined;
  }

  private updateSurfaceMaps(delta: number) {
    if (this.pendingSurfaceMaps.size) this.applyPendingSurfaceMaps();
    for (const model of this.mapFades) this.advanceMapFade(model, delta);
    if (!this.flying && this.currentModel) this.touchSurfaceMap(this.currentModel.body.id);
  }

  private useSystemBackground(id: SystemId) {
    const texture = this.galaxy;
    if (!texture) return;
    const system = STAR_SYSTEMS.find(item => item.id === id)!;
    const sky = this.flying && this.renderPolicy.mode === "surface" ? this.surfaceGalaxySky : this.galaxySky;
    if (sky.mesh.material.uniforms.skyMap.value !== texture) {
      sky.setTexture(texture);
    }
    const variant = id === "black-hole" ? "black-hole" : id === "echo-rift" ? "echo-rift" : "milky-way";
    sky.setView(system.backgroundRotation, system.backgroundIntensity,
      this.flying ? this.surfaceScene.spaceVisibility : 1, this.starsEnabled,
      variant);
    // The sky bends its own sampling rays around the same world-space shadow
    // that the disk renderer uses, in both observation and ship-relative flight.
    const blackHole = id === "black-hole"
      ? this.flying ? this.flightModelById.get("gargantua")
        : this.currentModel?.body.kind === "black-hole" ? this.currentModel : this.observedDisk
      : undefined;
    sky.setBlackHoleLens(blackHole?.body.kind === "black-hole" && blackHole.group.visible
      ? blackHole.group : null);
    publishMetric(this.renderer.domElement, "backgroundVariant", variant);
    this.backgroundSystem = id;
    if (this.renderer.domElement.dataset.system !== id) this.renderer.domElement.dataset.system = id;
    if (this.renderer.domElement.dataset.background !== texture.name || this.renderer.domElement.dataset.backgroundResolution !== `${texture.image.width}x${texture.image.height}`) {
      this.renderer.domElement.dataset.background = texture.name;
      this.renderer.domElement.dataset.backgroundResolution = `${texture.image.width}x${texture.image.height}`;
      this.renderer.domElement.dataset.backgroundSampling = "direct-equirectangular";
    }
  }

  private loadEarthTextures(
    onProgress: (percent: number) => void,
  ): Promise<THREE.Texture[]> {
    if (this.earthMaps) return Promise.resolve(this.earthMaps);
    if (this.earthPromise) return this.earthPromise;
    this.earthPromise = this.loadCurrentEarthTextures(onProgress)
      .finally(() => { this.earthPromise = undefined; });
    return this.earthPromise;
  }

  /** All first-use callers share one result, even across rapid quality changes. */
  private async loadCurrentEarthTextures(onProgress: (percent: number) => void) {
    let fallbackRevision = -1;
    while (!this.destroyed) {
      const revision = this.textureRevision;
      const fallback = fallbackRevision === revision;
      try {
        const maps = await this.loadEarthTextureBatch(onProgress, fallback);
        if (this.destroyed || revision !== this.textureRevision) {
          maps.forEach(texture => this.textures.release(texture));
          continue;
        }
        this.earthMaps = maps;
        this.renderer.domElement.dataset.earthFallback = String(fallback);
        if (this.surfaceMapBody === "earth") this.surfaceMapBody = null;
        return maps;
      } catch (error) {
        if (this.destroyed) throw error;
        if (revision !== this.textureRevision) continue;
        // No previous image exists on first use. Retry the entire native 2K
        // set once so the surface and its three masks have consistent scales.
        if (fallback || this.textures.maximumWidth <= 2048) throw error;
        fallbackRevision = revision;
      }
    }
    throw new Error("场景已关闭");
  }

  private async loadEarthTextureBatch(onProgress?: (percent: number) => void, fallback = false) {
    const files = EARTH_BASE_FILES;
    const loaded: THREE.Texture[] = [];
    const batch = this.earthBatch = new AbortController();
    try {
      return await Promise.all(files.map(async (file, index) => {
        const texture = await this.textures.loadEarth(fallback ? `low/${file}` : file, index !== 0, batch.signal);
        if (batch.signal.aborted) {
          this.textures.release(texture);
          throw batch.signal.reason;
        }
        loaded.push(texture);
        onProgress?.(Math.round((loaded.length / files.length) * 100));
        return texture;
      }));
    } catch (error) {
      batch.abort();
      loaded.forEach(texture => this.textures.release(texture));
      throw error;
    } finally {
      if (this.earthBatch === batch) this.earthBatch = undefined;
    }
  }

  private earthUpgradeDue(time: number) {
    return (!this.flying || this.earthInDetailRange) && !this.textureReloading
      && !this.earthHighMaps && !this.earthUpgrade && time >= this.earthUpgradeAt
      && this.textures.maximumWidth >= 8192 && !this.compactTextures
      && (this.renderer.domElement.dataset.softwareRenderer !== "true" || this.graphics.textures === "ultra");
  }

  private updateEarthDetail(delta: number, time: number) {
    const model = this.flying ? this.flightModelById.get("earth") : this.models.get("earth");
    const active = !!model && (this.flying ? model.group.visible && this.dynamics?.systemId === "solar" : this.currentModel === model);
    for (const [earth, detail] of this.earthDetails) {
      const blend = detail.uniforms.detailBlend.value as THREE.Vector4;
      const { x, y, z, w } = blend;
      const current = earth === model && active;
      detail.update(current ? earth.surface : undefined, this.camera,
        current && !this.textureReloading && !this.compactTextures && this.renderer.capabilities.maxTextureSize >= 2064 && this.graphics.textures === "ultra", delta, time);
      // A paused view still redraws resident detail as it arrives and fades in.
      if (blend.x !== x || blend.y !== y || blend.z !== z || blend.w !== w) this.flightFrameDirty = true;
    }
    if (active && this.earthUpgradeDue(time)) void this.loadEarthUpgrade();
  }

  private async loadEarthUpgrade() {
    const upgrade = this.earthUpgrade = new AbortController();
    this.earthUpgradeAt = 0;
    this.renderer.domElement.dataset.earthUpgrade = "loading";
    const batch: THREE.Texture[] = [];
    try {
      // Stagger decoding and uploads; one large map at a time avoids a burst of frame stalls.
      for (const file of ["earth-day-8k.jpg", "earth-night-8k.jpg", "earth-terrain-8k.png", "earth-clouds-8k.jpg"]) {
        await this.waitForSpaceWork(file, upgrade.signal);
        upgrade.signal.throwIfAborted();
        const texture = await this.textures.loadEarth(file, file !== "earth-day-8k.jpg", upgrade.signal);
        batch.push(texture);
        upgrade.signal.throwIfAborted();
        await this.waitForSpaceWork(file, upgrade.signal);
        upgrade.signal.throwIfAborted();
        // The new map is already accounted for. Trim before upload even if
        // a paused camera would otherwise skip the periodic cache check.
        this.releaseSurfaceMaps();
        this.renderBudget.hold(1.5);
        this.renderer.initTexture(texture);
      }
      upgrade.signal.throwIfAborted();
      this.earthHighMaps = batch;
      if (this.surfaceMapBody === "earth") this.surfaceMapBody = null;
      for (const earth of this.earthDetails.keys()) this.applyEarthMaps(earth, batch);
      this.renderer.domElement.dataset.earthMaps = "8k";
      this.renderer.domElement.dataset.earthUpgrade = "ready";
    } catch {
      batch.forEach(texture => this.textures.release(texture));
      if (!this.destroyed && batch.length) this.releaseSurfaceMaps();
      if (!upgrade.signal.aborted) {
        this.earthUpgradeAt = performance.now() + 30_000;
        this.renderer.domElement.dataset.earthUpgrade = "failed";
      }
    } finally {
      if (this.earthUpgrade === upgrade) this.earthUpgrade = undefined;
    }
  }

  private applyEarthMaps(model: PlanetModel, maps: THREE.Texture[]) {
    this.flightFrameDirty = true;
    const uniforms = (model.surface.material as THREE.ShaderMaterial).uniforms;
    for (const [i, name, size] of [[0, "dayMap", "mapSize"], [1, "nightMap", "nightSize"],
      [2, "terrainMap", "terrainSize"], [3, "cloudMap", "cloudSize"]] as const) {
      uniforms[name].value = maps[i];
      uniforms[size].value.set(maps[i].image.width, maps[i].image.height);
    }
    const cloudUniforms = ((model.layers.clouds as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
    cloudUniforms.cloudMap.value = maps[3];
    cloudUniforms.mapSize.value.set(maps[3].image.width, maps[3].image.height);
  }

  private createEarthModel(
    maps: THREE.Texture[],
    sunDirection = this.sunDirection,
  ): PlanetModel {
    maps = this.earthHighMaps ?? maps;
    maps[0].colorSpace = THREE.SRGBColorSpace;
    const group = new THREE.Group();
    group.rotation.z = THREE.MathUtils.degToRad(EARTH.axialTiltDeg);
    const compactMesh = this.compactTextures || this.renderer.domElement.dataset.softwareRenderer === "true";
    const geometry = new THREE.SphereGeometry(1, compactMesh ? 256 : 512, compactMesh ? 128 : 256);
    const detail = new EarthDetail(maps[0], file => this.textures.loadEarth(file),
      texture => this.textures.release(texture), texture => {
        this.renderBudget.hold(1.5);
        this.renderer.initTexture(texture);
        this.flightFrameDirty = true;
      }, this.renderer.domElement);
    const surface = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: earthSurfaceVertex,
        fragmentShader: surfaceFragment,
        uniforms: {
          ...stellarUniforms(),
          dayMap: { value: maps[0] },
          nightMap: { value: maps[1] },
          terrainMap: { value: maps[2] },
          cloudMap: { value: maps[3] },
          ...detail.uniforms,
          terrainSize: { value: new THREE.Vector2(maps[2].image.width, maps[2].image.height) },
          nightSize: { value: new THREE.Vector2(maps[1].image.width, maps[1].image.height) },
          cloudSize: { value: new THREE.Vector2(maps[3].image.width, maps[3].image.height) },
          mapSize: { value: new THREE.Vector2(maps[0].image.width, maps[0].image.height) },
          cloudsEnabled: { value: 1 },
          cloudOffset: { value: 0 },
          flatClouds: { value: 0 },
          terrainDetail: { value: 1 },
          elevationStrength: { value: 1 },
          sunDirection: { value: sunDirection },
        },
      }),
    );
    surface.rotation.y = -1.8;
    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(1 + cloudShell.earth, 256, 128),
      new THREE.ShaderMaterial({
        vertexShader: surfaceVertex,
        fragmentShader: earthCloudFragment,
        uniforms: {
          ...stellarUniforms(),
          cloudMap: { value: maps[3] },
          mapSize: { value: new THREE.Vector2(maps[3].image.width, maps[3].image.height) },
          sunDirection: { value: sunDirection },
        },
        transparent: true,
        depthWrite: false,
      }),
    );
    clouds.rotation.y = surface.rotation.y;
    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1 + EARTH.atmosphereKm! / EARTH.radiusKm, 128, 96),
      new THREE.ShaderMaterial({
        vertexShader: surfaceVertex,
        fragmentShader: atmosphereFragment,
        uniforms: { ...stellarUniforms(), sunDirection: { value: sunDirection },
          planetCenter: { value: group.position }, bodyRadius: { value: 1 },
          atmosphereColor: { value: new THREE.Color(surfaceProfile("earth").sky) },
          atmosphereHeight: { value: EARTH.atmosphereKm! / EARTH.radiusKm }, strength: { value: atmosphereStrength("earth") }, uTime: { value: 0 } },
        side: THREE.FrontSide,
        blending: THREE.NormalBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    atmosphere.renderOrder = 2;
    group.add(surface, clouds, atmosphere);
    this.renderer.domElement.dataset.earthMaps = maps[0].image.width >= 8192 ? '8k' : maps[0].image.width >= 4096 ? '4k' : '2k';
    this.renderer.domElement.dataset.earthMesh = `${geometry.parameters.widthSegments}x${geometry.parameters.heightSegments}`;
    const model: PlanetModel = {
      body: EARTH,
      group,
      surface,
      layers: { clouds, atmosphere },
      spinning: [
        { object: surface, rate: 0.025 },
        { object: clouds, rate: 0.029 },
      ],
      timeUniforms: [],
    };
    this.earthDetails.set(model, detail);
    return model;
  }

  private updateCloudShadow(model: PlanetModel) {
    if (model.body.id !== "earth") return;
    const uniforms = (model.surface.material as THREE.ShaderMaterial).uniforms;
    const clouds = model.layers.clouds!;
    const turns = (model.surface.rotation.y-clouds.rotation.y)/(Math.PI*2);
    uniforms.cloudOffset.value = turns - Math.floor(turns);
    uniforms.cloudsEnabled.value = Number(clouds.visible || uniforms.flatClouds.value>0);
  }
  private readonly resize = () => {
    if (this.destroyed) return;
    const { width, height } = this.container.getBoundingClientRect();
    const first = !this.displayRatio;
    const resized = width !== this.flightWidth || height !== this.flightHeight
      || this.displayRatio !== window.devicePixelRatio;
    this.displayRatio = window.devicePixelRatio;
    this.flightWidth = width;
    this.flightHeight = height;
    this.camera.aspect = width / Math.max(height, 1);
    if (!this.flying && this.currentModel && width > 0 && height > 0) {
      this.setObservationLimits();
      // Honour manual framing. Automatic views refit on a phone rotation.
      if (this.observationView && !this.starMap?.active) {
        const position = this.viewPosition(this.observationView);
        if (this.targetPosition) this.targetPosition.copy(position);
        else this.camera.position.copy(position);
      }
    }
    this.camera.updateProjectionMatrix();
    if (resized) this.renderer.setSize(width, height);
    this.starMap?.resize(width, height);
    this.stationInterior?.resize(width, height);
    if (first) this.configureRenderBudget();
    else if (resized) {
      this.renderBudget.resize(this.displayRatio, width, height);
      this.applyRenderBudget();
    }
    this.flightFrameDirty = true;
    if (this.flying && this.flightPaused) this.updateFlightCamera(1);
  };

  private configureRenderBudget() {
    this.renderBudget.configure(this.quality, window.devicePixelRatio, this.flightWidth, this.flightHeight,
      this.minimumRenderRatio, this.graphics, this.compactTextures);
    this.applyRenderBudget();
  }
  private applyRenderBudget() {
    this.renderer.setPixelRatio(this.starMap?.active
      ? Math.max(0.75 * this.graphics.renderScale, this.renderBudget.ratio) : this.renderBudget.ratio);
    // A new drawing buffer needs a paint even on a paused map. With the
    // same viewport, resize only invalidates the frame and keeps the pose.
    if (this.starMap?.active) this.starMap.resize(this.flightWidth, this.flightHeight);
    this.flightFrameDirty = true;
    this.renderer.domElement.dataset.renderScale = this.renderer.getPixelRatio().toFixed(2);
    this.renderer.domElement.dataset.maxFps = String(this.graphics.maxFps);
    this.renderer.domElement.dataset.graphicsPreset = this.graphics.preset;
    this.renderer.domElement.dataset.textureQuality = this.graphics.textures;
    const quality = lightingQuality(this.quality, this.compactTextures, this.renderBudget.effectLevel, this.graphics);
    this.hdr.configure(quality, this.minimumRenderRatio < 0.5, this.graphics.antialias);
    this.renderer.shadowMap.enabled = quality.shadowsEnabled;
    if (!quality.shadowsEnabled) { this.shipSun.shadow.map?.dispose(); this.shipSun.shadow.map = null; }
    for (const model of this.allModels()) model.group.traverse(object => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) object.material.envMapIntensity = this.reflectionStrength();
    });
    this.surfaceScene.configureLighting(quality);
    this.stationInterior?.configureLighting(quality);
    if (this.shipSun.shadow.mapSize.x !== quality.shadowSize) {
      this.shipSun.shadow.map?.dispose(); this.shipSun.shadow.map = null;
      this.shipSun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    }
    for (const model of [...this.models.values(), ...this.flightModels]) this.configureModelLighting(model);
    this.renderer.domElement.dataset.lightingLevel = String(quality.level);
    this.renderer.domElement.dataset.shadowSize = String(quality.shadowSize);
    this.renderer.domElement.dataset.atmosphereSteps = String(quality.atmosphereSteps);
    this.renderer.domElement.dataset.cloudSteps = String(quality.cloudSteps);
    this.renderer.domElement.dataset.reflections = String(quality.reflectionLevel);
    this.renderer.domElement.dataset.shadowsEnabled = String(quality.shadowsEnabled);
  }

  /** Chase smoothing can approach its final pose indefinitely; subpixel changes need no new paused frame. */
  private flightCameraQuiet() {
    const positionTolerance = Math.max(1e-14, this.camera.position.lengthSq() * 1e-8);
    return this.camera.position.distanceToSquared(this.drawnCameraPosition) <= positionTolerance
      && 1 - Math.abs(this.camera.quaternion.dot(this.drawnCameraQuaternion)) <= 1e-9
      && Math.abs(this.camera.fov - this.drawnCameraFov) <= 0.001;
  }

  private recordFlightRender() {
    this.flightFrameDirty = false;
    this.drawnCameraPosition.copy(this.camera.position);
    this.drawnCameraQuaternion.copy(this.camera.quaternion);
    this.drawnCameraFov = this.camera.fov;
    this.renderer.domElement.dataset.worldRenderCount = String(++this.worldRenderCount);
  }

  private configureModelLighting(model: PlanetModel) {
    const quality = lightingQuality(this.quality, this.compactTextures, this.renderBudget.effectLevel, this.graphics);
    if (this.opticalSteps.get(model) === quality.atmosphereSteps) return;
    this.opticalSteps.set(model, quality.atmosphereSteps);
    model.group.traverse(object => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.ShaderMaterial)
        || !object.material.fragmentShader.includes("scatterAtmosphere")) return;
      if (object.material.defines.ATMOSPHERE_STEPS !== quality.atmosphereSteps) {
        object.material.defines.ATMOSPHERE_STEPS = quality.atmosphereSteps;
        object.material.needsUpdate = true;
      }
    });
  }

  private updateStellarSources(ship: ShipDynamics) {
    this.stellarSamples = sampleStellarLighting(ship.activeBodies, ship.position, ship.config.unitsKm,
      this.aboardStarship ? "earth-station" : undefined);
    const primary = this.stellarSamples[0];
    if (primary) {
      this.flightSun.position.fromArray(primary.body.position).sub(ship.position);
      this.flightSun.color.copy(primary.color);
    }
    this.flightSun.intensity = 2.5 * (primary?.energy ?? 0);
    this.shipSun.color.copy(this.flightSun.color);
  }

  private updateModelLighting(model: PlanetModel) {
    if (model.body.kind === "star" || model.body.kind === "black-hole") return;
    const config = this.dynamics?.config ?? world;
    const body = config.bodies.find(body => body.id === model.body.id);
    if (!body) return;
    // This world's stellar/planetary ephemerides are static. Camera movement
    // does not change a planet's irradiance; moving vessels still sample each frame.
    let cached = this.orbitalLightCache.get(model);
    if (!cached || cached.config !== config || body.position.some((value, index) => value !== cached!.position[index])) {
      cached = { config, position: [...body.position], samples: sampleStellarLighting(
        config.bodies.filter(other => other.systemId === body.systemId),
        new THREE.Vector3().fromArray(body.position), config.unitsKm, body.id) };
      this.orbitalLightCache.set(model, cached);
    } else if (this.flying) return;
    const samples = cached.samples;
    const primary = samples[0], secondary = samples[1];
    const rotation = primary && !this.flying
      ? new THREE.Quaternion().setFromUnitVectors(primary.direction, this.sunDirection) : new THREE.Quaternion();
    model.group.traverse(object => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.ShaderMaterial)) return;
      const uniforms = object.material.uniforms;
      if (!uniforms.stellarEnergy) return;
      if (this.flying && uniforms.sunDirection && primary) uniforms.sunDirection.value.copy(primary.direction);
      uniforms.lightTint.value.copy(primary?.color ?? new THREE.Color(0xffffff));
      uniforms.stellarEnergy.value = primary?.energy ?? 0;
      uniforms.stellarVisibility.value = primary?.visibility ?? 0;
      uniforms.secondarySunDirection.value.copy(secondary?.direction ?? new THREE.Vector3()).applyQuaternion(rotation);
      uniforms.secondaryIrradiance.value.copy(secondary?.color ?? new THREE.Color(0, 0, 0))
        .multiplyScalar((secondary?.energy ?? 0) * (secondary?.visibility ?? 0));
    });
    if (!this.flying && primary) {
      this.observeSun.color.copy(primary.color);
      this.observeSun.intensity = 2.5 * primary.energy * primary.visibility;
    }
  }

  /** Keep each body's transparent layers together, far bodies first. */
  private orderCelestialLayers() {
    const models = this.flying ? this.flightModels.filter(model => model.group.visible)
      : this.currentModel ? [this.currentModel] : [];
    if (!this.flying && this.observedDisk?.group.parent === this.planet) models.push(this.observedDisk);
    if (models.length > 1) {
      for (const model of models) {
        model.group.userData.cameraDistanceSq = model.group.getWorldPosition(this.flightRelative)
          .distanceToSquared(this.camera.position);
      }
      models.sort((a, b) => b.group.userData.cameraDistanceSq - a.group.userData.cameraDistanceSq);
    }
    models.forEach((model, index) => { model.group.userData.celestialRank = index; });
  }

  private renderObservation() {
    this.hdr.setBridgeLook(false);
    if (this.currentModel) {
      this.configureModelLighting(this.currentModel);
      this.updateModelLighting(this.currentModel);
    }
    this.orderCelestialLayers();
    const model = this.currentModel;
    let visibility: EarthVisibility | undefined;
    if (model?.body.id === "earth") {
      visibility = this.earthVisibility.get(model);
      if (!visibility) {
        visibility = new EarthVisibility(model.surface, model.layers.clouds);
        this.earthVisibility.set(model, visibility);
      }
    }
    this.renderMetrics.begin();
    this.hdr.begin();
    try {
      visibility?.select(this.camera);
      this.skyFrame.render(this.renderer, this.spaceScene, this.camera, this.galaxySky);
    } finally {
      visibility?.restore();
      this.hdr.finish();
      this.renderMetrics.finish();
    }
    this.recordFlightRender();
  }

  private renderFlightWorld(environment: FlightEnvironment) {
    this.hdr.setBridgeLook(this.bridgeView && this.stationInterior?.zone === "驾驶室", this.photoMode && this.bridgeEarthShot);
    this.orderCelestialLayers();
    this.renderMetrics.begin();
    this.hdr.begin();
    try { this.renderWorldLayers(); this.renderShip(environment); }
    finally { this.hdr.finish(); this.renderMetrics.finish(); }
    // Arm a local fade only after actually drawing a fallback. Preloaded
    // landings and camera setup without a render keep their full first frame.
    const id = environment.body.id;
    if (this.renderPolicy.mode === "surface" && this.surfaceScene.group.visible
      && this.surfaceMapBody === id && SURFACE_MAPS[id] && !this.surfaceScene.hasHorizonPhoto) {
      this.groundFade ??= { body: id, value: 0 };
    }
  }

  private renderShip(environment: FlightEnvironment) {
    if (this.ship.group.visible || this.starshipHull?.visible) {
      // The hull pass uses the same physical scale as the world camera.
      const camera = this.shipCamera;
      if (camera.aspect !== this.camera.aspect || camera.fov !== this.camera.fov) {
        camera.aspect = this.camera.aspect;
        camera.fov = this.camera.fov;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(this.camera.position).multiplyScalar(1 / this.renderedShipScale);
      camera.quaternion.copy(this.camera.quaternion);
      this.shipSun.position.copy(this.flightSun.position).normalize().multiplyScalar(10);
      this.shipSun.intensity = 2.8 * this.flightLight.illumination * (this.stellarSamples[0]?.energy ?? 0);
      const secondary = this.stellarSamples[1];
      this.secondaryShipSun.visible = !!secondary;
      this.secondaryShipSun.position.copy(secondary?.direction ?? this.shipSun.position).normalize().multiplyScalar(10);
      this.secondaryShipSun.color.copy(secondary?.color ?? this.shipSun.color);
      this.secondaryShipSun.intensity = 2.8 * (secondary?.energy ?? 0) * (secondary?.visibility ?? 0);
      const shadowCamera = this.shipSun.shadow.camera;
      const shadowSpan = this.aboardStarship ? 4.2 : 1.6;
      if (shadowCamera.right !== shadowSpan) {
        Object.assign(shadowCamera, { left: -shadowSpan, right: shadowSpan, top: shadowSpan, bottom: -shadowSpan,
          near: this.aboardStarship ? 4 : 7, far: this.aboardStarship ? 16 : 13 });
        shadowCamera.updateProjectionMatrix();
      }
      if (this.starshipHull?.visible) for (const material of this.starshipHullMaterials)
        material.envMapIntensity = this.reflectionStrength() * this.flightLight.illumination;
      // Sky bounce only grows near an atmosphere; vacuum keeps directional contrast.
      const atmosphereBounce = this.surfaceScene.usesAtmosphere(this.dynamics!, environment) ? 1 : 0;
      this.shipRim.position.copy(this.shipSun.position).multiplyScalar(-1);
      this.shipRim.intensity = (0.06 + atmosphereBounce * 0.18) * this.flightLight.illumination;
      this.shipAmbient.intensity = 0.055 + this.flightLight.illumination * (0.17 + atmosphereBounce * 0.35);
      this.shipAmbient.position.set(0, 1, 0);
      this.shipAmbient.color.copy(flightSkyTint);
      this.shipAmbient.groundColor.copy(flightGroundTint);
      if (!this.aboardStarship && this.renderPolicy.mode === "surface" && environment.profile.solid
          && environment.groundAltitudeKm < LANDER_SIZE_ALTITUDE_KM) {
        const blend = 1 - THREE.MathUtils.smoothstep(environment.groundAltitudeKm, GEAR_ALTITUDE_KM, LANDER_SIZE_ALTITUDE_KM);
        this.shipRim.intensity *= 1 - blend;
        this.surfaceScene.blendApproachLight(environment.outward, blend, this.shipSun, this.secondaryShipSun, this.shipAmbient);
      }
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.shipScene, camera);
      this.renderer.autoClear = true;
    }
  }

  private renderWorldLayers() {
    if (this.bridgeView) {
      // Draw the actual orbital world, then let the local hull and glazing
      // occlude it. Celestial resources stay owned by the outer space scene.
      const autoClear = this.renderer.autoClear;
      const scissorTest = this.renderer.getScissorTest();
      const scissor = this.renderer.getScissor(new THREE.Vector4());
      try {
        this.renderer.autoClear = false;
        this.renderer.setScissorTest(false);
        this.renderer.clear();
        // The orbital shaders need only the pixels visible through glazing.
        // The opaque deck still draws across the full canvas with its own depth.
        const windows = this.stationInterior!.windowScissor(this.flightWidth, this.flightHeight);
        if (windows) {
          this.renderer.setScissor(windows.x, windows.y, windows.width, windows.height);
          this.renderer.setScissorTest(true);
          this.renderer.render(this.spaceScene, this.camera);
        }
        this.renderer.setScissorTest(false);
        this.renderer.clearDepth();
        this.renderer.render(this.stationInterior!.scene, this.stationInterior!.camera);
      } finally {
        this.renderer.setScissor(scissor);
        this.renderer.setScissorTest(scissorTest);
        this.renderer.autoClear = autoClear;
      }
      return;
    }
    if (this.renderPolicy.mode === "space") {
      this.skyFrame.render(this.renderer, this.spaceScene, this.camera, this.galaxySky);
      return;
    }
    // Keep astronomical distances in universe units, then let metre-scale
    // terrain and the atmospheric overlay occlude the distant sky.
    this.skyFrame.render(this.renderer, this.surfaceCelestialScene, this.camera, this.surfaceGalaxySky);
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    try {
      this.renderer.clearDepth();
      this.surfaceScene.renderLocal(this.renderer, this.surfaceWorldScene, this.localRenderCamera);
    } finally {
      this.renderer.autoClear = autoClear;
    }
  }

  setPhotoMode(active: boolean) {
    this.photoMode = active;
    if (this.bridgeEarthShot && this.stationInterior) {
      this.stationInterior.camera.fov = active ? 58 : 68;
      this.stationInterior.camera.updateProjectionMatrix();
    }
    this.explorerView.setPhotoMode(active);
    this.resize();
    this.flightFrameDirty = true;
  }

  /** Read the freshly rendered frame before WebGL releases its drawing buffer. */
  capturePhoto(): Promise<Blob> {
    if (this.destroyed || (!this.currentModel && !this.flying && !this.starMap?.active))
      return Promise.reject(new Error("场景尚未就绪，请稍后拍照"));
    if (this.hidden || this.renderer.getContext().isContextLost())
      return Promise.reject(new Error("请回到可用的游戏画面后拍照"));
    if (this.photoCapture) return Promise.reject(new Error("正在生成照片，请稍后再试"));
    this.flightFrameDirty = true;
    return new Promise((resolve, reject) => {
      this.photoCapture = { resolve, reject };
      if (!this.frame) this.animate(0);
    });
  }

  private finishPhotoCapture() {
    const capture = this.photoCapture;
    if (!capture) return;
    this.photoCapture = undefined;
    try {
      this.renderer.domElement.toBlob(blob => {
        if (blob) capture.resolve(blob);
        else capture.reject(new Error("照片生成失败，请重试"));
      }, "image/png");
    } catch {
      capture.reject(new Error("照片生成失败，请重试"));
    }
  }

  private readonly animate = (time: number) => {
    if (this.destroyed || this.hidden) return;
    this.frame = requestAnimationFrame(this.animate);
    if (this.loadingView && !this.photoCapture) return;
    // The atlas owns its dirty flag. A pending flight draw must survive
    // atlas visits without bypassing the frame cap on every map tick.
    const force = !!this.photoCapture || (!this.starMap?.active && this.flightFrameDirty);
    if (!this.frameLimiter.accepts(time, this.graphics.maxFps, force)) return;
    const frameSeconds = this.lastTime ? Math.max(0, (time - this.lastTime) / 1000) : 0;
    const delta = Math.min(frameSeconds, 0.25);
    this.lastTime = time;
    // Expire unused images even while walking or viewing a still chart.
    // This does not stream orbital maps, advance physics or wake rendering.
    if (time - this.mapCheck > 3000) {
      this.mapCheck = time;
      // Earth upgrades are a single batch outside the regular surface cache.
      // Releasing it also trims that cache. Only the observation view owns this deadline.
      if (this.earthObservationExpires !== undefined && time >= this.earthObservationExpires
        && !this.flying && !this.starMap?.active && this.currentModel?.body.id !== "earth" && this.earthHighMaps)
        this.releaseEarthUpgrade();
      else this.releaseSurfaceMaps();
    }
    // Export the next frame at the player's selected resolution even
    // during movement. Device, preset and manual pixel limits still apply.
    if (this.photoCapture && this.renderBudget.rest()) this.applyRenderBudget();
    if (this.starMap?.active) {
      this.starMap.update(delta, !!this.photoCapture);
      this.finishPhotoCapture();
      return;
    }
    // Adapt resolution only while the picture moves; a paused, still view is restored to full sharpness.
    const positionTolerance = Math.max(1e-14, this.camera.position.lengthSq() * 1e-8);
    const moved = this.camera.position.distanceToSquared(this.lastCameraPosition) > positionTolerance
      || 1 - Math.abs(this.camera.quaternion.dot(this.lastCameraQuaternion)) > 1e-9;
    this.lastCameraPosition.copy(this.camera.position);
    this.lastCameraQuaternion.copy(this.camera.quaternion);
    const animating = this.flying ? !this.flightPaused : !this.paused || moved || !!this.targetPosition;
    this.stillSeconds = animating ? 0 : this.stillSeconds + delta;
    // Physics caps a step for stability; the budget measures the actual frame.
    if (!this.photoCapture && (animating ? this.renderBudget.sample(Math.min(frameSeconds, 1))
      : this.stillSeconds > 0.4 && this.renderBudget.rest())) this.applyRenderBudget();
    if (this.flying) {
      // A still, paused scene only needs a new sample after an input, a
      // resource completion or a camera change. Zero marks pending HUD data.
      if (this.flightPaused && !this.bridgeView && this.stillSeconds > 0.4 && !this.flightFrameDirty
        && !this.photoCapture && (this.renderPolicy.mode === "surface"
          ? !this.surfaceMapFade() && this.groundFade?.textureId === undefined
          : !this.mapFades.size && !this.pendingSurfaceMaps.size)
        && this.flightMetrics > 0 && this.flightCameraQuiet()) {
        const earth = this.renderPolicy.mode === "space" && this.flightModelById.get("earth");
        const retry = this.earthUpgradeAt > 0 && this.earthUpgradeDue(time);
        if (!earth || (!retry && !this.earthDetails.get(earth)?.needsStep(time))) {
          publishMetric(this.renderer.domElement, "surfaceFrameIdle", "true");
          return;
        }
      }
      const environment = this.animateFlight(delta, time, frameSeconds);
      if (this.inStation || this.renderPolicy.mode === "space") {
        this.updateSurfaceMaps(delta);
        this.updateEarthDetail(delta, time);
      }
      const reuseFrame = this.flightPaused
        && this.stillSeconds > 0.4 && !this.flightFrameDirty && this.flightCameraQuiet();
      publishMetric(this.renderer.domElement, "surfaceFrameIdle", String(reuseFrame));
      // RAF, controls, tracking and HUD continue above; retain the last canvas frame instead of repeating GPU work.
      if (reuseFrame) return;
      this.renderFlightWorld(environment);
      this.recordFlightRender();
      this.finishPhotoCapture();
      return;
    }
    this.updateSurfaceMaps(delta);
    if (!this.paused && this.currentModel) {
      for (const { object, rate } of this.currentModel.spinning)
        object.rotation.y += delta * rate * this.speed;
      this.updateCloudShadow(this.currentModel);
      for (const uniform of this.currentModel.timeUniforms)
        uniform.value += delta * this.speed;
      if (this.observedDisk?.group.parent === this.planet)
        for (const uniform of this.observedDisk.timeUniforms) uniform.value += delta * this.speed;
    }
    if (this.targetPosition) {
      // Interpolate around the globe, keeping radius outside the surface even for opposite views.
      const step = 1 - Math.exp(-delta * 5);
      const direction = this.camera.position.clone().normalize();
      const targetDirection = this.targetPosition.clone().normalize();
      const rotation = new THREE.Quaternion().setFromUnitVectors(
        direction,
        targetDirection,
      );
      const partialRotation = new THREE.Quaternion().slerp(rotation, step);
      const radius = THREE.MathUtils.lerp(
        this.camera.position.length(),
        this.targetPosition.length(),
        step,
      );
      this.camera.position.copy(
        direction.applyQuaternion(partialRotation).multiplyScalar(radius),
      );
      if (this.camera.position.distanceTo(this.targetPosition) < 0.005)
        this.targetPosition = null;
    }
    this.controls.update();
    this.updateEarthDetail(delta, time);
    const observationIdle = this.paused && this.stillSeconds > 0.4 && !this.flightFrameDirty
      && !this.mapFades.size && this.flightCameraQuiet();
    publishMetric(this.renderer.domElement, "observationFrameIdle", String(observationIdle));
    if (!observationIdle) this.renderObservation();
    this.finishPhotoCapture();
    this.frames++;
    if (!this.metricsStart) this.metricsStart = time;
    if (time - this.metricsStart > 750) {
      this.onStats({
        altitudeKm:
          (this.camera.position.length() - 1) *
          (this.currentModel?.body.radiusKm ?? EARTH.radiusKm),
        fps: Math.round((this.frames * 1000) / (time - this.metricsStart)),
      });
      this.metricsStart = time;
      this.frames = 0;
    }
  };

  async enterFlight(
    id: BodyId,
    config: WorldConfig,
    onProgress: (percent: number) => void,
    placement?: SurfacePlacement,
  ): Promise<boolean> {
    this.hideStarMap();
    this.observationTarget = undefined;
    const version = ++this.selectionVersion;
    const system = getBody(id).systemId ?? 'solar';
    await Promise.all([
      this.prepareFlightSystem(config, system, p => {
        if (!this.destroyed && version === this.selectionVersion) onProgress(Math.round(p * 0.8));
      }),
      this.loadSpaceTextures(),
      placement?.kind === "person" ? initializeWalkingPhysics() : undefined,
    ]);
    if (this.destroyed || version !== this.selectionVersion) return false;
    const dynamics = new ShipDynamics(config);
    const walker = new WalkingDynamics(config);
    if (placement) {
      if (placement.kind !== "ship" && placement.kind !== "person")
        throw new Error("放置类型无效，请重新选择");
      const error = dynamics.placeOnSurface(id, placement.normal);
      if (error) throw new Error(error);
    } else dynamics.jump(id);
    if (placement) onProgress(85);
    const landingMap = placement ? await this.loadSurfaceMap(id, version) : null;
    if (this.pendingSurfaceSelection?.version === version) this.pendingSurfaceSelection = undefined;
    if (this.destroyed || version !== this.selectionVersion) return false;
    // Allocate WASM objects only after asynchronous loading has been accepted.
    // Cancelled selections and failed texture loads never own a physics world.
    try {
      if (placement?.kind === "person") {
        const walkingError = walker.disembark(dynamics);
        if (walkingError) throw new Error(walkingError);
      }
    } catch (error) {
      walker.reset();
      throw error;
    }
    this.walker?.reset();
    this.stationInterior?.leave();
    // A previously distant globe may be partway through streaming. Direct
    // placement has already waited for this map and should show it in full.
    const landingModel = landingMap && this.flightModelById.get(id);
    if (landingModel?.mapUniforms && landingMap) {
      setSurfaceMap(landingModel, landingMap, 1);
      this.mapFades.delete(landingModel);
    }
    this.groundFade = undefined;
    this.dynamics = dynamics;
    this.walker = walker;
    if (placement && id === "venus") {
      // Direct placement uses the initial photographic frame even after a previous flight's cloud drift.
      this.flightModelById.get(id)?.layers.clouds?.quaternion.identity();
    }
    this.explorerCamera = "third";
    this.shipScale = dynamics.scale.kilometresToUniverseDistance(SHIP_LENGTH_KM) / this.ship.hullLength;
    this.renderer.domElement.dataset.shipLengthKm = String(SHIP_LENGTH_KM);
    this.resetFlightEffects(dynamics);
    this.flightPaused = false;
    this.flying = true;
    this.earthObservationExpires = undefined;
    if (placement) this.releaseSurfaceMaps();
    this.flightFrameDirty = true;
    this.renderPolicy.reset();
    this.planet.visible = false;
    this.flightRoot.visible = true;
    this.observeSun.visible = false;
    this.flightSun.visible = true;
    this.controls.enabled = false;
    this.targetPosition = null;
    this.camera.fov = 58;
    this.camera.near = walker.active ? dynamics.scale.metresToUniverseDistance(0.03) : 1e-8;
    this.camera.far = 2e6;
    this.camera.updateProjectionMatrix();
    this.starsEnabled = true;
    this.useSystemBackground(this.dynamics!.systemId);
    this.flightControls?.dispose();
    this.flightControls = new FlightControls(this.renderer.domElement, () => this.flightPaused ? undefined : dynamics.landingPhase);
    this.flightControls.setWalking(walker.active);
    this.renderer.domElement.setAttribute(
      "aria-label",
      "自由驾驶飞船：W/S 推力，鼠标指向、方向键或触屏拖动转向，空格刹车",
    );
    const environment = dynamics.environment;
    this.updateFlightCamera(1, environment);
    this.renderFlightWorld(environment);
    this.recordFlightRender();
    onProgress(100);
    if (!this.frame) this.animate(0);
    return true;
  }
  /** Bodies acquire GPU meshes only after growing large enough to be visible in the space renderer. */
  private createFlightModel(body: WorldConfig["bodies"][number]): PlanetModel {
    const config = this.dynamics!.config;
    const center = new THREE.Vector3().fromArray(body.position);
    const hostId = body.hostStarId ?? systemConfig(config, bodySystem(body)).primaryStar;
    const host = config.bodies.find(candidate => candidate.id === hostId)!;
    const light = body.kind === "star" ? this.sunDirection
      : new THREE.Vector3().fromArray(host.position).sub(center).normalize();
    const model =
      body.id === "earth"
        ? this.createEarthModel(this.earthMaps!, light)
        : createPlanetModel(getBody(body.id), light, {
            center,
            radius: body.radius,
          }, this.textures.surface(SURFACE_MAPS[body.id]?.file));
    if (body.kind === "station") this.finishStarshipHull(model.group);
    const solarAngularRadius = Math.asin(Math.min(1, host.radius / center.distanceTo(new THREE.Vector3().fromArray(host.position))));
    const spheres: THREE.Mesh[] = [];
    model.group.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial
        && object.material.uniforms.solarAngularRadius) object.material.uniforms.solarAngularRadius.value = solarAngularRadius;
      if (object instanceof THREE.Mesh && object.geometry instanceof THREE.SphereGeometry) {
        const radius = object.geometry.parameters.radius;
        object.geometry.scale(1/radius,1/radius,1/radius);
        object.scale.multiplyScalar(radius);
        this.flightGeometries.set(object,object.geometry);
        spheres.push(object);
      }
      if (object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial && object.material.uniforms.planetCenter)
        object.material.uniforms.planetCenter.value = model.group.position;
    });
    model.group.position.copy(center);
    model.group.scale.setScalar(body.radius);
    // Collision uses the mean-radius sphere. Match rocky flight surfaces to it.
    if (body.id !== "sun" && !["jupiter", "saturn", "uranus", "neptune", "veyl"].includes(body.id)) {
      model.surface.scale.y = 1;
      model.layers.atmosphere?.traverse(object => { if (object instanceof THREE.Mesh) object.scale.y = object.scale.x; });
    }
    this.flightSpheres.set(model,spheres);
    this.flightRoot.add(model.group);
    this.flightModels.push(model);
    this.flightModelById.set(body.id, model);
    this.renderer.domElement.dataset.spaceModels = String(this.flightModels.length);
    return model;
  }

  leaveFlight() {
    this.observationTarget = undefined;
    ++this.selectionVersion;
    if (!this.flying) return;
    this.flying = false;
    this.walker?.reset();
    this.stationInterior?.leave();
    this.explorerView.group.visible = false;
    this.flightFrameDirty = true;
    this.groundFade = undefined;
    this.surfaceScene.releaseIdleSurface();
    // Retire the last frame's references to the disposed terrain arrays.
    // Other scenes keep their render lists and can still resume immediately.
    const surfaceList = this.renderer.renderLists.get(this.surfaceWorldScene, 0);
    surfaceList.init();
    surfaceList.finish();
    this.renderPolicy.reset();
    this.resumeSpaceWork();
    publishMetric(this.renderer.domElement, "renderMode", "observation");
    publishMetric(this.renderer.domElement, "spaceWorkActive", "true");
    publishMetric(this.renderer.domElement, "surfaceFrameIdle", "false");
    this.flightControls?.dispose();
    this.flightControls = undefined;
    this.planet.visible = true;
    this.flightRoot.visible = false;
    this.observeSun.visible = true;
    this.surfaceScene.group.visible = false;
    this.surfaceScene.sky.visible = false;
    this.flightSun.visible = false;
    this.controls.enabled = true;
    this.warpEffect.mesh.visible = false;
    this.flightLight.mesh.visible = false;
    this.useSystemBackground(this.currentModel?.body.systemId ?? "solar");
    this.camera.near = 0.01;
    this.camera.up.set(0, 1, 0);
    this.camera.fov = 40;
    this.camera.far = 200;
    this.camera.updateProjectionMatrix();
  }
  setFlightHandler(handler: (stats: FlightStats) => void) {
    this.flightHandler = handler;
  }
  setFlightTargetHandler(handler: NonNullable<SolarScene["flightTargetHandler"]>) {
    this.flightTargetHandler = handler;
  }
  setFlightPaused(paused: boolean) {
    if (this.flightPaused !== paused) this.flightFrameDirty = true;
    this.flightPaused = paused;
    this.flightControls?.clear();
  }
  flightState(): FlightState | null {
    const state = this.dynamics?.snapshot();
    if (!state) return null;
    const stationVisit = this.stationInterior?.snapshot();
    if (stationVisit) return { ...state, stationVisit };
    const walking = this.walker?.snapshot();
    return walking ? { ...state, walking: { ...walking, camera: this.explorerCamera } } : state;
  }
  private resetFlightEffects(ship: ShipDynamics) {
    this.launchPitch.reset();
    // Boost and nozzle power follow live controls. A paused checkpoint won't
    // interpolate either back to idle until the player resumes flying.
    this.flightBoost = 0;
    this.ship.exhaust.scale.z = this.idleExhaust;
    this.ship.exhaust.visible = ship.landingPhase !== "landed" && !ship.warping;
    this.ship.updateEngines(ship.elapsed);
    this.flightMetrics = 0;
  }
  restoreFlight(state: unknown) {
    const saved = validateFlightState(state);
    if (!saved || (saved.walking && !walkingPhysicsReady())) return false;
    const restored = this.dynamics?.restore(state) ?? false;
    if (restored) {
      ++this.pilotRevision;
      this.bridgeEarthShot = false;
      if (this.stationInterior) {
        this.stationInterior.camera.fov = 68;
        this.stationInterior.camera.updateProjectionMatrix();
      }
      this.stationInterior?.leave();
      // Older saves allowed the orbital vessel to touch down. Preserve cabin
      // visitors until they reach the helm, but put a landed pilot in VOYAGER.
      const landedPilot = saved.stationVisit?.piloting && this.dynamics!.landingPhase === "landed";
      const visit = landedPilot ? undefined : saved.stationVisit;
      if (visit) {
        this.getStationInterior().enter(visit);
        if (!visit.vessel) this.dynamics!.orientation.copy(this.stationSpaceRotation);
      } else {
        if (landedPilot) this.dynamics!.camera = "chase";
        this.resumeSpaceWork();
      }
      this.walker?.restore(saved.walking, this.dynamics!);
      this.explorerCamera = visit?.camera ?? saved.walking?.camera ?? "third";
      this.flightControls?.setWalking(this.walking);
      this.flightControls?.clear();
      this.resetFlightEffects(this.dynamics!);
      this.camera.near = this.walking ? this.dynamics!.scale.metresToUniverseDistance(0.03) : 1e-8;
      this.camera.updateProjectionMatrix();
      this.flightFrameDirty = true;
      this.updateFlightCamera(1);
    }
    return restored;
  }
  async prepareBridgeEarthShot() {
    const config = this.dynamics?.config ?? world;
    await this.prepareFlightSystem(config, "solar");
  }
  private async prepareFlightSystem(config: WorldConfig, system: SystemId, onProgress?: (percent: number) => void) {
    // Report finished work in both parallel stages. A cached Earth or a
    // lower-resolution retry must not reset progress or finish it early.
    const ids = config.bodies.filter(body => bodySystem(body) === system).map(body => body.id);
    const solar = system === "solar";
    let heights = 0, images = 0;
    const report = () => onProgress?.(solar ? (heights + images) / 2 : heights);
    const terrainProgress = (fraction: number) => { heights = 100 * fraction; report(); };
    const imageProgress = (p: number) => { images = Math.max(images, p); report(); };
    await Promise.all([
      prepareTerrainFields(ids, terrainProgress).then(() => terrainProgress(1)),
      solar ? this.loadEarthTextures(imageProgress).then(() => imageProgress(100)) : undefined,
    ]);
  }
  showBridgeEarthShot(): string | null {
    if (!this.dynamics) return "请等待航行准备完成";
    if (!this.restoreFlight(bridgeEarthState(this.dynamics.config))) return "驾驶室镜头未能准备完成";
    this.bridgeEarthShot = true;
    this.setFlightPaused(true);
    this.flightFrameDirty = true;
    return null;
  }
  get aboardStarship() { return this.stationInterior?.active ?? false; }
  get pilotingStarship() { return this.aboardStarship && !!this.stationInterior?.piloting; }
  get inStation() { return this.aboardStarship && !this.pilotingStarship; }
  private get bridgeView() { return this.aboardStarship && (this.inStation || (this.dynamics?.camera === "cockpit" && !this.dynamics?.warping)); }
  get helmAvailable() { return this.inStation && this.stationInterior!.grounded && this.stationInterior!.distanceToHelmM <= 3; }
  get walking() { return this.inStation || (this.walker?.active ?? false); }
  get walkingCamera() { return this.explorerCamera; }
  setWalkingCamera(view: "first" | "third") {
    this.explorerCamera = view;
    if (this.inStation) this.stationInterior!.setCamera(view);
    this.flightFrameDirty = true;
    if (this.walking) this.updateFlightCamera(1);
  }
  async prepareFlightRestore(state: FlightState) {
    await this.prepareFlightSystem(this.dynamics?.config ?? world, state.systemId ?? "solar");
    if (state.walking) await initializeWalkingPhysics();
  }
  async walkFlight(): Promise<string | null> {
    if (!this.dynamics || !this.walker) return "飞船尚未就绪";
    if (this.aboardStarship) return this.switchStarshipHelm();
    if (!this.walking && this.dynamics.landingPhase === "landed") {
      const dynamics = this.dynamics, walker = this.walker, revision = this.pilotRevision;
      await initializeWalkingPhysics();
      if (!this.flying || this.dynamics !== dynamics || this.walker !== walker || this.pilotRevision !== revision
        || this.aboardStarship || this.walking || dynamics.landingPhase !== "landed")
        return "航行状态已变化，请重新离舱";
      if (this.flightPaused) return "请先继续航行，再离舱";
    }
    const error = this.walking ? this.walker.board(this.dynamics) : this.walker.disembark(this.dynamics);
    if (!error) {
      this.flightControls?.setWalking(this.walking);
      this.flightControls?.clear();
      this.flightFrameDirty = true;
      this.flightMetrics = 0;
      this.camera.near = this.walking ? this.dynamics.scale.metresToUniverseDistance(0.03) : 1e-8;
      this.camera.updateProjectionMatrix();
      this.updateFlightCamera(1);
    }
    return error;
  }
  private switchStarshipHelm(): string | null {
      if (this.flightPaused) return "请先继续航行或探索";
      if (this.dynamics!.warping) return "请等待跃迁结束，再离开驾驶座";
      if (this.pilotingStarship) {
        this.stationInterior!.releaseHelm();
        this.dynamics!.angularVelocity.set(0, 0, 0);
      } else {
        if (!this.helmAvailable) return "请沿引导线走到驾驶室前窗的驾驶台，落地后在 3 米内按 E 接管星舰";
        if (this.dynamics!.landingPhase === "landed") this.transferToShuttle(this.dynamics!);
        else {
          this.stationInterior!.takeHelm();
          this.dynamics!.camera = "cockpit";
        }
      }
      ++this.pilotRevision;
      this.flightControls?.setWalking(this.walking);
      this.flightControls?.clear();
      this.flightFrameDirty = true;
      this.updateFlightCamera(1);
      return null;
  }
  // Command handlers can run between HUD samples, including while paused.
  get warping() { return this.dynamics?.warping ?? false; }
  setDestination(id: BodyId): boolean {
    if (!this.flying || !this.dynamics || this.walking || this.warping) return false;
    if (this.dynamics.target !== id) {
      this.dynamics.target = id;
      if (this.flightPaused) this.flightMetrics = 0;
    }
    // Prefetch so the destination is already high resolution on arrival.
    this.touchSurfaceMap(id);
    return true;
  }
  alignFlight() {
    if (this.walking) return;
    if (this.dynamics?.landingPhase !== "manual") return;
    this.flightFrameDirty = true;
    this.launchPitch.reset();
    this.dynamics?.align();
    if (this.flying && this.dynamics) this.updateFlightCamera(1);
    this.flightControls?.clear();
  }
  async jumpFlight(): Promise<string | null> {
    if (!this.dynamics) return "飞船尚未就绪";
    if (this.walking) return "请先返回飞船，再启动跃迁";
    const dynamics = this.dynamics, target = dynamics.target, revision = this.pilotRevision;
    const blocked = dynamics.warpBlockReason;
    if (blocked) return blocked;
    const destination = dynamics.config.bodies.find(body => body.id === target)!;
    try {
      await this.prepareFlightSystem(dynamics.config, bodySystem(destination));
    } catch { return '目的地资源加载失败，请检查连接后重试跃迁'; }
    if (!this.flying || this.dynamics !== dynamics || dynamics.target !== target) return '导航目标已变化，请重新启动跃迁';
    if (this.walking) return this.inStation ? "请先接管星舰，再启动跃迁" : "请先返回飞船，再启动跃迁";
    if (this.pilotRevision !== revision) return "驾驶状态已变化，请重新启动跃迁";
    const error = this.dynamics.startWarp();
    if (!error) this.flightFrameDirty = true;
    this.flightControls?.clear();
    return error;
  }
  cancelWarp() {
    if (this.dynamics?.warping) this.flightFrameDirty = true;
    this.dynamics?.cancelWarp();
  }
  setFlightCruiseSpeed(kmps: number): string | null {
    if (this.walking) return "请先返回飞船，再设置航速";
    if (this.flightPaused) this.flightMetrics = 0;
    return this.dynamics?.setCruiseSpeed(kmps) ?? (this.dynamics ? null : "飞船尚未就绪");
  }
  setLowFlightSpeed(mps: number): string | null {
    if (this.walking) return "请先返回飞船，再设置航速";
    if (this.flightPaused) this.flightMetrics = 0;
    return this.dynamics?.setLowFlightSpeed(mps) ?? (this.dynamics ? null : "飞船尚未就绪");
  }
  private transferToShuttle(ship: ShipDynamics) {
    // Keep the local reference frame, approach and navigation target. Releasing
    // the mobile helm restores TERRA at its designated Earth orbit.
    this.stationInterior!.leave();
    this.bridgeEarthShot = false;
    this.explorerCamera = "third";
    ship.camera = "chase";
    this.flightControls?.clear();
    this.resetFlightEffects(ship);
    this.flightFrameDirty = true;
  }
  landFlight(expectedPhase?: ShipDynamics["landingPhase"]): string | null {
    if (this.inStation) return this.switchStarshipHelm();
    if (this.walking) return "请先返回飞船，再起飞";
    if (!this.dynamics) return "飞船尚未就绪";
    if (expectedPhase && this.dynamics.landingPhase !== expectedPhase)
      return "起降状态已更新，请确认当前操作";
    if (!this.aboardStarship && this.dynamics.target === "earth-station" && this.dynamics.landingPhase === "manual") return this.dockStation();
    this.flightControls?.clear();
    this.flightMetrics = 0;
    if (this.dynamics.landingPhase !== "manual" && this.dynamics.landingPhase !== "landed") {
      this.flightFrameDirty = true;
      this.dynamics.cancelLanding(); return null;
    }
    const transfer = this.pilotingStarship && this.dynamics.landingPhase === "manual";
    const error = this.dynamics.landingPhase === "landed" ? this.dynamics.takeOff() : this.dynamics.startLanding();
    if (!error && transfer) {
      this.transferToShuttle(this.dynamics);
      this.updateFlightCamera(1);
    }
    if (!error) this.flightFrameDirty = true;
    return error;
  }
  private getStationInterior() {
    if (!this.stationInterior) this.stationInterior = new StationInterior(this.renderer);
    // Restoring a station checkpoint can follow a planetary surface visit.
    this.surfaceScene.releaseLocalDraw();
    this.renderPolicy.reset();
    const config = this.dynamics!.config;
    this.stationSpaceOrigin.fromArray(config.bodies.find(body => body.id === "earth-station")!.position);
    // The observation glazing faces local +X. Preserve the world's planetary
    // axes and light by rotating only the observer, never the celestial models.
    const right = new THREE.Vector3().fromArray(config.bodies.find(body => body.id === "earth")!.position)
      .sub(this.stationSpaceOrigin).normalize();
    const up = new THREE.Vector3(0, 1, 0).projectOnPlane(right).normalize();
    const back = new THREE.Vector3().crossVectors(right, up).normalize();
    this.stationSpaceRotation.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back));
    this.stationInterior.resize(this.flightWidth, this.flightHeight);
    return this.stationInterior;
  }
  get stationDockBlockReason(): string | null {
    const ship = this.dynamics;
    if (!ship) return "飞船尚未就绪";
    if (ship.systemId !== "solar") return "请先跃迁至地球空间站";
    if (ship.warpPhase !== "ready") return "请等待跃迁结束与引擎冷却，再停泊";
    if (ship.landingPhase !== "manual" || this.walking) return "请先返回飞船并离开地表";
    const station = ship.config.bodies.find(body => body.id === "earth-station")!;
    if (ship.position.distanceTo(new THREE.Vector3(...station.position)) > station.radius + 1800 / ship.config.unitsKm)
      return "请靠近空间站至 1800 km 内，或先按 J 跃迁至空间站";
    return null;
  }
  private dockStation(): string | null {
    const reason = this.stationDockBlockReason;
    if (reason) return reason;
    const ship = this.dynamics!;
    const station = ship.config.bodies.find(body => body.id === "earth-station")!;
    const center = new THREE.Vector3(...station.position);
    // The orbital hull is a fictional megastructure; its airlock opens a metre-scale interior.
    // Keep the parked ship outside the orbital collision sphere until the pilot returns.
    ship.position.copy(center).add(new THREE.Vector3(0, 0, station.radius + 200 / ship.config.unitsKm));
    ship.velocity.set(0, 0, 0);
    ship.angularVelocity.set(0, 0, 0);
    ship.bank = 0;
    ship.collision = null;
    ship.orientation.setFromRotationMatrix(new THREE.Matrix4().lookAt(center, ship.position, new THREE.Vector3(0, 1, 0)));
    this.getStationInterior().enter();
    ship.orientation.copy(this.stationSpaceRotation);
    this.explorerCamera = "first";
    this.flightControls?.setWalking(true);
    this.flightControls?.clear();
    this.flightFrameDirty = true;
    this.flightMetrics = 0;
    this.updateFlightCamera(1);
    return null;
  }
  setFlightCamera(view: "cockpit" | "chase") {
    if (this.walking) return;
    if (this.dynamics) {
      this.flightFrameDirty = true;
      this.dynamics.camera = view;
      this.updateFlightCamera(1);
    }
  }
  setFlightAssist(assist: boolean) {
    if (this.dynamics && !this.walking) {
      this.dynamics.assist = assist;
      if (this.flightPaused) this.flightMetrics = 0;
    }
  }
  /** Small discs share the star map's compact asset until a close approach.
   * Loading a full-size surface for every neighbour can cost 171 MiB per 8K map. */
  private streamFlightMap(model: PlanetModel, pixelRadius: number, localId: BodyId) {
    const id = model.body.id;
    const file = model.surfaceMap?.file;
    if (!file) return;
    let texture: THREE.Texture | undefined;
    if (pixelRadius >= 96 || this.dynamics!.target === id || this.textures.surface(file)) {
      // A request that completed on the chart has no pending upload. Bind
      // that cache hit on demand, preserving normal fades for live arrivals.
      texture = this.touchSurfaceMap(id, localId)?.texture;
      if (this.pendingSurfaceMaps.has(file)) return;
    } else {
      const atlas = this.textures.atlasMap(id);
      if (!atlas) return;
      texture = this.requestSurfaceMap(atlas.key, atlas.file).texture;
    }
    if (texture && model.mapUniforms?.detailMap.value !== texture) {
      setSurfaceMap(model, texture, 1);
      this.mapFades.delete(model);
    }
  }

  private updateSpaceWorld(environment: FlightEnvironment, surface = false, orbitalWeight = 0) {
    const ship = this.dynamics!;
    // Keep a completed Earth set on descent. Other surfaces and star systems
    // have no use for it. Never park a half-uploaded batch behind ground work.
    this.earthInDetailRange = false;
    if ((ship.systemId !== "solar" || surface)
      && (this.earthUpgrade || this.earthUpgradeAt > 0 || (this.earthHighMaps && environment.body.id !== "earth"))) {
      this.releaseEarthUpgrade();
    }
    // This ray renderer owns just one geometry/material. Release it when its
    // system leaves the active flight; a later return creates fresh resources.
    for (const model of [...this.flightModels]) {
      if (model.body.kind !== "black-hole" || model.body.systemId === ship.systemId) continue;
      model.group.removeFromParent();
      model.surface.geometry.dispose();
      const materials = Array.isArray(model.surface.material) ? model.surface.material : [model.surface.material];
      materials.forEach(material => material.dispose());
      this.flightSpheres.delete(model);
      this.flightModelById.delete(model.body.id);
      this.flightModels.splice(this.flightModels.indexOf(model), 1);
    }
    publishMetric(this.renderer.domElement, "blackHoleResources", String(this.flightModelById.has("gargantua")));
    if (!surface) this.renderer.domElement.dataset.spaceUpdates = String(++this.spaceUpdates);
    const pixelsPerRadian = this.flightHeight * this.renderer.getPixelRatio()
      / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    // Allow a margin for the chase camera's upcoming pose. Geometry always
    // uses Three's current frustum, this cone only limits texture streaming.
    this.streamDirection.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const streamCos = Math.cos(Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
      * Math.hypot(1, this.camera.aspect)) + 0.12);
    if (!surface && !this.asteroidBelt && ship.systemId === "solar") {
      this.asteroidBelt = createAsteroidBelt(ship.config.unitsKm, ship.config.auKm);
      this.flightRoot.add(this.asteroidBelt);
    }
    if (!surface && this.asteroidBelt) {
      this.asteroidBelt.visible = ship.systemId === "solar";
      this.asteroidBelt.position.copy(ship.position).negate();
      publishMetric(this.container, "asteroidBelt", String(this.asteroidBelt.visible));
    } else if (!surface) publishMetric(this.container, "asteroidBelt", "false");
    // CPU positions remain in double precision. GPU objects are relative to the ship.
    const sawGlobe = orbitalWeight > 0 && this.flightModelById.get(environment.body.id)?.group.visible;
    for (const model of this.flightModels) model.group.visible = false;
    const stars = ship.activeBodies.filter(body => body.kind === "star" || body.kind === "black-hole");
    const localStar = stars.reduce((closest, body) =>
      this.flightRelative.fromArray(body.position).distanceToSquared(ship.position)
        < this.flightForward.fromArray(closest.position).distanceToSquared(ship.position) ? body : closest);
    const celestialBodies: string[] = [];
    for (const body of ship.activeBodies) {
      // The local deck replaces the surrounding megastructure while inside it.
      if (this.aboardStarship && body.id === "earth-station") continue;
      // A local sun disc cannot stand in for the resolved accretion disk.
      const localGlobe = surface && body.id === environment.body.id;
      if ((localGlobe && !orbitalWeight) || (surface && body.id === localStar.id && body.kind === "star")) continue;
      this.flightRelative.fromArray(body.position).sub(ship.position);
      const observerDistance = this.inStation
        ? this.flightRelative.distanceTo(this.camera.position) : this.flightRelative.length();
      const angularRadius = body.radius / Math.max(observerDistance, 1e-9);
      const pixelRadius = angularRadius * pixelsPerRadian;
      if (pixelRadius <= 0.65) continue;
      const model = this.flightModelById.get(body.id) ?? this.createFlightModel(body);
      const parent = surface ? this.surfaceCelestialScene : this.flightRoot;
      if (model.group.parent !== parent) parent.add(model.group);
      model.group.position.copy(this.flightRelative);
      model.group.visible = true;
      // The same 3D weather volume is sampled from both sides of the
      // atmosphere. A hidden planet must not come back with an old cloud map.
      if (model.body.hostStarId === "gargantua") {
        for (const uniform of model.timeUniforms) uniform.value = ship.elapsed;
        if (model.orbitalCloudOpacity) model.orbitalCloudOpacity.value = localGlobe ? orbitalWeight : 1;
      }
      // The scene switch must not complete an in-progress fade. When the
      // first image arrives here, fade it only over an already visible globe.
      if (localGlobe && model.mapUniforms && model.surfaceMap) {
        const map = this.textures.surface(model.surfaceMap.file);
        const local = map && this.groundFade?.textureId === map.id ? this.groundFade : undefined;
        if (map && (local || model.mapUniforms.detailMap.value !== map)) {
          // On ascent both layers must continue the same in-flight blend.
          const ready = local?.value ?? (sawGlobe && !model.mapUniforms.detailMap.value ? 0 : 1);
          setSurfaceMap(model, map, ready);
          if (ready < 1) this.mapFades.add(model);
          else this.mapFades.delete(model);
          if (local) this.groundFade = undefined;
        }
      }
      this.configureModelLighting(model);
      this.updateModelLighting(model);
      if (surface || this.inStation) celestialBodies.push(body.id);
      // Maps stream in as bodies grow beyond a few pixels; far ones keep the procedural fallback.
      const stream = !surface && pixelRadius > 4 && (this.inStation || body.id === ship.target
        || this.streamDirection.dot(this.flightRelative) + body.radius * 1.2 >= observerDistance * streamCos);
      if (stream) {
        this.streamFlightMap(model, pixelRadius, environment.body.id);
      }
      const lod = pixelRadius < 8 ? this.tinySphere : pixelRadius < 100 ? this.distantSphere : pixelRadius < 280 ? this.mediumSphere : pixelRadius < 700 ? this.largeSphere : undefined;
      for (const sphere of this.flightSpheres.get(model)!) sphere.geometry = lod ?? this.flightGeometries.get(sphere)!;
      // The local globe and collision mesh own ground detail; clouds stay overhead.
      // The tidal worlds also show distant orbital haze until the local
      // scattering pass takes over. Never draw two atmospheres for one body.
      if (model.layers.atmosphere) model.layers.atmosphere.visible = pixelRadius > 12
        && (surface || this.inStation || model.body.kind === "star" || ship.systemId === "black-hole")
        && (model.body.id !== environment.body.id || !this.surfaceScene.usesAtmosphere(ship, environment));
      if (model.layers.clouds) model.layers.clouds.visible = pixelRadius > 12;
      if (body.id === "earth") {
        // A distant Earth can be just a few pixels wide from the Moon. Use
        // physical range too, so reduced render scale never drops a near orbit.
        this.earthInDetailRange = !surface && (angularRadius >= 1 / 3
          || (ship.target === "earth" && angularRadius >= 1 / 8) || (stream && pixelRadius >= 96));
        const uniforms = (model.surface.material as THREE.ShaderMaterial).uniforms;
        uniforms.flatClouds.value = Number(pixelRadius < 280);
        uniforms.terrainDetail.value = Number(pixelRadius >= 280);
        // Let the collision-matched local terrain take over before the camera reaches it.
        uniforms.elevationStrength.value = environment.body.id === "earth"
          ? THREE.MathUtils.smoothstep(environment.groundAltitudeKm, 50, 80) : 1;
        model.layers.clouds!.visible = pixelRadius >= 280;
        this.updateCloudShadow(model);
      }
    }
    publishMetric(this.renderer.domElement, "surfaceCelestialBodies", JSON.stringify(celestialBodies));
    if (this.inStation) publishMetric(this.renderer.domElement, "stationCelestialBodies", JSON.stringify(celestialBodies));
  }

  /** Take resident asset references without streaming global terrain detail. */
  private snapshotSurfaceMaps(bodyId: BodyId) {
    const model = this.flightModelById.get(bodyId);
    const axialTilt = getBody(bodyId).axialTiltDeg;
    const map = SURFACE_MAPS[bodyId];
    const pose = { group: model?.group.quaternion, surface: model?.surface.quaternion,
      clouds: model?.layers.clouds?.quaternion };
    const rotation = surfaceMapRotation(bodyId, axialTilt, pose, map?.offset);
    const cloudRotation = bodyId === "earth" ? surfaceMapRotation(bodyId, axialTilt,
      { group: pose.group, surface: pose.clouds }) : rotation;
    const earth = this.earthHighMaps ?? this.earthMaps;
    const texture = bodyId === "earth" ? earth?.[0]
      : this.textures.surface(map?.file);
    // The Venus image is the optically thick cloud deck. Its hidden ground
    // uses the same ochre terrain during streaming and after the image arrives.
    const clouds = bodyId === "earth" ? earth?.[3] : bodyId === "venus" ? texture : null;
    this.surfaceScene.setHorizonMap(bodyId, bodyId === "venus" ? null : texture ?? null, rotation,
      clouds ?? null, cloudRotation,
      new THREE.Vector3(...(map?.tint ?? [1, 1, 1])));
    this.surfaceMapBody = bodyId;
    const fade = this.groundFade;
    if (fade && fade.body === bodyId) {
      if (fade.textureId !== undefined && fade.textureId !== texture?.id) this.groundFade = undefined;
      else fade.textureId = texture?.id;
    }
  }

  /** Both the bridge windows and the shuttle see the same outer atmosphere.
   * The hull still receives the local stellar sample, including eclipses. */
  private updateOrbitalSky(ship: ShipDynamics, environment: FlightEnvironment) {
    const body = ship.systemId === "black-hole" ? this.flightModelById.get(environment.body.id) : undefined;
    this.surfaceScene.updateSky(ship, this.camera, this.flightSun, environment, false, undefined, this.stellarSamples,
      body && this.orbitalLightCache.get(body)?.samples[0]);
  }

  private updateFlightCamera(blend: number, environment = this.dynamics!.environment, delta = 0) {
    const ship = this.dynamics!;
    if (this.bridgeView) {
      const interior = this.stationInterior!;
      this.stationSpaceOrigin.copy(ship.position);
      this.stationSpaceRotation.copy(ship.orientation);
      interior.updateCamera();
      const localOffset = interior.camera.position.clone().sub(this.stationLocalOrigin)
        .applyQuaternion(this.stationSpaceRotation).multiplyScalar(ship.scale.metresToUniverseDistance(1));
      this.camera.position.copy(this.stationSpaceOrigin).sub(ship.position).add(localOffset);
      this.camera.quaternion.copy(this.stationSpaceRotation).multiply(interior.camera.quaternion);
      if (this.camera.fov !== interior.camera.fov || this.camera.aspect !== interior.camera.aspect
        || this.camera.near !== 1e-8) {
        this.camera.fov = interior.camera.fov;
        this.camera.aspect = interior.camera.aspect;
        this.camera.near = 1e-8;
        this.camera.far = 2e6;
        this.camera.updateProjectionMatrix();
      }
      this.camera.updateMatrixWorld();
      if (this.surfaceScene.sky.parent !== this.spaceScene || this.flightSun.parent !== this.spaceScene)
        this.spaceScene.add(this.surfaceScene.sky, this.flightLight.mesh, this.flightSun);
      this.updateSpaceWorld(environment);
      this.updateStellarSources(ship);
      this.updateOrbitalSky(ship, environment);
      this.flightLight.update(ship, this.camera, this.flightSun, this.aboardStarship ? "earth-station" : undefined, environment, this.stellarSamples[0]);
      interior.configureLighting(lightingQuality(this.quality, this.compactTextures, this.renderBudget.effectLevel, this.graphics));
      interior.updateLighting(this.stellarSamples, this.stationSpaceRotation,
        ship.systemId === "solar" ? this.earthshine.sample(ship.config, ship.position) : undefined);
      this.useSystemBackground(ship.systemId);
      this.resumeSpaceWork();
      this.ship.group.visible = false;
      if (this.starshipHull) this.starshipHull.visible = false;
      this.warpEffect.mesh.visible = false;
      publishMetric(this.renderer.domElement, "renderMode", "station");
      publishMetric(this.renderer.domElement, "spaceWorkActive", "true");
      publishMetric(this.renderer.domElement, "exploration", this.pilotingStarship ? "starship" : "station");
      publishMetric(this.renderer.domElement, "physicsEngine", this.pilotingStarship ? "flight" : "station-collision");
      publishMetric(this.renderer.domElement, "stationZone", interior.zone);
      publishMetric(this.renderer.domElement, "stationPositionM", JSON.stringify(interior.positionM.toArray()));
      publishMetric(this.renderer.domElement, "stationCamera", interior.cameraView);
      publishAttribute(this.renderer.domElement, "aria-label", this.pilotingStarship ? "星舰驾驶：WASD 推力与平移，R/F 升降，Q/E 翻滚，鼠标指向或方向键转向，空格刹车，X 离开驾驶座" : "星舰舱内探索：WASD 行走，Shift 奔跑，空格跳跃，驾驶台附近按 E 接管");
      return;
    }
    delete this.renderer.domElement.dataset.stationZone;
    delete this.renderer.domElement.dataset.stationPositionM;
    delete this.renderer.domElement.dataset.stationCamera;
    delete this.renderer.domElement.dataset.stationCelestialBodies;
    const previousMode = this.renderPolicy.mode;
    const mode = this.renderPolicy.update({ bodyId: environment.body.id,
      atmosphereKm: environment.body.atmosphereKm, altitudeKm: environment.altitudeKm,
      groundAltitudeKm: environment.groundAltitudeKm, solid: environment.profile.solid, warping: ship.warping });
    if (mode !== previousMode) this.flightFrameDirty = true;
    if (this.groundFade && (mode !== "surface" || this.groundFade.body !== environment.body.id))
      this.groundFade = undefined;
    if (mode !== previousMode || this.surfaceScene.sky.parent !== (mode === "surface" ? this.surfaceWorldScene : this.spaceScene)) {
      const scene = mode === "surface" ? this.surfaceWorldScene : this.spaceScene;
      scene.add(this.surfaceScene.sky, this.flightLight.mesh);
      (mode === "surface" ? this.surfaceCelestialScene : this.spaceScene).add(this.flightSun);
      if (mode === "space") {
        this.surfaceScene.releaseLocalDraw();
        this.resumeSpaceWork();
      }
    }
    publishMetric(this.renderer.domElement, "renderMode", mode);
    publishMetric(this.renderer.domElement, "spaceWorkActive", String(mode === "space"));
    if (mode === "surface") {
      const id = environment.body.id;
      if (previousMode !== "surface" || this.surfaceMapBody !== id) {
        // The ground shader uses the global texture. Drop the four close-orbit
        // tiles (and invalidate in-flight requests) before entering its pass.
        if (previousMode !== "surface") this.earthDetails.forEach(detail => detail.clearTiles());
        this.resumeSpaceWork();
        this.touchSurfaceMap(id, id);
        this.snapshotSurfaceMaps(id);
      } else if (SURFACE_MAPS[id] && !this.textures.surface(SURFACE_MAPS[id]?.file)) {
        this.touchSurfaceMap(id, id); // retry a failed load after the cache's cooldown
      }
    }
    // At the top of the atmosphere, retain the colour of the orbital surface
    // and its cloud silhouette behind the local terrain. Both cuts of the
    // altitude hysteresis see the same globe. No extra target or texture.
    const orbitalWeight = mode === "surface" && environment.profile.solid && environment.body.atmosphereKm
      ? THREE.MathUtils.smoothstep(environment.altitudeKm / environment.body.atmosphereKm, atmosphereEntry.lower, atmosphereEntry.upper) : 0;
    this.updateSpaceWorld(environment, mode === "surface", orbitalWeight);
    this.updateStellarSources(ship);
    // The local 24 m lander and the 10 km orbital representation share one
    // silhouette. Interpolate in log space to keep the camera outside the
    // fuselage and avoid a several-hundred-fold size jump on final approach.
    const surfaceHull = environment.profile.solid
      ? 1 - THREE.MathUtils.smoothstep(environment.groundAltitudeKm, 0, LANDER_SIZE_ALTITUDE_KM) : 0;
    const landerScale = ship.scale.metresToUniverseDistance(24) / this.ship.hullLength;
    const flightSize = !this.aboardStarship && environment.profile.solid
      ? THREE.MathUtils.smoothstep(environment.groundAltitudeKm, LANDER_SIZE_ALTITUDE_KM, 78) : 1;
    const previousScale = this.renderedShipScale;
    const scale = this.renderedShipScale = flightSize === 1 ? this.shipScale
      : landerScale * Math.pow(this.shipScale / landerScale, flightSize);
    const surfaceView = environment.profile.solid ? 1-THREE.MathUtils.smoothstep(environment.groundAltitudeKm,20,50) : 0;
    const heading = flightDisplayOrientation(ship, environment.groundAltitudeKm, this.displayOrientation,
      this.launchPitch, this.flightPaused ? 0 : delta);
    this.ship.group.position.set(0, this.ship.landingFootOffset * surfaceHull
      - ship.scale.kilometresToUniverseDistance(LANDING_CLEARANCE_KM) / scale * surfaceHull, 0).applyQuaternion(heading);
    this.ship.group.scale.setScalar(1);
    const attitude = this.ship.group.quaternion.copy(heading).multiply(this.bankRotation.setFromAxisAngle(this.flightAxis, ship.bank));
    const exterior = !this.aboardStarship && ship.camera === "chase" && !ship.warping && !this.walking;
    const parked = exterior && mode === "surface" && ship.landingPhase === "landed";
    const lowFlight = environment.profile.solid && environment.groundAltitudeKm < GEAR_ALTITUDE_KM;
    const approach = exterior && !parked && mode === "surface" && lowFlight;
    this.ship.group.visible = exterior && !parked && !approach;
    if (approach) this.explorerView.clearFlightHull(this.ship.group, environment.outward, environment.groundAltitudeKm);
    if (this.aboardStarship) {
      if (!this.starshipHull) {
        this.starshipHull = createPilotedHull(this.flightModelById.get("earth-station")?.group
          ?? this.models.get("earth-station")?.group);
        this.finishStarshipHull(this.starshipHull);
        this.starshipHull.traverse(object => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = true; object.receiveShadow = true;
            if (object.material instanceof THREE.MeshStandardMaterial) this.starshipHullMaterials.add(object.material);
          }
        });
        this.shipScene.add(this.starshipHull);
      }
      this.starshipHull.visible = ship.camera === "chase" && !ship.warping;
      this.starshipHull.quaternion.copy(ship.orientation);
      this.starshipHull.scale.setScalar(4);
    } else if (this.starshipHull) this.starshipHull.visible = false;
    const cameraScale = scale * (this.aboardStarship ? 1 : Math.max(1, 0.78 / this.camera.aspect));
    // Keep the disk above and beside the ship in the narrow gap between
    // touch controls. Only the local chase camera moves, never the sky.
    const tidalView = ship.systemId === "black-hole" && !this.aboardStarship ? surfaceView : 0;
    const portrait = tidalView * (1 - THREE.MathUtils.smoothstep(this.camera.aspect, 0.55, 1.12));
    const lateral = THREE.MathUtils.lerp(1, THREE.MathUtils.clamp(this.camera.aspect / 1.95, 0.22, 1), tidalView);
    const chaseX = this.aboardStarship ? 2.6 : THREE.MathUtils.lerp(0.53, 0.84, surfaceHull) * lateral;
    // Leave the top of a newly approached planet below the navigation bar.
    // A portrait touch panel needs the ship closer to the centre as well.
    const orbitalY = THREE.MathUtils.lerp(1.52, 2.36, THREE.MathUtils.smoothstep(this.camera.aspect, 0.6, 1.4));
    const chaseY = this.aboardStarship ? 3.1 : THREE.MathUtils.lerp(orbitalY, 1.45 - 0.92 * portrait * surfaceHull, surfaceView);
    const chaseZ = this.aboardStarship ? 9 + this.flightBoost * 0.6
      : THREE.MathUtils.lerp(5.55 + this.flightBoost * 0.55, 4.75, surfaceHull);
    if (!this.walking) {
      const offset = new THREE.Vector3(ship.camera === "chase" ? chaseX : 0,
        ship.camera === "chase" ? chaseY : 0,ship.camera === "chase" ? chaseZ : 0).multiplyScalar(cameraScale).applyQuaternion(heading);
      if (ship.camera === "chase") {
        if (previousScale !== scale) this.camera.position.multiplyScalar(scale / previousScale);
        if (!this.aboardStarship) frameChaseClimb(offset, attitude, environment, portrait);
        this.camera.position.lerp(offset, blend);
        const nearAtmosphere = constrainChaseCamera(this.camera.position, attitude, ship, environment);
        this.camera.up.set(0, 1, 0).applyQuaternion(attitude);
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(heading);
        this.camera.up.lerp(environment.outward, nearAtmosphere * Math.pow(forward.dot(environment.outward), 2)).normalize();
        const orbitalAim = orbitalY / (this.photoMode ? 0.18 : 0.145) - 5.55;
        const aimDistance = this.aboardStarship ? 0.8 : THREE.MathUtils.lerp(orbitalAim, 2.65, surfaceView);
        const lookAhead = aimDistance * cameraScale * (1 - nearAtmosphere * Math.abs(forward.dot(environment.outward)) * 0.92);
        const lookTarget = forward.multiplyScalar(lookAhead);
        const hullTarget = this.ship.group.position.clone().multiplyScalar(scale)
          .addScaledVector(environment.outward, this.ship.hullLength * (ship.systemId === "black-hole" ? 0.42 * cameraScale : 0.1 * scale));
        this.camera.lookAt(lookTarget.lerp(hullTarget, surfaceHull));
      } else {
        this.camera.position.copy(offset);
        this.camera.quaternion.slerp(attitude, blend);
      }
    }
    const strength = ship.warpPhase === "transit" ? Math.sin(ship.warpProgress * Math.PI) * 0.65 + 0.35 : ship.warpPhase === "charging" ? ship.warpProgress * 0.15 : ship.warpPhase === "arrival" ? (1 - ship.warpProgress) ** 2 * 0.35 : 0;
    this.warpEffect.mesh.visible = strength > 0;
    this.warpEffect.material.uniforms.strength.value = strength;
    this.warpEffect.material.uniforms.time.value = ship.elapsed;
    this.warpEffect.material.uniforms.aspect.value = this.camera.aspect;
    const fov = this.walking ? 65 : 58 + strength * 25 + this.flightBoost * 9;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const scaleUnits = new SpatialScale(ship.config.unitsKm);
    if (this.walking) {
      this.localRenderCamera.aspect = this.camera.aspect;
      this.explorerView.update(this.walker!, ship, this.localRenderCamera, this.explorerCamera,
        blend >= 1 ? 0 : -Math.log(Math.max(1e-9, 1 - blend)) / 9, this.flightPaused, blend >= 1, environment.outward);
      // Navigation/optics retain the inexpensive ship-relative universe camera.
      this.camera.position.copy(this.localRenderCamera.position).sub(this.walker!.localShipPositionM)
        .multiplyScalar(1 / scaleUnits.metresPerUnit);
      this.camera.quaternion.copy(this.localRenderCamera.quaternion);
      this.camera.up.copy(this.localRenderCamera.up);
      this.camera.fov = this.localRenderCamera.fov;
    } else {
      if (parked) this.explorerView.updateParked(ship, environment.outward);
      else if (approach) this.explorerView.updateApproach(ship, this.ship);
      else this.explorerView.group.visible = false;
      this.localRenderCamera.copy(this.camera, false);
      this.localRenderCamera.position.copy(ship.localPositionM)
        .addScaledVector(this.camera.position, scaleUnits.metresPerUnit);
      this.localRenderCamera.near = Math.max(0.03, this.camera.near * scaleUnits.metresPerUnit);
    }
    this.localRenderCamera.far = Math.max(1e7, environment.body.radius * scaleUnits.metresPerUnit * 4);
    this.localRenderCamera.updateProjectionMatrix();
    const localFrame = this.walking ? this.walker!.localFrame : ship.localFrame;
    publishMetric(this.renderer.domElement, "localOrigin", JSON.stringify(localFrame!.originUniverse));
    publishMetric(this.renderer.domElement, "localPositionM", JSON.stringify((this.walking ? this.walker!.localPositionM : ship.localPositionM).toArray()));
    publishMetric(this.renderer.domElement, "physicsEngine", this.walking ? "rapier" : "flight");
    publishMetric(this.renderer.domElement, "terrainWorker", this.walker?.terrainWorkerState ?? "idle");
    publishMetric(this.renderer.domElement, "exploration", this.pilotingStarship ? "starship" : this.walking ? "walking" : "ship");
    publishAttribute(this.renderer.domElement, "aria-label", this.walking
      ? "地表探索：WASD 行走，Shift 奔跑，空格跳跃，方向键或拖动看向，E 返回飞船"
      : "自由驾驶飞船：W/S 推力，鼠标指向、方向键或触屏拖动转向，空格刹车");
    if (mode === "surface") {
      const fade = this.surfaceMapFade();
      let mapBlend = 1;
      if (fade) {
        this.groundFade = undefined;
        this.advanceMapFade(fade, delta);
        mapBlend = fade.mapUniforms!.mapReady.value;
      } else if (this.groundFade?.textureId !== undefined) {
        const local = this.groundFade;
        mapBlend = local.value = this.advanceMapBlend(local.value, delta);
        if (mapBlend >= 1) this.groundFade = undefined;
      }
      // First person hides the articulated suit. Only the parked hull casts a shadow.
      const staticLander = parked || (this.walker?.active && this.explorerCamera === "first"
        && this.walker.grounded && this.walker.velocity.lengthSq() === 0);
      this.surfaceScene.update(ship, this.localRenderCamera, this.flightSun,
        this.walking ? this.walker : undefined, environment, this.stellarSamples, staticLander, orbitalWeight,
        mapBlend);
    } else this.updateOrbitalSky(ship, environment);
    this.flightLight.update(ship, this.camera, this.flightSun, this.aboardStarship ? "earth-station" : undefined, environment, this.stellarSamples[0]);
    this.useSystemBackground(ship.systemId);
    this.ship.gear.visible = ship.landingPhase !== "manual" || lowFlight;
  }
  private animateFlight(delta: number, time: number, frameSeconds: number) {
    const ship = this.dynamics!;
    const previousPhase = ship.landingPhase;
    let input = this.flightControls!.read();
    if (!this.flightPaused) {
      if (this.inStation) {
        this.stationInterior!.step(delta, input);
        ship.step(delta, { ...input, throttle: 0, strafe: 0, lift: 0, yaw: 0, pitch: 0,
          roll: 0, boost: false, brake: false, mouseX: 0, mouseY: 0 });
      } else if (this.walking) {
        this.walker!.step(delta, input);
        // The parked ship advances its clock and cooldown with no pilot input.
        ship.step(delta, { ...input, throttle: 0, strafe: 0, lift: 0, yaw: 0, pitch: 0,
          roll: 0, boost: false, brake: false, mouseX: 0, mouseY: 0 });
      } else ship.stepPilotFrame(frameSeconds, input);
    }
    // Manual contact bypasses L. With R held, a second physics substep can
    // already have started takeoff before the next frame is rendered.
    const transfer = this.pilotingStarship && ship.landingPhase !== "manual";
    if (transfer) {
      this.transferToShuttle(ship);
      input = emptyInput();
    }
    if (!this.flightPaused) this.flightBoost = THREE.MathUtils.lerp(this.flightBoost,
      !this.walking && input.boost && ship.velocity.length() > 0 && !ship.warping ? 1 : 0, 1 - Math.exp(-delta * 4));
    if (this.bridgeView && this.stationInterior!.updateInstruments(ship,
      this.pilotingStarship && !this.flightPaused ? input : emptyInput(), time)) this.flightFrameDirty = true;
    const exhaust = ship.warping ? 0.1 : input.boost && input.throttle > 0 ? 2.4 : input.throttle > 0 ? 1 : this.idleExhaust;
    if (!this.flightPaused)
      this.ship.exhaust.scale.z = THREE.MathUtils.lerp(this.ship.exhaust.scale.z, exhaust, 1 - Math.exp(-delta * 10));
    this.ship.exhaust.visible = ship.landingPhase !== "landed" && !ship.warping;
    this.ship.updateEngines(ship.elapsed);
    // Freeze the camera as well as physics. Re-blending a chase offset outside
    // the allowed altitude band caused perpetual projection drift while paused.
    // Rendering reads the same terrain and atmosphere sample after physics and any system transition.
    const environment = ship.environment;
    this.updateFlightCamera(transfer ? 1 : this.flightPaused ? 0 : 1 - Math.exp(-delta * 9), environment, delta);
    if (!this.flightPaused && (this.inStation || this.renderPolicy.mode === "space" || ship.systemId === "black-hole"))
      for (const model of this.flightModels) {
        if (!model.group.visible) continue;
        // Keep surface features fixed in the collision frame while flying; clouds still drift.
        for (const { object, rate } of model.spinning)
          if (object !== model.surface) object.rotation.y += rate * delta;
        this.updateCloudShadow(model);
        if (model.body.hostStarId !== "gargantua") {
          for (const uniform of model.timeUniforms) uniform.value += delta;
        }
      }
    const target = ship.config.bodies.find((b) => b.id === ship.target)!;
    this.flightRelative.copy(ship.targetRelative);
    const markerRelative = this.inStation ? new THREE.Vector3(0, 0.3, -36) : this.walking ? environment.outward.clone()
      .multiplyScalar(ship.scale.metresToUniverseDistance(-6)) : this.flightRelative;
    const tracking = projectFlightTarget(markerRelative, this.inStation ? this.stationInterior!.camera : this.camera);
    const aim = this.flightControls!.aim;
    this.flightTargetHandler?.({ ...tracking, target: ship.target, deceleration: ship.deceleration,
      chase: ship.camera === "chase" && !this.walking && !this.aboardStarship && !ship.warping,
      aimX: aim.x, aimY: aim.y, steering: aim.active && !this.flightPaused,
      width: this.flightWidth, height: this.flightHeight });
    if (ship.landingPhase === previousPhase && this.flightMetrics > 0
      && time - this.flightMetrics < 150 && !(this.flightPaused && this.flightFrameDirty))
      return environment;
    this.flightMetrics = time;
    // The offset chase camera has a different azimuth; the vessel's heading
    // must agree with its physical bridge instruments in either camera view.
    const headingRotation = this.pilotingStarship ? ship.orientation
      : this.inStation ? this.stationInterior!.camera.quaternion : this.camera.quaternion;
    const forward = this.flightForward.set(0, 0, -1).applyQuaternion(headingRotation);
    this.flightHandler?.({
      systemId: ship.systemId,
      renderMode: this.inStation ? "station" : this.renderPolicy.mode,
      engine: ship.engine,
      cruiseSpeedKm: ship.cruiseSpeedKm,
      lowFlightSpeedMps: ship.lowFlightSpeedMps,
      engineMode: ship.engineMode,
      environment,
      warpBlockReason: ship.warpBlockReason,
      warpPhase: ship.warpPhase,
      warpProgress: ship.warpProgress,
      speedKm: ship.warping ? ship.warpSpeedKm : ship.velocity.length() * ship.config.unitsKm,
      speedLimitKm: ship.speedLimit * ship.config.unitsKm,
      altitudeKm: environment.altitudeKm,
      nearest: environment.body.id,
      distanceKm:
        Math.max(0, this.flightRelative.length() - target.radius) *
        ship.config.unitsKm,
      target: ship.target,
      heading:
        (THREE.MathUtils.radToDeg(Math.atan2(forward.x, -forward.z)) + 360) %
        360,
      elapsed: ship.elapsed,
      boosting: input.boost,
      collision: ship.collision,
      landingPhase: ship.landingPhase,
      landingBlockReason: ship.target === "earth-station" ? this.aboardStarship ? "正在驾驶星舰，可选择其他目的地" : this.stationDockBlockReason : ship.landingBlockReason,
      station: this.inStation ? { zone: this.stationInterior!.zone } : null,
      walking: this.inStation ? { gravity: 9.81, speedMps: this.stationInterior!.speedMps,
        grounded: this.stationInterior!.grounded, distanceToShipM: this.stationInterior!.distanceToHelmM,
        bodyId: "earth-station", camera: this.explorerCamera } : this.walking ? { gravity: this.walker!.gravity, speedMps: this.walker!.speedMps,
        grounded: this.walker!.grounded, distanceToShipM: this.walker!.distanceToShipM,
        bodyId: this.walker!.bodyId!, camera: this.explorerCamera } : null,
    });
    return environment;
  }

  private setObservationLimits() {
    const id = this.currentModel?.body.id;
    const base = id === "gargantua" ? 50 : id === "echo-pulsar" ? 20 : id === "saturn" ? 12 : 7;
    this.controls.maxDistance = Math.max(base, this.viewPosition("overview").length() * 1.3);
  }

  private viewPosition(view: View): THREE.Vector3 {
    const shortScreen = this.flightWidth < 1050 && this.flightHeight < 660 && !this.photoMode;
    const fit = Math.max(shortScreen ? 1.27 : 1, (this.photoMode ? 0.95 : 1.09) / Math.max(0.28, this.camera.aspect));
    if (this.currentModel?.body.kind === "station") return {
      overview: new THREE.Vector3(2.8, 1.35, 2.3).multiplyScalar(Math.max(1, 1 / this.camera.aspect)),
      close: new THREE.Vector3(1.7, 0.64, 1.35).multiplyScalar(Math.max(1, 0.8 / this.camera.aspect)),
      night: new THREE.Vector3(3.6, 1.5, -3.6).multiplyScalar(Math.max(1, 1 / this.camera.aspect)),
    }[view];
    if (this.currentModel?.body.kind === "black-hole")
      return {
        overview: new THREE.Vector3(0, 0.85, 10.5).multiplyScalar(Math.max(1, 1.3 / this.camera.aspect)),
        close: new THREE.Vector3(0, 0.5, 7),
        night: new THREE.Vector3(7, 5, -7).multiplyScalar(Math.max(1, 1.3 / this.camera.aspect)),
      }[view];
    if (this.currentModel?.body.id === "echo-pulsar" && view === "overview")
      return new THREE.Vector3(0, 0.35, 9.4).multiplyScalar(Math.max(1, 0.70 / this.camera.aspect));
    if (this.currentModel?.body.id === "saturn") {
      return {
        // Narrow displays need more distance to show the full ring system.
        overview: new THREE.Vector3(0, 2.6, 5.2).multiplyScalar(
          Math.max(1, 1.07 / Math.max(this.camera.aspect, 0.55)),
        ),
        close: new THREE.Vector3(0, 1.3, 2.6),
        // View the unlit ring face instead of lining up exactly with its plane.
        night: new THREE.Vector3(4, -1.8, -4),
      }[view];
    }
    if (this.currentModel?.body.id === "mars" && view === "overview")
      return new THREE.Vector3(0, 1.2, 3.72).multiplyScalar(fit);
    if (this.currentModel?.body.hostStarId === "gargantua" && view === "night") {
      // Leave a clear sightline to the shadow, even with the two expanded
      // control docks. On a phone the upper sky has more room than the sides.
      const portrait = this.camera.aspect < 1.12;
      const orbit = this.currentModel.body.orbitRadiusKm!;
      const distance = 4.98 * fit;
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const dock = this.photoMode ? 0 : this.flightWidth <= 800 ? Math.max(142, this.flightWidth * 0.25) + 8
        : Math.min(302, Math.max(230, this.flightWidth * 0.19) + 12);
      const horizontal = tanHalf * (this.flightWidth - 2 * dock) / Math.max(1, this.flightHeight);
      const right = new THREE.Vector3().crossVectors(this.sunDirection, this.camera.up).normalize();
      const above = new THREE.Vector3().crossVectors(right, this.sunDirection).normalize();
      const shadow = getBody("gargantua").radiusKm / orbit;
      const x = portrait ? 0 : THREE.MathUtils.clamp(horizontal - 1.36 * shadow, 0.12, 0.42);
      const separation = 1 / distance + shadow + 0.04;
      const y = portrait ? Math.max(0.217, separation) : this.photoMode ? 0.058
        : THREE.MathUtils.clamp(Math.sqrt(Math.max(0, separation ** 2 - x ** 2)), 0.135, 0.218);
      const parallax = 1 + distance * this.currentModel.body.radiusKm / orbit;
      return this.sunDirection.clone().negate().addScaledVector(right, x * parallax)
        .addScaledVector(above, y * parallax).setLength(distance);
    }
    const vectors: Record<View, THREE.Vector3> = {
      overview: new THREE.Vector3(0, 0.3, 3.9).multiplyScalar(fit),
      close: new THREE.Vector3(0, 0.14, 1.85),
      night: new THREE.Vector3(3.6, 0.45, -1.2).multiplyScalar(fit),
    };
    return vectors[view];
  }

  setView(view: View) {
    this.observationView = view;
    this.targetPosition = this.viewPosition(view);
  }

  setPaused(paused: boolean) {
    this.paused = paused;
  }
  setSpeed(speed: number) {
    this.speed = speed;
  }
  setLayer(layer: Layer, visible: boolean) {
    this.flightFrameDirty = true;
    const object =
      layer === "stars" ? this.galaxySky.mesh : this.currentModel?.layers[layer];
    if (object) object.visible = visible;
    if (layer === "clouds" && this.currentModel) this.updateCloudShadow(this.currentModel);
    if (layer === "stars") {
      this.starsEnabled = visible;
      this.useSystemBackground(this.backgroundSystem);
    }
    if (layer === "rings" && this.currentModel?.ringsEnabled)
      this.currentModel.ringsEnabled.value = Number(visible);
  }
  setQuality(quality: RenderQuality) {
    if (quality === this.graphics.preset) return;
    writeGraphics(graphicsPreset(quality));
  }
  getQuality(): RenderQuality { return this.quality; }
  /** Preserve the selected visible map feature as observation surfaces rotate. */
  pickSurface(clientX: number, clientY: number): [number, number, number] | null {
    const model = this.currentModel;
    if (this.flying || !model || !surfaceProfile(model.body.id).solid
      || !model.surface.visible || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    const bounds = this.renderer.domElement.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0 || clientX < bounds.left || clientX > bounds.right
      || clientY < bounds.top || clientY > bounds.bottom) return null;
    const point = new THREE.Vector2((clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (clientY - bounds.top) / bounds.height * 2);
    this.camera.updateMatrixWorld();
    model.group.updateWorldMatrix(true, true);
    this.surfacePicker.setFromCamera(point, this.camera);
    // Venus's visible photography is on its cloud shell; use that shell's UV frame when enabled.
    const source = model.body.id === "venus" && model.layers.clouds?.visible
      ? model.layers.clouds : model.surface;
    const hit = this.surfacePicker.intersectObject(source, false)[0];
    if (!hit?.uv) return null;
    const offset = model.mapUniforms?.mapOffset.value ?? 0;
    const longitude = (hit.uv.x + offset) * Math.PI * 2;
    const latitude = (hit.uv.y - 0.5) * Math.PI;
    const local = new THREE.Vector3(-Math.cos(longitude) * Math.cos(latitude),
      Math.sin(latitude), Math.sin(longitude) * Math.cos(latitude));
    // With Venus's cloud deck hidden, its bare surface uses the normal rocky-surface yaw.
    const pose = model.body.id === "venus" && source === model.surface
      ? { clouds: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.4) } : {};
    return local.applyMatrix3(surfaceMapRotation(model.body.id, model.body.axialTiltDeg, pose, offset).invert())
      .normalize().toArray();
  }
  zoom(factor: number) {
    this.observationView = null;
    this.targetPosition = null;
    const distance = THREE.MathUtils.clamp(
      this.camera.position.length() * factor,
      this.controls.minDistance,
      this.controls.maxDistance,
    );
    this.camera.position.setLength(distance);
  }
  rotate(horizontal: number, vertical: number) {
    this.observationView = null;
    this.targetPosition = null;
    this.camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), horizontal);
    const right = new THREE.Vector3()
      .crossVectors(this.camera.up, this.camera.position)
      .normalize();
    this.camera.position.applyAxisAngle(right, vertical);
  }

  private readonly contextLost = (event: Event) => {
    event.preventDefault();
    this.surfaceScene.releaseLocalDraw();
    this.photoCapture?.reject(new Error("图形上下文已中断，照片未能生成"));
    this.photoCapture = undefined;
    this.onError(
      "图形上下文已中断，请重新加载场景。也可以关闭其他占用显卡的页面后重试。",
    );
  };

  dispose() {
    this.destroyed = true;
    this.earthBatch?.abort();
    this.earthUpgrade?.abort();
    this.starMap?.dispose();
    this.walker?.reset();
    this.stationInterior?.dispose();
    this.starshipReflection?.dispose();
    this.photoCapture?.reject(new Error("场景已关闭，照片未能生成"));
    this.photoCapture = undefined;
    this.resumeSpaceWork();
    // These own their buffers. Detach them before collecting the remaining
    // scene resources so every material and geometry emits one dispose event.
    this.galaxySky.mesh.removeFromParent();
    this.surfaceGalaxySky.mesh.removeFromParent();
    this.surfaceScene.group.removeFromParent();
    this.surfaceScene.sky.removeFromParent();
    this.skyFrame.dispose();
    this.galaxySky.dispose();
    this.surfaceGalaxySky.dispose();
    this.surfaceScene.dispose();
    this.shipSun.shadow.dispose();
    this.earthDetails.forEach(detail => detail.dispose());
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    document.removeEventListener("visibilitychange", this.visibilityHandler);
    window.removeEventListener(GRAPHICS_EVENT, this.graphicsChanged);
    window.removeEventListener("voyager-graphics-open", this.releaseGraphicsInput);
    this.renderer.domElement.removeEventListener(
      "webglcontextlost",
      this.contextLost,
    );
    this.flightControls?.dispose();
    this.controls.dispose();
    const geometries = new Set<THREE.BufferGeometry>();
    geometries.add(this.distantSphere);
    geometries.add(this.mediumSphere);
    geometries.add(this.tinySphere);
    geometries.add(this.largeSphere);
    this.flightGeometries.forEach((geometry) => geometries.add(geometry));
    const materials = new Set<THREE.Material>();
    const instances = new Set<THREE.InstancedMesh>();
    const collect = (object: THREE.Object3D) => {
      if (object instanceof THREE.InstancedMesh) instances.add(object);
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        geometries.add(object.geometry);
        const objectMaterials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        objectMaterials.forEach((material) => materials.add(material));
      }
    };
    this.spaceScene.traverse(collect);
    this.surfaceCelestialScene.traverse(collect);
    this.surfaceWorldScene.traverse(collect);
    this.shipScene.traverse(collect);
    this.observedDisk?.group.traverse(collect);
    this.earthChart?.group.traverse(collect);
    this.models.forEach((model) => model.group.traverse(collect));
    for (const model of [...this.models.values(), ...this.flightModels])
      model.ownedTextures?.forEach(texture => texture.dispose());
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.starshipHullMaterials.clear();
    instances.forEach(mesh => mesh.dispose());
    this.textures.dispose();
    this.renderMetrics.dispose();
    this.hdr.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
