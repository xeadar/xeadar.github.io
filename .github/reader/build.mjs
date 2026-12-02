import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tools = dirname(fileURLToPath(import.meta.url));
const root = resolve(tools, "../..");
const require = createRequire(import.meta.url);
const { renderGuest } = require("./render.cjs");
const [bundlePath, outputPath = "_site"] = process.argv.slice(2);
assert.ok(bundlePath, "Provide the extracted GitHub Release bundle");
const bundle = resolve(bundlePath);
const output = resolve(outputPath);
const shell = await readFile(join(root, "index.html"), "utf8");
const clientTag = '<script type="module" src="/moon-pages-assets/reader-entry.js"></script>';
const guestLogin = '<a class="button" href="/account/">登入</a>';
const legacyRoutes = new Set(["/account", "/account/downloads", "/auth"]);

const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8"));
assert.equal(manifest.format, 1, "Unexpected works manifest format");
const routes = execFileSync("git", ["ls-files", "-z", "--", "index.html", "*/index.html"], {
  cwd: root,
  encoding: "utf8",
}).split("\0").filter(Boolean).map(path => "/" + path.replace(/(?:^|\/)index\.html$/, ""));
const publicRoutes = routes.filter(route => !legacyRoutes.has(route)).sort();
assert.deepEqual(Object.keys(manifest.pages).sort(), publicRoutes, "Visitor routes differ from the release bundle");
assert.ok([...legacyRoutes].every(route => routes.includes(route)), "Missing legacy reader route");

const registry = JSON.parse(await readFile(join(tools, "assets.json"), "utf8"));
const workFiles = Object.values(registry).map(item => "works/" + item.file).sort();
assert.deepEqual(Object.keys(manifest.works).sort(), workFiles, "Unexpected works in the release bundle");
const referencedWorks = new Set();
const privateFields = new Set([
  "account", "authorStudioHref", "reviewFormToken", "readerKey", "identity_key",
  "access_token", "refresh_token", "session", "ticket",
]);

function visitorValue(key, value) {
  assert.ok(!privateFields.has(key), "Unexpected account or authorization data");
  if (typeof value === "string") {
    assert.ok(!/^\s*(?:https?:|\/\/|javascript:)/i.test(value) && !value.includes("?ticket="),
      "Unexpected remote or signed URL in the release bundle");
    if (value.startsWith("/works/")) referencedWorks.add(value.slice(1));
  }
  return value;
}

function renderDocument(markup, page) {
  const html = shell.replace('<div id="root"></div>', () => '<div id="root">' + markup + "</div>");
  if (!page) return html.replace(clientTag, "");

  const data = JSON.stringify(page).replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
  const embedded = '<script type="application/json" id="moon-guest-page">' + data + "</script>";
  return html.replace("</body>", () => "  " + embedded + "\n  </body>");
}

async function writePage(route, html) {
  const path = join(output, route.slice(1), "index.html");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, html);
}

await mkdir(output, { recursive: true });
assert.deepEqual(await readdir(output), [], "Build into an empty directory");
assert.ok(shell.includes(clientTag) && shell.includes('<div id="root"></div>'), "Unexpected reader HTML template");
for (const path of [
  ".nojekyll", "favicon.svg", "favicon.ico", "icons",
  "moon-pages-assets/index-BeUkjgo_.js", "moon-pages-assets/index-Csbb9V-L.css",
]) {
  await cp(join(root, path), join(output, path), { recursive: true });
}
await cp(join(tools, "reader-entry.js"), join(output, "moon-pages-assets", "reader-entry.js"));

for (const route of publicRoutes) {
  const record = manifest.pages[route];
  const expectedFile = join("pages", route.slice(1), "index.json");
  assert.equal(record.file, expectedFile);
  const bytes = await readFile(join(bundle, expectedFile));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), record.sha256, "Changed page " + route);
  const content = JSON.parse(bytes.toString("utf8"), visitorValue);
  assert.ok(typeof content.view === "string" && content.view !== "error", "Unavailable visitor page " + route);
  if (route.startsWith("/read/vol-1/")) {
    assert.equal(content.view, "chapter");
    assert.ok(content.chapter.paragraphs.length > 0 && !content.canSave && !content.chapter.position);
    assert.equal(content.narrationHref, "/works/reading/" + route.split("/").at(-1) + ".mp3");
  }
  const page = { path: route, content, role: "guest", hosted: false };
  await writePage(route, renderDocument(renderGuest(page).replaceAll(guestLogin, ""), page));
}
assert.deepEqual([...referencedWorks].sort(), workFiles, "Incomplete media references in the visitor pages");

for (const file of workFiles) {
  const source = join(bundle, file);
  const record = manifest.works[file];
  const info = await stat(source);
  assert.ok(info.isFile() && info.size > 0 && info.size === record.bytes, "Incomplete work " + file);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(source)) hash.update(chunk);
  assert.equal(hash.digest("hex"), record.sha256, "Changed work " + file);
  await cp(source, join(output, file));
}

const readerNotice = renderDocument(
  '<main class="container page ref-interior-page">' +
    '<div class="page-heading"><p class="eyebrow">MOON ARROW</p><h1>免登入閱覽</h1></div>' +
    '<section class="panel"><p>你可以直接閱讀本站已公開的章節，收聽朗讀與 OST，觀看 PV、角色圖、畫廊和世界地圖。</p>' +
    '<p>本站的會員登入、閱讀進度同步和授權下載目前暫停。</p>' +
    '<p><a class="button" href="/read/">前往章節目錄</a> <a class="button" href="/">返回首頁</a></p></section>' +
  '</main>',
);
for (const route of legacyRoutes) await writePage(route, readerNotice);
await writeFile(join(output, "404.html"), renderDocument(
  '<main class="container page ref-interior-page"><h1>找不到此頁面</h1>' +
    '<p><a class="button" href="/">返回首頁</a> <a class="button" href="/read/">前往章節目錄</a></p></main>',
));

async function siteBytes(dir) {
  let size = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    size += entry.isDirectory() ? await siteBytes(path) : (await stat(path)).size;
  }
  return size;
}
const total = await siteBytes(output);
assert.ok(total <= 1_000_000_000, "GitHub Pages publication exceeds 1 GB: " + total);
console.log("Verified " + publicRoutes.length + " visitor pages and " + workFiles.length +
  " public works from the GitHub Release bundle. Published size: " + total + " bytes.");
