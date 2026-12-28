import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";
import { WebGLGeometries } from "three/src/renderers/webgl/WebGLGeometries.js";
import { EarthVisibility } from "../src/earth-visibility.ts";

function earth(dense = false) {
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200);
  camera.position.z = 2;
  const group = new THREE.Group();
  const sources = [
    new THREE.SphereGeometry(1, dense ? 512 : 256, dense ? 256 : 128),
    new THREE.SphereGeometry(1 + 0.0018, 256, 128),
  ];
  const layers = sources.map((geometry, i) => new THREE.Mesh(geometry,
    new THREE.ShaderMaterial({ transparent: i !== 0, depthWrite: i === 0 })));
  group.add(...layers);
  return { group, sources, layers, camera, caps: new EarthVisibility(...layers) };
}

// Independently check each omitted triangle against its winding and the
// sightline from a maximally raised vertex to the eye. The segment passes
// behind the ideal sphere only if its closest point lies inside the sphere.
function checkCoverage(mesh, source, camera, relief) {
  const eye = mesh.worldToLocal(camera.getWorldPosition(new THREE.Vector3()));
  const positions = source.attributes.position, radius = source.parameters.radius;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const required = new Uint8Array(positions.count);
  for (let i = 0; i < positions.count; i++) {
    a.fromBufferAttribute(positions, i).setLength(radius * (1 + relief));
    b.subVectors(eye, a);
    const t = THREE.MathUtils.clamp(-a.dot(b) / b.lengthSq(), 0, 1);
    required[i] = a.addScaledVector(b, t).lengthSq() >= radius * radius - 1e-12;
  }
  const full = source.index.array, cropped = mesh.geometry.index.array;
  const count = mesh.geometry.drawRange.count;
  assert.ok(count > 0 && count < full.length && count % 3 === 0);
  assert.equal(cropped.constructor, full.constructor);
  let cursor = 0;
  for (let i = 0; i < full.length; i += 3) {
    const x = full[i], y = full[i + 1], z = full[i + 2];
    if (cursor < count && x === cropped[cursor] && y === cropped[cursor + 1] && z === cropped[cursor + 2]) {
      cursor += 3;
      continue;
    }
    if (required[x] || required[y] || required[z]) assert.fail("Dropped a visible summit at triangle " + i / 3);
    a.fromBufferAttribute(positions, x);
    b.fromBufferAttribute(positions, y).sub(a);
    c.fromBufferAttribute(positions, z).sub(a);
    if (b.cross(c).dot(a.subVectors(eye, a)) > 1e-12) assert.fail("Dropped a front face at triangle " + i / 3);
  }
  assert.equal(cursor, count, "The index stream must remain an ordered subset");
}

for (const dense of [false, true]) {
  test((dense ? "高密度" : "紧凑") + "球面保留正面、山峰、极点扇面和接缝两侧的三角形", () => {
    const { group, layers, sources, camera, caps } = earth(dense);
    for (const [x, y, z, tilt = 0, spin = 0] of [
      [0, 1.25, 0], [0, -1.25, 0], [-1.25, 0, -0.00001], [-1.25, 0, 0.00001],
      [0, 0.3, 3.9, 23.44, -1.8], [-0.7, 0.45, 1.03, 23.44, 0.13], [3.6, 0.45, -1.2, 23.44, Math.PI],
    ]) {
      group.rotation.z = THREE.MathUtils.degToRad(tilt);
      layers[0].rotation.y = spin;
      layers[1].rotation.y = spin * 1.16;
      camera.position.set(x, y, z);
      camera.lookAt(0, 0, 0);
      caps.select(camera);
      try {
        layers.forEach((mesh, i) => checkCoverage(mesh, sources[i], camera, i === 0 ? 0.00142 : 0));
      } finally {
        caps.restore();
      }
      layers.forEach((mesh, i) => assert.equal(mesh.geometry, sources[i]));
    }
  });
}

