import { isRenderQuality } from "./graphics-settings";
import "./style.css";
import { helpGuide, showHelpGuide } from "./help-guide";
import { watchSiteVersion } from "./site-version";
import { replaceGameRoute } from "./game-route";
import { FlightInterface, inputHint } from "./flight-ui";
import { GraphicsControls } from "./graphics-controls";
import { PanelLayout } from "./panel-layout";
import { StarMapInterface } from "./star-map";
import { MAP_SYSTEMS, mapPrimary } from "./star-map-data";
import type { MapSelection } from "./star-map-data";
import { SolarScene } from "./planet-scene";
import { tidalLandingPoint } from "./tidal-worlds";
import { surfaceMapLabel } from "./body-textures";
import type { SurfacePlacement, View } from "./planet-scene";
import { surfaceProfile } from "../shared/surface.mjs";
import { SOLAR_SYSTEM, PRIMARY_BODIES, EXPLORATION_BODIES, MOONS, CENTAURI_BODIES, BETELGEUSE_BODIES, ECHO_RIFT_BODIES, BLACK_HOLE_BODIES, BARNARD_BODIES, STAR_SYSTEMS, getBodySystem, getSystemGroup, getBody, isBodyId } from "./solar-system";
import type { BodyId, Layer } from "./solar-system";

const icons: Record<string, string> = {
  orbit:
    '<ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-35 12 12)"/><circle cx="12" cy="12" r="4"/><path d="m20 4 1 1"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 7h14M5 17h14"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  reset: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 8a2.5 2.5 0 1 1 4 2l-1.5 1.5V13m0 3v.01"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  moon: '<path d="M20 13a8 8 0 0 1-9-9 9 9 0 1 0 9 9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  settings:
    '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  camera: '<path d="M4 6h4l2-3h4l2 3h4v14H4z"/><circle cx="12" cy="13" r="4"/>',
  ship: '<path d="m12 3 4 8 5 6-7-2-2 6-2-6-7 2 5-6z"/>',
  person: '<circle cx="12" cy="5" r="3"/><path d="M8 21v-7H5v-3l4-2h6l4 2v3h-3v7m-4-6v6"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16h18M9 4v12M15 4v12"/><path d="M10 10a5 5 0 0 1 8 3"/>',
};
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const publicSite = import.meta.env.VITE_PUBLIC_SITE === "true";
const readMapRoute = (): (MapSelection & { focus?: BodyId }) | undefined => {
  const params = new URLSearchParams(location.hash.slice(1));
  const value = params.get("map");
  const group = MAP_SYSTEMS.find(system => system.id === value)?.id;
  if (!group && value !== "galaxy") return undefined;
  const orbit = params.get("orbit");
  const parent = orbit && isBodyId(orbit) && getSystemGroup(orbit) === group
    && !getBody(orbit).parentId ? orbit : undefined;
  // A moon is selectable only inside its own planet's orbit. A system-wide
  // focus must be a top-level object of that same system.
  const focus = params.get("focus");
  return { group: group ?? "solar", galaxy: value === "galaxy", parent,
    focus: focus && isBodyId(focus) && getSystemGroup(focus) === group
      && getBody(focus).parentId === parent ? focus : undefined };
};
const initialMapRoute = readMapRoute();

