import * as THREE from "three";
import type { GalaxySky } from "./galaxy-sky";
import { HIGH_FRAME_PIXELS } from "./render-budget";

/**
 * Reuse only the exact panorama behind a steady camera. The accretion disk,
 * ships, weather, atmosphere and planetary surfaces remain live. One shared
 * linear target for all views, at most 16,800,000 bytes in RGBA16F.
 */
export class SkyFrameCache {
  private readonly capture = new THREE.Scene();
  private readonly orientation = new THREE.Quaternion();
  private readonly projection = new THREE.Matrix4();
  private readonly lens = new THREE.Vector3();
  private lensRadius = 0;
  private mapRevision = -1;
  private source?: GalaxySky;
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { cachedSky: { value: null as THREE.Texture | null } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }",
    fragmentShader: `
      uniform sampler2D cachedSky;
      void main() { gl_FragColor = texelFetch(cachedSky, ivec2(gl_FragCoord.xy), 0); }`,
    toneMapped: false, depthWrite: false, depthFunc: THREE.LessEqualDepth,
  }));
  private panorama?: THREE.Mesh;
  private texture?: THREE.WebGLRenderTarget;
  private ready = false;
  private repeats = 0;
  private misses = 0;

  private invalidate() {
    this.ready = false;
    this.repeats = 0;
    if (++this.misses >= 90 && this.texture) this.release();
  }

  private release() {
    this.texture?.dispose();
    this.texture = undefined;
    this.quad.material.uniforms.cachedSky.value = null;
    this.ready = false;
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, sky: GalaxySky) {
    const target = renderer.getRenderTarget();
    if (!target || !sky.mesh.visible || target.width * target.height > HIGH_FRAME_PIXELS || renderer.getScissorTest()) {
      this.invalidate();
      if (this.texture && (target?.width !== this.texture.width || target?.height !== this.texture.height)) this.release();
      renderer.render(scene, camera);
      return;
    }
    sky.updateLens(camera);
    const uniforms = sky.mesh.material.uniforms;
    const lensRadius = uniforms.lensRadiusOverDistance.value;
    const lens = uniforms.lensDirection.value;
    if (sky !== this.source || sky.revision !== this.mapRevision || !this.orientation.equals(camera.quaternion)
      || !this.projection.equals(camera.projectionMatrix) || this.lensRadius !== lensRadius
      || (lensRadius && !this.lens.equals(lens))) {
      this.invalidate();
      this.orientation.copy(camera.quaternion);
      this.projection.copy(camera.projectionMatrix);
      this.lens.copy(lens);
      this.lensRadius = lensRadius;
      this.mapRevision = sky.revision;
      this.source = sky;
    }
    // Panning or flying through changing lens distortion uses the direct sky.
    if (++this.repeats < 4) {
      renderer.render(scene, camera);
      return;
    }
    this.misses = 0;
    if (!this.texture || this.texture.width !== target.width || this.texture.height !== target.height) {
      this.release();
      this.texture = new THREE.WebGLRenderTarget(target.width, target.height, {
        type: target.texture.type, depthBuffer: false, generateMipmaps: false,
        magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter,
      });
      this.texture.texture.colorSpace = target.texture.colorSpace;
      this.quad.material.uniforms.cachedSky.value = this.texture.texture;
    }
    if (!this.ready) {
      if (!this.panorama) {
        this.panorama = new THREE.Mesh(sky.mesh.geometry, sky.mesh.material);
        this.panorama.frustumCulled = false;
        this.capture.add(this.panorama);
      }
      this.panorama.material = sky.mesh.material;
      this.panorama.geometry = sky.mesh.geometry;
      renderer.setRenderTarget(this.texture);
      try {
        renderer.render(this.capture, camera);
        this.ready = true;
      } finally {
        renderer.setRenderTarget(target);
      }
    }
    this.quad.frustumCulled = false;
    this.quad.renderOrder = sky.mesh.renderOrder;
    sky.mesh.visible = false;
    scene.add(this.quad);
    try { renderer.render(scene, camera); }
    finally {
      this.quad.removeFromParent();
      sky.mesh.visible = true;
    }
  }

  dispose() {
    this.release();
    this.capture.clear();
    this.quad.material.dispose();
    this.quad.geometry.dispose();
  }
}
