import * as THREE from "three";
import type { LightingQuality } from "./lighting-quality";

const vertex = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Some drivers expose only 4x MSAA, even when the user requested 2x.
// Filter high-contrast stair steps in the existing resolve. Opposing
// neighbours reject thin lines, individual stars and smooth gradients.
const edgeFilter = /* glsl */ `
  float edgeLuma(vec3 rgb) {
    float y = max(0.0,dot(rgb,vec3(0.2126,0.7152,0.0722)));
    return sqrt(y/(1.0+y));
  }
  vec3 smoothCorner(vec3 center) {
    vec3 l = textureOffset(source,vUv,ivec2(-1,0)).rgb;
    vec3 r = textureOffset(source,vUv,ivec2(1,0)).rgb;
    vec3 b = textureOffset(source,vUv,ivec2(0,-1)).rgb;
    vec3 t = textureOffset(source,vUv,ivec2(0,1)).rgb;
    vec4 delta = vec4(edgeLuma(l),edgeLuma(r),edgeLuma(b),edgeLuma(t)) - edgeLuma(center);
    vec4 contrast = abs(delta);
    float edge = min(max(contrast.x,contrast.y),max(contrast.z,contrast.w));
    float opposing = max(min(contrast.x,contrast.y),min(contrast.z,contrast.w));
    if (edge - opposing < 0.07) return center;
    bool left = contrast.x > contrast.y, bottom = contrast.z > contrast.w;
    if ((left ? delta.x : delta.y) * (bottom ? delta.z : delta.w) < 0.0) return center;
    vec3 other = 0.5 * ((left ? l : r) + (bottom ? b : t));
    // Very bright engine cores must not bleed into nearby dark hull panels.
    float peak = max(other.r,max(other.g,other.b));
    float weight = 0.24 * smoothstep(0.07,0.22,edge - opposing) / max(1.0,peak*0.6);
    return mix(center, other, weight);
  }
`;

/** Every astronomical/metre pass shares linear colour, with independent depth.
 * Tone mapping and the display transfer occur exactly once, after blending. */
