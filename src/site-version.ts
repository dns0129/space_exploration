/** Shows a new deployment without interrupting an active flight. */
export function watchSiteVersion() {
  if (import.meta.env.VITE_PUBLIC_SITE !== "true") return;
  const revision = import.meta.env.VITE_SITE_REVISION;
  let checking: Promise<string | undefined> | undefined;
  let banner: HTMLElement | undefined;
  const check = () => {
    if (document.hidden || !navigator.onLine) return;
    // Focus, visibility and a manual refresh can coincide. Share one request.
    return checking ??= checkForUpdate().finally(() => {
      checking = undefined;
    });
  };
  async function checkForUpdate(): Promise<string | undefined> {
    try {
      const response = await fetch(
        `${import.meta.env.BASE_URL}version.json?t=${Date.now()}`,
        {
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        },
      );
      if (!response.ok) return;
      const latest = (await response.json())?.revision;
      if (typeof latest !== "string" || !/^[a-f0-9]{40}$/.test(latest)) return;
      if (latest === revision) {
        // A rollback may have made this document current again.
        banner?.remove();
        banner = undefined;
        return;
      }
      if (banner) return latest;
      banner = document.createElement("aside");
      banner.className = "site-update";
      banner.setAttribute("role", "status");
      banner.setAttribute("aria-live", "polite");
      banner.innerHTML = "<span>新版本已上线</span><button>刷新体验</button>";
      banner.style.cssText =
        "position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:5000;display:flex;align-items:center;gap:18px;padding:12px 18px;border:1px solid #dce89e66;border-radius:8px;background:#10151ef5;color:#edf0e5;font:14px system-ui;box-shadow:0 12px 40px #0008;white-space:nowrap";
      const refresh = banner.querySelector("button")!;
      refresh.style.cssText =
        "padding:8px 13px;border:0;border-radius:4px;background:#dce89e;color:#161c10;font:inherit;cursor:pointer";
      refresh.addEventListener("click", async () => {
        // The pilot may have kept flying through several deployments. Never
        // leave a working document until the current manifest is reachable.
        refresh.disabled = true;
        const target = await check();
        refresh.disabled = false;
        if (!refresh.isConnected || document.hidden) return;
        if (!target || !navigator.onLine) {
          refresh.textContent = "重试刷新";
          return;
        }
        const url = new URL(location.href);
        if (url.searchParams.get("build") === target) {
          // A cached HTML response can lag behind its incoming build query.
          // With a fragment the same URL would only navigate in-document.
          url.searchParams.set("_voyagerRefresh", String(Date.now()));
        } else {
          url.searchParams.set("build", target);
        }
        location.replace(url);
      });
      document.body.append(banner);
      return latest;
    } catch {
      // The current game remains usable during a connection interruption.
    }
  }
  const timer = setInterval(() => void check(), 60_000);
  const visible = () => {
    if (!document.hidden) void check();
  };
  const restored = (event: PageTransitionEvent) => {
    if (event.persisted) visible();
  };
  document.addEventListener("visibilitychange", visible);
  window.addEventListener("online", visible);
  window.addEventListener("focus", visible);
  window.addEventListener("pageshow", restored);
  window.addEventListener("pagehide", event => {
    // BFCache freezes timers and resumes the same document without rerunning this module.
    if (event.persisted) return;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", visible);
    window.removeEventListener("online", visible);
    window.removeEventListener("focus", visible);
    window.removeEventListener("pageshow", restored);
  });
  void check();
}