document.querySelector<HTMLDivElement>("#app")!.innerHTML = `
  <div class="observatory">
    <header class="header">
      <a class="brand" href="${publicSite ? `${import.meta.env.BASE_URL}index.html` : "#planet=earth"}" aria-label="${publicSite ? "星际探索首页" : "远航首页"}">${icon("orbit")}<span>${publicSite ? "星际探索" : "远航"} <b>VOYAGER</b></span></a>
      <nav class="main-nav" aria-label="主导航"><button id="mode-observe" class="nav-active" aria-pressed="true">星图</button><button id="mode-flight" class="scene-control" aria-pressed="false" disabled>自由航行</button></nav>
      <div class="header-tools"><button class="icon-button scene-control" data-open-graphics aria-label="画质设置" title="画质设置" disabled>${icon("settings")}</button><span class="connection"><i></i><span id="connection-text">正在连接观测站</span></span><button class="icon-button scene-control" id="bridge-earth-shot" aria-label="地球舷窗镜头" title="地球舷窗镜头 · Enter 保存照片 · P/Esc 或双击退出" disabled>${icon("window")}</button><button class="icon-button scene-control" id="photo-mode" aria-label="摄影模式" aria-pressed="false" title="摄影模式（P）· Enter 保存照片 · Esc 或双击画面退出" disabled>${icon("camera")}</button><button class="icon-button" id="help" aria-label="操作指南" title="操作指南（H）">${icon("help")}</button></div>
    </header>

    <nav class="planet-rail" aria-label="太阳系天体">
      <span class="rail-label">SOLAR<br>SYSTEM</span>
      ${[...PRIMARY_BODIES, ...EXPLORATION_BODIES, ...CENTAURI_BODIES, ...BETELGEUSE_BODIES, ...ECHO_RIFT_BODIES, ...BLACK_HOLE_BODIES, ...BARNARD_BODIES].map((planet, index) => `<button data-body="${planet.id}" class="planet-item ${planet.id === "earth" ? "active" : ""}" style="--planet-color:${planet.color}" aria-label="${planet.name}，${planet.id === "earth" ? "当前观测天体" : "切换观测"}" ${planet.id === "earth" ? 'aria-current="page"' : ""} title="${planet.name} · ${planet.english}"><span class="planet-dot ${planet.id}"></span><span class="planet-name">${planet.id === "ceres" ? "小行星带" : planet.id === "earth-station" ? "星舰" : planet.name}</span><span class="planet-order">${String(index).padStart(2, "0")}</span></button>`).join("")}
      <span class="rail-progress"><b>${SOLAR_SYSTEM.length}</b> / ${SOLAR_SYSTEM.length}</span>
    </nav>

    <div class="destination-selectors"><label class="system-navigation">恒星系统 <select id="star-system" class="scene-control" aria-label="恒星系统" disabled><option value="solar">太阳系</option><option value="alpha-centauri">半人马座 α</option><option value="betelgeuse">参宿四</option><option value="barnard">巴纳德星</option><option value="echo-rift">回声裂隙 · 虚构</option><option value="black-hole">黑洞星系 · 暗渊</option></select></label>
    <label class="satellite-navigation">卫星导航 <select id="satellite-target" class="scene-control" aria-label="卫星导航" disabled><option value="">选择卫星</option>${["earth", "jupiter", "saturn", "uranus", "neptune"].map(parent => `<optgroup label="${getBody(parent as BodyId).name}系统">${MOONS.filter(moon => moon.parentId === parent).map(moon => `<option value="${moon.id}">${moon.name} · ${moon.english}</option>`).join("")}</optgroup>`).join("")}</select></label></div>
    <main class="main">
      <aside class="planet-info" aria-label="地球信息">
        <div class="eyebrow"><span class="tiny-line"></span>我们的蓝色家园</div>
        <h1>地球<span>EARTH</span></h1>
        <div class="planet-tags"><span>岩石行星</span><span>宜居带</span></div>
        <p class="description">在浩瀚宇宙中，<br>一颗承载生命的蓝色星球。<br>你的星际旅程，从这里开始。</p>
        <dl class="facts"><div><dt>平均半径</dt><dd>6,371 <small>km</small></dd></div><div><dt>距太阳</dt><dd>1.496 <small>亿 km</small></dd></div><div><dt>公转周期</dt><dd>365.25 <small>天</small></dd></div><div><dt>地轴倾角</dt><dd>23.44<small>°</small></dd></div></dl>
        <button class="primary-button scene-control" data-view="close" disabled>进入近地轨道 ${icon("arrow")}</button>
        <span class="milestone">FIRST DESTINATION <i></i> 第 01 站</span>
      </aside>

      <section class="space-stage" id="space-stage" aria-label="地球观测场景">
        <div class="canvas-host" id="canvas-host"></div>
        <div class="scene-coordinate top-coordinate"><span>SECTOR 001</span><span>太阳系 · 地球</span></div>
        <div class="sun-label">${icon("sun")}<span>太阳光方向</span><i></i></div>
        <div class="scene-coordinate earth-caption"><i></i><span>TERRA / SOL III</span></div>
        <div class="reticle reticle-top"></div><div class="reticle reticle-bottom"></div>
        <div class="loading-overlay" id="loading-overlay" role="status" aria-live="polite"><div class="loader-orbit"></div><span id="loading-text">正在展开地球 · 0%</span><div class="loading-track"><i id="loading-progress"></i></div><small>准备高清地表与云层</small></div>
        <div class="error-panel" id="error-panel" role="alert" hidden><span class="eyebrow">观测暂时中断</span><h2>暂时无法打开地球场景</h2><p id="error-message"></p><button class="primary-button" id="retry">重新加载 ${icon("reset")}</button></div>
      </section>

      <div class="viewport-tools" aria-label="视角工具"><button class="icon-button scene-control" id="zoom-in" aria-label="放大" title="放大（+）" disabled>${icon("plus")}</button><button class="icon-button scene-control" id="zoom-out" aria-label="缩小" title="缩小（−）" disabled>${icon("minus")}</button><span class="tool-divider"></span><button class="icon-button scene-control" id="reset" aria-label="重置视角" title="重置视角（R）" disabled>${icon("reset")}</button><button class="icon-button" id="fullscreen" aria-label="全屏" title="全屏">${icon("expand")}</button></div>
      <div class="altitude"><span>观测高度</span><strong id="altitude">— <small>km</small></strong><span class="altitude-line"></span></div>
      <div class="interaction-hint"><span class="mouse-icon"></span> 拖动环绕 <i>·</i> 滚轮缩放 <i>·</i> <kbd>空格</kbd> 暂停自转</div>
      <button class="mobile-settings" id="mobile-settings" aria-controls="control-panel" aria-expanded="false">${icon("settings")} 观测设置</button>

      <section class="surface-placement" aria-label="地表放置">
        <div class="surface-placement-tools"><span class="control-label">地表放置</span><button id="place-ship" aria-pressed="false" disabled>${icon("ship")} 放置飞船</button><button id="place-person" aria-pressed="false" disabled>${icon("person")} 放置人物</button></div>
        <p id="surface-availability">选择对象，再点击星球上的位置</p>
        <div id="placement-hint" role="status" hidden><span id="placement-message"></span><button id="cancel-placement">取消 <kbd>Esc</kbd></button></div>
      </section>

      <section class="control-panel" id="control-panel" aria-label="观测设置">
        <div class="control-group views"><span class="control-label">观测视角 <small>VIEWPOINT</small></span><div class="segmented"><button class="scene-control selected" data-view="overview" aria-pressed="true" disabled>${icon("globe")} 全景</button><button class="scene-control" data-view="close" aria-pressed="false" disabled>${icon("compass")} 近地</button><button class="scene-control" data-view="night" aria-pressed="false" disabled>${icon("moon")} 夜景</button></div></div>
        <div class="control-group layers"><span class="control-label">画面图层 <small>LAYERS</small></span><div class="layer-switches"><button class="switch scene-control" role="switch" aria-checked="true" data-layer="clouds" disabled><span>云层</span><i></i></button><button class="switch scene-control" role="switch" aria-checked="true" data-layer="atmosphere" disabled><span>大气</span><i></i></button><button class="switch scene-control" role="switch" aria-checked="true" data-layer="stars" disabled><span>星空</span><i></i></button><button class="switch scene-control" role="switch" aria-checked="true" data-layer="rings" hidden disabled><span>环系</span><i></i></button></div></div>
        <div class="control-group rotation"><span class="control-label">星球自转 <small>ROTATION</small></span><div class="rotation-controls"><button class="icon-button scene-control" id="pause" aria-label="暂停自转" aria-pressed="false" disabled>${icon("pause")}</button><label class="speed-label" for="speed">演示速度</label><select class="scene-control" id="speed" aria-label="自转演示速度" disabled><option value="0.25">0.25×</option><option value="1" selected>1×</option><option value="5">5×</option><option value="10">10×</option></select></div></div>
        <div class="control-group quality"><label class="control-label" for="quality">渲染画质 <small>QUALITY</small></label><select class="scene-control" id="quality" disabled><option value="ultra">超清</option><option value="high">高清</option><option value="standard">标准</option><option value="custom" disabled>自定义</option></select></div>
      </section>
    </main>

    <footer class="footer"><span><i></i><span id="render-status">准备观测系统</span></span><span class="footer-center">探索，始于仰望。</span><span>离舱探索 · 阶段 06 <b>V 0.6</b></span></footer>
    <div class="toast" id="toast" role="status" aria-live="polite"></div>

    ${helpGuide(icon("close"))}
  </div>
`;

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;
const readBodyHash = (): BodyId => {
  const value =
    new URLSearchParams(window.location.hash.slice(1)).get("planet") ?? "earth";
  return isBodyId(value) ? value : "earth";
};
const state = {
  ready: false,
  mode: "observe" as "observe" | "flight",
  body: initialMapRoute && initialMapRoute.group !== "solar"
    ? mapPrimary(initialMapRoute.group) : readBodyHash(),
  paused: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  view: "overview" as View,
  layers: { clouds: true, atmosphere: true, stars: true, rings: true },
  placement: null as SurfacePlacement["kind"] | null,
  photoMode: false,
};
let scene: SolarScene | undefined;
let requestVersion = 0;
let toastTimer: ReturnType<typeof setTimeout>;
let photoReturnFocus: HTMLElement | null = null;
let pendingPhoto: { exitRequested: boolean } | undefined;
const toast = (message: string) => {
  $("#toast").textContent = message;
  $("#toast").classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("visible"), 2400);
};

