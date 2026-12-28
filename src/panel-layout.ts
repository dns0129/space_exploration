import "./panel-layout.css";
import type { FlightViewBounds } from "./flight-target";

type Dock = "left" | "right" | "bottom";
type Workspace = Record<Dock, HTMLElement>;

const icons: Record<string, string> = {
  bodies: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M6 12C-7 25 29 9 21 6c-1-.4-3.4 0-5 1",
  destinations: "M20 11c0 5-8 11-8 11S4 16 4 11a8 8 0 0 1 16 0M15 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  "body-info": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c-6 3-6 15 0 18 6-3 6-15 0-18",
  "view-tools": "M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m13-3a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  altitude: "m5 10 7-6 7 6M5 16l7-6 7 6M4 21h16",
  placement: "m6 4 6 6 6-6m-6 6v6M2 16l4-2m16 2-4-2M2 16l10 5 10-5",
  settings: "M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  navigation: "M12 2 4 21l8-5 8 5Z",
  toolbar: "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M7 12h10m-8 0-3 5m9-5 3 5M12 4v5",
  warp: "m9 5 7 7-7 7m5-14 7 7-7 7M3 12h8",
  propulsion: "M3 17a9 9 0 1 1 18 0M12 15l5-6M7 19h10M5 12h2m5-7v2",
  status: "M2 13h5l3-8 4 14 3-8 2 2h3",
  surface: "M12 2v13m-5-5 5 5 5-5M3 17v4h18v-4",
  walking: "M14 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0m-9 9 3-4h6l4 4h3M12 9l-2 6-5 5m5-5 5 2 2 5",
  "deck-map": "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15",
  instruments: "M3 3h18v16H3ZM6 15v-4m4 4V7m4 8v-3m4 3V9",
  touch: "M8 9V4a2 2 0 0 1 4 0v7m0-3 6 1q3 1 2 6l-2 6h-8l-8-9q1-3 6 1v-4",
  keys: "M2 5h20v14H2ZM6 9h1m4 0h1m4 0h1M7 15h10",
};