export class HdrPipeline {
  private readonly size = new THREE.Vector2();
  private readonly scissor = new THREE.Vector4();
  readonly supported: boolean;
  readonly target: THREE.WebGLRenderTarget;
  private readonly bloomA: THREE.WebGLRenderTarget;
  private readonly bloomB: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly blur = new THREE.ShaderMaterial({ vertexShader: vertex, depthTest: false, depthWrite: false,
    uniforms: { source: { value: null as THREE.Texture | null }, stepUv: { value: new THREE.Vector2() }, threshold: { value: 0 } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D source; uniform vec2 stepUv; uniform float threshold;
      vec3 radiance(vec2 uv) { vec3 c = texture2D(source, uv).rgb;
        float peak = max(c.r, max(c.g, c.b)); return c * max(peak - threshold, 0.0) / max(peak, 0.0001); }
      void main() { vec3 c = radiance(vUv) * 0.4;
        c += (radiance(vUv + stepUv) + radiance(vUv - stepUv)) * 0.24;
        c += (radiance(vUv + stepUv * 2.0) + radiance(vUv - stepUv * 2.0)) * 0.06;
        gl_FragColor = vec4(c, 1.0); }` });
  private readonly output = new THREE.ShaderMaterial({ vertexShader: vertex, depthTest: false, depthWrite: false,
    uniforms: { source: { value: null as THREE.Texture | null }, bloom: { value: null as THREE.Texture | null },
      bloomStrength: { value: 0 }, bridgeLook: { value: 0 }, vignette: { value: 0 }, filterEdges: { value: false } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D source, bloom; uniform float bloomStrength, bridgeLook, vignette;
      uniform bool filterEdges;
      ${edgeFilter}
      void main() { vec3 c = texture2D(source, vUv).rgb;
        if (filterEdges) c = smoothCorner(c);
        if (bloomStrength > 0.0) c += texture2D(bloom, vUv).rgb * bloomStrength;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        if (bridgeLook > 0.0) {
          float luma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 balance = mix(vec3(0.985, 1.0, 1.035), vec3(1.018, 1.0, 0.988), smoothstep(0.025, 0.6, luma));
          gl_FragColor.rgb *= balance;
        }
        vec2 lens = (vUv - 0.5) * 1.4142;
        gl_FragColor.rgb *= 1.0 - vignette * smoothstep(0.25, 1.0, dot(lens, lens));
        #include <colorspace_fragment>
      }` });
  private quality?: LightingQuality;
  private readonly availableSamples: number[];

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.supported = renderer.extensions.has("EXT_color_buffer_float");
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.availableSamples = renderer.domElement.dataset.softwareRenderer === 'true' ? [0]
      : Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, this.supported ? gl.RGBA16F : gl.RGBA8, gl.SAMPLES) as Int32Array);
    const options = { type: this.supported ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.target = new THREE.WebGLRenderTarget(1, 1, options);
    this.target.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.bloomA = new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: false });
    this.bloomB = new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: false });
    this.output.uniforms.source.value = this.target.texture;
    this.output.uniforms.bloom.value = this.bloomB.texture;
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    renderer.domElement.dataset.colorPipeline = this.supported ? "linear-hdr" : "linear-ldr";
  }
  configure(quality: LightingQuality, software: boolean, antialias = 4) {
    this.quality = quality;
    // Multisampling stays on real GPUs. Software rasterizers need the cheaper target.
    const samples = software ? 0 : Math.max(0, ...this.availableSamples.filter(value => value <= antialias));
    if (this.target.samples !== samples) { this.target.dispose(); this.target.samples = samples; }
    this.renderer.domElement.dataset.antialias = String(samples);
    const filterEdges = !samples && quality.level > 0 && antialias > 0 && (!software || antialias >= 4);
    this.output.uniforms.filterEdges.value = filterEdges;
    this.renderer.domElement.dataset.edgeFilter = String(filterEdges);
    this.resize();
  }
  setBridgeLook(active: boolean, photograph = false) {
    this.output.uniforms.bridgeLook.value = Number(active);
    this.output.uniforms.vignette.value = active && photograph ? 0.09 : 0;
  }
  private resize() {
    const size = this.renderer.getDrawingBufferSize(this.size);
    const width = Math.max(1, size.x), height = Math.max(1, size.y);
    this.target.setSize(width, height);
    const scale = this.supported && (this.quality?.bloomStrength ?? 0) > 0 ? this.quality!.bloomScale : 0;
    this.bloomA.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    this.bloomB.setSize(this.bloomA.width, this.bloomA.height);
  }
  begin() {
    this.resize();
    this.renderer.setRenderTarget(this.target);
  }
  finish() {
    const renderer = this.renderer, autoClear = renderer.autoClear, exposure = renderer.toneMappingExposure;
    const scissor = renderer.getScissor(this.scissor), scissorTest = renderer.getScissorTest();
    const strength = this.supported ? this.quality?.bloomStrength ?? 0 : 0;
    try {
      renderer.autoClear = true;
      renderer.setScissorTest(false);
      if (strength > 0) {
        this.quad.material = this.blur;
        this.blur.uniforms.source.value = this.target.texture;
        this.blur.uniforms.threshold.value = 1.2;
        this.blur.uniforms.stepUv.value.set(1 / this.bloomA.width, 0);
        renderer.setRenderTarget(this.bloomA);
        renderer.render(this.scene, this.camera);
        this.blur.uniforms.source.value = this.bloomA.texture;
        this.blur.uniforms.threshold.value = 0;
        this.blur.uniforms.stepUv.value.set(0, 1 / this.bloomA.height);
        renderer.setRenderTarget(this.bloomB);
        renderer.render(this.scene, this.camera);
      }
      this.quad.material = this.output;
      this.output.uniforms.bloomStrength.value = strength;
      if (this.output.uniforms.bridgeLook.value) renderer.toneMappingExposure = 1.02;
      renderer.setRenderTarget(null);
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(null);
      renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest);
      renderer.autoClear = autoClear;
      renderer.toneMappingExposure = exposure;
    }
  }
  dispose() {
    this.target.dispose(); this.bloomA.dispose(); this.bloomB.dispose();
    this.quad.geometry.dispose(); this.blur.dispose(); this.output.dispose();
  }
}