let panelLayout: PanelLayout | undefined;
let starMap: StarMapInterface | undefined;
const flight = new FlightInterface(toast, (active, target) => {
  if (active) starMap?.close();
  cancelPlacement();
  state.mode = active ? "flight" : "observe";
  if (target) {
    state.body = target;
    updateBodyInfo(target);
  }
  $(".observatory").classList.toggle("flight-mode", active);
  panelLayout?.setMode(active);
  $("#mode-flight").classList.toggle("nav-active", active);
  $("#mode-observe").classList.toggle("nav-active", !active);
  $("#mode-flight").setAttribute("aria-pressed", String(active));
  $("#mode-observe").setAttribute("aria-pressed", String(!active));
  $("#canvas-host").dataset.mode = state.mode;
  if (active) {
    $("#connection-text").textContent = "远航号 · 驾驶在线";
    $("#render-status").textContent = "多恒星系统 · 8K / 4K 银河全景";
  }
  updatePlacementControls();
});
panelLayout = new PanelLayout(bounds => flight.setViewBounds(bounds));
new GraphicsControls(() => scene?.retryTextureQuality());
starMap = new StarMapInterface(() => scene, id => void start(id), id => {
  starMap?.close();
  state.body = id;
  updateBodyInfo(id);
  $<HTMLButtonElement>("#mode-flight").click();
}, landFromMap);

function landFromMap(id: BodyId) {
  if (!scene || !state.ready || flight.active || !surfaceProfile(id).solid) return;
  const normal = tidalLandingPoint(id);
  if (!normal) return;
  starMap?.close();
  state.body = id;
  updateBodyInfo(id);
  state.placement = "ship";
  void placeOnSurface(normal);
}
$("#return-star-map").addEventListener("click", () => {
  if (!state.ready || flight.active || starMap?.active) return;
  returnToBodyMap();
});

function returnToBodyMap() {
  cancelPlacement();
  starMap?.open({
    group: getSystemGroup(state.body),
    parent: getBody(state.body).parentId ?? (starMap.selection.parent === state.body ? state.body : undefined),
  }, state.body);
}

function updatePlacementControls() {
  const solid = surfaceProfile(state.body).solid;
  for (const kind of ["ship", "person"] as const) {
    const button = $<HTMLButtonElement>(`#place-${kind}`);
    button.disabled = !state.ready || state.mode !== "observe" || !solid;
    button.setAttribute("aria-pressed", String(state.placement === kind));
  }
  $("#surface-availability").textContent = solid
    ? "选择对象，再点击星球上的位置"
    : surfaceProfile(state.body).landingReason ?? "当前天体没有可放置的固体地表";
  $("#surface-availability").hidden = state.placement !== null;
  $("#placement-hint").hidden = state.placement === null;
}

function cancelPlacement() {
  state.placement = null;
  delete $("#canvas-host").dataset.placement;
  updatePlacementControls();
}

// A keyboard or touch exit can arrive before the next animation frame.
// Keep the composition (including the bridge viewpoint) until readback.
function togglePhotoMode(restoreFocus = true) {
  if (state.photoMode && pendingPhoto) {
    pendingPhoto.exitRequested = true;
    return;
  }
  setPhotoMode(!state.photoMode, restoreFocus);
}

