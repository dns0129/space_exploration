import { expect, test } from "@playwright/test";
import * as THREE from "three";
import { GroundScatter } from "../src/ground-scatter";
import { lightingQuality } from "../src/lighting-quality";
import { ShipDynamics } from "../src/ship-dynamics";
import { SurfaceScene } from "../src/surface-scene";
import { tidalLandingPoint } from "../src/tidal-worlds";

function field() {
  return {
    fieldEast: { value: new THREE.Vector3(1, 0, 0) },
    fieldNorth: { value: new THREE.Vector3(0, 0, -1) },
    groundCamera: { value: new THREE.Vector3(0, 2.2, 0) },
    groundSun: { value: new THREE.Vector3(1, 1, 0).normalize() },
    groundHorizonMap: { value: null },
    groundMapRotation: { value: new THREE.Matrix3() },
    groundMapReady: { value: 0 },
    groundMapBlend: { value: 1 },
    groundNightFloor: { value: 0.015 },
  };
}

// Three consecutive ground sections meet at two creases. The hidden first
// triangle pair would put every sample a metre above the rendered triangles.
function height(x: number, z: number) {
  return 0.19*x + 0.1*z + 0.18*Math.max(-z-7,0) - 0.36*Math.max(-z-12,0);
}
function strip(start: number, end: number) {
  const geometry = new THREE.BufferGeometry();
  const points: number[] = [];
  for (const offset of [1,0]) for (const z of [start,end]) for (const x of [-50,50])
    points.push(x, height(x,z) + offset, z);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points,3));
  geometry.setIndex([0,1,2,1,3,2,4,5,6,5,7,6]);
  geometry.setDrawRange(6,6);
  const mesh = new THREE.Mesh(geometry);
  mesh.position.set(0.85, -1.3, 0.73);
  geometry.translate(-mesh.position.x, -mesh.position.y, -mesh.position.z);
  return mesh;
}

