import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { EarthDetail } from "../src/earth-detail";

test("暂停近轨在慢速分块到达后完成淡入，再次静止时不重复绘制", async () => {
  const canvas = { dataset: {} } as HTMLCanvasElement;
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1));
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 1.16;
  const fallback = new THREE.Texture();
  const uploaded = new Set<THREE.Texture>(), released = new Set<THREE.Texture>();
  const pending: ((value: THREE.Texture) => void)[] = [];
  let dirty = true;
  const detail = new EarthDetail(fallback, () => new Promise(resolve => pending.push(resolve)),
    texture => released.add(texture), texture => { uploaded.add(texture); dirty = true; }, canvas);
  const blend = detail.uniforms.detailBlend.value as THREE.Vector4;
  expect(blend.toArray()).toEqual([0, 0, 0, 0]);
  let time = 0;
  function advance(seconds: number) {
    for (let frame = 0; frame < seconds * 60; frame++) {
      time += 1000 / 60;
      if (!dirty && !detail.needsStep(time)) continue;
      dirty = false;
      detail.update(globe, camera, true, 1 / 60, time);
    }
  }
  for (let i = 0; i < 4; i++) {
    advance(1);
    expect(pending).toHaveLength(1);
    expect(detail.needsStep(time)).toBe(false);
    pending.shift()!(new THREE.Texture());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(uploaded.size).toBe(i + 1);
  }
  advance(1);
  expect(blend.toArray()).toEqual([1, 1, 1, 1]);
  expect(canvas.dataset.earthDetailTiles).toBe("4");
  expect(detail.needsStep(time + 2_000)).toBe(false);
  detail.clearTiles();
  expect(released).toEqual(uploaded);
  expect(canvas.dataset.earthDetailTiles).toBe("0");
  expect(blend.toArray()).toEqual([0, 0, 0, 0]);
  // A response that arrives after descent must not resurrect the orbital cache.
  detail.update(globe, camera, true, 1 / 60, time);
  expect(pending).toHaveLength(1);
  detail.clearTiles();
  const late = new THREE.Texture();
  pending.shift()!(late);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(uploaded.has(late)).toBe(false);
  expect(released.has(late)).toBe(true);
  expect(detail.needsStep(time + 2_000)).toBe(false);
  detail.dispose();
  globe.geometry.dispose();
  globe.material.dispose();
  fallback.dispose();
});