function setPhotoMode(active: boolean, restoreFocus = true) {
  if (active && (!state.ready || !scene)) return;
  if (state.photoMode === active) return;
  if (active) {
    cancelPlacement();
    // Keyboard activation returns to its control. A pointer click should leave
    // Space available to the scene (brake, jump or toggle orbital motion).
    photoReturnFocus = restoreFocus && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach(dialog => dialog.close());
    clearTimeout(toastTimer);
    $("#toast").classList.remove("visible");
  }
  lastPhotoTap = null;
  // A forced exit on navigation or renderer failure invalidates the download.
  if (!active) pendingPhoto = undefined;
  scene?.mapView?.cancelPick();
  state.photoMode = active;
  $(".observatory").classList.toggle("photo-mode", active);
  document.body.classList.toggle("photo-mode", active);
  $("#photo-mode").setAttribute("aria-pressed", String(active));
  scene?.setPhotoMode(active);
  if (!active) flight.returnFromBridgeEarthShot();
  const canvas = document.querySelector<HTMLCanvasElement>("#canvas-host canvas");
  if (active && canvas) {
    canvas.tabIndex = 0;
    canvas.focus({ preventScroll: true });
  } else if (!active) {
    canvas?.removeAttribute("tabindex");
    photoReturnFocus?.focus({ preventScroll: true });
    photoReturnFocus = null;
  }
}

