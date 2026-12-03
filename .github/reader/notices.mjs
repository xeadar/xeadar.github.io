const copy = {
  zh: {
    guest: "免登入閱覽", missing: "找不到此頁面", contents: "前往章節目錄", home: "返回首頁",
    access: "你可以直接閱讀本站已公開的章節，收聽朗讀與 OST，觀看 PV、角色圖、畫廊和世界地圖。",
    account: "本站的會員登入、閱讀進度同步和授權下載目前暫停。",
  },
  ja: {
    guest: "ログインせずに閲覧できます", missing: "ページが見つかりません", contents: "章の目次へ", home: "トップへ戻る",
    access: "公開中の章を読み、朗読や OST を聴き、PV・キャラクターイラスト・ギャラリー・世界地図を閲覧できます。",
    account: "会員ログイン、読書位置の同期、認証が必要なダウンロードは現在休止中です。",
  },
  en: {
    guest: "Read without signing in", missing: "Page not found", contents: "Chapter index", home: "Back to home",
    access: "You can read the published chapters, listen to narration and the OST, and explore the PV, character art, gallery and world map.",
    account: "Member sign-in, reading progress sync and authorized downloads are currently paused.",
  },
};

export function renderNotice(kind, language = "zh") {
  const words = copy[language];
  const info = kind === "guest";
  const suffix = language === "zh" ? "" : "?lang=" + language;
  const links = '<p><a class="button" href="/read/' + suffix + '">' + words.contents +
    '</a> <a class="button" href="/' + suffix + '">' + words.home + '</a></p>';
  const heading = info ? words.guest : words.missing;
  const body = info ? '<section class="panel"><p>' + words.access + '</p><p>' + words.account + '</p>' + links + '</section>' : links;
  return {
    title: heading,
    markup: '<main class="container page ref-interior-page" data-notice="' + kind + '">' +
      '<div class="page-heading"><p class="eyebrow">MOON ARROW</p><h1>' + heading + '</h1></div>' + body + '</main>',
  };
}

if (typeof document !== "undefined") {
  const lang = new URLSearchParams(location.search).get("lang");
  if (lang === "en" || lang === "ja") {
    const root = document.getElementById("root");
    const { title, markup } = renderNotice(root.querySelector("[data-notice]").dataset.notice, lang);
    root.innerHTML = markup;
    document.documentElement.lang = lang;
    document.title = title + " | 月矢 / MOON ARROW";
  }
}
