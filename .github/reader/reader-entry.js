const url = new URL(window.location.href);
if (url.pathname.endsWith("/index.html")) {
  url.pathname = url.pathname.slice(0, -"index.html".length);
}
if (url.searchParams.has("pages-reader")) url.searchParams.delete("pages-reader");
if (url.href !== window.location.href) window.history.replaceState(null, "", url);

// Keep the server-rendered page readable if the browser disables session storage.
try {
  sessionStorage.removeItem("moon-arrow.pages-preview.v1");
  await import("./index-BeUkjgo_.js");
} catch (error) {
  console.error("The interactive reader could not start.", error);
}