async function savePhoto() {
  if (!state.photoMode || !scene || pendingPhoto) return;
  const request = { exitRequested: false };
  const subject = starMap?.active ? starMap.target : state.body;
  pendingPhoto = request;
  try {
    const blob = await scene.capturePhoto();
    if (pendingPhoto !== request) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `VOYAGER-${subject}-${Date.now()}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch {
    if (pendingPhoto !== request) return;
    setPhotoMode(false);
    toast("照片保存失败，请重试或使用系统截图");
  } finally {
    if (pendingPhoto === request) {
      pendingPhoto = undefined;
      if (request.exitRequested) setPhotoMode(false);
    }
  }
}

function updatePause() {
  const blackHole = getBody(state.body).kind === "black-hole";
  const weather = !blackHole && getBody(state.body).systemId === "black-hole";
  const motion = blackHole ? "光带流动" : weather ? "云层流动" : "自转";
  const button = $("#pause");
  button.innerHTML = icon(state.paused ? "play" : "pause");
  button.setAttribute("aria-label", `${state.paused ? "继续" : "暂停"}${motion}`);
  $(".rotation .control-label").innerHTML = blackHole ? "光带流动 <small>FLOW</small>" : weather ? "云层流动 <small>WEATHER</small>" : "星球自转 <small>ROTATION</small>";
  $("#speed").setAttribute("aria-label", `${motion}演示速度`);
  $(".interaction-hint").innerHTML = `<span class="mouse-icon"></span> 拖动环绕 <i>·</i> 滚轮缩放 <i>·</i> <kbd>空格</kbd> 暂停${motion}`;
  button.setAttribute("aria-pressed", String(state.paused));
  scene?.setPaused(state.paused);
}

function selectView(view: View) {
  state.view = view;
  scene?.setView(view);
  document
    .querySelectorAll<HTMLButtonElement>("[data-view]")
    .forEach((button) => {
      button.classList.toggle("selected", button.dataset.view === view);
      button.setAttribute("aria-pressed", String(button.dataset.view === view));
    });
}

function setControlsReady(ready: boolean) {
  state.ready = ready;
  scene?.setLoadingView(!ready);
  document
    .querySelectorAll<HTMLButtonElement | HTMLSelectElement>(".scene-control")
    .forEach((element) => {
      element.disabled = !ready;
    });
  updatePlacementControls();
}

function syncDestinationSelectors(id: BodyId) {
  $<HTMLSelectElement>("#star-system").value = getSystemGroup(id);
  $<HTMLSelectElement>("#satellite-target").value = MOONS.some(moon => moon.id === id) ? id : "";
}

function updateBodyInfo(id: BodyId, preserveRoute = false) {
  const body = getBody(id);
  const system = getBodySystem(body), group = getSystemGroup(id);
  const isStar = id === "sun" || body.kind === "star";
  $(".planet-info").dataset.systemGroup = group;
  $(".planet-info").dataset.body = id;
  syncDestinationSelectors(id);
  $(".satellite-navigation").hidden = group !== "solar";
  $(".planet-rail").setAttribute("aria-label", `${system.name}天体`);
  $(".rail-label").innerHTML = group === "solar" ? "SOLAR<br>SYSTEM" : group === "betelgeuse" ? "BETEL<br>GEUSE" : group === "barnard" ? "BARNARD<br>SYSTEM" : group === "black-hole" ? "BLACK<br>HOLE" : group === "echo-rift" ? "ECHO<br>RIFT" : "ALPHA<br>CENTAURI";
  const destinations = SOLAR_SYSTEM.filter(item => getSystemGroup(item.id) === group).length;
  $(".rail-progress").innerHTML = `<b>${destinations}</b> / ${destinations}`;
  const number = SOLAR_SYSTEM.findIndex((item) => item.id === id);
  const format = (value: number, decimals = 2) =>
    value.toLocaleString("zh-CN", { maximumFractionDigits: decimals });
  $(".planet-info").setAttribute("aria-label", `${body.name}信息`);
  $(".planet-info .eyebrow").innerHTML =
    `<span class="tiny-line"></span>${id === "earth" ? "我们的蓝色家园" : body.tags[1]}`;
  $(".planet-info h1").innerHTML = `${id === "ceres" ? "小行星带" : body.name}<span>${body.english}</span>`;
  $(".planet-tags").innerHTML = body.tags
    .map((tag) => `<span>${tag}</span>`)
    .join("");
  $(".description").innerHTML = body.description;
  const facts = [
    [body.radiusConceptual ? "半径 · 概念值" : id === "echo-pulsar" ? "视觉半径 · 艺术放大" : ["ruin", "shard"].includes(id) ? "残骸视觉包络" : "平均半径", format(body.radiusKm, 0), "km"],
    isStar
      ? ["表面温度", format(body.temperatureK ?? 5772, 0), "K"]
      : body.parentId
        ? [`距${getBody(body.parentId).name}中心`, format(body.orbitRadiusKm!, 0), "km"]
        : body.hostStarId
          ? [`距${getBody(body.hostStarId).name}`, format(body.orbitRadiusKm! / 149597870.7, 4), "AU"]
          : ["距太阳", format(body.distanceFromSunMillionKm / 100, 3), "亿 km"],
    isStar
      ? ["光谱类型", body.spectralType ?? "G2V", ""]
      : [
          "公转周期",
          format(
            body.orbitalPeriodDays > 730
              ? body.orbitalPeriodDays / 365.25
              : body.orbitalPeriodDays,
          ),
          body.orbitalPeriodDays > 730 ? "年" : "天",
        ],
    body.systemId && body.systemId !== "solar"
      ? isStar ? ["距太阳", format(Math.hypot(...system.positionLy), 3), "光年"]
        : body.minimumMassEarth != null ? ["最低质量 · m sin i", format(body.minimumMassEarth, 3), "M⊕"] : ["地表模型", "探索示意", ""]
      : ["地轴倾角", format(body.axialTiltDeg), "°"],
  ];
  if (body.kind === "black-hole") facts.splice(0, 4, ["阴影视觉半径", format(body.radiusKm, 0), "km"], ["渲染模型", "三维盘面 / 透镜艺术近似", ""], ["地表登陆", "不可登陆", ""], ["安全屏障", "6 倍阴影半径", ""]);
  if (body.systemId === "black-hole" && body.kind === "planet") {
    facts[1] = ["距暗渊中心", format(body.orbitRadiusKm!, 0), "km"];
    facts[3] = ["地表重力 · 虚构", format(surfaceProfile(id).gravity), "m/s²"];
  }
  if (body.kind === "station") facts.splice(0, 4, ["设施跨度", format(body.radiusKm * 2, 0), "km"], ["轨道高度", format((body.orbitRadiusKm ?? 0) - 6371, 0), "km"], ["舰内设施", "驾驶室 / 观测舱", ""], ["停泊与探索", "L 停泊 · WASD 行走", ""]);
  $(".facts").innerHTML = facts
    .map(
      ([label, value, unit]) =>
        `<div><dt>${label}</dt><dd>${value} <small>${unit}</small></dd></div>`,
    )
    .join("");
  $(".planet-info .primary-button").innerHTML =
    `${id === "earth" ? "进入近地轨道" : `近距离观测${body.name}`} ${icon("arrow")}`;
  $(".milestone").innerHTML =
    `DESTINATION ${String(number).padStart(2, "0")} <i></i> ${id === "sun" ? "太阳系中心" : `第 ${String(number).padStart(2, "0")} 站`}`;
  $("#space-stage").setAttribute("aria-label", `${body.name}观测场景`);
  $(".top-coordinate").innerHTML =
    `<span>SECTOR ${String(number).padStart(3, "0")}</span><span>${system.name} · ${body.name}</span>`;
  $(".earth-caption").innerHTML = `<i></i><span>${body.caption}</span>`;
  $(".sun-label").hidden = isStar || body.kind === "black-hole";
  $(".sun-label span").textContent = body.systemId === "black-hole" ? "吸积盘光照方向" : body.hostStarId ? `${getBody(body.hostStarId).name}光方向` : "太阳光方向";
  $("#error-panel h2").textContent = `暂时无法打开${body.name}场景`;
  const nightButton = $('[data-view="night"]');
  nightButton.hidden = isStar;
  nightButton.innerHTML = `${icon("moon")} ${body.kind === "black-hole" ? "侧观" : id === "earth" ? "夜景" : "背光"}`;
  $('.segmented [data-view="close"]').innerHTML =
    `${icon("compass")} ${id === "earth" ? "近地" : "近观"}`;
  document
    .querySelectorAll<HTMLButtonElement>("[data-layer]")
    .forEach((button) => {
      const layer = button.dataset.layer as Layer;
      button.hidden = !body.layers.includes(layer);
      button.querySelector("span")!.textContent =
        layer === "atmosphere"
          ? isStar
            ? "日冕"
            : "大气"
          : ({ clouds: "云层", stars: "星空", rings: "环系" } as const)[layer];
      button.setAttribute("aria-checked", String(state.layers[layer]));
    });
  document
    .querySelectorAll<HTMLButtonElement>("button[data-body]")
    .forEach((button) => {
      button.hidden = getSystemGroup(button.dataset.body as BodyId) !== group;
      const selected = button.dataset.body === id;
      button.classList.toggle("active", selected);
      const name = getBody(button.dataset.body as BodyId).name;
      button.setAttribute(
        "aria-label",
        `${name}，${selected ? "当前观测天体" : "切换观测"}`,
      );
      if (selected) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  $("#altitude").innerHTML = "— <small>km</small>";
  const activeButton = document.querySelector<HTMLButtonElement>(".planet-rail .planet-item.active");
  const bodyStrip = activeButton?.parentElement;
  if (activeButton && bodyStrip) bodyStrip.scrollLeft = activeButton.offsetLeft - bodyStrip.clientWidth / 2 + activeButton.offsetWidth / 2;
  document.title = `远航 VOYAGER · ${body.name}观测站`;
  updatePlacementControls();
  if (!preserveRoute) replaceGameRoute(`#planet=${id}`, state.mode);
}

function showError(message: string) {
  starMap?.close();
  setPhotoMode(false);
  cancelPlacement();
  flight.stop();
  ++requestVersion;
  setControlsReady(false);
  delete $("#canvas-host").dataset.ready;
  delete $("#canvas-host").dataset.body;
  $("#loading-overlay").hidden = true;
  $("#error-panel").hidden = false;
  $("#error-message").textContent = message;
  $("#connection-text").textContent = "观测站离线";
  $("#render-status").textContent = "场景加载失败";
  scene?.dispose();
  scene = undefined;
}

async function start(id: BodyId = state.body, navigationOnly = false) {
  starMap?.close();
  setPhotoMode(false);
  cancelPlacement();
  flight.stop();
  const version = ++requestVersion;
  state.body = id;
  state.view = "overview";
  updateBodyInfo(id, navigationOnly);
  setControlsReady(false);
  delete $("#canvas-host").dataset.ready;
  delete $("#canvas-host").dataset.body;
  $("#error-panel").hidden = true;
  $("#loading-overlay").hidden = false;
  $("#loading-progress").style.width = "0%";
  $("#loading-text").textContent = navigationOnly ? "正在展开航区" : `正在展开${getBody(id).name} · 0%`;
  $("#loading-overlay small").textContent = navigationOnly ? "准备银河背景与导航"
    : id === "earth" ? "准备高清地表与云层" : "准备天体模型与材质";
  $("#connection-text").textContent = "正在切换观测天体";
  try {
    const initialScene = !scene;
    scene ??= new SolarScene(
      $("#canvas-host"),
      ({ altitudeKm }) => {
        if (state.ready)
          $("#altitude").innerHTML =
            `${Math.round(altitudeKm).toLocaleString("zh-CN")} <small>km</small>`;
      },
      showError,
    );
    if (initialScene) scene.setLoadingView(true);
    const shown = navigationOnly ? await scene.prepareNavigation(publicSite) : await scene.selectBody(id, (percent) => {
      if (version !== requestVersion) return;
      $("#loading-text").textContent =
        `正在展开${getBody(id).name} · ${percent}%`;
      $("#loading-progress").style.width = `${percent}%`;
    });
    if (!shown || version !== requestVersion) return;
    updatePause();
    for (const [layer, visible] of Object.entries(state.layers))
      scene.setLayer(layer as Layer, visible);
    scene.setSpeed(Number($<HTMLSelectElement>("#speed").value));
    if (!navigationOnly) selectView("overview");
    setControlsReady(true);
    $("#loading-overlay").hidden = true;
    $("#connection-text").textContent = `${getBody(id).name}观测在线`;
    $("#render-status").textContent = `${surfaceMapLabel(id)} · 实时 3D 渲染`;
    if (!navigationOnly && id === "earth" && $("#canvas-host canvas").dataset.earthFallback === "true")
      toast("高清地球贴图未能完整加载，已使用 2K。可在画质设置中重试。");
    $("#canvas-host").dataset.ready = "true";
    $("#canvas-host").dataset.body = id;
    return true;
  } catch (error) {
    if (version !== requestVersion) return;
    console.error("Celestial scene initialization failed:", error);
    showError(
      error instanceof Error && /WebGL|context/i.test(error.message)
        ? "当前浏览器无法启用 WebGL 2。请使用支持硬件加速的现代浏览器，并开启图形加速后重试。"
        : id === "earth"
          ? "高清贴图未能完整加载。请检查连接后重新加载场景，也可先观测其他天体。"
          : "天体模型未能完成初始化，请重新加载场景。",
    );
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((button) =>
  button.addEventListener("click", () => {
    if (state.ready) selectView(button.dataset.view as View);
  }),
);
function chooseDestination(id: BodyId) {
  if (state.mode === "flight") {
    if (!flight.target(id)) {
      // Native selects change value before firing their change event.
      syncDestinationSelectors(state.body);
      return;
    }
    state.body = id;
    updateBodyInfo(id);
  } else if (id === state.body && state.ready && !starMap?.active) selectView("overview");
  else void start(id);
}
document.querySelectorAll<HTMLButtonElement>("button[data-body]").forEach(button =>
  button.addEventListener("click", () => chooseDestination(button.dataset.body as BodyId)),
);
$("#star-system").addEventListener("change", (event) => {
  const group = (event.target as HTMLSelectElement).value;
  const id: BodyId = group === "solar" ? "earth" : STAR_SYSTEMS.find(system => system.groupId === group)!.primaryStar as BodyId;
  chooseDestination(id);
});
$("#satellite-target").addEventListener("change", (event) => {
  const id = (event.target as HTMLSelectElement).value;
  if (isBodyId(id)) chooseDestination(id);
  else syncDestinationSelectors(state.body);
});
$(".brand").addEventListener("click", (event) => {
  if (publicSite) return;
  event.preventDefault();
  chooseDestination("earth");
});
document.querySelectorAll<HTMLButtonElement>("[data-layer]").forEach((button) =>
  button.addEventListener("click", () => {
    const layer = button.dataset.layer as Layer;
    state.layers[layer] = !state.layers[layer];
    button.setAttribute("aria-checked", String(state.layers[layer]));
    scene?.setLayer(layer, state.layers[layer]);
  }),
);
$("#pause").addEventListener("click", () => {
  state.paused = !state.paused;
  updatePause();
});
$("#speed").addEventListener("change", () =>
  scene?.setSpeed(Number($<HTMLSelectElement>("#speed").value)),
);
$("#quality").addEventListener("change", () => {
  const quality = $<HTMLSelectElement>("#quality").value;
  if (!isRenderQuality(quality)) return;
  scene?.setQuality(quality);
  toast(quality === "ultra" ? "已切换超清画质，按设备能力加载高分辨率纹理" : quality === "high" ? "已切换高清画质" : "已切换标准画质，降低渲染负载");
});
$("#zoom-in").addEventListener("click", () => scene?.zoom(0.85));
$("#zoom-out").addEventListener("click", () => scene?.zoom(1.15));
$("#reset").addEventListener("click", () => selectView("overview"));
$("#retry").addEventListener("click", () => void restoreRoute());
function openHelp() {
  if (flight.active) flight.pause(true);
  showHelpGuide($<HTMLDialogElement>("#help-dialog"), !flight.active ? "observe" : scene?.walking ? "walk" : "flight");
}
$("#help").addEventListener("click", openHelp);
$("#help-dialog").addEventListener("click", (event) => {
  if (event.target === event.currentTarget)
    $<HTMLDialogElement>("#help-dialog").close();
});
$("#fullscreen").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast("当前浏览器不支持全屏模式");
  }
});
$("#mobile-settings").addEventListener("click", () => {
  panelLayout?.toggleSettings();
});
$("#photo-mode").addEventListener("click", event => togglePhotoMode(event.detail === 0));
$("#bridge-earth-shot").addEventListener("click", async event => {
  if (!state.ready || !scene) return;
  if (!flight.active) {
    bridgeShotPending = true;
    $<HTMLButtonElement>("#mode-flight").click();
    return;
  }
  const activeScene = scene, version = requestVersion;
  try { await activeScene.prepareBridgeEarthShot(); }
  catch { toast('地球镜头资源加载失败，请检查连接后重试'); return; }
  if (scene !== activeScene || requestVersion !== version || !flight.active) return;
  const error = flight.showBridgeEarthShot();
  if (error) toast(error);
  else setPhotoMode(true, event.detail === 0);
});
for (const kind of ["ship", "person"] as const) {
  $(`#place-${kind}`).addEventListener("click", () => {
    if (!state.ready || state.mode !== "observe" || !surfaceProfile(state.body).solid) return;
    if (state.placement === kind) { cancelPlacement(); return; }
    state.placement = kind;
    $("#canvas-host").dataset.placement = kind;
    $("#placement-message").textContent = `点击星球地表，${kind === "ship" ? "停放飞船" : "开始人物探索"}`;
    panelLayout?.closeSettings();
    updatePlacementControls();
  });
}
$("#cancel-placement").addEventListener("click", cancelPlacement);

