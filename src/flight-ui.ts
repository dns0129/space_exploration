import { isRenderQuality } from "./graphics-settings";
import { FlightSaveConflict, FlightStore } from "./flight-store";
import { positionPauseButton } from "./panel-layout";
import { fitFlightTarget, type FlightViewBounds } from "./flight-target";
import { BOARD_DISTANCE_M } from "./walking-dynamics";
import { publishAttribute, publishMetric } from "./render-metrics";
import { getBody, STAR_SYSTEMS } from "./solar-system";
import type { BodyId } from "./solar-system";
import type { SolarScene, FlightStats, FlightTrackingStats, SurfacePlacement } from "./planet-scene";
import type { FlightState } from "../shared/flight-state.mjs";
import { surfaceProfile } from "../shared/surface.mjs";
import { PROPULSION_BANDS, propulsionBand, speedToSlider, sliderToSpeed } from "../shared/propulsion.mjs";
import "./flight-propulsion.css";
const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const integerReading = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const decimalReading = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1 });
const gravityReading = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const microgravityReading = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 3 });
const shuttleTransfer = "已转乘穿梭机 · TERRA 返回地球停泊区";
const helmAction = (landed: boolean) => landed ? "转乘穿梭机" : "接管星舰";
const terrainName: Partial<Record<BodyId, string>> = {
  miller: "浅海潮坪", mann: "冰川峡谷", edmunds: "红岩盆地",
};
const coarseInput = window.matchMedia("(pointer: coarse)");
export function inputHint(keyboard: string, touch: string) {
  return coarseInput.matches ? touch : keyboard;
}
const parkedHint = () => inputHint("E 离舱，L 起飞", "点「离开飞船」开始探索");
function formatRange(distanceDm: number) {
  return distanceDm >= 10000 ? `${(distanceDm / 10000).toFixed(3)} km` : `${(distanceDm / 10).toFixed(1)} m`;
}
function returnAction(distanceDm: number, grounded: boolean) {
  const remainingDm = distanceDm - BOARD_DISTANCE_M * 10;
  if (remainingDm > 0) {
    return `返舱还差 ${formatRange(remainingDm)}`;
  }
  if (!grounded) return "落地后可返舱";
  return coarseInput.matches ? "返回飞船" : "返回飞船（E）";
}
function formatFlightSpeed(value: number, maximumFractionDigits: number) {
  return Math.abs(value) >= 1e12
    ? value.toExponential(3)
    : (maximumFractionDigits === 0 ? integerReading : decimalReading).format(value);
}
// Instruments update at a lower rate than tracking. Retain the existing text
// node when a sampled value hasn't crossed a display increment.
function reading(selector: string, value: string) {
  const element = $(selector);
  if (element.textContent !== value) element.textContent = value;
}
function pilotAction(selector: string, action: string, blocked?: string | null) {
  const button = $<HTMLButtonElement>(selector);
  const hint = blocked || action;
  if (button.disabled !== !!blocked) button.disabled = !!blocked;
  if (button.title !== hint) button.title = hint;
}
export class FlightInterface {
  active = false;
  private scene?: SolarScene;
  private store = new FlightStore();
  private saved: FlightState | null = null;
  private paused = false;
  private pauseRevision = 0;
  private warpPhase: FlightStats["warpPhase"] = "ready";
  private landingPhase: FlightStats["landingPhase"] = "manual";
  private walking = false;
  private aboardStarship = false;
  private propulsionLowFlight = false;
  private propulsionDisplay = "";
  private generation = 0;
  private checkpointAction?: "save" | "restore";
  private autoSaveAllowed = false;
  private saveConflict = false;
  private lastAutoElapsed = 0;
  private timer?: ReturnType<typeof setInterval>;
  private marker!: HTMLElement;
  private markerName!: HTMLElement;
  private aim!: HTMLElement;
  private deceleration!: HTMLElement;
  private lastTracking?: FlightTrackingStats;
  private lastCaptionX?: number;
  private viewBounds?: FlightViewBounds;
  private trackedWalking = false;
  private shotReturn?: { state: FlightState; paused: boolean };
  private shotPreview = false;
  private navigationTitles = new Map<HTMLElement, string>();
  private navigationMode?: "walk" | "warp" | "flight";
  private notify: (message: string) => void;
  private changed: (active: boolean, target?: BodyId) => void;
  constructor(
    notify: (message: string) => void,
    changed: (active: boolean, target?: BodyId) => void,
  ) {
    this.notify = notify;
    this.changed = changed;
    document.querySelector(".main")!.insertAdjacentHTML(
      "beforeend",
      `<section id="flight-ui" class="flight-ui" aria-label="飞船驾驶台" hidden>
  <div class="flight-title"><h2>VOYAGER <b>01</b></h2><span id="flight-system" class="flight-system">当前位置 · 太阳系</span><span id="flight-status">手动驾驶 · 引擎待命</span></div>
  <div class="flight-toolbar"><button data-open-graphics>画质设置</button><button id="starship-helm" hidden>接管星舰（E）</button><button id="flight-camera" aria-pressed="false">切换外部视角 <kbd>C</kbd></button><button id="flight-assist" aria-pressed="true">驾驶辅助：开</button><button id="flight-pause" aria-pressed="false">暂停航行</button><small id="flight-save-note" role="status" hidden></small><button id="flight-save" aria-describedby="flight-save-note">保存航行</button><button id="flight-resume" disabled>恢复存档</button><select id="flight-quality" aria-label="航行画质"><option value="ultra">超清</option><option value="high">高清</option><option value="standard">标准</option><option value="custom" disabled>自定义</option></select></div>
  <aside class="flight-navigation"><details id="flight-navigation" open><summary id="flight-navigation-summary" aria-label="展开或收起导航目标"><span><small id="flight-target-label">导航目标</small><b id="flight-target">地球</b></span><small id="flight-distance-summary">— km</small></summary><section class="flight-navigation-body"><p><strong id="flight-distance">—</strong><small id="flight-distance-unit"> km</small></p><small id="flight-distance-au"></small><div class="flight-navigation-actions"><button id="flight-align">对准目标</button><button id="flight-jump"><span>跃迁</span> <kbd>J</kbd></button></div></section></details><button id="flight-land">自动着陆（L）</button></aside>
  <aside id="flight-propulsion" class="flight-propulsion" data-mode="space" data-band="cruise" aria-label="引擎航速"><label for="flight-engine-slider" class="flight-propulsion-reading"><strong id="flight-engine-band">巡航档</strong><span><small>目标</small> <output id="flight-target-speed">100</output><small id="flight-target-speed-unit"> km/s</small></span></label><input id="flight-engine-slider" type="range" min="0" max="500" step="0.1" value="100" aria-label="目标航速"><div id="flight-engine-bands" class="flight-engine-bands" aria-label="航速档位">${PROPULSION_BANDS.map(band => `<button type="button" data-engine-band="${band.id}" title="${band.name} · ${band.minKm.toLocaleString("zh-CN")}–${band.maxKm.toLocaleString("zh-CN")} km/s">${({ maneuver: "1–<wbr>100", cruise: "100–<wbr>1千", transfer: "1千–<wbr>1万", planetary: "1–<wbr>5万", interstellar: "5–<wbr>15万" })[band.id]}</button>`).join("")}</div><small id="flight-engine-hint">W 推进 · 空格刹车</small></aside>
  <aside class="warp-engine" id="warp-engine" data-phase="ready" aria-label="跃迁引擎"><span class="eyebrow">HYPERDRIVE / 跃迁引擎</span><strong id="warp-label">引擎就绪</strong><div class="warp-track"><i id="warp-progress"></i></div><small id="warp-hint">选择目的地，按 J 蓄能启航</small><button id="warp-cancel" hidden>中止跃迁</button></aside>
  <aside id="flight-surface" class="flight-surface" data-phase="manual" aria-label="着陆系统"><span class="eyebrow">SURFACE / 着陆系统</span><strong id="flight-surface-state">手动航行</strong><b id="flight-surface-altitude">— m</b><small id="flight-atmosphere">真空环境</small><small id="flight-landing-hint">L 自动着陆</small></aside>
  <aside id="walking-panel" class="walking-panel" data-active="false" data-grounded="true" aria-label="地表探索仪表" hidden><span class="eyebrow">EXPLORER / 地表探索</span><strong id="walking-planet">地球</strong><div class="walking-telemetry"><div><span>当地重力</span><b id="walking-gravity">— m/s²</b><small id="walking-gravity-relative">— 地球 g</small></div><div><span>移动速度</span><b id="walking-speed">0.0 m/s</b><small id="walking-grounded">在飞船内</small></div><div><span>距离飞船</span><b id="walking-distance">0.0 m</b><small>飞船停留原地</small></div></div><button id="flight-exit"><span>离开飞船</span> <kbd>E</kbd></button><p id="walking-hint">着陆后可步行探索当地地形</p></aside>
  <div id="flight-deceleration" class="flight-deceleration" aria-hidden="true"><span>减速制动 / DECELERATING</span></div>
  <aside id="station-map" class="station-map" aria-label="星舰舱内导览" hidden><span class="eyebrow">TERRA / DECK 01</span><strong id="station-zone">停泊区</strong><svg viewBox="-18 -44 52 86" role="img" aria-label="停泊区经连接廊道通往驾驶室，右侧为观测舱"><path d="M-14 12H14V34H-14ZM-3 -18H3V12H-3ZM-14 -40H14V-18H-14ZM3 -14H27V10H3Z"/><text x="0" y="25">停泊区</text><text x="0" y="-27">驾驶室</text><text x="15" y="0">观测舱</text><circle id="station-map-position" cx="0" cy="24" r="1.5"/></svg><small>WASD 行走 · 跟随地面引导线</small></aside>
  <div class="flight-crosshair" aria-hidden="true"><i></i><b></b></div><div class="flight-aim" id="flight-aim" aria-hidden="true" hidden></div><div class="flight-marker" id="flight-marker" aria-hidden="true"><i></i><span>地球</span></div>
  <div class="cockpit-frame" aria-hidden="true"><i class="cockpit-left"></i><i class="cockpit-right"></i><i class="cockpit-dashboard"></i></div>
  <div class="flight-instruments"><div><span id="flight-speed-label">当前航速</span><strong id="flight-speed">0</strong><small id="flight-speed-unit">km/s</small><small id="flight-engine" data-engine="cruise">巡航档</small><small id="flight-engine-range">100–1,000 km/s</small></div><div><span>最近天体<i class="instrument-en" lang="en" aria-hidden="true"> / NEAREST</i></span><strong id="flight-nearest">地球</strong><small id="flight-altitude">— km 高度</small></div><div><span>航向<i class="instrument-en" lang="en" aria-hidden="true"> / HEADING</i></span><strong id="flight-heading">000°</strong><small id="flight-time">00:00</small></div><div class="flight-save-info"><span>航行存档<i class="instrument-en" lang="en" aria-hidden="true"> / SAVE</i></span><strong id="flight-storage">准备存档</strong><small>每 20 秒自动保存</small></div></div>
  <p class="flight-key-guide" id="flight-key-guide"><kbd>W S</kbd> 前进/减速 <kbd>A D</kbd> 平移 <kbd>R F</kbd> 升降 <kbd>Q E</kbd> 翻滚 <kbd>鼠标 / 方向键</kbd> 转向 <kbd>Shift</kbd> 加速 <kbd>空格</kbd> 刹车</p>
  <div class="flight-touch" aria-label="触屏驾驶控制"><div class="flight-thrust-pad"><button data-flight-input="KeyR" data-control-mode="flight" aria-label="飞船上升">升</button><button data-flight-input="KeyW" aria-label="飞船前进">前进</button><button data-flight-input="KeyF" data-control-mode="flight" aria-label="飞船下降">降</button><button data-flight-input="KeyA" aria-label="飞船左移">左移</button><button data-flight-input="Space" aria-label="飞船刹车">刹车</button><button data-flight-input="KeyD" aria-label="飞船右移">右移</button><button data-flight-input="KeyQ" data-control-mode="flight" aria-label="飞船左翻滚">↶</button><button data-flight-input="KeyS" aria-label="飞船减速或倒车">减速</button><button data-flight-input="KeyE" data-control-mode="flight" aria-label="飞船右翻滚">↷</button></div><div class="flight-steer-pad"><button data-flight-input="ArrowUp" aria-label="飞船抬头">↑</button><button data-flight-input="ArrowLeft" aria-label="飞船左转">←</button><button data-flight-input="ShiftLeft" aria-label="飞船加速">加速</button><button data-flight-input="ArrowRight" aria-label="飞船右转">→</button><button data-flight-input="ArrowDown" aria-label="飞船低头">↓</button></div></div>
 </section>`,
    );
    this.marker = $("#flight-marker");
    this.markerName = this.marker.querySelector("span")!;
    this.aim = $("#flight-aim");
    this.deceleration = $("#flight-deceleration");
    $("#flight-camera").onclick = () => this.camera();
    $("#flight-assist").onclick = () => {
      if (this.scene?.walking) { this.notify("请先返回飞船，再设置驾驶辅助"); return; }
      const state = this.scene?.flightState();
      if (!state) return;
      this.scene?.setFlightAssist(!state.assist);
      this.sync();
    };
    $("#flight-pause").onclick = () => this.pause(!this.paused);
    $("#flight-save").onclick = () => void this.save(false);
    $("#flight-resume").onclick = async () => {
      const generation = this.generation, scene = this.scene, saved = this.saved;
      if (!saved || !scene || !this.canRestore) return;
      this.setCheckpointAction("restore");
      try { await scene.prepareFlightRestore(saved); }
      catch {
        if (generation === this.generation) this.notify("徒步系统加载失败，请重试恢复存档");
        return;
      } finally {
        if (generation === this.generation) this.setCheckpointAction();
      }
      if (generation !== this.generation || scene !== this.scene || saved !== this.saved || !this.canRestore) return;
      if (scene.restoreFlight(saved)) {
        this.shotPreview = false;
        this.shotReturn = undefined;
        this.setSaveStatus("ready");
        this.lastAutoElapsed = saved.elapsed;
        this.landingPhase = saved.landedBody ? "landed" : "manual";
        this.warpPhase = "ready";
        this.changed(true, saved.target);
        this.sync(true);
        this.notify(saved.landedBody && saved.stationVisit && !this.aboardStarship
          ? `已恢复地表存档 · ${shuttleTransfer}` : "已恢复航行存档");
      } else this.notify("未能恢复航行存档，请重试");
    };
    $("#flight-align").onclick = () => {
      if (this.scene?.walking) { this.notify("请先返回飞船，再对准目标"); return; }
      this.scene?.alignFlight();
      this.notify(inputHint("航向已对准目标，按 W 启动推力", "航向已对准目标，按住「前进」启动推力"));
    };
    $("#flight-jump").onclick = () => this.jump();
    const landButton = $<HTMLButtonElement>("#flight-land");
    // An approach can finish between pressing "cancel" and releasing the
    // button. Do not reinterpret that release as a fresh takeoff or descent.
    const action = () => landButton.disabled ? "blocked" : `${this.generation}:${this.walking ? "walking" : this.landingPhase}`;
    let press: { id: number; action: string } | undefined;
    let keyAction: string | undefined;
    landButton.onpointerdown = event => {
      // Another finger may already be holding a movement control.
      if (event.button === 0) press = { id: event.pointerId, action: action() };
    };
    landButton.onpointercancel = event => {
      if (event.pointerId === press?.id) press = undefined;
    };
    landButton.onkeydown = event => {
      if (event.key !== " " && event.key !== "Enter") return;
      // Space activates a focused native button on keyup, Enter on keydown.
      if (event.repeat) event.preventDefault();
      else keyAction = action();
    };
    landButton.onblur = () => { keyAction = undefined; };
    landButton.onclick = event => {
      const pointerId = (event as PointerEvent).pointerId;
      if (event.detail && press && pointerId != null && pointerId !== press.id) return;
      const expected = event.detail ? press?.action : keyAction;
      if (event.detail) press = undefined;
      else keyAction = undefined;
      if (landButton.disabled || (expected && expected !== action())) return;
      this.land();
    };
    const exit = $<HTMLButtonElement>("#flight-exit");
    exit.setAttribute("aria-keyshortcuts", "E");
    exit.onclick = () => {
      if (!exit.disabled && !exit.hidden && !this.scene?.walking) void this.explore();
    };
    const engineSlider = $<HTMLInputElement>("#flight-engine-slider");
    const setSliderTarget = () => {
      const value = Number(engineSlider.value);
      const error = this.propulsionLowFlight
        ? this.scene?.setLowFlightSpeed(value)
        : this.scene?.setFlightCruiseSpeed(sliderToSpeed(value));
      if (error) this.notify(error);
      this.syncPropulsion();
    };
    engineSlider.oninput = setSliderTarget;
    let touchPointerId: number | null = null;
    const moveTouchSlider = (event: PointerEvent) => {
      if (engineSlider.disabled) return;
      const rect = engineSlider.getBoundingClientRect();
      const thumb = Number.parseFloat(getComputedStyle(engineSlider).getPropertyValue("--engine-thumb-size")) || 20;
      const trackWidth = rect.width - thumb;
      if (trackWidth <= 0) return;
      const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left - thumb / 2) / trackWidth));
      const min = Number(engineSlider.min), max = Number(engineSlider.max), step = Number(engineSlider.step);
      const value = min + Math.round(fraction * (max - min) / step) * step;
      engineSlider.value = String(Math.max(min, Math.min(max, Number(value.toFixed(8)))));
      setSliderTarget();
    };
    engineSlider.addEventListener("pointerdown", event => {
      if (event.pointerType !== "touch" || engineSlider.disabled) return;
      event.preventDefault();
      if (touchPointerId !== null) return;
      touchPointerId = event.pointerId;
      engineSlider.setPointerCapture(event.pointerId);
      moveTouchSlider(event);
    });
    engineSlider.addEventListener("pointermove", event => {
      if (event.pointerId !== touchPointerId) return;
      event.preventDefault();
      moveTouchSlider(event);
    });
    const finishSliderPointer = (event: PointerEvent) => {
      if (event.pointerId === touchPointerId) {
        event.preventDefault();
        if (event.type === "pointerup") moveTouchSlider(event);
        touchPointerId = null;
        if (engineSlider.hasPointerCapture(event.pointerId)) engineSlider.releasePointerCapture(event.pointerId);
      }
      engineSlider.blur();
    };
    engineSlider.addEventListener("pointerup", finishSliderPointer);
    engineSlider.addEventListener("pointercancel", finishSliderPointer);
    engineSlider.addEventListener("lostpointercapture", event => {
      if (event.pointerId === touchPointerId) touchPointerId = null;
    });
    document.querySelectorAll<HTMLButtonElement>("[data-engine-band]").forEach(button => {
      button.onclick = () => {
        const band = PROPULSION_BANDS.find(candidate => candidate.id === button.dataset.engineBand)!;
        const error = this.scene?.setFlightCruiseSpeed(band.minKm);
        if (error) this.notify(error);
        this.syncPropulsion();
      };
    });
    $("#warp-cancel").onclick = () => {
      this.scene?.cancelWarp();
      this.notify("跃迁已中止，当前位置可继续手动驾驶");
    };
    $("#flight-quality").onchange = () => {
      const choice = $<HTMLSelectElement>("#flight-quality").value;
      if (isRenderQuality(choice)) this.scene?.setQuality(choice);
    };
    document.addEventListener("keydown", (event) => {
      if (
        !this.active ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector("dialog[open]") ||
        (event.target instanceof Element &&
          event.target.closest("input,select,textarea,dialog"))
      )
        return;
      if (event.code === "KeyJ") {
        event.preventDefault();
        if (this.paused) { this.notify("航行已暂停，继续后按 J 启动跃迁"); return; }
        this.jump();
      }
      if (event.code === "KeyL") {
        event.preventDefault();
        // The on-screen landing button doubles as the boarding action.
        // Keep its flight shortcut separate from E on foot and at the helm.
        if (this.scene?.walking) {
          this.notify(this.scene.inStation
            ? `请靠近驾驶台，按 E ${helmAction(this.landingPhase === "landed")}`
            : "请靠近飞船按 E 返舱，再按 L 起飞");
          return;
        }
        this.land();
      }
      if (event.code === "KeyC") {
        event.preventDefault();
        this.camera();
      }
      if (event.code === "KeyX" && this.scene?.pilotingStarship) {
        event.preventDefault();
        this.explore();
      }
      if (event.code === "KeyE" && (this.scene?.walking || this.landingPhase === "landed")) {
        event.preventDefault();
        this.explore();
      }
    });
    $("#starship-helm").addEventListener("click", () => this.explore());
    document.addEventListener("visibilitychange", () => {
      if (this.active && document.hidden) this.pause(true);
    });
  }
  async launch(scene: SolarScene, id: BodyId, onProgress: (p: number) => void, placement?: SurfacePlacement) {
    const version = ++this.generation;
    this.scene = scene;
    const config = await this.store.connect();
    if (version !== this.generation) return false;
    // Attach both handlers immediately so cancelled launches cannot reject later.
    const checkpoint = this.store.read().then(saved => ({ saved }), () => null);
    // The bundled server can finish a read while the main thread is still
    // compiling shaders. Consume its response before that long task can
    // trigger the offline fallback. Keep remote reads and static loads parallel.
    if (this.store.localServer) {
      await checkpoint;
      if (version !== this.generation) return false;
    }
    let ready: boolean;
    try {
      ready = await scene.enterFlight(id, config, onProgress, placement);
    } catch (error) {
      if (version === this.generation) scene.leaveFlight();
      throw error;
    }
    if (!ready || version !== this.generation) return false;
    scene.setFlightHandler((stats) => this.update(stats));
    scene.setFlightTargetHandler((stats) => this.updateTracking(stats));
    this.active = true;
    this.paused = false;
    this.warpPhase = "ready";
    this.landingPhase = placement ? "landed" : "manual";
    this.lastAutoElapsed = 0;
    this.pause(false);
    this.saved = null;
    this.setSaveStatus("loading");
    this.setCheckpointAction();
    this.changed(true, id);
    $("#flight-ui").hidden = false;
    this.sync(true);
    $("#flight-storage").textContent = this.store.online
      ? "服务端存档"
      : "本机存档";
    this.timer = setInterval(() => {
      if (!this.autoSaveAllowed || this.shotPreview) return;
      const elapsed = this.scene?.flightState()?.elapsed ?? 0;
      if (this.active && !this.paused && this.warpPhase === "ready" && elapsed - this.lastAutoElapsed >= 20)
        void this.save(true);
    }, 1000);
    void checkpoint.then(result => {
      if (this.generation !== version || this.autoSaveAllowed || this.saveConflict) return;
      if (!result) {
        $("#flight-storage").textContent = "未能读取存档";
        this.setSaveStatus("failed");
        return;
      }
      const { saved } = result;
      this.saved = saved;
      this.setSaveStatus(saved ? "protected" : "ready");
      this.syncResume();
    });
    return true;
  }
  stop(leavingPage = false) {
    const wasActive = this.active;
    const target = this.scene?.flightState()?.target;
    // A manual save explicitly replaces the protected checkpoint. Preserve
    // progress made while its acknowledgement is still in flight.
    if (this.active && (this.autoSaveAllowed || this.checkpointAction === "save") && !this.shotPreview) {
      const state = this.scene?.flightState();
      if (state) void this.store.save(state, leavingPage).catch(() => {});
    }
    this.shotPreview = false;
    this.shotReturn = undefined;
    ++this.generation;
    clearInterval(this.timer);
    this.scene?.leaveFlight();
    this.active = false;
    this.jumping = false;
    this.walking = false;
    this.aboardStarship = false;
    this.paused = false;
    $("#flight-pause").setAttribute("aria-pressed", "false");
    positionPauseButton();
    this.landingPhase = "manual";
    this.warpPhase = "ready";
    this.trackedWalking = false;
    this.lastTracking = undefined;
    this.lastCaptionX = undefined;
    this.markerName.textContent = target ? getBody(target).name : "导航目标";
    $("#flight-ui").dataset.mode = "flight";
    $("#flight-ui").dataset.exploration = "ship";
    delete $("#flight-ui").dataset.landed;
    $("#walking-panel").hidden = true;
    $("#station-map").hidden = true;
    $("#walking-panel").dataset.active = "false";
    if (wasActive) {
      document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("[data-body], #satellite-target, #star-system").forEach((button) => {
        button.disabled = false;
        const title = this.navigationTitles.get(button);
        if (title !== undefined) button.title = title;
      });
    }
    this.navigationTitles.clear();
    this.navigationMode = undefined;
    $("#flight-ui").hidden = true;
    this.changed(false);
  }
  target(id: BodyId): boolean {
    if (!this.active || !this.scene) return false;
    if (!this.scene.setDestination(id)) {
      this.notify(this.scene.walking ? "请先返回飞船，再设置导航目标" : "请先中止跃迁或等待抵达，再选择目标");
      return false;
    }
    this.sync();
    return true;
  }
  private jumping = false;
  // A save/read may finish after the paused HUD has stopped sampling.
  private get canRestore() {
    return this.active && !!this.saved && !this.checkpointAction && !this.jumping && !this.scene?.warping;
  }
  private setCheckpointAction(action?: "save" | "restore") {
    this.checkpointAction = action;
    $<HTMLButtonElement>("#flight-save").disabled = !!action || this.saveConflict;
    this.syncResume();
  }
  private syncResume() {
    const button = $<HTMLButtonElement>("#flight-resume");
    const disabled = !this.canRestore;
    if (button.disabled !== disabled) button.disabled = disabled;
  }
  private async jump() {
    if (this.scene?.walking) { this.notify("人物正在舱外探索，请先返回飞船再启动跃迁"); return; }
    if (this.jumping) return;
    const generation = this.generation;
    const pauseRevision = this.pauseRevision;
    this.jumping = true;
    this.syncResume();
    let error: string | null | undefined;
    try { error = await this.scene?.jumpFlight(); }
    finally {
      if (generation === this.generation) {
        this.jumping = false;
        this.syncResume();
      }
    }
    if (generation !== this.generation) return;
    if (error) { this.notify(error); return; }
    if (this.pauseRevision === pauseRevision && !document.hidden) this.pause(false);
    this.notify(this.paused ? "跃迁准备完成，继续航行后蓄能" : "跃迁引擎开始蓄能，可随时暂停或中止");
  }
  private land() {
    if (this.scene?.walking) { this.explore(); return; }
    const previous = this.landingPhase;
    const wasPiloting = this.scene?.pilotingStarship;
    const error = this.scene?.landFlight(previous);
    if (error) { this.notify(error); return; }
    this.pause(false);
    if (wasPiloting && !this.scene?.aboardStarship) {
      this.sync();
      this.notify(`${shuttleTransfer} · 自动下降中，${inputHint("空格", "点「刹车」")}可中止`);
      return;
    }
    if (this.scene?.inStation) {
      this.sync();
      this.notify(inputHint("已登上星舰 · 沿引导线走到前窗驾驶台，按 E 接管", "沿引导线走到前窗驾驶台，点「接管星舰」"));
      return;
    }
    this.notify(previous === "landed" ? "起飞辅助启动，正在离开地表" : previous === "manual"
      ? "自动着陆启动，刹车或手动操纵可中止" : "已中止自动航行，恢复手动驾驶");
  }
  private exploring = false;
  private async explore() {
    if (!this.active || !this.scene) return;
    if (this.exploring) return;
    if (this.paused) { this.notify("请先继续航行或探索，再离舱或返回飞船"); return; }
    const returning = this.scene.walking;
    const stationReturn = this.scene.aboardStarship;
    const generation = this.generation, scene = this.scene;
    this.exploring = true;
    let error: string | null;
    try { error = await scene.walkFlight(); }
    catch { error = "徒步系统加载失败，请重试离舱"; }
    finally { this.exploring = false; }
    if (generation !== this.generation || scene !== this.scene) return;
    if (error) { this.notify(error); return; }
    this.sync();
    if (stationReturn && !this.aboardStarship) {
      this.notify(`${shuttleTransfer} · ${parkedHint()}`);
      return;
    }
    if (stationReturn) {
      this.notify(this.scene.pilotingStarship
        ? inputHint("已接管星舰 · W/S 控制推力，C 切换视角，X 离开驾驶座", "已接管星舰 · 拖动转向，点「离开驾驶座」返回舰内")
        : "已离开驾驶座 · 星舰由驾驶辅助控制");
    } else {
      this.notify(returning
        ? inputHint("已返回飞船，按 L 起飞", "已返回飞船，点「起飞」离开地表")
        : inputHint("WASD 行走，空格跳跃，Shift 奔跑 · 靠近飞船按 E 返舱", "按住「前进」行走，拖动转向 · 靠近飞船可返舱"));
    }
  }
  private sync(newFlightState = false) {
    const state = this.scene?.flightState();
    if (!state) return;
    const walking = this.scene?.walking ?? false;
    // Boarding completes between HUD samples. A second tap must never use the
    // old return label to launch the ship, or the exit button to board it.
    // A fresh E command still addresses the character's actual location.
    if (newFlightState || walking !== this.walking) {
      const exit = $<HTMLButtonElement>("#flight-exit");
      exit.hidden = exit.disabled = true;
      const land = $<HTMLButtonElement>("#flight-land");
      land.disabled = true;
      land.removeAttribute("aria-keyshortcuts");
      land.title = land.textContent = "正在更新操作";
    }
    this.walking = walking;
    this.aboardStarship = this.scene?.aboardStarship ?? false;
    this.syncPauseLabel();
    $(".flight-title h2").innerHTML = this.aboardStarship ? "TERRA <b>STARSHIP</b>" : "VOYAGER <b>01</b>";
    $("#starship-helm").hidden = !this.aboardStarship;
    const thirdPerson = this.scene?.walkingCamera === "third";
    $("#flight-ui").dataset.mode = this.walking ? "walking" : "flight";
    $("#flight-ui").dataset.exploration = this.scene?.inStation ? "station" : this.walking ? "walking" : "ship";
    $("#flight-ui").setAttribute("aria-label", this.scene?.inStation ? "星舰探索控制台" : this.walking ? "地表探索控制台" : "飞船驾驶台");
    $("#flight-camera").innerHTML = this.walking
      ? `${thirdPerson ? "切换第一人称" : "切换第三人称"} <kbd>C</kbd>`
      : `${state.camera === "cockpit" ? "切换外部视角" : "切换座舱视角"} <kbd>C</kbd>`;
    $("#flight-camera").setAttribute(
      "aria-pressed",
      String(this.walking ? thirdPerson : state.camera === "chase"),
    );
    $(".cockpit-frame").hidden = this.aboardStarship || this.walking || state.camera === "chase";
    $("#flight-assist").textContent = this.walking ? "驾驶辅助：需返舱" : `驾驶辅助：${state.assist ? "开" : "关"}`;
    $("#flight-assist").setAttribute("aria-pressed", String(state.assist));
    $<HTMLButtonElement>("#flight-assist").disabled = this.walking;
    $("#flight-assist").title = this.walking ? "人物离舱后，飞船停留原地；返舱后可设置驾驶辅助" : "辅助速度方向跟随船头";
    $("#flight-target-label").textContent = this.walking ? this.scene?.inStation ? "前往驾驶台" : "返回飞船" : getBody(state.target).kind === "black-hole" ? "导航目标 · 距阴影边缘" : "导航目标";
    $("#flight-target").textContent = this.walking ? this.scene?.inStation ? "TERRA / HELM" : "VOYAGER 01" : getBody(state.target).name;
    $("#flight-speed-label").textContent = this.walking ? "移动速度" : "当前航速";
    // PanelLayout owns the collapse control. Replace only the guide content.
    (document.querySelector("#flight-key-guide .ui-panel-inner") ?? $("#flight-key-guide")).innerHTML = this.walking
      ? "<kbd>W S A D</kbd> 行走 <kbd>鼠标拖动 / 方向键</kbd> 看向 <kbd>Shift</kbd> 奔跑 <kbd>空格</kbd> 跳跃 <kbd>E</kbd> 接管 / 返舱 <kbd>C</kbd> 第一/第三人称 <kbd>H</kbd> 帮助"
      : "<kbd>W S</kbd> 前进/减速 <kbd>A D</kbd> 平移 <kbd>R F</kbd> 升降 <kbd>Q E</kbd> 翻滚 <kbd>鼠标 / 方向键</kbd> 转向 <kbd>Shift</kbd> 加速 <kbd>空格</kbd> 刹车 <kbd>X</kbd> 离开星舰驾驶座 / <kbd>E</kbd> 着陆后离舱";
    const touchLabels: Record<string, [string, string, string]> = {
      KeyW: ["前进", "向前行走", "飞船前进"], KeyS: [this.walking ? "后退" : "减速", "向后行走", "飞船减速或倒车"],
      KeyA: ["左移", "向左行走", "飞船左移"], KeyD: ["右移", "向右行走", "飞船右移"],
      Space: [this.walking ? "跳跃" : "刹车", "人物跳跃", "飞船刹车"], ShiftLeft: [this.walking ? "奔跑" : "加速", "按住奔跑", "飞船加速"],
      ArrowUp: ["↑", "向上看", "飞船抬头"], ArrowDown: ["↓", "向下看", "飞船低头"],
      ArrowLeft: ["←", "向左看", "飞船左转"], ArrowRight: ["→", "向右看", "飞船右转"],
    };
    for (const [key, [label, walkingLabel, flightLabel]] of Object.entries(touchLabels)) {
      const button = $<HTMLButtonElement>(`[data-flight-input="${key}"]`);
      button.textContent = label;
      button.setAttribute("aria-label", this.walking ? walkingLabel : flightLabel);
    }
    $(".flight-touch").setAttribute("aria-label", this.walking ? "触屏行走、跳跃与视角控制" : "触屏驾驶控制");
    this.syncPropulsion();
  }
  private syncPropulsion() {
    this.propulsionDisplay = "";
    const state = this.scene?.flightState();
    if (state) this.updatePropulsion(state.cruiseSpeedKm ?? 100, state.lowFlightSpeedMps ?? 1000, this.propulsionLowFlight);
  }
  private updatePropulsion(cruiseSpeedKm: number, lowFlightSpeedMps: number, lowFlight: boolean) {
    const display = `${lowFlight}|${cruiseSpeedKm}|${lowFlightSpeedMps}|${this.walking}|${this.landingPhase}|${this.warpPhase}`;
    if (this.propulsionDisplay === display) return;
    this.propulsionDisplay = display;
    this.propulsionLowFlight = lowFlight;
    const band = propulsionBand(cruiseSpeedKm);
    const slider = $<HTMLInputElement>("#flight-engine-slider");
    slider.min = lowFlight ? "1" : "0";
    slider.max = lowFlight ? "1000" : "500";
    slider.step = lowFlight ? "1" : "0.1";
    slider.value = String(lowFlight ? lowFlightSpeedMps : speedToSlider(cruiseSpeedKm));
    slider.disabled = this.walking;
    const target = lowFlight ? lowFlightSpeedMps : cruiseSpeedKm;
    const unit = lowFlight ? "m/s" : "km/s";
    const name = lowFlight ? "低空引擎" : band.name;
    $("#flight-propulsion").dataset.mode = lowFlight ? "ground" : "space";
    $("#flight-propulsion").dataset.band = lowFlight ? "low" : band.id;
    reading("#flight-engine-band", name);
    reading("#flight-target-speed", formatFlightSpeed(target, lowFlight ? 0 : 1));
    reading("#flight-target-speed-unit", ` ${unit}`);
    slider.setAttribute("aria-valuetext", `${formatFlightSpeed(target, lowFlight ? 0 : 1)} ${unit} · ${name}`);
    $("#flight-engine-bands").hidden = lowFlight;
    document.querySelectorAll<HTMLButtonElement>("[data-engine-band]").forEach(button => {
      button.disabled = lowFlight || this.walking;
      button.setAttribute("aria-pressed", String(!lowFlight && button.dataset.engineBand === band.id));
    });
    reading("#flight-engine-hint", this.walking ? "返舱后可调节航速"
      : this.landingPhase !== "manual" || ["charging", "transit", "arrival"].includes(this.warpPhase) ? "辅助飞行 · 航速设定已保留"
      : inputHint("W 推进 · 按住空格刹车", "按住「前进」推进，按住「刹车」减速"));
  }
  private camera() {
    if (this.scene?.walking) {
      this.scene.setWalkingCamera(this.scene.walkingCamera === "first" ? "third" : "first");
      this.sync();
      return;
    }
    const state = this.scene?.flightState();
    if (!state) return;
    this.scene?.setFlightCamera(
      state.camera === "cockpit" ? "chase" : "cockpit",
    );
    this.sync();
  }
  private syncPauseLabel() {
    reading("#flight-pause", `${this.paused ? "继续" : "暂停"}${this.scene?.walking ? "探索" : "航行"}`);
    reading("#flight-exit span", this.paused ? "继续航行后离舱" : "离开飞船");
  }
  pause(paused: boolean) {
    if (!this.active) return;
    ++this.pauseRevision;
    const wasPaused = this.paused;
    this.paused = paused;
    this.scene?.setFlightPaused(paused);
    this.syncPauseLabel();
    $("#flight-pause").setAttribute("aria-pressed", String(paused));
    if (paused || wasPaused) positionPauseButton();
  }
  showBridgeEarthShot(returnToFlight = true): string | null {
    if (this.warpPhase !== "ready") return "请等待跃迁结束，再打开地球舷窗镜头";
    if (this.landingPhase !== "manual" && this.landingPhase !== "landed") return "请等待着陆完成，再打开地球舷窗镜头";
    const previous = this.scene?.flightState();
    const error = this.scene?.showBridgeEarthShot() ?? (this.scene ? null : "请等待航行准备完成");
    if (error) return error;
    this.shotPreview = true;
    this.shotReturn = returnToFlight && previous ? { state: previous, paused: this.paused } : undefined;
    this.pause(true);
    this.changed(true, "earth");
    this.sync();
    return null;
  }
  returnFromBridgeEarthShot() {
    this.shotPreview = false;
    const previous = this.shotReturn;
    this.shotReturn = undefined;
    if (previous && this.scene?.restoreFlight(previous.state)) {
      this.pause(previous.paused);
      this.changed(true, previous.state.target);
      this.sync();
    }
  }
  private setSaveStatus(status: "loading" | "ready" | "protected" | "failed" | "conflict") {
    this.autoSaveAllowed = status === "ready";
    this.saveConflict = status === "conflict";
    reading(".flight-save-info small", {
      loading: "读取存档后开启自动保存",
      ready: "每 20 秒自动保存",
      protected: "恢复旧档或手动保存后开启自动保存",
      failed: "重新进入可重试，手动保存将建立新档",
      conflict: "返回星图后重新进入航行可读取最新进度",
    }[status]);
    // Small screens and TERRA omit the storage instrument. Keep warnings
    // with the save buttons, clear of the camera and landing controls.
    const note = $("#flight-save-note");
    note.hidden = status === "ready" || status === "loading";
    note.textContent = status === "conflict" ? "其他页面已更新存档。保存已暂停，请返回星图后重新进入航行。"
      : status === "protected" ? "自动保存已暂停。手动保存会覆盖旧档。"
      : status === "failed" ? "读档失败，自动保存已暂停。重新进入可重试。" : "";
  }
  private async save(automatic: boolean) {
    const state = this.scene?.flightState();
    if (!state || !this.active || this.checkpointAction || this.saveConflict) return;
    const generation = this.generation;
    this.setCheckpointAction("save");
    reading("#flight-storage", "正在保存…");
    try {
      const source = await this.store.save(state);
      if (generation !== this.generation) return;
      this.saved = state;
      this.setSaveStatus("ready");
      this.lastAutoElapsed = state.elapsed;
      $("#flight-storage").textContent =
        source === "server" ? "已保存 · 服务端" : "已保存 · 本机";
      if (!automatic) this.notify("航行状态已保存");
    } catch (error) {
      if (generation === this.generation) {
        if (error instanceof FlightSaveConflict) {
          this.saved = null;
          this.setSaveStatus("conflict");
          reading("#flight-storage", "存档已在别处更新");
        } else reading("#flight-storage", "保存失败");
        this.notify(
          error instanceof Error ? error.message : "航行存档未能保存，请重试",
        );
      }
    } finally {
      if (generation === this.generation) this.setCheckpointAction();
    }
  }
  private update(stats: FlightStats) {
    if (!this.active) return;
    // A manual touchdown can switch vessels without a landing-button event.
    const aboard = !!this.scene?.aboardStarship;
    const transferred = this.aboardStarship && !aboard;
    if (this.walking !== !!this.scene?.walking || this.aboardStarship !== aboard) this.sync();
    const helm = $<HTMLButtonElement>("#starship-helm");
    if (!helm.hidden) {
      reading("#starship-helm", this.scene?.pilotingStarship ? "离开驾驶座（X）" : `${helmAction(stats.landingPhase === "landed")}（E）`);
      const disabled = this.paused || (!this.scene?.pilotingStarship && !this.scene?.helmAvailable) || stats.warpPhase !== "ready";
      if (helm.disabled !== disabled) helm.disabled = disabled;
    }
    const number = integerReading.format;
    const lightspeed = stats.warpPhase === "transit" && stats.speedKm > 299792.458;
    const metres = !lightspeed && (stats.environment.lowFlight || stats.landingPhase !== "manual");
    if (!this.walking) reading("#flight-speed", lightspeed
      ? formatFlightSpeed(stats.speedKm / 299792.458, 1)
      : formatFlightSpeed(stats.speedKm * (metres ? 1000 : 1), 1));
    if (!this.walking) reading("#flight-speed-unit", lightspeed ? "× 光速" : metres ? "m/s" : "km/s");
    // Terrain can be kilometres above the reference sphere. During an
    // approach show clearance at the gear, while retaining a separately
    // selected navigation target and its own interplanetary distance.
    const solid = stats.environment.profile.solid;
    const approach = solid && stats.landingPhase !== "manual";
    const clearanceKm = stats.environment.groundAltitudeKm;
    const clearanceM = solid ? decimalReading.format(clearanceKm * 1000) : "";
    const groundUnit = clearanceKm < 10 ? " m" : " km";
    const groundValue = approach && clearanceKm >= 10 ? decimalReading.format(clearanceKm) : clearanceM;
    const atTarget = approach && stats.target === stats.nearest;
    const lightYearKm = 9460730472580.8;
    const useLy = stats.distanceKm >= lightYearKm * 0.05;
    const useAu = !useLy && stats.distanceKm > 1_000_000;
    const distance = atTarget ? groundValue : useLy ? (stats.distanceKm / lightYearKm).toFixed(3)
      : useAu ? (stats.distanceKm / 149597870.7).toFixed(3) : number(stats.distanceKm);
    const unit = atTarget ? groundUnit : useLy ? " 光年" : useAu ? " AU" : " km";
    reading("#flight-distance", distance);
    reading("#flight-distance-unit", unit);
    if (!this.walking) reading("#flight-distance-summary", atTarget && stats.landingPhase === "landed" ? "已着陆" : distance + unit);
    reading("#flight-distance-au", atTarget ? "距当地地表"
      : useLy ? `${decimalReading.format(stats.distanceKm / 149597870.7)} AU`
        : useAu ? `${number(stats.distanceKm)} km` : `${(stats.distanceKm / 149597870.7).toFixed(6)} AU`);
    if (!this.walking) reading("#flight-system", `当前位置 · ${STAR_SYSTEMS.find(system => system.id === stats.systemId)!.name}`);
    const labels = { ready: "引擎就绪", charging: "引擎蓄能", transit: "跃迁航行", arrival: "减速抵达", cooldown: "引擎冷却" };
    const activeWarp = ["charging", "transit", "arrival"].includes(stats.warpPhase);
    if (stats.landingPhase === "landed" && this.landingPhase !== "landed") {
      const arrival = transferred ? shuttleTransfer : `已在${getBody(stats.nearest).name}着陆`;
      this.notify(`${arrival} · ${parkedHint()}`);
    }
    this.landingPhase = stats.landingPhase;
    const transfer = this.scene?.pilotingStarship && stats.landingPhase === "manual" && !stats.landingBlockReason && !activeWarp;
    const docking = stats.target === "earth-station" && !aboard;
    if (!this.walking) {
      const label = { landed: this.paused ? inputHint("继续并起飞（L）", "继续并起飞") : inputHint("起飞（L）", "起飞"),
        descending: inputHint("中止着陆（L）", "中止着陆"),
        ascending: inputHint("中止起飞（L）", "中止起飞"),
        manual: transfer ? "转乘穿梭机着陆" : docking ? "停泊并进入星舰（L）" : inputHint("自动着陆（L）", "自动着陆") }[stats.landingPhase];
      reading("#flight-land", label);
      pilotAction("#flight-land", stats.landingPhase !== "manual" ? label : transfer ? inputHint("按 L 转乘 VOYAGER 穿梭机着陆", "转乘 VOYAGER 穿梭机着陆")
        : docking ? "对接并进入星舰" : "连续下降并降落到地表",
        activeWarp ? "请等待跃迁结束" : stats.landingPhase === "manual" ? stats.landingBlockReason : null);
    }
    publishMetric($("#flight-surface"), "phase", stats.landingPhase);
    reading("#flight-atmosphere", stats.environment.atmospheric
      ? `大气密度 ${stats.environment.density.toFixed(3)} · ${stats.environment.density > 0.02 ? "气动阻力生效" : "稀薄大气"}`
      : "真空环境 · 无大气阻力");
    if (docking && stats.landingPhase === "manual") {
      reading("#flight-surface-state", "星舰停泊系统");
      reading("#flight-surface-altitude", `距星舰 ${number(stats.distanceKm)} km`);
      reading("#flight-landing-hint", stats.landingBlockReason ?? inputHint("L 停泊并离舱 · 驾驶室 / 观测舱开放", "点「停泊并进入星舰」探索舰内"));
    } else {
      reading("#flight-surface-state", { manual: "手动航行", descending: "自动下降 · 起落架展开", landed: "已着陆 · 引擎待命", ascending: "起飞辅助 · 正在爬升" }[stats.landingPhase]);
      reading("#flight-surface-altitude", solid ? `离地 ${clearanceM} m` : "无固体地表");
      reading("#flight-landing-hint", this.paused && stats.landingPhase !== "manual"
        ? stats.landingPhase === "landed" ? "继续航行后可离舱" : "点「继续航行」恢复自动起降"
        : stats.landingPhase === "landed" ? `${parkedHint()} · 可保存地表位置`
        : stats.landingPhase === "descending" || stats.landingPhase === "ascending"
          ? inputHint("空格或手动操纵中止 · 暂停冻结进度", "点「刹车」或手动操纵可中止")
          : transfer ? "转乘穿梭机后，TERRA 将返回地球停泊区"
            : stats.landingBlockReason ?? inputHint("L 自动着陆 · 辅助下降与制动", "点「自动着陆」辅助下降与制动"));
    }
    const band = propulsionBand(stats.cruiseSpeedKm);
    if (!this.walking) reading("#flight-engine", activeWarp ? "跃迁引擎" : stats.environment.lowFlight ? "低空引擎" : band.name);
    publishMetric($("#flight-ui"), "environment", stats.environment.atmospheric ? "atmosphere" : stats.environment.lowFlight ? "near" : "space");
    publishMetric($("#flight-ui"), "warpActive", String(activeWarp));
    publishMetric($("#flight-engine"), "engine", activeWarp ? "warp" : stats.environment.lowFlight ? "low" : band.id);
    if (!this.walking) reading("#flight-engine-range", activeWarp ? "跃迁中"
      : stats.landingPhase !== "manual" ? "着陆与起飞辅助"
      : stats.environment.lowFlight ? "1–1,000 m/s"
      : `${number(band.minKm)}–${number(band.maxKm)} km/s`);
    if (this.warpPhase === "arrival" && stats.warpPhase === "cooldown") this.notify("跃迁完成，已减速抵达目标附近");
    this.warpPhase = stats.warpPhase;
    this.updatePropulsion(stats.cruiseSpeedKm, stats.lowFlightSpeedMps, stats.environment.lowFlight);
    publishMetric($("#warp-engine"), "phase", stats.warpPhase);
    reading("#warp-label", stats.warpPhase === "ready" && stats.warpBlockReason ? "跃迁受限" : labels[stats.warpPhase]);
    $("#warp-progress").style.width = `${stats.warpProgress * 100}%`;
    const cancel = $("#warp-cancel");
    if (cancel.hidden === activeWarp) cancel.hidden = !activeWarp;
    const pilotRequired = this.walking
      ? this.scene?.inStation ? `请先${helmAction(stats.landingPhase === "landed")}` : "人物正在舱外探索，请先返回飞船"
      : undefined;
    const jumpBlocked = pilotRequired ?? stats.warpBlockReason;
    // Clicking Jump resumes flight. The J shortcut stays inactive while paused.
    const resumeJump = this.paused && !jumpBlocked && stats.warpPhase === "ready";
    const readyHint = resumeJump
      ? inputHint("点「继续并跃迁」，或先继续航行再按 J", "点「继续并跃迁」即可启航")
      : inputHint("选择目的地，按 J 蓄能启航", "选择目的地，点「跃迁」蓄能启航");
    reading("#warp-hint", stats.warpPhase === "ready"
      ? jumpBlocked ?? readyHint
      : stats.warpPhase === "cooldown" ? "可自由驾驶，冷却后可再次跃迁" : `${Math.round(stats.warpProgress * 100)}% · ${getBody(stats.target).name}`);
    reading("#flight-jump span", resumeJump ? "继续并跃迁" : "跃迁");
    const shortcut = $("#flight-jump kbd");
    const hideShortcut = this.paused || coarseInput.matches || !!jumpBlocked;
    if (shortcut.hidden !== hideShortcut) shortcut.hidden = hideShortcut;
    pilotAction("#flight-jump", resumeJump ? "继续航行并启动跃迁" : inputHint("启动跃迁（J）", "启动跃迁"), jumpBlocked);
    pilotAction("#flight-align", "将船头对准导航目标", pilotRequired ?? (
      activeWarp ? "请等待跃迁结束" : stats.landingPhase === "landed" ? "请先起飞，再对准目标"
        : stats.landingPhase !== "manual" ? "自动起降期间无法对准目标" : undefined
    ));
    this.syncResume();
    reading("#flight-nearest", getBody(stats.nearest).name);
    if (!this.walking) reading("#flight-altitude", approach ? `离地 ${groundValue}${groundUnit}`
      : `${number(stats.altitudeKm)} km ${getBody(stats.nearest).kind === "black-hole" ? "距阴影边缘" : "高度"}`);
    reading("#flight-heading", `${(Math.round(stats.heading) % 360).toString().padStart(3, "0")}°`);
    const seconds = Math.floor(stats.elapsed);
    reading("#flight-time", `${Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`);
    if (!this.walking) reading("#flight-status", this.paused
      ? "航行已暂停"
      : stats.landingPhase !== "manual" ? { descending: "自动着陆 · 下降与减速", landed: inputHint("已在地表着陆 · 按 L 起飞", "已停稳 · 可离舱或起飞"), ascending: "起飞辅助 · 离开地表" }[stats.landingPhase]
      : activeWarp
        ? labels[stats.warpPhase]
      : stats.collision
        ? getBody(stats.collision).kind === "black-hole" ? "黑洞安全屏障已制动 · 请转向离开" : "碰撞已制动 · 请转向离开"
        : stats.boosting
          ? "加速航行 · 推力增强"
          : stats.speedKm < 1
            ? "手动驾驶 · 引擎待命"
            : "手动驾驶 · 自由航行");
    this.updateWalking(stats);
  }
  private updateWalking(stats: FlightStats) {
    const walking = stats.walking;
    const active = !!this.scene?.walking;
    const station = stats.station;
    const landed = stats.landingPhase === "landed";
    const action = $("#flight-land");
    const shortcut = active ? "E" : "L";
    if (action.getAttribute("aria-keyshortcuts") !== shortcut) action.setAttribute("aria-keyshortcuts", shortcut);
    publishMetric($("#flight-ui"), "landed", String(landed));
    // The navigation details have no contents while parked or on foot.
    const summary = $("#flight-navigation-summary");
    const staticTarget = landed || active;
    if (summary.getAttribute("aria-disabled") !== String(staticTarget)) {
      summary.tabIndex = staticTarget ? -1 : 0;
      summary.setAttribute("aria-disabled", String(staticTarget));
      if (staticTarget) summary.removeAttribute("aria-label");
      else summary.setAttribute("aria-label", "展开或收起导航目标");
    }
    // A marker pointing through a parked ship at the planet underneath it
    // hides the engines. Preserve markers for other destinations and EVA.
    const atDestination = landed && !active && stats.target === stats.environment.body.id;
    if (this.marker.hidden !== atDestination) this.marker.hidden = atDestination;
    const panel = $("#walking-panel");
    const showPanel = active || landed;
    if (panel.hidden === showPanel) panel.hidden = !showPanel;
    publishMetric(panel, "active", String(active));
    publishMetric(panel, "grounded", String(walking?.grounded ?? true));
    const surface = $("#flight-surface");
    if (surface.hidden !== showPanel) surface.hidden = showPanel;
    const navigationMode = active ? "walk" : ["charging", "transit", "arrival"].includes(stats.warpPhase) ? "warp" : "flight";
    if (this.navigationMode !== navigationMode) {
      this.navigationMode = navigationMode;
      this.lockNavigation(navigationMode !== "flight", active);
    }
    const warp = $("#warp-engine"), stationMap = $("#station-map");
    if (warp.hidden !== showPanel) warp.hidden = showPanel;
    if (stationMap.hidden === !!station) stationMap.hidden = !station;
    if (!showPanel) return;
    const gravity = walking?.gravity ?? stats.environment.profile.gravity;
    const estimatedGravity = !station && surfaceProfile(walking?.bodyId ?? stats.nearest).gravityEstimated;
    const relativeGravity = gravity / 9.80665;
    const relativeGravityLabel = relativeGravity > 0 && relativeGravity < 0.01
      ? microgravityReading.format(relativeGravity) : relativeGravity.toFixed(2);
    reading("#walking-planet", station ? `TERRA · ${station.zone}` : `${getBody(walking?.bodyId ?? stats.nearest).name} · ${active ? "舱外探索" : "已着陆"}`);
    const panelLabel = station ? "星舰探索仪表" : "地表探索仪表";
    if (panel.getAttribute("aria-label") !== panelLabel) panel.setAttribute("aria-label", panelLabel);
    reading("#walking-panel .eyebrow", station ? "STATION / 星舰探索" : "EXPLORER / 地表探索");
    reading("#walking-gravity", `${gravityReading.format(gravity)} m/s²`);
    reading("#walking-gravity-relative", station ? "站内人工重力" : `${relativeGravityLabel} 地球 g${estimatedGravity ? " · 估算" : ""}`);
    reading("#walking-speed", `${(walking?.speedMps ?? 0).toFixed(1)} m/s`);
    reading(".walking-telemetry > div:last-child span", station ? "距离驾驶台" : "距离飞船");
    const distance = walking?.distanceToShipM ?? 0;
    // Round the ship range only once. Outside the boarding radius, round up
    // so the marker, instruments and locked button agree even at 12.01 m.
    const distanceDm = distance >= 1000 ? Math.ceil(distance) * 10 : !station && distance > BOARD_DISTANCE_M
      ? Math.ceil(distance * 10) : Math.round(distance * 10);
    const displayedMetres = distanceDm / 10;
    reading(".walking-telemetry > div:last-child small", station ? "星舰由驾驶辅助控制"
      : active ? `返舱范围 ${BOARD_DISTANCE_M} m` : "飞船已停稳");
    reading("#walking-distance", `${decimalReading.format(displayedMetres)} m`);
    reading("#walking-grounded", active ? walking?.grounded ? "在地面" : "腾空中" : "在飞船内 · 已停稳");
    const exit = $<HTMLButtonElement>("#flight-exit");
    if (exit.hidden !== active) exit.hidden = active;
    if (exit.disabled !== (active || this.paused)) exit.disabled = active || this.paused;
    const gravityHint = gravity < 0.35 ? " 宇航服回落辅助已启用。" : "";
    // A legacy save can still have a crew member inside a landed TERRA.
    const helm = helmAction(landed);
    reading("#walking-hint", this.paused
      ? active ? "点「继续探索」恢复行动。" : "点「继续航行」后可离开飞船。"
      : station
      ? `沿引导线绕过全息桌，走到前窗驾驶台 3 米内${inputHint("按 E ", "点")}${helm}。${landed ? "TERRA 将返回地球停泊区。" : inputHint("驾驶时按 X 返回舰内步行。", "点「离开驾驶座」返回舰内步行。")}`
      : (active
      ? coarseInput.matches
        ? "拖动看向，按住奔跑加速。沿飞船标记返回，变绿后点「返回飞船」。"
        : "空格跳跃 · Shift 奔跑。沿飞船标记返回，变绿后按 E 返舱。"
      : coarseInput.matches ? "点「离开飞船」开始徒步，拖动画面转向。" : "按 E 离舱，WASD 行走，拖动画面转向。") + gravityHint);
    if (station) {
      reading("#station-zone", station.zone);
      const visit = this.scene?.flightState()?.stationVisit;
      const dot = document.querySelector("#station-map-position")!;
      publishAttribute(dot, "cx", String(visit?.positionM[0] ?? 0));
      publishAttribute(dot, "cy", String(visit?.positionM[2] ?? 24));
    }
    if (!active) return;
    reading("#flight-system", station ? `TERRA 星舰 · ${station.zone}` : `当前位置 · ${getBody(walking?.bodyId ?? stats.nearest).name}地表`);
    reading("#flight-status", station
      ? this.paused ? "星舰探索已暂停" : `${station.zone} · 靠近驾驶台可${helm}`
      : this.paused ? "地表探索已暂停" : walking?.grounded ? inputHint("地表探索 · 靠近后按 E 返舱", "地表探索 · 靠近飞船可返舱") : "地表探索 · 腾空中");
    const range = formatRange(distanceDm);
    reading("#flight-distance-summary", range);
    const home = `${station ? "驾驶台" : "飞船"} ${range}`;
    if (this.markerName.textContent !== home) this.markerName.textContent = home;
    reading("#flight-speed", (walking?.speedMps ?? 0).toFixed(1));
    reading("#flight-speed-unit", "m/s");
    reading("#flight-engine", station ? "舰内行走 · 驾驶辅助接管" : "人物行走 · 飞船原地待命");
    reading("#flight-engine-range", inputHint("空格跳跃 · Shift 奔跑", "点「跳跃」起跳，按住「奔跑」加速"));
    const terrain = terrainName[walking?.bodyId ?? stats.nearest];
    reading("#flight-altitude", station ? `${station.zone} · 人工重力已启用`
      : !walking?.grounded ? "腾空中 · 重力持续生效"
      : terrain ? `${terrain} · 在地面` : "在地面 · 跟随当地重力");
    const inRange = station ? this.scene?.helmAvailable : walking?.grounded && distance <= BOARD_DISTANCE_M;
    const label = this.paused ? "请先继续探索" : station ? `${helm}（E）` : returnAction(distanceDm, !!walking?.grounded);
    const blocked = this.paused ? "请先继续探索" : inRange ? null
      : station ? `落地并靠近驾驶室前窗驾驶台 3 米内，按 E ${helm}`
      : !walking?.grounded ? "请先落地，再返回飞船" : "请靠近停泊飞船至 12 米内，再进入飞船";
    reading("#flight-land", label);
    pilotAction("#flight-land", label, blocked);
    this.marker.classList.toggle("return-available", !blocked);
  }
  private lockNavigation(locked: boolean, walking: boolean) {
    for (const button of document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("[data-body], #satellite-target, #star-system")) {
      if (button.disabled !== locked) button.disabled = locked;
      if (walking) {
        if (!this.navigationTitles.has(button)) this.navigationTitles.set(button, button.title);
        button.title = "请先返回飞船，再选择航行目的地";
      } else if (this.navigationTitles.has(button)) {
        button.title = this.navigationTitles.get(button)!;
        this.navigationTitles.delete(button);
      }
    }
    if (!walking) this.marker.classList.remove("return-available");
  }
  setViewBounds(bounds: FlightViewBounds) {
    this.viewBounds = bounds;
    if (this.active && this.lastTracking) this.positionTarget(this.lastTracking);
  }
  private positionTarget(stats: FlightTrackingStats) {
    const { width, height } = stats;
    const position = fitFlightTarget(stats.targetX * width / 100, stats.targetY * height / 100, stats.inView,
      this.viewBounds ?? { left: 0, top: 0, right: width, bottom: height }, stats, this.lastCaptionX);
    this.lastCaptionX = stats.chase ? position.x + position.labelX : undefined;
    this.marker.style.transform = `translate3d(${position.x}px, ${position.y}px, 0) translate(-50%, -50%)`;
    this.markerName.style.transform = `translate3d(${position.labelX}px, ${position.labelY}px, 0) translate(-50%, -50%)`;
  }
  private updateTracking(stats: FlightTrackingStats) {
    if (!this.active) return;
    const previous = this.lastTracking;
    const resized = previous?.width !== stats.width || previous.height !== stats.height;
    const modeChanged = this.walking !== this.trackedWalking;
    const chaseChanged = previous?.chase !== stats.chase;
    if (resized || chaseChanged || previous?.target !== stats.target) this.lastCaptionX = undefined;
    if (chaseChanged) this.marker.classList.toggle("chase", stats.chase);
    if (resized || chaseChanged || previous.targetX !== stats.targetX || previous.targetY !== stats.targetY || previous.inView !== stats.inView) {
      this.positionTarget(stats);
    }
    if (previous?.angle !== stats.angle)
      this.marker.style.setProperty("--target-angle", `${stats.angle}deg`);
    if (previous?.inView !== stats.inView) this.marker.classList.toggle("offscreen", !stats.inView);
    if (!this.walking && (stats.target !== previous?.target || modeChanged))
      this.markerName.textContent = getBody(stats.target).name;
    if (modeChanged || previous?.deceleration !== stats.deceleration) {
      this.deceleration.style.opacity = this.walking ? "0" : stats.deceleration.toFixed(3);
      this.deceleration.style.setProperty("--brake-scale", String(0.72 + stats.deceleration * 0.28));
    }
    if (modeChanged || previous?.steering !== stats.steering) this.aim.hidden = this.walking || !stats.steering;
    if (resized || previous.aimX !== stats.aimX || previous.aimY !== stats.aimY)
      this.aim.style.transform = `translate3d(${(0.5 + stats.aimX) * stats.width}px, ${(0.5 + stats.aimY) * stats.height}px, 0) translate(-50%, -50%)`;
    this.trackedWalking = this.walking;
    this.lastTracking = stats;
  }
}
