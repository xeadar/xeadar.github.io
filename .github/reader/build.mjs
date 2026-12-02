// Build from the same anonymous responses an unsigned visitor is allowed to see.
// Never write visitor responses, expiring media tickets or original works to Git.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cp, copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile, open } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tools = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { renderGuest } = require(join(tools, "render.cjs"));
const approvedAssets = JSON.parse(await readFile(join(tools, "assets.json"), "utf8"));
const origin = "https://xeadar.github.io";
const backend = "https://moon-arrow-v36-migration-review.sita2k.chatgpt.site";
const mode = process.argv[2] || "guest";
assert.ok(["guest", "live-only"].includes(mode));
const output = resolve(process.argv[3] || "_site");
const root = resolve(process.argv[4] || ".");
assert.notEqual(output, root);
const seenMedia = new Map();
const pages = [];
const basePages = ["/", "/read", "/world", "/world/map", "/systems", "/characters", "/art", "/music", "/films"];

const shell = await readFile(join(root, "index.html"), "utf8");
assert.ok(shell.includes('content="' + backend + '"') && shell.includes('<div id="root"></div>'));
await mkdir(output, { recursive: true });
assert.deepEqual(await readdir(output), [], "Build into an empty directory");

function pageFile(path) { return join(output, path.slice(1), "index.html"); }
async function writePage(path, html) {
  const filename = pageFile(path);
  await mkdir(dirname(filename), { recursive: true });
  await writeFile(filename, html);
}
// Copy only the runtime shell, icons and currently referenced application assets.
for (const filename of ["favicon.svg", "favicon.ico", "icons", ".nojekyll"]) {
  await cp(join(root, filename), join(output, filename), { recursive: true });
}
for (const match of shell.matchAll(/(?:href|src)="(\/moon-pages-assets\/[a-zA-Z0-9._-]+\.(?:js|css))"/g)) {
  await mkdir(join(output, "moon-pages-assets"), { recursive: true });
  await cp(join(root, match[1]), join(output, match[1]));
}
const allHtml = execFileSync("git", ["ls-files", "-z", "--", "index.html", "*/index.html"], { cwd: root, encoding: "utf8" })
  .split("\0").filter(Boolean);
assert.ok(allHtml.includes("auth/index.html") && allHtml.includes("read/vol-1/ch-25/index.html"));
for (const path of allHtml) await writePage("/" + path.replace(/(?:^|\/)index\.html$/, ""), shell);
await writeFile(join(output, "404.html"), shell);
if (mode === "live-only") {
  console.log("Published shell and account routes only. No guest snapshot or media in this artifact.");
  process.exit(0);
}