async function placeOnSurface(normal: SurfacePlacement["normal"]) {
  if (!scene || !state.ready || !state.placement) return;
  const placement: SurfacePlacement = { kind: state.placement, normal };
  cancelPlacement();
  const version = ++requestVersion;
  setControlsReady(false);
  $("#loading-overlay").hidden = false;
  $("#loading-overlay small").textContent = "准备地表与探索模型";
  $("#loading-progress").style.width = "0%";
  $("#loading-text").textContent = `正在抵达${getBody(state.body).name}`;
  try {
    const ready = await flight.launch(scene, state.body, (percent) => {
      if (version !== requestVersion) return;
      $("#loading-text").textContent = `正在放置${placement.kind === "ship" ? "飞船" : "人物"} · ${percent}%`;
      $("#loading-progress").style.width = `${percent}%`;
    }, placement);
    if (!ready || version !== requestVersion) return;
    setControlsReady(true);
    $("#loading-overlay").hidden = true;
    $("#canvas-host").dataset.ready = "true";
    $("#canvas-host").dataset.body = state.body;
    toast(placement.kind === "ship"
      ? inputHint("已停稳 · E 离舱，L 起飞，P 摄影", "已停稳 · 点「离开飞船」开始探索")
      : inputHint("已到达地表 · WASD 行走，空格跳跃，P 摄影", "已到达地表 · 按住「前进」行走，拖动转向"));
  } catch (error) {
    if (version === requestVersion) showError(error instanceof Error ? error.message : "地表放置失败，请重试");
  }
}