test("碎片与接触阴影共用坡面支撑，重置原点与更换贴片不改变位置、朝向或颜色", () => {
  const uniforms = field();
  const scatter = new GroundScatter("mann", uniforms);
  const eye = new THREE.PerspectiveCamera(65,1.5,0.03,1e7);
  eye.position.copy(uniforms.groundCamera.value);
  eye.lookAt(0,0,-8);
  const anchor = new THREE.Vector3(0, 5_920_000, 0); // A polar landing.
  const patch = strip(50,-7), bridge = strip(-7,-12), globe = strip(-12,-50);
  const refresh = () => scatter.update(2,0,eye,anchor,globe,patch,bridge);
  const { chips, contacts } = scatter;
  const origin = new THREE.Vector3();
  const records = () => {
    const result: number[][] = [];
    const matrix = new THREE.Matrix4(), color = new THREE.Color(), pos = new THREE.Vector3();
    let maxError = 0, maxHeight = 0, maxWidth = 0;
    const sections = [0,0,0];
    for (let i=0; i<chips.count; i++) {
      chips.getMatrixAt(i,matrix);
      chips.getColorAt(i,color);
      pos.setFromMatrixPosition(matrix).add(origin);
      sections[pos.z > -7 ? 0 : pos.z > -12 ? 1 : 2]++;
      maxError = Math.max(maxError, Math.abs(pos.y - height(pos.x, pos.z)));
      maxWidth = Math.max(maxWidth, 2*new THREE.Vector3().setFromMatrixColumn(matrix,0).length());
      maxHeight = Math.max(maxHeight, new THREE.Vector3().setFromMatrixColumn(matrix,1).length());
      result.push([...matrix.setPosition(pos).elements, ...color.toArray()]);
    }
    expect(Math.min(...sections)).toBeGreaterThan(3);
    expect(maxError).toBeLessThan(0.00003);
    expect(maxHeight).toBeLessThan(0.044);
    expect(maxWidth).toBeLessThan(0.231);
    return result.sort((a,b) => a[12]-b[12]);
  };
  try {
    refresh();
    const initial = records();
    expect(contacts.instanceMatrix).toBe(chips.instanceMatrix);
    expect(contacts.count).toBe(chips.count);
    expect(chips.castShadow || contacts.castShadow).toBe(false);
    expect(chips.receiveShadow).toBe(true);
    const version = chips.instanceMatrix.version;
    for (let i=0;i<90;i++) refresh();
    expect(chips.instanceMatrix.version).toBe(version);
    const first = eye.quaternion.clone();
    eye.rotateY(0.05);
    refresh();
    expect(chips.instanceMatrix.version).toBe(version);
    eye.rotateY(Math.PI);
    refresh();
    expect(chips.instanceMatrix.version).toBeGreaterThan(version);
    eye.quaternion.copy(first);
    origin.set(32.125, 1.25, -2.375);
    anchor.add(origin);
    uniforms.groundCamera.value.sub(origin);
    for (const mesh of [patch, bridge, globe]) mesh.position.sub(origin);
    const old = patch.geometry;
    patch.geometry = old.clone();
    old.dispose();
    refresh();
    const rebased = records();
    expect(rebased.length).toBe(initial.length);
    let error = 0;
    for (let i=0;i<initial.length;i++) for (let j=0;j<19;j++)
      error = Math.max(error, Math.abs(initial[i][j]-rebased[i][j]));
    expect(error).toBeLessThan(0.00003);
    scatter.update(2,40,eye,anchor,globe,patch,bridge);
    expect(chips.visible || contacts.visible).toBe(false);
  } finally {
    scatter.dispose();
    for (const mesh of [patch,bridge,globe]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }
});

test("连续转身时只在视野外增删碎片，仰视空场不上传空缓冲", () => {
  const uniforms = field(), scatter = new GroundScatter("edmunds", uniforms);
  const eye = new THREE.PerspectiveCamera(60,1.6,0.03,1e5);
  eye.position.copy(uniforms.groundCamera.value);
  const anchor = new THREE.Vector3(0, 6_810_000, 0), patch = strip(50,-50);
  const update = (yaw: number, pitch: number) => {
    eye.rotation.set(pitch,yaw,0,"YXZ");
    eye.updateMatrixWorld();
    scatter.update(2,0,eye,anchor,patch,patch);
    const clip = new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(clip);
    const positions = new Map<number,THREE.Vector3>(), matrix = new THREE.Matrix4();
    for (let i=0;i<scatter.chips.count;++i) {
      scatter.chips.getMatrixAt(i,matrix);
      const pos = new THREE.Vector3().setFromMatrixPosition(matrix);
      positions.set(pos.x + pos.z * 137, pos);
    }
    return { frustum,positions };
  };
  try {
    let previous = update(0,-0.48), popped = 0, culled = 0;
    for (let i=1; i<=72; ++i) {
      const next = update(i*Math.PI/36,-0.48);
      for (const [id,pos] of previous.positions) if (!next.positions.has(id)) {
        ++culled;
        if (next.frustum.containsPoint(pos)) ++popped;
      }
      for (const [id,pos] of next.positions)
        if (!previous.positions.has(id) && previous.frustum.containsPoint(pos)) ++popped;
      previous = next;
    }
    expect(culled).toBeGreaterThan(300);
    expect(popped).toBe(0);
    const version = scatter.chips.instanceMatrix.version;
    expect(update(0,Math.PI/2).positions.size).toBe(0);
    expect(scatter.chips.instanceMatrix.version).toBe(version);
  } finally {
    scatter.dispose();
    patch.geometry.dispose();
    patch.material.dispose();
  }
});

test("停船时两批近地碎片可见，低档及米勒星不绘制，换星后释放实例和材质", () => {
  const surface = new SurfaceScene(), ship = new ShipDynamics();
  const camera = new THREE.PerspectiveCamera(58,1.5,0.03,3e7), source = new THREE.PointLight();
  const chips = () => surface.group.getObjectByName("ground-mineral-fragments") as THREE.InstancedMesh;
  const contacts = () => surface.group.getObjectByName("ground-mineral-contacts") as THREE.InstancedMesh;
  const update = () => surface.update(ship,camera,source);
  const visit = (id: "mann" | "edmunds" | "miller") => {
    expect(ship.placeOnSurface(id,tidalLandingPoint(id)!)).toBeNull();
    source.position.copy(ship.position).negate();
    const up = ship.environment.outward;
    camera.position.copy(ship.localPositionM).add(new THREE.Vector3(15,25.85,84.66).applyQuaternion(ship.orientation));
    camera.up.copy(up);
    camera.lookAt(ship.localPositionM.clone().addScaledVector(up,10));
    update();
  };
  let disposals = 0;
  try {
    surface.configureLighting(lightingQuality("standard"));
    visit("mann");
    expect(chips()).toBeUndefined();
    for (const body of ["mann","edmunds"] as const) {
      surface.configureLighting(lightingQuality("high"));
      visit(body);
      for (const quality of ["high","ultra"] as const) {
        surface.configureLighting(lightingQuality(quality));
        update();
        const emitted = chips().count * (chips().geometry.index!.count + contacts().geometry.index!.count)/3;
        expect(chips().count).toBeGreaterThan(50);
        expect(emitted).toBeLessThan(16_000);
        expect(chips().count).toBe(contacts().count);
      }
      for (const mesh of [chips(),contacts()]) {
        mesh.addEventListener("dispose", () => disposals++);
        mesh.geometry.addEventListener("dispose", () => disposals++);
        (mesh.material as THREE.Material).addEventListener("dispose", () => disposals++);
      }
      surface.configureLighting(lightingQuality("standard"));
      update();
      expect(chips().visible || contacts().visible).toBe(false);
    }
    surface.configureLighting(lightingQuality("ultra"));
    visit("miller");
    expect(chips()).toBeUndefined();
    expect(contacts()).toBeUndefined();
    expect(disposals).toBe(12);
  } finally { surface.dispose(); }
});
