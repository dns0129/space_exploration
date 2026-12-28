import * as THREE from "three";

// A walking row and a normal globe ring contain 384 triangles, pole fans
// contain 192. Consecutive groups of 24 stay inside a single row in both.
const stride = 24 * 3;

function createView(horizon: boolean, mesh: THREE.Mesh, index: THREE.BufferAttribute, release: () => void) {
  const source = mesh.geometry, proxy = new THREE.BufferGeometry();
  const attributes = [];
  for (const name in source.attributes) {
    const input = source.attributes[name];
    if (!(input instanceof THREE.BufferAttribute)) return;
    // Borrow only the CPU arrays. Three owns GPU buffers per BufferAttribute,
    // so disposing this temporary geometry cannot delete the source's buffers.
    const copy = new THREE.BufferAttribute(input.array, input.itemSize, input.normalized).setUsage(input.usage);
    copy.gpuType = input.gpuType;
    proxy.setAttribute(name, copy);
    attributes.push({ name, input, copy, version: input.version });
  }
  const Index = source.attributes.position.count < 65535 ? Uint16Array : Uint32Array;
  const compact = new THREE.BufferAttribute(new Index(index.count), 1).setUsage(THREE.DynamicDrawUsage);
  proxy.setIndex(compact);
  const groups = Math.ceil(index.count / stride);
  source.addEventListener("dispose", release);
  return { mesh, source, proxy, attributes, release, index, compact, previous: new THREE.Matrix4(),
    back: horizon ? new Float32Array(groups) : undefined, distance: Infinity,
    bounds: new Float32Array(groups * 6), visible: new Uint8Array(groups),
    indexVersion: -1, positionVersion: -1, start: -1, end: -1 };
}
type View = NonNullable<ReturnType<typeof createView>>;

/**
 * The horizon is a translated, non-deforming mesh. A triangle with normal
 * n and vertex a cannot face any camera within dot(n,a)/|n| of the local
 * origin. Store the smallest safe radius in each block. Using L1 lengths
 * only shrinks it. Degenerate or mixed-facing blocks retain ordinary clipping.
 */
function backRadius(position: ArrayLike<number>, ids: ArrayLike<number>, start: number, end: number) {
  let limit = Infinity;
  for (let i = start; i < end; i += 3) {
    const a = 3 * ids[i], b = 3 * ids[i+1], c = 3 * ids[i+2];
    const x = position[a], y = position[a+1], z = position[a+2];
    const ux = position[b]-x, uy = position[b+1]-y, uz = position[b+2]-z;
    const vx = position[c]-x, vy = position[c+1]-y, vz = position[c+2]-z;
    const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    const offset = nx*x + ny*y + nz*z;
    if (!(offset > 0)) return 0;
    const normal = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
    const edges = Math.abs(ux) + Math.abs(uy) + Math.abs(uz) + Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
    const radius = Math.abs(x) + Math.abs(y) + Math.abs(z) + edges;
    // Both endpoints can move by e during Float32 projection. Reserve
    // room for the two edge errors and the camera-to-vertex vector.
    const e = .0001 + 3e-6 * radius;
    const margin = 2*e * (edges + 2*e) * (2*radius + e);
    if (offset <= margin) return 0;
    limit = Math.min(limit, (offset - margin) / normal - 2*e);
  }
  return limit;
}

// A scaled or rotated model needs the eye in its own local coordinates.
// Keep the ordinary frustum test if a new transform is introduced.
function translationOnly(matrix: THREE.Matrix4) {
  const m = matrix.elements;
  return m[0] === 1 && m[5] === 1 && m[10] === 1 &&
    m[1] === 0 && m[2] === 0 && m[4] === 0 && m[6] === 0 && m[8] === 0 && m[9] === 0;
}

/** Bound the actual displaced triangles, including the duplicate pole and seam
 * vertices. A rebase changes only the matrix, not these local coordinates. */
function rebuild(view: View, position: THREE.BufferAttribute) {
  const xyz = position.array, ids = view.index.array, b = view.bounds;
  for (let off = 0, k = 0; off < ids.length; off += stride, k += 6) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const end = Math.min(off + stride, ids.length);
    for (let i = off; i < end; i++) {
      const p = 3 * ids[i], x = xyz[p], y = xyz[p+1], z = xyz[p+2];
      x0 = Math.min(x0,x); y0 = Math.min(y0,y); z0 = Math.min(z0,z);
      x1 = Math.max(x1,x); y1 = Math.max(y1,y); z1 = Math.max(z1,z);
    }
    if (view.back) view.back[off / stride] = backRadius(xyz, ids, off, end);
    b[k] = x0; b[k+1] = y0; b[k+2] = z0;
    b[k+3] = x1; b[k+4] = y1; b[k+5] = z1;
  }
  view.indexVersion = view.index.version;
  view.positionVersion = position.version;
  view.proxy.boundingSphere = null;
}

function intersects(bounds: Float32Array, k: number, planes: THREE.Plane[]) {
  // Only the four sides. Leave near/far clipping to the logarithmic depth pass.
  for (let i = 0; i < 4; i++) {
    const { normal, constant } = planes[i];
    const x = bounds[k + (normal.x >= 0 ? 3 : 0)];
    const y = bounds[k + (normal.y >= 0 ? 4 : 1)];
    const z = bounds[k + (normal.z >= 0 ? 5 : 2)];
    const error = .002 + .000005 * (Math.abs(x) + Math.abs(y) + Math.abs(z) + Math.abs(constant));
    if (normal.x*x + normal.y*y + normal.z*z + constant < -error) return 0;
  }
  return 1;
}

