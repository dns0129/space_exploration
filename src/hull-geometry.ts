import * as THREE from "three";

/** Three does not copy shader hooks when cloning a material. Keep its finish
 * while allowing each view to adjust transparency and reflection intensity. */
export function cloneHullFinish(source: THREE.Material) {
  const copy = source.clone();
  copy.onBeforeCompile = source.onBeforeCompile;
  copy.customProgramCacheKey = source.customProgramCacheKey;
  return copy;
}

/** Assemble indexed and flat parts into the same buffer, retaining shared
 * cylinder/torus vertices. UVs are omitted because all finishes are procedural. */
export function mergeHullParts(parts: { geometry: THREE.BufferGeometry; color?: THREE.Color }[]) {
  let vertices = 0, indices = 0;
  for (const { geometry } of parts) {
    vertices += geometry.attributes.position.count;
    indices += geometry.index?.count ?? geometry.attributes.position.count;
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const colors = parts[0].color ? new Uint8Array(vertices * 3) : undefined;
  const index = vertices < 65535 ? new Uint16Array(indices) : new Uint32Array(indices);
  let vertex = 0, cursor = 0;
  for (const { geometry, color } of parts) {
    const count = geometry.attributes.position.count;
    positions.set(geometry.attributes.position.array, vertex * 3);
    normals.set(geometry.attributes.normal.array, vertex * 3);
    if (colors && color) {
      const r = Math.round(color.r * 255), g = Math.round(color.g * 255), b = Math.round(color.b * 255);
      for (let p = vertex * 3, end = (vertex + count) * 3; p < end; p += 3) {
        colors[p] = r; colors[p + 1] = g; colors[p + 2] = b;
      }
    }
    if (geometry.index) {
      for (const i of geometry.index.array) index[cursor++] = vertex + i;
    } else {
      for (let i = 0; i < count; i++) index[cursor++] = vertex + i;
    }
    vertex += count;
    geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  if (colors) merged.setAttribute("color", new THREE.BufferAttribute(colors, 3, true));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