test("相机换边和云层自转使用最新矩阵，连续相同画面复用索引", () => {
  const { layers, sources, camera, caps } = earth();
  caps.select(camera);
  const proxies = layers.map(mesh => mesh.geometry);
  const versions = () => proxies.map(geometry => geometry.index.version);
  const initial = versions();
  caps.restore();
  layers[0].rotation.y = 0.001;
  caps.select(camera);
  layers.forEach((mesh, i) => assert.equal(mesh.geometry, proxies[i]));
  assert.deepEqual(versions(), initial);
  caps.restore();
  layers[1].rotation.y = 0.15;
  caps.select(camera);
  assert.deepEqual(versions(), [initial[0], initial[1] + 1]);
  caps.restore();
  camera.position.z = -2;
  camera.rotation.y = Math.PI; // Deliberately leave matrixWorld stale.
  caps.select(camera);
  layers.forEach((mesh, i) => checkCoverage(mesh, sources[i], camera, i === 0 ? 0.00142 : 0));
  caps.restore();
});

test("相机近裁剪面逐层回退，双面、背面、隐藏和部分球面保持原几何", () => {
  const { layers, sources, camera, caps } = earth();
  camera.position.z = 1.011; // The highest summit crosses the near plane.
  caps.select(camera);
  layers.forEach((mesh, i) => assert.equal(mesh.geometry, sources[i]));
  camera.position.z = 1.0116; // Outside terrain but still cutting through the clouds.
  caps.select(camera);
  assert.notEqual(layers[0].geometry, sources[0]);
  assert.equal(layers[1].geometry, sources[1]);
  caps.restore();
  camera.position.z = 1.026;
  caps.select(camera);
  assert.notEqual(layers[0].geometry, sources[0]);
  assert.notEqual(layers[1].geometry, sources[1]);
  caps.restore();
  camera.position.z = 2;
  layers[0].material.side = THREE.DoubleSide;
  layers[1].material.side = THREE.BackSide;
  caps.select(camera);
  layers.forEach((mesh, i) => assert.equal(mesh.geometry, sources[i]));
  layers[0].material.side = THREE.FrontSide;
  layers[0].visible = false;
  caps.select(camera);
  layers.forEach((mesh, i) => assert.equal(mesh.geometry, sources[i]));
  const partial = new THREE.SphereGeometry(1, 16, 12, 0, Math.PI);
  const mesh = new THREE.Mesh(partial);
  new EarthVisibility(mesh).select(camera);
  assert.equal(mesh.geometry, partial);
});

test("处理中断时恢复全部球面，外部替换的几何不会被覆盖", () => {
  const { layers, sources, camera, caps } = earth();
  const update = layers[1].updateWorldMatrix;
  layers[1].updateWorldMatrix = () => { throw Error("interrupted"); };
  assert.throws(() => caps.select(camera), /interrupted/);
  layers.forEach((mesh, i) => assert.equal(mesh.geometry, sources[i]));
  layers[1].updateWorldMatrix = update;
  caps.select(camera);
  const replacement = new THREE.SphereGeometry();
  layers[0].geometry = replacement;
  caps.restore();
  assert.equal(layers[0].geometry, replacement);
  assert.equal(layers[1].geometry, sources[1]);
});

test("顶点属性只上传一次，仅绘制代理或也绘制过原球时释放源都能回收全部缓冲", () => {
  for (const order of [["proxy"], ["source", "proxy"], ["proxy", "source"]]) {
    const live = new Set();
    const attributes = WebGLAttributes({
      createBuffer() { const buffer = {}; live.add(buffer); return buffer; },
      deleteBuffer(buffer) { assert.ok(live.delete(buffer)); },
      bindBuffer() {}, bufferData() {},
    });
    const info = { memory: { geometries: 0 } };
    const geometries = WebGLGeometries({}, attributes, info, { releaseStatesOfGeometry() {} });
    const source = new THREE.SphereGeometry(1, 32, 16);
    const mesh = new THREE.Mesh(source), caps = new EarthVisibility(mesh);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200);
    camera.position.z = 2;
    caps.select(camera);
    const proxy = mesh.geometry;
    assert.notEqual(proxy.index, source.index);
    for (const name in source.attributes) assert.equal(proxy.attributes[name], source.attributes[name]);
    for (const id of order) {
      const geometry = geometries.get(mesh, id === "proxy" ? proxy : source);
      geometries.update(geometry);
      attributes.update(geometry.index, 1);
    }
    assert.equal(live.size, 3 + order.length);
    source.dispose();
    assert.equal(mesh.geometry, source);
    assert.equal(live.size, 0);
    assert.equal(info.memory.geometries, 0);
    caps.select(camera);
    assert.equal(mesh.geometry, source);
  }
});
