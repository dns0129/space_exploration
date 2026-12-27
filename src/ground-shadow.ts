import * as THREE from "three";

// Restrict only the terrain's directional PCFSoft lookup. All 16 taps and
// their weights remain Three's own. Changes to Three's chunk fail open.
const original = "bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;";
const chunk = THREE.ShaderChunk.shadowmap_pars_fragment.replace(original, `
  #if defined( SHADOWMAP_TYPE_PCF_SOFT ) && NUM_DIR_LIGHT_SHADOWS == 1 && NUM_SPOT_LIGHT_SHADOWS == 0
    bool inFrustum = all(greaterThanEqual(shadowCoord.xy, groundShadowBounds.xy))
      && all(lessThanEqual(shadowCoord.xy, groundShadowBounds.zw));
    // Soften the ground projection before the receiver crosses the far
    // plane on approach. Keep the full PCF kernel and hull self-shadow.
    if (inFrustum) shadowIntensity *= 1.0 - smoothstep(0.72, 1.0, shadowCoord.z);
  #else
    ${original}
  #endif`);

/** The local globe, collision surface and connecting strip receive the same
 * shadow. Empty texels in the orthographic map are white (fully illuminated). */
export class GroundShadow {
  enabled = true;
  private readonly bounds = { value: new THREE.Vector4(0, 0, 1, 1) };
  private readonly projected = new THREE.Box3();
  private readonly box = new THREE.Box3();
  private readonly transform = new THREE.Matrix4();
  private readonly boxes = new WeakMap<THREE.BufferAttribute, { version: number; box: THREE.Box3 }>();
  private supported = true;
  private frame = -1;
  private renderer?: THREE.WebGLRenderer;

  constructor(private readonly light: THREE.DirectionalLight, private readonly caster?: THREE.Object3D) {}

  patch(shader: Parameters<THREE.Material["onBeforeCompile"]>[0]) {
    shader.uniforms.groundShadowBounds = this.bounds;
    shader.fragmentShader = shader.fragmentShader.replace("#include <shadowmap_pars_fragment>",
      `uniform vec4 groundShadowBounds;\n${chunk}`);
  }

  private readonly includeCaster = (object: THREE.Object3D) => {
    if (!object.castShadow || !this.supported || object instanceof THREE.Light) return;
    // The explorer has rigid, articulated meshes. Fall back to the full
    // shadow map if a future caster can move vertices outside its position data.
    if (!(object instanceof THREE.Mesh) || object instanceof THREE.SkinnedMesh ||
        object instanceof THREE.InstancedMesh || object instanceof THREE.BatchedMesh ||
        object.customDepthMaterial || object.geometry.morphAttributes.position ||
        Array.isArray(object.material) || ("displacementMap" in object.material && object.material.displacementMap)) {
      this.supported = false;
      return;
    }
    const positions = object.geometry.attributes.position;
    if (!(positions instanceof THREE.BufferAttribute)) {
      this.supported = false;
      return;
    }
    let entry = this.boxes.get(positions);
    if (!entry || entry.version !== positions.version) {
      entry = { version: positions.version, box: new THREE.Box3().setFromBufferAttribute(positions) };
      this.boxes.set(positions, entry);
    }
    this.transform.multiplyMatrices(this.light.shadow.matrix, object.matrixWorld);
    this.projected.union(this.box.copy(entry.box).applyMatrix4(this.transform));
  };

  // WebGLRenderer updates the shadow camera and all caster matrices before the
  // colour pass. A parked lander reuses those same matrices and its shadow map.
  readonly beforeRender: THREE.Object3D["onBeforeRender"] = (renderer, scene) => {
    const frame = renderer.info.render.frame;
    if (renderer === this.renderer && this.frame === frame) return;
    this.renderer = renderer;
    this.frame = frame;
    const uv = this.bounds.value.set(0, 0, 1, 1);
    const map = this.light.shadow.map;
    if (!this.enabled || !this.caster || !this.light.castShadow || !map ||
        !renderer.shadowMap.enabled || renderer.shadowMap.type !== THREE.PCFSoftShadowMap) return;
    this.projected.makeEmpty();
    this.supported = true;
    // Include any additional dynamic casters, even outside the explorer group.
    scene.traverseVisible(this.includeCaster);
    if (!this.supported) return;
    const { min, max } = this.projected;
    if (this.projected.isEmpty()) {
      uv.set(1, 1, 0, 0);
      return;
    }
    if (!Number.isFinite(min.x + min.y + max.x + max.y)) return;
    // PCFSoft offsets the UV by up to one texel before tapping [-1,+2].
    // The extra pixel covers nearest rounding and the clamped border taps.
    const x = 3 / map.width, y = 3 / map.height;
    uv.set(Math.max(0, min.x - x), Math.max(0, min.y - y),
      Math.min(1, max.x + x), Math.min(1, max.y + y));
  };
}
