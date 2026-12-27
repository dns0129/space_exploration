/** Keep build/version parameters when switching modes. File previews can
 * restrict history changes to the fragment of the current document. */
export function replaceGameRoute(hash: string, mode: "observe" | "flight" = "observe") {
  const url = new URL(location.href);
  url.hash = hash;
  if (url.protocol === "http:" || url.protocol === "https:") {
    if (url.searchParams.get("scene") === "bridge-earth") url.searchParams.delete("scene");
    if (mode === "flight") url.searchParams.set("mode", "flight");
    else if (url.searchParams.get("mode") === "flight") url.searchParams.delete("mode");
  }
  if (url.href === location.href) return;
  try {
    history.replaceState(null, "", url);
  } catch {
    try { history.replaceState(null, "", url.hash); } catch { /* Isolated preview. */ }
  }
}
