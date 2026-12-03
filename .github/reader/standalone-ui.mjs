import assert from "node:assert/strict";

// The archived UI ships precompiled. Adapt this pinned version for both the
// pre-rendered HTML and the interactive guest reader without editing the archive.
const positionMessages = [
  ["切換為已登入測試身份後，可保存閱讀位置。", "本次閱讀位置不會同步至帳號。"],
  ["ログイン済みのテスト状態に切り替えると、読書位置を保存できます。", "読書位置はアカウントに同期されません。"],
  ["Choose a signed-in test identity to save your reading position.", "Your reading position is not synced to an account."],
];
const infoLabels = { zh: "閱覽說明", ja: "閲覧案内", en: "Reader information" };

export function publicMarkup(markup, view) {
  const login = '<a class="button" href="/account/">登入</a>';
  if (view === "chapter") assert.ok(markup.includes(positionMessages[0][0]), "Unexpected chapter progress markup");
  if (view === "map" && markup.includes('class="map-stage"')) {
    // The image already has a public URL. It can display before JavaScript
    // replaces the static map with the interactive viewport.
    const loading = / aria-busy="true"><div class="map-loading" role="status">.*?<\/span><\/div>(?=<div class="map-stage")/s;
    assert.ok(loading.test(markup) && markup.includes("visibility:hidden"), "Unrecognized map placeholder");
    markup = markup.replace(loading, ">").replace("visibility:hidden", "visibility:visible");
  }
  return markup.replaceAll(login, "")
    .replaceAll('<a href="/account">會員</a>', '<a href="/account">' + infoLabels.zh + '</a>')
    .replace(positionMessages[0][0], positionMessages[0][1]);
}

export function publicModule(source) {
  const legacyEntry = 'var np=`moon-arrow.pages-session.v1`';
  const split = source.indexOf(legacyEntry);
  assert.ok(split > 0 && split === source.lastIndexOf(legacyEntry), "Unrecognized archived reader entry");
  let ui = source.slice(0, split);
  for (const [previous, current] of positionMessages) {
    assert.ok(ui.includes(previous), "Unrecognized reader progress text");
    ui = ui.replace(previous, current);
  }
  const accountLink = 'href:b(`/account`,s),children:(0,w.jsx)(D,{value:`會員`})';
  assert.equal(ui.split(accountLink).length, 3, "Unrecognized desktop or mobile reader navigation");
  ui = ui.replaceAll(accountLink, 'href:b(`/account`,s),children:' + JSON.stringify(infoLabels) + '[s]');
  return ui + '\nexport const { createRoot } = v, { jsx } = w, { useEffect } = _;\n' +
    'export { $f as Reader, y as normalizeLanguage };\n';
}
