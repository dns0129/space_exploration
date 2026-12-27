import * as THREE from "three";

/**
 * All the orbital tracks fit in one instanced draw. Expand a centreline in
 * clip space so the rings stay antialiased and a constant CSS width when
 * zooming, including on WebGL drivers which only support one-pixel lines.
 */
export class MapOrbits {
  private readonly size = new THREE.Vector2(1, 1);
  private readonly material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { viewport: { value: this.size }, selected: { value: -1 } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float radius;
      uniform vec2 viewport;
      uniform float selected;
      varying float distanceToEdge, highlight, front;
      void main() {
        vec3 p = vec3(position.x, 0.0, position.z);
        mat4 mvp = projectionMatrix * modelViewMatrix;
        vec4 clip = mvp * vec4(p * radius, 1.0);
        vec4 tangent = mvp * vec4(-p.z, 0.0, p.x, 0.0);
        vec2 direction = (tangent.xy * clip.w - clip.xy * tangent.w) * viewport;
        vec2 normal = vec2(-direction.y, direction.x) / max(length(direction), 0.0001);
        clip.xy += normal * position.y * 4.0 * clip.w / viewport;
        gl_Position = clip;
        distanceToEdge = position.y;
        highlight = 1.0 - step(0.01, abs(radius - selected));
        front = dot(p, normalize(cameraPosition));
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      varying float distanceToEdge, highlight, front;
      void main() {
        #include <logdepthbuf_fragment>
        float d = abs(distanceToEdge);
        float core = 1.0 - smoothstep(0.01, 0.53 + highlight * 0.14, d);
        float opacity = (core + (1.0 - d) * 0.18) * (0.19 + 0.12 * front + 0.29 * highlight);
        gl_FragColor = vec4(mix(vec3(0.18, 0.31, 0.44), vec3(0.13, 0.68, 0.87), highlight), opacity);
        #include <colorspace_fragment>
      }`,
  });
  private readonly geometry = new THREE.InstancedBufferGeometry();
  readonly mesh = new THREE.Mesh(this.geometry, this.material);

  constructor() {
    const positions = [], indices = [];
    const divisions = 256;
    for (let i = 0; i <= divisions; i++) {
      const theta = i * 2 * Math.PI / divisions;
      const x = Math.cos(theta), z = Math.sin(theta);
      positions.push(x, -1, z, x, 1, z);
      const j = 2 * i;
      if (i < divisions) indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    }
    this.geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.geometry.setIndex(indices);
    // The unit strip is expanded by a per-instance radius in the shader.
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
  }

  setRadii(radii: number[]) {
    this.mesh.visible = radii.length > 0;
    const attribute = this.geometry.getAttribute("radius");
    if (!attribute || attribute.count < radii.length) {
      if (attribute) this.geometry.dispose();
      this.geometry.setAttribute("radius", new THREE.InstancedBufferAttribute(new Float32Array(Math.max(12, radii.length)), 1));
    }
    const buffer = this.geometry.getAttribute("radius");
    buffer.array.set(radii);
    buffer.needsUpdate = true;
    this.geometry.instanceCount = radii.length;
  }

  resize(width: number, height: number) { this.size.set(width, height); }
  select(radius: number) { this.material.uniforms.selected.value = radius; }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
