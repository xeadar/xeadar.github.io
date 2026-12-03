import { createRoot, jsx, normalizeLanguage, Reader, useEffect } from "./reader-ui.js";

const url = new URL(window.location.href);
if (url.pathname.endsWith("/index.html")) url.pathname = url.pathname.slice(0, -"index.html".length);
if (url.searchParams.has("pages-reader")) url.searchParams.delete("pages-reader");
if (url.href !== window.location.href) window.history.replaceState(null, "", url);

const page = JSON.parse(document.getElementById("moon-guest-page").textContent);
const path = url.pathname.replace(/\/+$/, "") || "/";
if (page.path !== path || page.role !== "guest" || page.hosted || page.reviewFormToken || page.authorStudioHref) {
  throw new Error("Unexpected public reader data");
}
const language = normalizeLanguage(url.searchParams.get("lang"));

function startMapDrag(event) {
  if (event.pointerType !== "mouse" || event.button !== 0 || event.target.closest("button")) return;
  const viewport = event.target.closest(".map-stage")?.closest(".map-viewport");
  if (!viewport || (viewport.scrollWidth <= viewport.clientWidth && viewport.scrollHeight <= viewport.clientHeight)) return;

  const { pointerId, clientX, clientY } = event;
  const { scrollLeft, scrollTop } = viewport;
  function pan(move) {
    if (move.pointerId === pointerId) {
      viewport.scrollTo(scrollLeft + clientX - move.clientX, scrollTop + clientY - move.clientY);
    }
  }
  event.preventDefault();
  viewport.focus({ preventScroll: true });
  viewport.setPointerCapture(pointerId);
  viewport.style.cursor = "grabbing";
  viewport.addEventListener("pointermove", pan);
  viewport.addEventListener("lostpointercapture", () => {
    viewport.style.removeProperty("cursor");
    viewport.removeEventListener("pointermove", pan);
  }, { once: true });
}

function GuestReader() {
  useEffect(() => {
    if (page.path !== "/") {
      const heading = document.querySelector("main h1");
      const name = heading?.querySelector('.character-names [lang="' + document.documentElement.lang + '"]')
        ?? heading?.querySelector(".name-zh") ?? heading;
      if (name?.textContent.trim()) document.title = name.textContent.trim() + " | 月矢 / MOON ARROW";
    }
    if (window.location.hash && page.content.view !== "chapter") {
      try {
        document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
      } catch {
        // A malformed fragment can still open the page at its normal position.
      }
    }
    if (page.content.view === "map") {
      const root = document.getElementById("root");
      root.addEventListener("pointerdown", startMapDrag);
      return () => root.removeEventListener("pointerdown", startMapDrag);
    }
  }, []);
  return jsx(Reader, { data: page, language, readerControls: false });
}

createRoot(document.getElementById("root")).render(jsx(GuestReader, {}));
