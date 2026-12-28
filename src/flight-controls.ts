import { emptyInput } from "./ship-dynamics";
import type { FlightInput, ShipDynamics } from "./ship-dynamics";

type LandingPhaseReader = () => ShipDynamics["landingPhase"] | undefined;
type SpaceAction = "jump" | "ascending" | "descending";

export class FlightControls {
  private keys = new Set<string>();
  private touch = new Set<string>();
  // Keep taps for one sample, separately so cancelling a touch cannot erase
  // a keyboard command. Manual braking always requires a held input.
  private pendingKeySpace?: SpaceAction;
  private pendingTouchSpace?: SpaceAction;
  private readonly landingPhase?: LandingPhaseReader;
  private mouseX = 0;
  private mouseY = 0;
  private pointer: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private steering = false;
  private walking = false;
  private canvas: HTMLCanvasElement;
  private cleanups: (() => void)[] = [];
  constructor(canvas: HTMLCanvasElement, landingPhase?: LandingPhaseReader) {
    this.canvas = canvas;
    this.landingPhase = landingPhase;
    const on = (target: EventTarget, name: string, handler: EventListener, capture = false) => {
      target.addEventListener(name, handler, capture);
      this.cleanups.push(() => target.removeEventListener(name, handler, capture));
    };
    on(window, "keydown", ((e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof Element &&
          e.target.closest("input,select,textarea"))
      )
        return;
      // Space/Enter belong to a focused native control. Other flight keys still
      // work after clicking a toolbar button, without requiring a canvas click.
      if (
        (e.code === "Space" || e.code === "Enter") &&
        e.target instanceof Element &&
        e.target.closest("button,a[href],summary")
      )
        return;
      if (
        [
          "KeyW",
          "KeyS",
          "KeyA",
          "KeyD",
          "KeyR",
          "KeyF",
          "KeyQ",
          "KeyE",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Space",
          "ShiftLeft",
          "ShiftRight",
        ].includes(e.code)
      ) {
        e.preventDefault();
        // Held actions already persist in keys. A repeat must never recreate
        // input cleared by a pause, focus loss or boarding.
        if (e.repeat) return;
        if (e.code === "Space") this.pendingKeySpace = this.spaceAction();
        this.keys.add(e.code);
      }
    }) as EventListener);
    // A disclosure can stop bubbling after focus moves while a key is held.
    // Release in capture phase so that key can never remain stuck in flight.
    on(window, "keyup", ((e: KeyboardEvent) => {
      this.keys.delete(e.code);
    }) as EventListener, true);
    // Pointer-operated toolbar actions return control to flight. Keyboard
    // activation retains focus so Space/Enter can keep operating the button.
    on(window, "click", ((e: MouseEvent) => {
      if (e.detail === 0 || !(e.target instanceof Element)) return;
      // A toolbar handler can replace the clicked icon/text before bubbling
      // reaches window. The event path retains its original button ancestor.
      const button = e.composedPath().find(node => node instanceof HTMLButtonElement
        && node.matches("#flight-ui button, #mode-flight, #focus-hud")) as HTMLButtonElement | undefined;
      if (button && button === document.activeElement) button.blur();
    }) as EventListener);
    on(window, "blur", (() => this.clear()) as EventListener);
    on(document, "visibilitychange", (() => this.clear()) as EventListener);
    on(canvas, "pointerdown", ((e: PointerEvent) => {
      if (e.button !== 0 || (e.pointerType === "mouse" && !this.walking) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      this.pointer = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    }) as EventListener);
    on(canvas, "pointermove", ((e: PointerEvent) => {
      if (e.pointerType === "mouse" && !this.walking) {
        if (this.pointer !== null || document.querySelector("dialog[open]")) return;
        const bounds = canvas.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        this.mouseX = ((e.clientX - bounds.left) / bounds.width - 0.5) * 2;
        this.mouseY = ((e.clientY - bounds.top) / bounds.height - 0.5) * 2;
        this.steering = !!(this.deadzone(this.mouseX) || this.deadzone(this.mouseY));
        return;
      }
      if (this.pointer !== e.pointerId) return;
      this.mouseX = Math.max(-1, Math.min(1, (e.clientX - this.lastX) / 80));
      this.mouseY = Math.max(-1, Math.min(1, (e.clientY - this.lastY) / 80));
      this.steering = true;
    }) as EventListener);
    const stop = ((e: PointerEvent) => {
      if (this.pointer === e.pointerId) {
        this.pointer = null;
        this.centerSteering();
      }
    }) as EventListener;
    on(canvas, "pointerup", stop);
    on(canvas, "pointercancel", stop);
    on(canvas, "lostpointercapture", stop);
    on(canvas, "pointerleave", (() => { if (this.pointer === null) this.centerSteering(); }) as EventListener);
    document
      .querySelectorAll<HTMLButtonElement>("[data-flight-input]")
      .forEach((button) => {
        const action = button.dataset.flightInput!;
        on(button, "pointerdown", ((e: PointerEvent) => {
          if (document.querySelector("dialog[open]")) return;
          e.preventDefault();
          button.setPointerCapture(e.pointerId);
          if (action === "Space") this.pendingTouchSpace = this.spaceAction();
          this.touch.add(action);
          button.classList.add("held");
        }) as EventListener);
        const release = ((event: PointerEvent) => {
          // Normal pointerup also causes lostpointercapture. Only an active
          // press lost before pointerup should discard an unsampled tap.
          if (this.touch.delete(action) && action === "Space" && event.type !== "pointerup")
            this.pendingTouchSpace = undefined;
          button.classList.remove("held");
        }) as EventListener;
        on(button, "pointerup", release);
        on(button, "pointercancel", release);
        on(button, "lostpointercapture", release);
      });
  }
  private spaceAction(): SpaceAction | undefined {
    if (this.walking) return "jump";
    const phase = this.landingPhase?.();
    return phase === "ascending" || phase === "descending" ? phase : undefined;
  }
  read(): FlightInput {
    if (document.querySelector("dialog[open]")) {
      this.clear();
      return emptyInput();
    }
    const has = (...keys: string[]) =>
      keys.some((k) => this.keys.has(k) || this.touch.has(k));
    const value = (positive: string, negative: string) =>
      Number(has(positive)) - Number(has(negative));
    // A tap to abort the approach must never brake a later manual flight
    // or cancel the opposite manoeuvre if guidance changed before this read.
    const action = (this.pendingKeySpace || this.pendingTouchSpace) && this.spaceAction();
    const tapped = action !== undefined && (action === this.pendingKeySpace || action === this.pendingTouchSpace);
    const input = {
      ...emptyInput(),
      throttle: value("KeyW", "KeyS"),
      strafe: value("KeyD", "KeyA"),
      lift: this.walking ? 0 : value("KeyR", "KeyF"),
      yaw: value("ArrowLeft", "ArrowRight"),
      pitch: value("ArrowUp", "ArrowDown"),
      roll: this.walking ? 0 : value("KeyQ", "KeyE"),
      boost: has("ShiftLeft", "ShiftRight"),
      brake: has("Space") || tapped,
      mouseX: this.deadzone(this.mouseX),
      mouseY: this.deadzone(this.mouseY),
    };
    this.pendingKeySpace = this.pendingTouchSpace = undefined;
    return input;
  }
  private deadzone(value: number) {
    return Math.sign(value) * Math.max(0, (Math.abs(value) - 0.08) / 0.92);
  }
  setWalking(active: boolean) {
    if (this.walking === active) return;
    this.clear();
    this.walking = active;
  }
  get aim() {
    // Touch drag uses a shorter on-screen throw than absolute mouse steering.
    const span = this.pointer === null ? 0.5 : 0.35;
    return { x: this.mouseX * span, y: this.mouseY * span, active: this.steering };
  }
  private centerSteering() {
    this.mouseX = 0;
    this.mouseY = 0;
    this.steering = false;
  }
  clear() {
    const pointer = this.pointer;
    this.pointer = null;
    if (pointer !== null && this.canvas.hasPointerCapture(pointer))
      this.canvas.releasePointerCapture(pointer);
    this.keys.clear();
    this.touch.clear();
    this.pendingKeySpace = this.pendingTouchSpace = undefined;
    this.centerSteering();
    document
      .querySelectorAll("[data-flight-input]")
      .forEach((b) => b.classList.remove("held"));
  }
  dispose() {
    const pointer = this.pointer;
    this.cleanups.forEach((f) => f());
    if (pointer !== null && this.canvas.hasPointerCapture(pointer))
      this.canvas.releasePointerCapture(pointer);
    this.clear();
  }
}
