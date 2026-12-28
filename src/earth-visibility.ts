import * as THREE from "three";

// Maximum outward displacement in earthSurfaceVertex, in Earth radii.
const elevation = 0.00142;
const turn = 2 * Math.PI;
const stepsPerTurn = 180;
const step = turn / stepsPerTurn;
type Indices = Uint16Array | Uint32Array;

/** Temporary draw geometry for one complete, indexed Three.js sphere. */
class SphereCap {
  private readonly mesh: THREE.Mesh;
  private readonly source: THREE.SphereGeometry;
  private readonly proxy = new THREE.BufferGeometry();
  private readonly input: Indices;
  private readonly output: Indices;
  private readonly index: THREE.BufferAttribute;
  private readonly upload = { start: 0, count: 0 };
  private readonly modelView = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly outerRadius: number;
  private readonly innerRadius: number;
  private readonly padding: number;
  private readonly rowCos: Float64Array;
  private readonly rowSin: Float64Array;
  private lastLongitude = -1;
  private lastPolar = -1;
  private lastExtent = -1;

  constructor(mesh: THREE.Mesh, source: THREE.SphereGeometry, input: Indices, relief: number) {
    this.mesh = mesh;
    this.source = source;
    this.input = input;
    this.output = input instanceof Uint32Array ? new Uint32Array(input.length) : new Uint16Array(input.length);
    this.index = new THREE.BufferAttribute(this.output, 1).setUsage(THREE.DynamicDrawUsage);
    this.proxy.setIndex(this.index);
    // WebGLAttributes uses the attribute object itself as the GPU buffer key.
    for (const name in source.attributes) this.proxy.setAttribute(name, source.attributes[name]);

    const { radius, widthSegments: width, heightSegments: height } = source.parameters;
    this.outerRadius = radius * (1 + relief);
    this.proxy.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.outerRadius);
    // Even the diagonal of a cell spans at most this half-angle from its centre.
    // Projecting all three displaced vertices onto that axis bounds the entire
    // triangle from below. The extra rim lets a summit rise beyond the tangent.
    const halfCell = Math.PI / width + Math.PI / (2 * height) + 0.0001;
    this.innerRadius = radius * Math.cos(halfCell);
    const rim = Math.acos(this.innerRadius / this.outerRadius);
    this.padding = rim + halfCell + step; // half a step on each rounded camera axis
    this.rowCos = new Float64Array(height);
    this.rowSin = new Float64Array(height);
    for (let row = 0; row < height; row++) {
      const polar = (row + 0.5) * Math.PI / height;
      this.rowCos[row] = Math.cos(polar);
      this.rowSin[row] = Math.sin(polar);
    }
  }

  select(camera: THREE.PerspectiveCamera) {
    const { geometry, material, visible } = this.mesh;
    if (!visible || geometry !== this.source || geometry.drawRange.start !== 0
      || geometry.drawRange.count < this.input.length || geometry.index?.array !== this.input
      || Array.isArray(material) || material.side !== THREE.FrontSide
      || ("wireframe" in material && material.wireframe)) return;

    this.mesh.updateWorldMatrix(true, false);
    this.modelView.multiplyMatrices(camera.matrixWorldInverse, this.mesh.matrixWorld);
    // When the near plane cuts the shell the front can no longer be assumed
    // to occlude the far side. Use the actual camera-space depth and scale.
    const m = this.modelView.elements;
    const depthRadius = this.outerRadius * Math.sqrt(m[2] ** 2 + m[6] ** 2 + m[10] ** 2);
    if (!(-m[14] > camera.near + depthRadius)) return;
    const eye = this.eye.setFromMatrixPosition(this.modelView.invert());
    const distance = eye.length();
    if (!(distance > this.outerRadius) || !Number.isFinite(distance)) return;

    const polar = Math.round(Math.acos(THREE.MathUtils.clamp(eye.y / distance, -1, 1)) / step);
    const longitude = polar === 0 || polar === stepsPerTurn / 2 ? 0
      : (Math.round(Math.atan2(eye.z, -eye.x) / step) + stepsPerTurn) % stepsPerTurn;
    const extent = Math.ceil((Math.acos(this.innerRadius / distance) + this.padding) / step);
    if (extent * step >= Math.PI) return;
    if (longitude !== this.lastLongitude || polar !== this.lastPolar || extent !== this.lastExtent) {
      this.crop(longitude * step, polar * step, extent * step);
      this.lastLongitude = longitude;
      this.lastPolar = polar;
      this.lastExtent = extent;
    }
    this.mesh.geometry = this.proxy;
  }

  private copy(start: number, end: number, target: number) {
    // Avoid allocating a temporary subarray for every partially visible row.
    const { input, output } = this;
    for (let i = start; i < end; i++) output[target++] = input[i];
    return target;
  }

  private crop(longitude: number, polar: number, extent: number) {
    const { widthSegments: width, heightSegments: height } = this.source.parameters;
    const centre = longitude * width / turn;
    const axisY = Math.cos(polar), axisXZ = Math.sin(polar), limit = Math.cos(extent);
    let offset = 0, count = 0;
    for (let row = 0; row < height; row++) {
      // Cells in the pole fans have one triangle. Middle rows have two.
      const stride = row === 0 || row === height - 1 ? 3 : 6;
      const vertical = axisY * this.rowCos[row], horizontal = axisXZ * this.rowSin[row];
      // Dot product with the cap axis is vertical + horizontal * cos(delta longitude).
      if (vertical - horizontal >= limit) {
        count = this.copy(offset, offset + width * stride, count);
      } else if (vertical + horizontal >= limit) {
        const span = Math.acos(THREE.MathUtils.clamp((limit - vertical) / horizontal, -1, 1)) * width / turn;
        let first = Math.floor(centre - span), end = Math.ceil(centre + span);
        if (end - first >= width) {
          count = this.copy(offset, offset + width * stride, count);
        } else {
          // A seam crossing produces two spans. Copy the low indices first
          // so the original order is preserved even for translucent layers.
          if (first < 0) { first += width; end += width; }
          if (end > width) count = this.copy(offset, offset + (end - width) * stride, count);
          count = this.copy(offset + first * stride, offset + Math.min(end, width) * stride, count);
        }
      }
      offset += width * stride;
    }
    this.proxy.setDrawRange(0, count);
    this.upload.count = count;
    this.index.clearUpdateRanges();
    this.index.updateRanges.push(this.upload);
    this.index.needsUpdate = true;
  }

  restore() {
    if (this.mesh.geometry === this.proxy) this.mesh.geometry = this.source;
  }

  dispose() {
    this.restore();
    this.proxy.dispose();
  }
}