const canvasPointers = new Map<number, { x: number; y: number; moved: boolean }>();
let lastPhotoTap: { time: number; x: number; y: number } | null = null;
$("#canvas-host").addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  if (canvasPointers.size) for (const pointer of canvasPointers.values()) pointer.moved = true;
  canvasPointers.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: canvasPointers.size > 0 });
});
$("#canvas-host").addEventListener("pointermove", (event) => {
  const pointer = canvasPointers.get(event.pointerId);
  if (pointer && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) pointer.moved = true;
});
$("#canvas-host").addEventListener("pointerup", (event) => {
  const pointer = canvasPointers.get(event.pointerId);
  canvasPointers.delete(event.pointerId);
  if (!pointer || pointer.moved || canvasPointers.size || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) { lastPhotoTap = null; return; }
  if (state.photoMode) {
    if (event.pointerType !== "mouse") {
      const time = performance.now();
      if (lastPhotoTap && time - lastPhotoTap.time < 450 && Math.hypot(event.clientX - lastPhotoTap.x, event.clientY - lastPhotoTap.y) < 32) {
        lastPhotoTap = null;
        togglePhotoMode();
      } else lastPhotoTap = { time, x: event.clientX, y: event.clientY };
    }
    return;
  }
  if (!state.placement || !state.ready || state.mode !== "observe" || starMap?.active) return;
  const normal = scene?.pickSurface(event.clientX, event.clientY);
  if (!normal) { toast("请点击星球表面；可先拖动或缩放寻找位置"); return; }
  void placeOnSurface(normal);
}, { capture: true });
const clearCanvasPointer = (event: PointerEvent) => {
  if (canvasPointers.delete(event.pointerId)) lastPhotoTap = null;
};
$("#canvas-host").addEventListener("pointercancel", clearCanvasPointer);
$("#canvas-host").addEventListener("lostpointercapture", clearCanvasPointer);
$("#canvas-host").addEventListener("dblclick", () => {
  if (state.photoMode) togglePhotoMode();
});
document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
  if (!event.ctrlKey && !event.metaKey && !event.altKey) {
    if (event.code === "Escape" && (state.photoMode || state.placement)) {
      event.preventDefault();
      if (state.photoMode) togglePhotoMode();
      else cancelPlacement();
      return;
    }
    if (event.code === "KeyP" && !event.repeat && !(event.target instanceof Element && event.target.closest("input,select,textarea,dialog"))) {
      event.preventDefault();
      togglePhotoMode();
      return;
    }
    if (state.photoMode && (event.code === "KeyH" || event.code === "Tab")) {
      event.preventDefault();
      return;
    }
    if (state.photoMode && event.code === "Enter") {
      event.preventDefault();
      if (!event.repeat) void savePhoto();
      return;
    }
  }
  if (state.mode === "flight") {
    if (
      event.code === "KeyH" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !(
        event.target instanceof Element &&
        event.target.closest("input,select,textarea,dialog")
      )
    ) {
      openHelp();
    }
    return;
  }
  if (starMap?.active && event.code === "Escape") {
    event.preventDefault();
    starMap.back();
    return;
  }
  if (event.target instanceof Element) {
    if (event.isComposing || event.target.closest("input, select, textarea, a, dialog, [contenteditable]")) return;
    const button = event.target.closest("button");
    if (button) {
      // Keep Space/Enter for native activation while the player frames a landing site.
      const placement = !starMap?.active && button.matches("#place-ship, #place-person");
      const viewShortcut = (starMap?.active || placement) && ["r", "h", "+", "=", "-"].includes(event.key.toLowerCase());
      if (!viewShortcut && !(placement && event.key.startsWith("Arrow"))) return;
    }
  }
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    $<HTMLDialogElement>("#help-dialog").open
  )
    return;
  if (event.key.toLowerCase() === "h") {
    openHelp();
    return;
  }
  if (!state.ready) return;
  if (starMap?.active) {
    if (event.code === "Space") { event.preventDefault(); $("#map-motion").click(); }
    else if (event.key.toLowerCase() === "r") scene?.mapView?.reset();
    else if (event.key === "+" || event.key === "=") scene?.mapView?.zoom(0.85);
    else if (event.key === "-") scene?.mapView?.zoom(1.15);
    return;
  }
  if (event.code === "Space") {
    event.preventDefault();
    state.paused = !state.paused;
    updatePause();
  } else if (event.key.toLowerCase() === "r") selectView("overview");
  else if (event.key === "+" || event.key === "=") scene?.zoom(0.9);
  else if (event.key === "-") scene?.zoom(1.1);
  else if (event.key.startsWith("Arrow")) {
    event.preventDefault();
    scene?.rotate(
      event.key === "ArrowLeft" ? -0.1 : event.key === "ArrowRight" ? 0.1 : 0,
      event.key === "ArrowUp" ? -0.1 : event.key === "ArrowDown" ? 0.1 : 0,
    );
  }
});
window.addEventListener("hashchange", async () => {
  const map = readMapRoute();
  if (map) {
    cancelPlacement();
    if ((flight.active || !state.ready) && !await start(mapPrimary(map.group), true)) return;
    if (state.ready) starMap?.open(map, map.focus);
    return;
  }
  const id = readBodyHash();
  if (id !== state.body || starMap?.active) void start(id);
});
window.addEventListener("pagehide", () => {
  flight.stop(true);
  scene?.dispose();
  scene = undefined;
  clearTimeout(toastTimer);
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void restoreRoute();
});
let bridgeShotPending = false;
$("#mode-flight").addEventListener("click", async () => {
  if (!state.ready || !scene || flight.active) return;
  cancelPlacement();
  if (starMap?.active) {
    state.body = starMap.target;
    updateBodyInfo(state.body);
  }
  starMap?.close();
  const version = ++requestVersion;
  setControlsReady(false);
  $("#loading-overlay").hidden = false;
  $("#loading-progress").style.width = "0%";
  $("#loading-text").textContent = "正在准备航行";
  $("#loading-overlay small").textContent = "准备地形、贴图与飞船";
  try {
    const ready = await flight.launch(scene, bridgeShotPending ? "earth-station" : state.body, (p) => {
      if (version !== requestVersion) return;
      $("#loading-text").textContent = `正在准备航行 · ${p}%`;
      $("#loading-progress").style.width = `${p}%`;
    });
    if (!ready || version !== requestVersion) return;
    setControlsReady(true);
    $("#loading-overlay").hidden = true;
    $("#canvas-host").dataset.ready = "true";
    if (bridgeShotPending) {
      bridgeShotPending = false;
      const error = flight.showBridgeEarthShot(false);
      if (error) toast(error);
      else setPhotoMode(true);
    } else toast(inputHint("驾驶已就绪 · 按 W 出发，鼠标或方向键转向", "驾驶已就绪 · 按住「前进」出发，拖动转向"));
  } catch (error) {
    if (version === requestVersion)
      showError(
        error instanceof Error ? error.message : "航区未能加载，请重试",
      );
  }
});
$("#mode-observe").addEventListener("click", async () => {
  // While browsing, the atlas owns its target and camera. state.body still
  // belongs to the last close-up or flight until a destination is chosen.
  if (!state.ready || starMap?.active) return;
  if (flight.active && !await start(state.body, true)) return;
  if (state.ready) returnToBodyMap();
});
async function restoreRoute() {
  const map = readMapRoute();
  const query = new URLSearchParams(location.search);
  const observe = new URLSearchParams(location.hash.slice(1)).has("planet");
  const flightRoute = !map && (query.get("mode") === "flight" || query.get("scene") === "bridge-earth");
  const body = map && map.group !== "solar" ? mapPrimary(map.group) : readBodyHash();
  if (!await start(body, !!map || flightRoute || !observe)) return;
  bridgeShotPending = flightRoute && query.get("scene") === "bridge-earth";
  if (flightRoute)
    $<HTMLButtonElement>("#mode-flight").click();
  else if (map || !observe)
    starMap?.open(map ?? { group: getSystemGroup(state.body) }, map?.focus);
}
updatePause();
watchSiteVersion();
void restoreRoute();