const glyph = (path: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;


// Native activation of HUD buttons must not issue a brake or jump command.
function panelButton(label: string) {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", label);
  for (const event of ["keydown", "keyup"] as const) {
    button.addEventListener(event, e => {
      if (e.code === "Space" || e.code === "Enter") e.stopPropagation();
    });
  }
  return button;
}

/** Keep the same resume action reachable when either the pause state or
 * the toolbar disclosure changes, including a return from compact mode. */
export function positionPauseButton() {
  const button = document.getElementById("flight-pause");
  const toolbar = document.querySelector<HTMLElement>(".flight-toolbar");
  const dock = toolbar?.closest<HTMLElement>(".ui-dock-right");
  if (!button || !toolbar || !dock) return;
  if (button.getAttribute("aria-pressed") === "true" && toolbar.dataset.collapsed === "true") {
    if (button.parentElement !== dock) dock.prepend(button);
  } else if (button.parentElement === dock) {
    toolbar.querySelector("#flight-save-note")!.before(button);
  }
  dock.scrollTop = 0;
}

/** Keep the existing controls and handlers; only their layout and disclosure change. */
export class PanelLayout {
  private observe: Workspace;
  private flight: Workspace;
  private destinations: HTMLElement;
  private bodies: HTMLElement;
  private settings: HTMLElement;

  constructor(private onFlightBounds: (bounds: FlightViewBounds) => void) {
    this.observe = this.workspace(document.querySelector(".main")!, "observe");
    this.flight = this.workspace(document.querySelector("#flight-ui")!, "flight");
    this.bodies = this.panel(".planet-rail", "天体导航", "bodies", this.observe.left);
    this.destinations = this.panel(".destination-selectors", "目的地", "destinations", this.observe.right);
    this.panel(".planet-info", "天体档案", "body-info", this.observe.left);
    this.panel(".viewport-tools", "视角工具", "view-tools", this.observe.right);
    this.panel(".altitude", "观测高度", "altitude", this.observe.right);
    this.panel(".surface-placement", "地表探索", "placement", this.observe.right);
    this.settings = this.panel("#control-panel", "观测设置", "settings", this.observe.bottom);
    this.panel(".flight-navigation", "目标与着陆", "navigation", this.flight.left);
    this.panel(".flight-toolbar", "驾驶控制", "toolbar", this.flight.right);
    this.panel("#warp-engine", "跃迁引擎", "warp", this.flight.left);
    this.panel("#flight-propulsion", "推进控制", "propulsion", this.flight.right);
    this.panel(".flight-title", "航行状态", "status", this.flight.right);
    this.panel("#flight-surface", "着陆系统", "surface", this.flight.right);
    const walkingPanel = this.panel("#walking-panel", "探索仪表", "walking", this.flight.right);
    // A landing can finish while the pilot is looking at another panel.
    // Reveal the exit button once, without following live telemetry changes.
    let wasVisible = false;
    new ResizeObserver(([entry]) => {
      const visible = entry.contentRect.height > 0;
      if (visible && !wasVisible) this.flight.right.scrollTop = 0;
      wasVisible = visible;
    }).observe(walkingPanel);
    this.panel("#station-map", "舰内导览", "deck-map", this.flight.left);
    this.panel(".flight-instruments", "航行仪表", "instruments", this.flight.bottom);
    this.panel(".flight-touch", "触屏操控", "touch", this.flight.bottom);
    this.panel(".flight-key-guide", "快捷操作", "keys", this.flight.right, false);
    this.addRailControls();
    this.addFocusMode();
    this.fitOverlays();
    this.expand(this.settings, true);
  }

  // Read the panel boundaries only when the layout changes. In portrait
  // the two side docks sit together above the view, with touch pads below.
  private fitOverlays() {
    const ui = document.querySelector<HTMLElement>("#flight-ui")!;
    const toast = document.querySelector<HTMLElement>("#toast")!;
    const observer = new ResizeObserver(() => {
      const flying = !ui.hidden;
      const { left, right, bottom } = flying ? this.flight : this.observe;
      const l = left.getBoundingClientRect(), r = right.getBoundingClientRect();
      if (!l.width || !r.width) return;
      const stacked = r.left - l.right < 144;
      const upperEdge = stacked ? Math.max(l.bottom, r.bottom) : Math.max(l.top, r.top);
      // Use the actual gap, including compact mode and orientation changes.
      // A pointer-transparent notice can still hide the labels of controls.
      const start = stacked ? l.left : l.right;
      const end = stacked ? r.right : r.left;
      toast.style.setProperty("--notice-center", `${(start + end) / 2}px`);
      toast.style.setProperty("--notice-top", `${upperEdge + 7}px`);
      toast.style.setProperty("--notice-width", `${end - start - 14}px`);
      if (!flying) return;
      const frame = ui.getBoundingClientRect();
      if (!frame.width || !frame.height) return;
      const base = bottom.getBoundingClientRect();
      const top = upperEdge - frame.top;
      const lower = (base.height ? base.top - frame.top : frame.height);
      this.onFlightBounds({
        left: stacked ? 0 : l.right - frame.left,
        right: stacked ? frame.width : r.left - frame.left,
        top, bottom: lower,
      });
    });
    for (const node of [ui, ...Object.values(this.flight), ...Object.values(this.observe)]) observer.observe(node);
  }

  setMode(flying: boolean) {
    const workspace = flying ? this.flight : this.observe;
    workspace.left.prepend(this.bodies);
    (flying ? workspace.left : workspace.right).prepend(this.destinations);
    // Mode switches must not leave a panel scrolled out of reach.
    for (const dock of Object.values(workspace)) dock.scrollTop = 0;
  }

  toggleSettings() {
    this.expand(this.settings, this.settings.dataset.collapsed === "true");
  }

  closeSettings() {
    this.expand(this.settings, false);
  }

  private addRailControls() {
    const strip = this.bodies.querySelector<HTMLElement>(".ui-panel-inner")!;
    const stepper = document.createElement("div");
    stepper.className = "rail-stepper";
    const controls = [-1, 1].map(direction => {
      const button = panelButton(direction < 0 ? "向前浏览天体" : "向后浏览天体");
      button.setAttribute("aria-controls", "panel-content-bodies");
      button.innerHTML = glyph(direction < 0 ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6");
      button.onclick = () => strip.scrollBy({
        left: direction * Math.max(50, strip.clientWidth - 42),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
      stepper.append(button);
      return button;
    });
    this.bodies.append(stepper);
    const sync = () => {
      const limit = strip.scrollWidth - strip.clientWidth;
      stepper.hidden = limit < 2;
      controls[0].disabled = strip.scrollLeft < 1;
      controls[1].disabled = strip.scrollLeft >= limit - 1;
    };
    strip.addEventListener("scroll", sync, { passive: true });
    new ResizeObserver(sync).observe(strip);
    new MutationObserver(sync).observe(this.bodies, { attributeFilter: ["aria-label"] });
  }

  private addFocusMode() {
    // The camera remains interactive, with touch controls and telemetry intact.
    const button = panelButton("精简驾驶台");
    button.id = "focus-hud";
    button.className = "icon-button";
    button.innerHTML = glyph("M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 12h8");
    button.setAttribute("aria-pressed", "false");
    const restore: HTMLElement[] = [];
    button.title = "精简驾驶台 · 收起次要仪表";
    button.onclick = () => {
      const compact = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(compact));
      button.title = compact ? "恢复完整驾驶台" : "精简驾驶台 · 收起次要仪表";
      const root = this.flight.left.parentElement!;
      if (compact) {
        // Use the existing landing, return and camera controls, even if a
        // player folded those panels. Restore their choices on leaving.
        for (const id of ["navigation", "toolbar", "walking", "warp"]) {
          const panel = root.querySelector<HTMLElement>(`[data-panel="${id}"]`)!;
          if (panel.dataset.collapsed !== "true") continue;
          restore.push(panel);
          this.expand(panel, true);
        }
      } else {
        for (const panel of restore.splice(0)) this.expand(panel, false);
      }
      root.classList.toggle("ui-compact", compact);
      this.flight.left.scrollTop = this.flight.right.scrollTop = 0;
    };
    document.querySelector(".header-tools")!.prepend(button);
  }

  private workspace(parent: Element, mode: string): Workspace {
    const root = document.createElement("div");
    root.className = `ui-workspace ui-workspace-${mode}`;
    const docks = {} as Workspace;
    for (const name of ["left", "right", "bottom"] as const) {
      const dock = document.createElement("div");
      dock.className = `ui-dock ui-dock-${name}`;
      docks[name] = dock;
      root.append(dock);
    }
    parent.append(root);
    return docks;
  }

  private panel(selector: string, title: string, id: string, dock: HTMLElement, expanded = true) {
    const panel = document.querySelector<HTMLElement>(selector)!;
    panel.classList.add("ui-panel");
    panel.dataset.panel = id;
    const body = document.createElement("div");
    body.className = "ui-panel-body";
    body.id = `panel-content-${id}`;
    const inner = document.createElement("div");
    inner.className = "ui-panel-inner";
    inner.append(...panel.childNodes);
    body.append(inner);
    const toggle = panelButton(title);
    toggle.className = "ui-panel-toggle";
    toggle.setAttribute("aria-controls", body.id);
    toggle.innerHTML = `<span>${glyph(icons[id])}${title}</span><span class="ui-panel-chevron" aria-hidden="true">${glyph("m6 14 6-6 6 6")}</span>`;
    toggle.addEventListener("click", () => this.expand(panel, panel.dataset.collapsed === "true"));
    panel.append(toggle, body);
    dock.append(panel);
    this.expand(panel, expanded);
    return panel;
  }

  private expand(panel: HTMLElement, expanded: boolean) {
    const toggle = panel.querySelector<HTMLButtonElement>(":scope > .ui-panel-toggle")!;
    const body = panel.querySelector<HTMLElement>(":scope > .ui-panel-body")!;
    // A collapsed control must also leave the keyboard tab order.
    if (!expanded && body.contains(document.activeElement)) toggle.focus({ preventScroll: true });
    if (!expanded) {
      // Folding a touch pad while another finger holds thrust must release that input.
      body.querySelectorAll<HTMLButtonElement>("[data-flight-input].held").forEach(button =>
        button.dispatchEvent(new Event("pointercancel")));
    }
    body.inert = !expanded;
    body.setAttribute("aria-hidden", String(!expanded));
    panel.dataset.collapsed = String(!expanded);
    if (panel.dataset.panel === "toolbar" && document.getElementById("flight-pause")?.getAttribute("aria-pressed") === "true")
      positionPauseButton();
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-label", `${expanded ? "收起" : "展开"}${toggle.firstElementChild!.textContent}`);
    if (panel === this.settings) {
      document.querySelector("#mobile-settings")?.setAttribute("aria-expanded", String(expanded));
    }
  }
}