/** Earth observation only. Restore the source spheres in a finally block
 * after rendering so raycasts, the atlas and later passes see full geometry.
 * Leave the translucent limb intact. Even subpixel changes are visible there. */
export class EarthVisibility {
  private readonly layers: SphereCap[] = [];

  constructor(surface: THREE.Mesh, clouds?: THREE.Object3D) {
    this.add(surface, elevation);
    this.add(clouds, 0);
  }

  private add(mesh: THREE.Object3D | undefined, relief: number) {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.geometry instanceof THREE.SphereGeometry)) return;
    const source = mesh.geometry;
    const { radius, widthSegments: w, heightSegments: h, phiStart, phiLength, thetaStart, thetaLength } = source.parameters;
    const input = source.index?.array;
    if (!(input instanceof Uint16Array || input instanceof Uint32Array)
      || !(radius > 0) || !Number.isInteger(w) || !Number.isInteger(h)
      || w < 3 || h < 2 || input.length !== w * (h - 1) * 6
      || phiStart !== 0 || phiLength !== turn || thetaStart !== 0 || thetaLength !== Math.PI) return;
    const layer = new SphereCap(mesh, source, input, relief);
    this.layers.push(layer);
    // Three removes shared vertex buffers when either geometry is disposed.
    // Retire both together, even if the proxy was the only one ever drawn.
    const release = () => {
      source.removeEventListener("dispose", release);
      this.layers.splice(this.layers.indexOf(layer), 1);
      layer.dispose();
    };
    source.addEventListener("dispose", release);
  }

  select(camera: THREE.PerspectiveCamera) {
    camera.updateWorldMatrix(true, false);
    try {
      for (const layer of this.layers) layer.select(camera);
    } catch (error) {
      this.restore();
      throw error;
    }
  }

  restore() {
    for (const layer of this.layers) layer.restore();
  }
}
