import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { placeMapLabels } from "./map-labels";
import type { LabelPoint } from "./map-labels";
import { MapOrbits } from "./map-orbits";
import { createBlackHoleModel } from "./black-hole-model";
import { GalaxySky } from "./galaxy-sky";
import type { HdrPipeline } from "./hdr-pipeline";
import type { SkyFrameCache } from "./sky-frame-cache";
import { getBody } from "./solar-system";
import type { BodyId } from "./solar-system";
import type { PlanetModel } from "./planet-models";
import { MAP_SYSTEMS, mapPrimary, mapBodies, mapChildren, isMapStar } from "./star-map-data";
import type { MapSelection, MapTarget } from "./star-map-data";

// Stagger the compressed display orbits so that the inner planets are not
// eclipsed at the default angle. The flight ephemeris is deliberately separate.
const systemPhases = [20, 205, -37, 136, -96, 47, 150, -16, 204];

type Node = LabelPoint & {
  target: MapTarget; root: THREE.Group; visual?: THREE.Group;
  position: THREE.Vector3; radius: number; currentRadius: number; orbit: number; phase: number;
  live: boolean; materials: THREE.ShaderMaterial[]; loading?: Promise<void>;
};

/** One renderer and one RAF, shared with flight and detailed observation. */
export class StarMapScene {
  active = false;
  paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 600);
  private readonly controls: OrbitControls;
  private readonly sky = new GalaxySky(true);
  private readonly nodes = new Map<BodyId, Node>();
  private readonly activeNodes: Node[] = [];
  private readonly sphere = new THREE.SphereGeometry(1, 48, 32);
  private readonly orbits = new MapOrbits();
  private readonly galaxyLinks = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(MAP_SYSTEMS.slice(1).flatMap(system =>
      [new THREE.Vector3(), new THREE.Vector3(...system.position)])),
    new THREE.LineBasicMaterial({ color: 0x6fa2bb, transparent: true, opacity: 0.21, depthWrite: false }),
  );
  private readonly raycaster = new THREE.Raycaster();
  private readonly point = new THREE.Vector3();
  private readonly desiredCamera = new THREE.Vector3();
  private readonly center = new THREE.Vector3();
  private selection: MapSelection = { group: "solar" };
  private flat = false;
  private moving = true;
  private width = 1;
  private height = 1;
  private focalLength = 1;
  private extent = 16;
  private destroyed = false;
  private dirty = true;
  private readonly visibleLabels: LabelPoint[] = [];
  private accumulated = 0;
  private damping = false;
  private portrait = false;
  private focused?: BodyId;
  private pointer?: { id: number; x: number; y: number; moved: boolean };

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly hdr: HdrPipeline,
    private readonly skyFrame: SkyFrameCache, private readonly labels: HTMLElement,
    texture: THREE.Texture | null, private readonly modelFor: (id: BodyId) => Promise<PlanetModel>,
    private readonly select: (target: MapTarget) => void) {
    this.sky.setTexture(texture);
    this.scene.add(this.sky.mesh, this.orbits.mesh, this.galaxyLinks, new THREE.AmbientLight(0x9eb8d2, 0.35));
    const light = new THREE.DirectionalLight(0xfff2de, 2.5);
    light.position.set(-3, 6, 5);
    this.scene.add(light);
    this.camera.position.set(0, 42, 45);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enabled = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.45;
    this.controls.zoomSpeed = 0.6;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 300;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("start", () => { this.moving = false; this.dirty = true; });
    this.controls.addEventListener("change", () => { this.damping = true; this.dirty = true; });
    renderer.domElement.addEventListener("pointerdown", this.pointerDown);
    renderer.domElement.addEventListener("pointermove", this.pointerMove);
    renderer.domElement.addEventListener("pointerup", this.pointerUp);
    renderer.domElement.addEventListener("pointercancel", this.cancelPick);
  }

  show(selection: MapSelection) {
    this.active = true;
    this.controls.enabled = true;
    this.selection = selection;
    this.accumulated = 0;
    this.dirty = true;
    for (const node of this.activeNodes) {
      node.live = false;
      node.label.hidden = true;
      if (node.loading) {
        node.loading = undefined;
        delete node.label.dataset.loading;
      }
    }
    this.activeNodes.length = 0;
    this.galaxyLinks.visible = !!selection.galaxy;
    this.galaxyLinks.scale.setScalar(this.reducedMotion.matches ? 1 : 0.85);
    const radii: number[] = [];
    if (selection.galaxy) {
      for (const system of MAP_SYSTEMS) {
        this.node({ body: mapPrimary(system.id), group: system.id }, new THREE.Vector3(...system.position),
          system.id === "betelgeuse" ? 1.15 : system.id === "black-hole" ? 0.35 : 0.76);
      }
      this.extent = 13;
    } else if (selection.parent) {
      const children = mapChildren(selection.parent).sort((a, b) => (a.orbitRadiusKm ?? 0) - (b.orbitRadiusKm ?? 0));
      this.node({ body: selection.parent }, new THREE.Vector3(), selection.parent === "gargantua" ? .5 : children.length ? 1.85 : 2.65);
      children.forEach((body, i) => {
        const orbit = children.length === 1 ? 5.4 : 4.25 + i * 1.75;
        const phase = THREE.MathUtils.degToRad([25, 180, -60, 119, -146, -9, 68, 163][i] ?? 138 * i);
        this.node({ body: body.id }, new THREE.Vector3(Math.cos(phase) * orbit, 0, Math.sin(phase) * orbit),
          body.kind === "station" ? 0.4 : 0.38 + Math.min(0.22, body.radiusKm / 12000), orbit, phase);
        radii.push(orbit);
      });
      this.extent = Math.max(6.7, 5.55 + (children.length - 1) * 1.75);
    } else {
      const bodies = mapBodies(selection.group).filter(body => !body.parentId);
      if (selection.group === "solar") bodies.sort((a, b) => a.distanceFromSunMillionKm - b.distanceFromSunMillionKm);
      const primary = mapPrimary(selection.group);
      this.node({ body: primary }, new THREE.Vector3(), selection.group === "black-hole" ? 0.46 : selection.group === "solar" ? 1.5 : bodies.length === 1 ? 2.6 : 1.18);
      let order = 0;
      for (const body of bodies) {
        if (body.id === primary) continue;
        const orbit = (selection.group === "black-hole" ? 4.9 : 3.6) + order * 1.68;
        const phase = THREE.MathUtils.degToRad(selection.group === "black-hole"
          ? [33, 152, -75][order] : systemPhases[order] ?? 138 * order);
        const radius = isMapStar(body.id) ? 0.83 : body.radiusKm > 20000 ? body.id === "saturn" ? 0.85 : 0.95
          : body.radiusKm < 4000 ? 0.44 : 0.66;
        this.node({ body: body.id }, new THREE.Vector3(Math.cos(phase) * orbit, Math.sin(order * 2.3) * 0.12,
          Math.sin(phase) * orbit), radius, orbit, phase);
        radii.push(orbit);
        order++;
      }
      this.extent = Math.max(6.6, (radii.at(-1) ?? 0) + 1.65);
    }
    this.orbits.setRadii(radii);
    const blackHole = selection.group === "black-hole" && !selection.galaxy;
    const primary = this.nodes.get("gargantua");
    this.sky.setBlackHoleLens(blackHole && primary?.live ? primary.root : null);
    this.sky.setView([-0.67, 0.45, 0.58], blackHole ? 1.32 : 1.2, 1, true,
      blackHole ? "black-hole" : "milky-way");
    this.reset();
    this.labels.dataset.level = selection.galaxy ? "galaxy" : selection.parent ? "orbit" : "system";
    this.labels.dataset.group = selection.group;
    this.labels.dataset.parent = selection.parent ?? "";
  }

  private node(target: MapTarget, position: THREE.Vector3, radius: number, orbit = 0, phase = 0) {
    // The overview and the detailed system share one model and label per body.
    const { body } = target;
    let node = this.nodes.get(body);
    if (!node) {
      const label = document.createElement("button");
      label.type = "button";
      label.className = "map-node";
      label.dataset.mapBody = body;
      label.style.setProperty("--node-color", getBody(body).color);
      label.innerHTML = '<span class="map-node-hit" aria-hidden="true"></span><span class="map-node-copy"><b></b><small></small></span>';
      const root = new THREE.Group();
      root.position.copy(position).multiplyScalar(0.65);
      node = { body, target, root, position, radius, currentRadius: 0, orbit, phase, live: true, label, materials: [], x: -1, y: -1, size: 0, hit: 0, width: 0 };
      this.nodes.set(body, node);
      const ownedNode = node;
      label.addEventListener("click", () => { if (this.canPick && ownedNode.live) this.select(ownedNode.target); });
      this.labels.append(label);
      this.scene.add(root);
    }
    this.activeNodes.push(node);
    node.position.copy(position);
    node.radius = radius;
    node.orbit = orbit;
    node.phase = phase;
    node.target = target;
    node.live = true;
    node.label.hidden = false;
    const name = target.group ? MAP_SYSTEMS.find(system => system.id === target.group)!.name
      : body === "ceres" ? "谷神星" : getBody(body).name;
    node.label.querySelector("b")!.textContent = name;
    node.width = [...name].reduce((total, letter) => total + (letter.charCodeAt(0) < 128 ? 0.58 : 1), 0);
    node.label.title = name;
    node.label.dataset.emissive = String(isMapStar(body) && body !== "gargantua");
    node.label.querySelector("small")!.textContent = target.group ? MAP_SYSTEMS.find(system => system.id === target.group)!.type
      : isMapStar(body) ? "中心天体" : this.selection.parent === body ? getBody(body).tags[0]
        : this.selection.parent ? getBody(body).kind === "station" ? "轨道设施" : "天然卫星"
        : this.selection.group === "black-hole" ? `${getBody(body).tags[0]} · 可降落`
        : `${mapChildren(body).filter(item => item.kind !== "station").length} 颗已收录卫星`;
    node.label.setAttribute("aria-label", target.group ? `进入${MAP_SYSTEMS.find(system => system.id === target.group)!.name}`
      : isMapStar(body) || this.selection.parent ? `查看${getBody(body).name}` : `进入${getBody(body).name}轨道`);
    node.label.dataset.central = String(orbit === 0 && !target.group);
    this.bindModel(node);
  }

  hasBody(id: BodyId) {
    return this.active && !!this.nodes.get(id)?.live;
  }

  visibleBodies() { return this.activeNodes.map(node => node.body); }

  setSky(texture: THREE.Texture) { this.sky.setTexture(texture); this.dirty = true; }

  refreshMaterials() {
    if (this.active) for (const node of this.activeNodes) this.bindModel(node);
  }

  private bindModel(current: Node) {
    if (current.body === "gargantua") {
      // Object3D.clone drops the ray camera's onBeforeRender callback. Keep
      // this view's tiny quad and its eye/axis uniforms private to the atlas.
      if (!current.visual) {
        const model = createBlackHoleModel(getBody(current.body));
        current.visual = model.group;
        current.root.add(model.group);
        current.materials.push(model.surface.material as THREE.ShaderMaterial);
      }
      return;
    }
    const binding = this.modelFor(current.body).then(model => {
      if (this.destroyed || current.loading !== binding) return;
      if (current.visual) {
        this.dirty = true;
        delete current.label.dataset.loading;
        return;
      }
      const visual = model.group.clone(true);
      visual.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        if (object.geometry instanceof THREE.SphereGeometry) {
          const radius = object.geometry.parameters.radius;
          object.geometry = this.sphere;
          object.scale.multiplyScalar(radius);
        }
        const clone = (material: THREE.Material) => {
          const copy = material.clone();
          if (copy instanceof THREE.ShaderMaterial && material instanceof THREE.ShaderMaterial) {
            // Uniform cloning must not duplicate GPU textures for every map occurrence.
            for (const [name, uniform] of Object.entries(material.uniforms))
              if (name !== "planetCenter" && name !== "bodyRadius" && name !== "uTime") copy.uniforms[name] = uniform;
            current.materials.push(copy);
          }
          return copy;
        };
        object.material = Array.isArray(object.material) ? object.material.map(clone) : clone(object.material);
      });
      current.visual = visual;
      current.root.add(visual);
      this.dirty = true;
      delete current.label.dataset.loading;
    }).catch(() => {
      if (!this.destroyed && current.loading === binding) {
        current.label.dataset.loading = "error";
        current.label.querySelector("small")!.textContent = "材质未加载 · 可点击重试";
      }
    }).finally(() => { if (current.loading === binding) current.loading = undefined; });
    current.loading = binding;
    current.label.dataset.loading = "true";
  }

  focusBody(id: BodyId) {
    this.focused = id;
    for (const node of this.activeNodes) node.label.dataset.selected = String(node.body === id && !this.selection.galaxy);
    this.orbits.select(this.nodes.get(id)?.orbit ?? 0);
    this.dirty = true;
  }

  setProjection(flat: boolean) {
    if (this.flat === flat) return;
    this.flat = flat;
    this.controls.enableRotate = !flat;
    this.controls.mouseButtons.LEFT = flat ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    this.controls.touches.ONE = flat ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    this.reset();
  }

  resize(width: number, height: number) {
    // A render-scale change still needs a redraw, but should leave a
    // player's orbit and zoom untouched if the CSS viewport did not change.
    this.dirty = true;
    if (this.width === width && this.height === height) return;
    this.orbits.resize(width, height);
    this.width = width;
    this.height = height;
    this.camera.aspect = width / Math.max(height, 1);
    this.focalLength = height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.portrait = width <= 760 && width <= height;
    if (this.active) this.reset();
  }

  reset() {
    // Reserve the dossier, action row and view tools. Move the *lens*
    // rather than the model, keeping picking and projected captions aligned.
    const { width, height, portrait } = this;
    const short = height < 490;
    const photo = document.body.classList.contains("photo-mode");
    const left = photo ? 0 : portrait ? 12 : width <= 920 ? 260 : 334;
    const right = photo ? 0 : portrait ? 12 : 80;
    const top = photo ? 0 : portrait ? 78 : 74;
    const bottom = photo ? 0 : portrait ? Math.min(374, height * 0.43) : short ? 76 : 140;
    const availableWidth = Math.max(120, width - left - right);
    const availableHeight = Math.max(110, height - top - bottom);
    const lens = this.focalLength;
    const tilt = this.flat ? 1 : portrait ? .81 : this.selection.galaxy ? .68 : .55;
    const depth = Math.sqrt(1 - tilt * tilt);
    const fit = Math.max(2.4, 2.08 * lens / availableWidth + .2, 2.12 * lens * tilt / availableHeight + depth * .65);
    const distance = THREE.MathUtils.clamp(this.extent * fit, this.controls.minDistance, this.controls.maxDistance);
    // Match the initial disc inclination across the two framing presets.
    // After framing, the orbit controls can still take the viewer over the pole.
    const hole = this.nodes.get("gargantua");
    if (hole?.visual) hole.visual.rotation.x = this.flat ? 0 : .13 - Math.asin(tilt);
    // The near half of an inclined orbit is wider than the far half.
    const shift = this.selection.parent && mapChildren(this.selection.parent).length === 0
      ? 0 : lens * tilt * depth / (fit * fit - depth * depth);
    this.camera.setViewOffset(width, height, (right - left) / 2, (bottom - top) / 2 + shift, width, height);
    this.desiredCamera.set(0, distance * tilt, this.flat ? .001 : distance * depth);
    this.dirty = true;
    this.moving = true;
  }

  zoom(factor: number) {
    this.desiredCamera.copy(this.camera.position).sub(this.controls.target).multiplyScalar(factor).clampLength(this.controls.minDistance, this.controls.maxDistance);
    this.moving = true;
  }

  hide() { this.active = false; this.controls.enabled = false; this.pointer = undefined; }

  update(delta: number, capture = false) {
    this.accumulated += delta;
    // In a resting atlas the fastest regular orbital motion is only a few
    // display pixels per second. Keep input, transitions and captures at the
    // configured rate, and skip all work on paused, unchanged frames.
    if (!this.moving && !this.damping && !this.dirty && !capture && (this.paused || this.accumulated < 1 / 15)) return;
    delta = Math.min(this.accumulated, .25);
    this.accumulated = 0;
    const step = this.reducedMotion.matches ? 1 : 1 - Math.exp(-delta * 6);
    if (this.moving) {
      this.controls.target.lerp(this.center, step);
      this.camera.position.lerp(this.desiredCamera, step);
      if (this.camera.position.distanceToSquared(this.desiredCamera) < 0.0001
          && this.controls.target.distanceToSquared(this.center) < 0.0001) this.moving = false;
    }
    // Two systems can share a camera pose. Settle their different model
    // layouts even when the atlas is paused and there is no next frame.
    const poseStep = this.moving ? step : 1;
    this.galaxyLinks.scale.lerp(this.point.setScalar(1), poseStep);
    this.orbits.mesh.scale.copy(this.galaxyLinks.scale);
    this.damping = false;
    this.controls.update();
    this.camera.updateMatrixWorld();
    let changed = this.dirty;
    this.dirty = false;
    const visible = this.visibleLabels;
    visible.length = 0;
    for (const node of this.nodes.values()) {
      if (!node.live && !node.root.visible) continue;
      node.currentRadius = THREE.MathUtils.lerp(node.currentRadius, node.live ? node.radius : 0, poseStep);
      node.root.visible = node.currentRadius > 0.002;
      if (!node.root.visible) continue;
      if (node.live && node.orbit && !this.paused) {
        node.phase += delta * 0.025 / Math.sqrt(node.orbit);
        node.position.x = Math.cos(node.phase) * node.orbit;
        node.position.z = Math.sin(node.phase) * node.orbit;
      }
      node.root.position.lerp(node.position, poseStep);
      node.root.scale.setScalar(node.currentRadius);
      if (node.visual && node.body !== "gargantua" && !this.paused) node.visual.rotation.y += delta * 0.025;
      for (const material of node.materials) {
        const uniforms = material.uniforms;
        if (uniforms.planetCenter) uniforms.planetCenter.value.copy(node.root.position);
        if (uniforms.bodyRadius) uniforms.bodyRadius.value = node.currentRadius;
        if (!this.paused && uniforms.uTime) uniforms.uTime.value += delta;
      }
      if (!node.live) continue;
      this.point.copy(node.root.position).applyMatrix4(this.camera.matrixWorldInverse);
      const depth = -this.point.z;
      this.point.applyMatrix4(this.camera.projectionMatrix);
      const x = (this.point.x * 0.5 + 0.5) * this.width;
      const y = (-this.point.y * 0.5 + 0.5) * this.height;
      const hidden = this.point.z >= 1 || this.point.z <= -1 || x < 8 || x > this.width - 8 || y < 32 || y > this.height - 25;
      if (node.label.hidden !== hidden) { node.label.hidden = hidden; changed = true; }
      if (hidden) continue;
      const px = Math.round(x), py = Math.round(y);
      if (px !== node.x || py !== node.y) {
        node.x = px; node.y = py;
        node.label.style.transform = `translate3d(${px}px,${py}px,0)`;
        changed = true;
      }
      const pixels = node.currentRadius * this.focalLength / Math.max(this.camera.near, depth);
      const size = Math.max(this.portrait ? 5 : 8, Math.round(pixels));
      if (size !== node.size) {
        node.size = size;
        node.label.style.setProperty("--node-radius", `${size}px`);
        changed = true;
      }
      if (node.body === this.focused) visible.unshift(node);
      else visible.push(node);
    }
    if (changed || capture) placeMapLabels(visible, this.width, this.height, this.portrait);
    this.hdr.setBridgeLook(false);
    this.hdr.begin();
    // The planets and orbit labels keep moving while a steady map reuses
    // the same panorama target as the flight and observation cameras.
    try { this.skyFrame.render(this.renderer, this.scene, this.camera, this.sky); }
    finally { this.hdr.finish(); }
    const data = this.renderer.domElement.dataset;
    const projection = this.flat ? "2d" : "3d";
    if (data.renderMode !== "star-map") data.renderMode = "star-map";
    if (data.mapProjection !== projection) data.mapProjection = projection;
    if (data.mapMoving !== String(this.moving)) data.mapMoving = String(this.moving);
  }

  private get canPick() { return this.active && !document.body.classList.contains("photo-mode"); }
  private pointerDown = (event: PointerEvent) => {
    // The second tap exits photography before pointerup reaches this canvas.
    // Only arm a selection for a gesture that began in the interactive map.
    if (!this.canPick) return;
    if (this.pointer) { this.pointer.moved = true; return; }
    this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  };
  private pointerMove = (event: PointerEvent) => {
    if (this.pointer && Math.hypot(event.clientX - this.pointer.x, event.clientY - this.pointer.y) > 8) this.pointer.moved = true;
  };
  readonly cancelPick = () => { this.pointer = undefined; };
  private pointerUp = (event: PointerEvent) => {
    const pointer = this.pointer;
    this.pointer = undefined;
    if (!this.canPick || !pointer || pointer.id !== event.pointerId || pointer.moved) return;
    const bounds = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2((event.clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (event.clientY - bounds.top) / bounds.height * 2), this.camera);
    const hits = this.raycaster.intersectObjects(this.activeNodes.map(node => node.root), true);
    if (!hits.length) return;
    let root: THREE.Object3D | null = hits[0].object;
    while (root && root.parent !== this.scene) root = root.parent;
    const node = this.activeNodes.find(candidate => candidate.root === root);
    if (node?.live) this.select(node.target);
  };

  dispose() {
    if (this.destroyed) return;
    this.hide();
    this.destroyed = true;
    this.controls.dispose();
    this.sky.dispose();
    this.sphere.dispose();
    this.orbits.dispose();
    this.galaxyLinks.geometry.dispose();
    this.galaxyLinks.material.dispose();
    for (const node of this.nodes.values()) {
      node.visual?.traverse(object => {
        if (node.body === "gargantua" && object instanceof THREE.Mesh) object.geometry.dispose();
        if (object instanceof THREE.Mesh) for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
      });
      node.label.remove();
    }
    this.nodes.clear();
    this.activeNodes.length = this.visibleLabels.length = 0;
    this.scene.clear();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.pointerDown);
    canvas.removeEventListener("pointermove", this.pointerMove);
    canvas.removeEventListener("pointerup", this.pointerUp);
    canvas.removeEventListener("pointercancel", this.cancelPick);
  }
}
