import * as THREE from "three";
import { groundMapSampling } from "./ground-material.ts";

type ScatterBody = "mann" | "edmunds";
type Field = {
  groundCamera: THREE.IUniform<THREE.Vector3>;
  groundSun: THREE.IUniform<THREE.Vector3>;
  fieldEast: THREE.IUniform<THREE.Vector3>;
  fieldNorth: THREE.IUniform<THREE.Vector3>;
  groundHorizonMap: THREE.IUniform<THREE.Texture | null>;
  groundMapRotation: THREE.IUniform<THREE.Matrix3>;
  groundMapReady: THREE.IUniform<number>;
  groundMapBlend: THREE.IUniform<number>;
  groundNightFloor: THREE.IUniform<number>;
};

const capacity = 4608;
const shiftM = 7, binM = 2, radiusM = 112, bins = 2 * radiusM / binM;
const maxReach = radiusM - shiftM - 1;
const reachM = (radius: number) => 9 + radius * (275 + radius * 6150);
const tau = Math.PI * 2;
const random = (seed: number) => {
  let n = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

/** The bottom rim is buried. Ice cleaves in tilted, sharp plates, while
 * wind abrades the upper edges of the ferruginous sandstone. */
function chipGeometry(ice: boolean) {
  const outline = ice
    ? [[1,-0.28], [0.24,-0.97], [-0.8,-0.72], [-1,0.27], [-0.48,0.91], [0.58,0.68]]
    : [[0.96,-0.11], [0.49,-0.79], [-0.23,-0.95], [-1,-0.23], [-0.65,0.64], [0.18,0.94], [0.86,0.55]];
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  const n = outline.length;
  for (const [x,z] of outline) {
    vertices.push(x, -0.46, z);
    colors.push(...(ice ? [0.25,0.55,0.73] : [0.4,0.29,0.26]));
  }
  for (let i = 0; i < n; i++) {
    const [x,z] = outline[i], j = (i + 1) % n;
    const bevel = ice ? 0.92 : 0.65 + random(i+1) * 0.21;
    const y = ice ? 0.55 + x * 0.38 - z * 0.08 : 0.32 + random(i+12) * 0.38;
    vertices.push(x * bevel - 0.045, y, z * bevel);
    colors.push(...(ice ? [0.95,1,1.07] : [0.89,0.80,0.74]));
    indices.push(i,j,i+n, j,j+n,i+n, i+n,j+n,n*2);
  }
  vertices.push(ice ? 0.42 : -0.13, 1, -0.14);
  colors.push(...(ice ? [1.35,1.19,1.12] : [1.24,1.15,1.08]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Keep the transition identical on the geometry and its soft contact. Small
// fragments sink first. The generator always includes a full refresh margin.
const exposure = /* glsl */ `
  vec3 lengths = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float farM = min(scatterReach, 9.0 + lengths.x * (275.0 + lengths.x * 6150.0));
  float exposed = scatterStrength * (1.0 - smoothstep(farM * 0.65, farM, distance(instanceMatrix[3].xyz,groundCamera)));
`;

/** Two draws, sharing a single transform buffer. SurfaceScene supplies the
 * actual rendered triangles, including the walking patch's transition ring.
 * Positions and lights use the same anchor-relative metre frame as terrain. */
export class GroundScatter {
  readonly chips: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly contacts: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly strength = { value: 1 };
  private readonly reach = { value: maxReach };
  private readonly radial = { value: new THREE.Vector3() };
  private readonly anchor = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly filterEye = new THREE.Vector3();
  private readonly orientation = new THREE.Quaternion();
  private aspect = 0;
  private fov = 0;
  private patchId = -1;
  private level = -1;
  private readonly heads = new Int32Array(bins * bins);
  private readonly next = new Int32Array(capacity);
  private readonly seeds = new Float32Array(capacity * 7);
  // Cache the supported matrices independently of the two draw buffers.
  // A camera turn only filters the cache. No triangles are resampled.
  private readonly supports = new Float32Array(capacity * 20);
  private projected = new Float32Array(0);
  private readonly dark: THREE.Color;
  private readonly light: THREE.Color;
  private count = 0;
  private supported = 0;
  private remaining = 0;

  constructor(readonly bodyId: ScatterBody, private readonly field: Field) {
    const ice = bodyId === "mann";
    this.dark = new THREE.Color(ice ? "#1d5477" : "#5c3021");
    this.light = new THREE.Color(ice ? "#d7f3fc" : "#dfad72");
    const mineral = new THREE.MeshStandardMaterial({
      transparent: true, vertexColors: true, flatShading: true, roughness: ice ? 0.35 : 0.86,
    });
    const contact = new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, color: ice ? 0x04132a : 0x1c0b05, opacity: 0.62,
    });
    const uniforms = { groundCamera: field.groundCamera, scatterStrength: this.strength, scatterReach: this.reach };
    mineral.customProgramCacheKey = () => "ground-mineral";
    mineral.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms, {
        scatterUp: this.radial, groundMapRotation: field.groundMapRotation, groundHorizonMap: field.groundHorizonMap,
        groundMapReady: field.groundMapReady, groundMapBlend: field.groundMapBlend, groundNightFloor: field.groundNightFloor,
      });
      shader.vertexShader = `uniform vec3 groundCamera; uniform float scatterStrength, scatterReach;\n` + shader.vertexShader.replace(
        "#include <begin_vertex>", `#include <begin_vertex>
        ${exposure}
        float cut = fract(dot(instanceColor,vec3(13.7,17.5,6.6))) - 0.5;
        transformed.xz += vec2(cut, -cut) * position.y * 0.29;
        transformed.xz *= smoothstep(0.0, 0.48, exposed);
        transformed.y -= (1.0 - exposed) * 1.19;`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
        uniform vec3 scatterUp; uniform mat3 groundMapRotation; uniform sampler2D groundHorizonMap;
        uniform float groundMapReady, groundMapBlend, groundNightFloor;
        ${groundMapSampling}`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          float bedWeight = groundMapReady * groundMapBlend;
          if (bedWeight > 0.0) {
            vec3 bed = sampleGroundMap(groundHorizonMap, groundMapRotation * scatterUp).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, bed, 0.15 * bedWeight);
          }`)
        .replace("#include <opaque_fragment>", `outgoingLight += diffuseColor.rgb * groundNightFloor;
          #include <opaque_fragment>`);
    };
    contact.customProgramCacheKey = () => "ground-mineral-contact";
    contact.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms, { groundSun: field.groundSun });
      shader.vertexShader = `varying vec3 stain; uniform vec3 groundCamera, groundSun;
        uniform float scatterStrength, scatterReach;\n` + shader.vertexShader.replace("#include <begin_vertex>", `
        ${exposure}
        vec2 light = vec2(dot(groundSun, instanceMatrix[0].xyz),dot(groundSun, instanceMatrix[2].xyz)) / lengths.xz;
        float elevation = dot(groundSun, instanceMatrix[1].xyz) / lengths.y;
        float projection = min(0.13, lengths.y * 0.45 / max(0.12,elevation));
        vec2 shift = -light * projection * smoothstep(-0.02,0.12,elevation) / lengths.xz;
        vec2 axis = shift / max(length(shift),0.001);
        vec3 transformed = vec3(0.0, 0.0015 / lengths.y, 0.0);
        transformed.xz = (position.xz * 1.67 + shift * (1.0 + dot(position.xz, axis))) * exposed;
        stain = vec3(position.xz, exposed);`);
      shader.fragmentShader = `varying vec3 stain;\n` + shader.fragmentShader.replace("#include <color_fragment>", `
        float soft = max(0.0, 1.0 - dot(stain.xy,stain.xy));
        diffuseColor.a *= soft * (0.78 + 0.22 * soft) * stain.z;`);
    };
    this.chips = new THREE.InstancedMesh(chipGeometry(ice), mineral, capacity);
    this.chips.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.chips.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chips.name = "ground-mineral-fragments";
    this.chips.receiveShadow = true;
    this.chips.renderOrder = -12;
    this.contacts = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI/2), contact, 0);
    this.contacts.instanceMatrix = this.chips.instanceMatrix;
    this.contacts.name = "ground-mineral-contacts";
    this.contacts.renderOrder = -13;
    this.chips.frustumCulled = this.contacts.frustumCulled = false;
    this.chips.count = this.contacts.count = 0;
  }

  hide() {
    this.chips.visible = this.contacts.visible = false;
  }

  update(level: number, speedMps: number, view: THREE.PerspectiveCamera, anchor: THREE.Vector3, globe: THREE.Mesh,
    patch?: THREE.Mesh, join?: THREE.Mesh) {
    const camera = this.field.groundCamera.value;
    this.strength.value = 1 - THREE.MathUtils.smoothstep(speedMps, 12, 35);
    if (level < 1 || !this.strength.value) return this.hide();
    this.chips.visible = this.contacts.visible = true;
    const patchId = patch?.geometry.id ?? 0;
    if (this.level === level && this.anchor.equals(anchor) && patchId === this.patchId
      && this.eye.distanceToSquared(camera) < shiftM * shiftM) {
      if (this.aspect !== view.aspect || this.fov !== view.fov
        || this.filterEye.distanceToSquared(camera) >= 0.75 ** 2
        || Math.abs(this.orientation.dot(view.quaternion)) < 0.9987) this.filter(view);
      return;
    }
    this.level = level;
    this.patchId = patchId;
    this.anchor.copy(anchor);
    this.radial.value.copy(anchor).normalize();
    this.eye.copy(camera);
    // A parked chase camera is over 30 m high; the first visible ground
    // lies ~50 m away. On foot, concentrate the budget in front of the boots.
    this.reach.value = patch ? 34 : maxReach;
    this.count = 0;
    this.heads.fill(-1);
    this.seedClusters(3.2, 0.059, 0.115);
    this.seedClusters(1.45, 0.014, 0.048);
    this.supported = 0;
    this.remaining = this.count;
    if (patch) this.project(patch);
    if (join && this.remaining) this.project(join);
    if (this.remaining) this.project(globe);
    this.filter(view);
  }

  /** Include a 75 cm translation, a ~6° turn and the longest soft shadow.
   * The entire margin must lie outside the viewport before culling a chip. */
  private filter(view: THREE.PerspectiveCamera) {
    const eye = this.filterEye.copy(this.field.groundCamera.value);
    this.orientation.copy(view.quaternion);
    this.aspect = view.aspect;
    this.fov = view.fov;
    const y = Math.tan(view.fov * Math.PI / 360), x = y * view.aspect;
    const padX = Math.hypot(x,1), padY = Math.hypot(y,1);
    const rotation = new THREE.Matrix4().makeRotationFromQuaternion(this.orientation).elements;
    const data = this.supports, matrices = this.chips.instanceMatrix.array, colors = this.chips.instanceColor!.array;
    let count = 0;
    for (let i = 0; i < this.supported * 20; i += 20) {
      const dx = data[i+12]-eye.x, dy = data[i+13]-eye.y, dz = data[i+14]-eye.z;
      const distance = Math.sqrt(dx*dx + dy*dy + dz*dz);
      if (distance > data[i+19] + 1) continue;
      const z = -(dx*rotation[8] + dy*rotation[9] + dz*rotation[10]);
      const pad = 1.25 + 0.11*distance;
      if (z < -pad || Math.abs(dx*rotation[0] + dy*rotation[1] + dz*rotation[2]) > x*z + padX*pad
        || Math.abs(dx*rotation[4] + dy*rotation[5] + dz*rotation[6]) > y*z + padY*pad) continue;
      for (let j = 0; j < 16; ++j) matrices[count*16+j] = data[i+j];
      for (let j = 0; j < 3; ++j) colors[count*3+j] = data[i+16+j];
      count++;
    }
    this.chips.count = this.contacts.count = count;
    if (!count) return;
    const update = (attribute: THREE.InstancedBufferAttribute) => {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.chips.count * attribute.itemSize);
      attribute.needsUpdate = true;
    };
    update(this.chips.instanceMatrix);
    update(this.chips.instanceColor!);
  }

  /** Deterministic parent fragments and smaller spalls. The world's tangent
   * coordinates stay in double precision until the camera has been subtracted. */
  private seedClusters(spacing: number, minSize: number, maxSize: number) {
    const east = this.field.fieldEast.value, north = this.field.fieldNorth.value;
    const x0 = this.anchor.dot(east) + this.eye.dot(east);
    const y0 = this.anchor.dot(north) + this.eye.dot(north);
    const extent = Math.min(this.reach.value, reachM(maxSize)) + shiftM + 1;
    const ice = this.bodyId === "mann", small = spacing < 2;
    const chance = (small ? 0.50 : 0.71) * (ice ? 0.82 : 1) * (this.level === 1 ? 0.71 : 1);
    const salt = (small ? 43871 : 9281) + (ice ? 12345 : 0);
    for (let y = Math.floor((y0-extent)/spacing); y <= Math.floor((y0+extent)/spacing); y++)
      for (let x = Math.floor((x0-extent)/spacing); x <= Math.floor((x0+extent)/spacing); x++) {
        let seed = Math.imul(x, 0x1e35a7bd) ^ Math.imul(y, 0x94d049bb) ^ salt;
        if (random(seed++) >= chance) continue;
        const cx = (x + random(seed++)) * spacing - x0, cy = (y + random(seed++)) * spacing - y0;
        const angle = ice ? 0.44 + (random(seed++) - 0.5) * 1.32 : random(seed++) * tau;
        const u = Math.cos(angle), v = Math.sin(angle);
        const size = THREE.MathUtils.lerp(minSize, maxSize, random(seed++));
        const tone = random(seed++);
        const group = 1 + Math.floor(4 * random(seed++));
        for (let i = 0; i < group; i++) {
          const along = i ? (random(seed++) - 0.5) * size * 12 : 0;
          const side = i ? (random(seed++) - 0.5) * size * (ice ? 4 : 8) : 0;
          const dx = cx + along*u - side*v, dy = cy + along*v + side*u;
          // One split plate often leaves two similarly sized facets among
          // smaller splinters. Retain their shared shear and mineral tint.
          const twin = ice && i === 1;
          const a = i ? size * (twin ? 0.61 + random(seed++) * 0.30 : 0.26 + random(seed++) * 0.50) : size;
          const b = a * (ice ? 0.30 + 0.42 * random(seed++) : 0.39 + 0.54 * random(seed++));
          const height = Math.min(0.043, a * (ice ? 0.15 + 0.38 * random(seed++) : 0.23 + 0.39 * random(seed++)));
          const heading = angle + (random(seed++) - 0.5) * (ice ? 0.81 : 3.4) + (random(seed++) < 0.5 ? Math.PI : 0);
          const shade = THREE.MathUtils.clamp(tone + (random(seed++)-0.5) * 0.42, 0, 1);
          const reach = Math.min(this.reach.value, reachM(a)) + shiftM;
          if (dx*dx + dy*dy > reach*reach || this.count >= capacity) continue;
          const n = this.count++, j = n * 7;
          this.seeds[j] = dx; this.seeds[j+1] = dy; this.seeds[j+2] = a; this.seeds[j+3] = height;
          this.seeds[j+4] = b; this.seeds[j+5] = heading; this.seeds[j+6] = shade;
          const bin = Math.floor((dy+radiusM)/binM)*bins + Math.floor((dx+radiusM)/binM);
          this.next[n] = this.heads[bin];
          this.heads[bin] = n;
        }
      }
  }

  /** Rasterise only the occupied sample points into the displayed triangles.
   * This also handles the coarse landing globe, displaced patch boundaries,
   * arbitrary slopes and a walking camera that reaches past the grid edge. */
  private project(mesh: THREE.Mesh) {
    const geometry = mesh.geometry, indices = geometry.index!.array;
    const position = geometry.getAttribute("position");
    const east = this.field.fieldEast.value, north = this.field.fieldNorth.value;
    if (this.projected.length < position.count * 2) this.projected = new Float32Array(position.count * 2);
    const xy = this.projected;
    const p = new THREE.Vector3(), side = new THREE.Vector3(), forward = new THREE.Vector3();
    const up = new THREE.Vector3(), x = new THREE.Vector3(), z = new THREE.Vector3();
    const matrix = new THREE.Matrix4(), color = new THREE.Color();
    for (let i = 0; i < position.count; ++i) {
      p.fromBufferAttribute(position, i).add(mesh.position).sub(this.eye);
      xy[2*i] = (p.dot(east) + radiusM) / binM;
      xy[2*i+1] = (p.dot(north) + radiusM) / binM;
    }
    const range = geometry.drawRange;
    const end = Math.min(indices.length, range.start + range.count);
    for (let k = range.start; k < end; k += 3) {
      const ia = indices[k], ib = indices[k+1], ic = indices[k+2];
      const ax = xy[2*ia], ay = xy[2*ia+1], bx = xy[2*ib], by = xy[2*ib+1], cx = xy[2*ic], cy = xy[2*ic+1];
      const left = Math.max(0,Math.floor(Math.min(ax,bx,cx))), right = Math.min(bins-1,Math.floor(Math.max(ax,bx,cx)));
      if (left > right) continue;
      const bottom = Math.max(0,Math.floor(Math.min(ay,by,cy))), top = Math.min(bins-1,Math.floor(Math.max(ay,by,cy)));
      if (bottom > top) continue;
      const area = (bx-ax)*(cy-ay) - (by-ay)*(cx-ax);
      if (area <= 1e-10) continue;
      for (let row = bottom; row <= top; row++) for (let col = left; col <= right; col++) {
        for (let n = this.heads[row*bins+col]; n !== -1; n = this.next[n]) {
          const j = n*7, a = this.seeds[j+2];
          if (!a) continue;
          const vx = (this.seeds[j]+radiusM)/binM - ax, vy = (this.seeds[j+1]+radiusM)/binM - ay;
          const u = (vx*(cy-ay) - vy*(cx-ax)) / area;
          const v = (vy*(bx-ax) - vx*(by-ay)) / area;
          if (u < 0 || v < 0 || u+v > 1) continue;
          p.fromBufferAttribute(position, ia);
          side.fromBufferAttribute(position, ib).sub(p);
          forward.fromBufferAttribute(position, ic).sub(p);
          up.crossVectors(side, forward).normalize();
          if (up.dot(this.radial.value) < 0.58) continue;
          p.addScaledVector(side,u).addScaledVector(forward,v).add(mesh.position);
          this.seeds[j+2] = 0; // Shared edges and the polar fan have just one owner.
          this.remaining--;
          const reach = Math.min(this.reach.value, reachM(a));
          if (p.distanceToSquared(this.eye) > (reach + shiftM) ** 2) continue;
          const heading = this.seeds[j+5];
          x.copy(east).multiplyScalar(Math.cos(heading)).addScaledVector(north,Math.sin(heading)).projectOnPlane(up).normalize();
          z.crossVectors(x,up);
          matrix.makeBasis(x.multiplyScalar(a), up.multiplyScalar(this.seeds[j+3]), z.multiplyScalar(this.seeds[j+4]));
          const index = this.supported++ * 20;
          matrix.setPosition(p).toArray(this.supports, index);
          color.lerpColors(this.dark, this.light, this.seeds[j+6]).toArray(this.supports, index+16);
          this.supports[index+19] = reach;
        }
      }
    }
  }

  dispose() {
    for (const mesh of [this.contacts, this.chips]) {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