/** Optional colour-pass selection for the two non-shadow-casting grids.
 * Keep each mesh, material and onBeforeRender hook. Restore its original
 * geometry before any simulation, scattering or terrain stitching resumes. */
export class VisibleGround {
  private readonly views: (View | undefined)[] = [];
  private readonly clip = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly stats = { original: 0, visible: 0, horizon: 0, collisionGround: 0, uploads: 0 };

  /** Statistics are reused and count only the two ground meshes. */
  update(camera: THREE.Camera, horizon?: THREE.Mesh, collisionGround?: THREE.Mesh) {
    this.restore();
    const stats = this.stats;
    stats.original = stats.uploads = 0;
    camera.updateWorldMatrix(true, false);
    try {
      stats.horizon = this.select(0, camera, horizon);
      stats.collisionGround = this.select(1, camera, collisionGround);
      stats.visible = stats.horizon + stats.collisionGround;
      return stats;
    } catch (error) {
      this.restore();
      throw error;
    }
  }

  private select(slot: number, camera: THREE.Camera, mesh?: THREE.Mesh) {
    let view = this.views[slot];
    const g = mesh?.geometry;
    if (view && (!g || view.mesh !== mesh || view.source !== g || view.index !== g.index ||
        view.attributes.some(a => g.attributes[a.name] !== a.input || a.copy.array !== a.input.array))) {
      this.release(slot);
      view = undefined;
    }
    if (!mesh?.visible || !g?.index) return 0;
    const { start, count } = g.drawRange, end = Math.min(start + count, g.index.count);
    if (start >= end) return 0;
    const total = (end - start) / 3, position = g.attributes.position;
    this.stats.original += total;
    if (mesh.castShadow || g.groups.length || Array.isArray(mesh.material)
        || ("displacementMap" in mesh.material && mesh.material.displacementMap)
        || ("wireframe" in mesh.material && mesh.material.wireframe) ||
        !(position instanceof THREE.BufferAttribute) || position.itemSize !== 3 || position.normalized ||
        start < 0 || start % 3 || end % 3) return total;
    if (!view) view = this.views[slot] = createView(slot === 0, mesh, g.index, () => this.release(slot));
    if (!view) return total;
    for (const a of view.attributes) {
      if (a.input.version === a.version) continue;
      a.copy.needsUpdate = true;
      a.version = a.input.version;
    }
    mesh.updateWorldMatrix(true, false);
    this.clip.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    const eye = camera.matrixWorld.elements, origin = mesh.matrixWorld.elements;
    const distance = view.back && (camera as THREE.PerspectiveCamera).isPerspectiveCamera
      && mesh.material.side === THREE.FrontSide && translationOnly(mesh.matrixWorld)
      ? Math.hypot(eye[12]-origin[12], eye[13]-origin[13], eye[14]-origin[14]) : Infinity;
    this.clip.premultiply(camera.projectionMatrix);
    const moved = view.positionVersion !== position.version || view.indexVersion !== g.index.version;
    const changed = moved || start !== view.start || end !== view.end;
    if (moved) rebuild(view, position);
    if (changed || distance !== view.distance || !view.previous.equals(this.clip)) {
      view.distance = distance;
      this.filter(view, start, end, changed);
    }
    const kept = view.proxy.drawRange.count / 3;
    if (kept < total) mesh.geometry = view.proxy;
    return kept;
  }

  private filter(view: View, start: number, end: number, changed: boolean) {
    view.previous.copy(this.clip);
    view.start = start;
    view.end = end;
    // Expand the side planes by 1% in addition to the Float32 error margin.
    const e = this.clip.elements;
    for (let i = 0; i < 16; i += 4) { e[i] /= 1.01; e[i+1] /= 1.01; }
    const planes = this.frustum.setFromProjectionMatrix(this.clip).planes;
    const first = Math.floor(start / stride), last = Math.ceil(end / stride);
    const { visible, compact } = view;
    for (let i = first; i < last; i++) {
      const keep = view.back && view.back[i] > view.distance ? 0 : intersects(view.bounds, i * 6, planes);
      if (visible[i] !== keep) { visible[i] = keep; changed = true; }
    }
    if (!changed) return;
    // Coalesce runs without changing primitive order or reintroducing the
    // hidden polar cap below a walking patch.
    let length = 0, i = first;
    while (i < last) {
      if (!visible[i]) { i++; continue; }
      const begin = Math.max(start, i * stride);
      while (++i < last && visible[i]) {}
      const stop = Math.min(end, i * stride);
      compact.array.set(view.index.array.subarray(begin, stop), length);
      length += stop - begin;
    }
    view.proxy.setDrawRange(0, length);
    if (length) {
      compact.clearUpdateRanges();
      compact.addUpdateRange(0, length);
      compact.needsUpdate = true;
      this.stats.uploads++;
    }
  }

  restore() {
    for (const view of this.views) if (view && view.mesh.geometry === view.proxy) view.mesh.geometry = view.source;
  }

  private release(slot: number) {
    const view = this.views[slot];
    if (!view) return;
    this.views[slot] = undefined;
    if (view.mesh.geometry === view.proxy) view.mesh.geometry = view.source;
    view.source.removeEventListener("dispose", view.release);
    view.proxy.dispose();
  }

  dispose() { this.release(0); this.release(1); }
}