async function mapLimit(items, limit, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(items.length, limit) }, worker));
}
const temporaryStatuses = new Set([408, 429, 500, 502, 503, 504]);
async function readPublicResource(url, headers, timeoutMs) {
  for (let attempt = 0; attempt < 4; attempt++) {
    let delayMs = 2000 * 2 ** attempt;
    try {
      const response = await fetch(url, {
        headers, redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) {
        const body = Buffer.from(await response.arrayBuffer());
        return { response, body };
      }
      await response.body?.cancel();
      if (!temporaryStatuses.has(response.status) || attempt === 3) return { response, body: null };
      const hint = response.headers.get("retry-after");
      if (hint) {
        const wait = /^\d+$/.test(hint) ? Number(hint) * 1000 : Date.parse(hint) - Date.now();
        if (Number.isFinite(wait)) delayMs = Math.max(delayMs, wait);
        if (delayMs > 60000) return { response, body: null };
      }
    } catch (error) {
      if (attempt === 3) throw error;
    }
    console.warn("Temporary failure reading the public source. Retrying in " + delayMs + " ms.");
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }
}

function publicValue(key, value) {
  if (["reviewFormToken", "authorStudioHref", "readerKey", "identity_key", "access_token"].includes(key)) {
    throw new Error("Personal or management field in an anonymous page");
  }
  if (typeof value !== "string" || !value.startsWith("https://")) return value;
  const url = new URL(value);
  if (url.origin !== backend || !Object.hasOwn(approvedAssets, url.pathname) ||
      url.username || url.password || url.hash || !url.searchParams.has("ticket")) {
    throw new Error("Unexpected remote resource in an anonymous page");
  }
  seenMedia.set(url.pathname, value);
  return "/works/" + approvedAssets[url.pathname].file;
}
async function readPage(path) {
  const url = new URL("/api/pages/page", backend);
  url.searchParams.set("path", path);
  const { response, body } = await readPublicResource(url, { Origin: origin, Accept: "application/json" }, 45000);
  if (!response.ok) throw new Error("Guest page " + path + " returned HTTP " + response.status);
  const { data } = JSON.parse(body.toString("utf8"), publicValue);
  assert.ok(data?.path === path && data.role === "guest" && data.hosted === false, "Expected guest response for " + path);
  assert.ok(data.content?.view && data.content.view !== "error", "Unavailable guest page " + path);
  if (data.content.view === "chapter") {
    assert.ok(!data.content.canSave && !data.content.chapter.position && data.content.narrationHref);
    assert.ok(data.content.chapter.paragraphs.length > 0);
  }
  pages.push(data);
  return data.content;
}
const reading = await readPage("/read");
const chapters = reading.volumes.flatMap(v => v.chapters.filter(c => c.canRead && !c.sample).map(c => "/read/" + v.slug + "/" + c.slug));
assert.equal(chapters.length, 26, "Full review requires all 26 released chapters. Use live-only for withdrawal.");
const people = await readPage("/characters");
assert.equal(people.people.length, 9);
const mediaDetails = [];
for (const category of ["/music", "/art", "/films"]) {
  const library = await readPage(category);
  for (const item of library.entries) {
    assert.ok(!item.sample && item.ready && item.canUse && item.contentHref);
    mediaDetails.push(category + "/" + item.slug);
  }
}
const details = people.people.map(p => "/characters/" + p.key).concat(chapters, mediaDetails);
const loaded = new Set(pages.map(p => p.path));
const remaining = [...basePages.filter(p => !loaded.has(p)), ...details, "/account"];
const validPaths = new Set(allHtml.map(v => "/" + v.replace(/(?:^|\/)index\.html$/, "")));
assert.ok(remaining.every(p => validPaths.has(p)), "Unexpected reader path");
await mapLimit(remaining, 3, readPage);
assert.equal(seenMedia.size, Object.keys(approvedAssets).length, "Guest data must include each expected display asset");

// Download outside the reader's request path; only use registered files issued for this anonymous build.
const scratch = await mkdtemp(join(tmpdir(), "moon-guest-assets-"));
const blockSize = 8 * 1024 * 1024;
async function downloadAsset(target) {
  const item = approvedAssets[target], url = seenMedia.get(target);
  const destination = join(output, "works", item.file);
  const raw = join(scratch, basename(item.file));
  const file = await open(raw, "wx");
  const hash = createHash("sha256");
  try {
    for (let offset = 0; offset < item.bytes; ) {
      const ranged = item.bytes > 32 * 1024 * 1024;
      const end = ranged ? Math.min(offset + blockSize, item.bytes) - 1 : item.bytes - 1;
      const headers = ranged ? { Range: "bytes=" + offset + "-" + end } : {};
      const { response, body: data } = await readPublicResource(url, headers, 90000);
      assert.equal(response.status, ranged ? 206 : 200, "Unexpected HTTP status for " + item.file);
      if (ranged) assert.equal(response.headers.get("content-range"), "bytes " + offset + "-" + end + "/" + item.bytes);
      assert.equal(data.length, end - offset + 1, "Incomplete file " + item.file);
      await file.writeFile(data);
      hash.update(data);
      offset += data.length;
    }
    assert.equal(hash.digest("hex"), item.sha256, "Checksum mismatch for " + item.file);
  } finally { await file.close(); }
  await mkdir(dirname(destination), { recursive: true });
  if (extname(item.file) === ".webp") {
    // Keep full display dimensions; the lighter WebP editions improve access on slow networks.
    execFileSync("python3", [join(tools, "webp.py"), raw, destination]);
  } else await copyFile(raw, destination);
}
try { await mapLimit([...seenMedia.keys()], 3, downloadAsset); }
finally { await rm(scratch, { recursive: true, force: true }); }

for (const page of pages) {
  const json = JSON.stringify(page).replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
  const embedded = '<script type="application/json" id="moon-guest-page">' + json + "</script>";
  const html = shell.replace(/<noscript>[\s\S]*?<\/noscript>/, "")
    .replace('<div id="root"></div>', () => '<div id="root">' + renderGuest(page) + "</div>\n" + embedded);
  assert.ok(!html.includes("?ticket=") && !html.includes("/api/pages/stream/"), "Unexpected live ticket");
  await writePage(page.path, html);
}
async function siteBytes(dir) {
  let size = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const child = join(dir, entry.name);
    size += entry.isDirectory() ? await siteBytes(child) : (await stat(child)).size;
  }
  return size;
}
const total = await siteBytes(output);
assert.ok(total <= 1000000000, "GitHub Pages publication exceeds 1 GB: " + total);
console.log("Verified " + pages.length + " visitor pages and " + seenMedia.size + " original asset checksums; published size " + total + " bytes.");
