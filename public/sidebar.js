
(() => {

  const loginState = document.querySelector("#community-account");
  const header = document.querySelector("header");
  if (!loginState || !header) return;

  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  };

  let account = null;

  const avatar = (size = "") => {
    const holder = el("span", { class: `acct-avatar ${size}`.trim() });
    const path = account?.image || "";
    if (path.startsWith("community/coimgs/")) {
      const img = el("img", { alt: "", referrerpolicy: "no-referrer" });
      img.src = new URL(path, "https://himachat.jp/").href;
      holder.append(img);
    } else {
      holder.textContent = (account?.name || "?").slice(0, 1);
    }
    return holder;
  };

  const chip = el("button", { type: "button", class: "acct-chip", "aria-haspopup": "menu", "aria-expanded": "false", hidden: "" });
  const burger = el("button", { type: "button", class: "acct-burger", "aria-label": "メニューを開く", "aria-expanded": "false", hidden: "", text: "☰" });
  const menu = el("div", { class: "acct-menu", role: "menu", hidden: "" });
  const backdrop = el("div", { class: "acct-backdrop", hidden: "" });

  const go = (fn) => () => {
    close();
    fn();
  };
  const click = (selector) => () => document.querySelector(selector)?.click();

  function openProfile() {
    if (!account) return;
    history.pushState({}, "", `/users/${account.id}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo({ top: 0 });
  }

  function item(label, handler, extra = "") {
    return el("button", { type: "button", role: "menuitem", class: `acct-item ${extra}`.trim(), text: label, onclick: go(handler) });
  }

  function buildMenu() {
    menu.replaceChildren(
      el("div", { class: "acct-menu-head" },
        avatar("large"),
        el("div", {},
          el("strong", { text: account.name || "(名前なし)" }),
          el("small", { text: `ID: ${account.id}` }),
        ),
      ),
      item("プロフィール", openProfile),
      item("プロフィールを編集", () => window.HimaManage?.open("profile")),
      item("メッセージ", () => window.HimaManage?.open("messages")),
      item("ユーザー検索", () => window.HimaManage?.open("search")),
      item("フレンド・ブロック・設定", () => window.HimaManage?.open("friends")),
      item("情報を更新", () => {
        click("#account-refresh")();
        click("#notification-refresh")();
      }),
      item("ログアウト", click("#community-logout"), "acct-danger"),
    );
    chip.replaceChildren(
      avatar(),
      el("span", { class: "acct-chip-text" },
        el("strong", { text: account.name || "(名前なし)" }),
        el("small", { text: `ID: ${account.id}` }),
      ),
    );
  }

  function isOpen() {
    return !menu.hidden;
  }
  function open() {
    if (!account) return;
    menu.hidden = false;
    backdrop.hidden = false;
    chip.setAttribute("aria-expanded", "true");
    burger.setAttribute("aria-expanded", "true");
    document.body.classList.add("acct-open");
  }
  function close() {
    menu.hidden = true;
    backdrop.hidden = true;
    chip.setAttribute("aria-expanded", "false");
    burger.setAttribute("aria-expanded", "false");
    document.body.classList.remove("acct-open");
  }
  const toggle = () => (isOpen() ? close() : open());

  chip.addEventListener("click", toggle);
  burger.addEventListener("click", toggle);
  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) close();
  });

  header.querySelector("nav")?.append(burger);
  document.body.append(chip, menu, backdrop);

  function sync() {
    const loggedIn = !loginState.hidden && account;
    chip.hidden = !loggedIn;
    burger.hidden = !loggedIn;
    if (!loggedIn) close();
  }

  window.addEventListener("hima:account", (event) => {
    account = event.detail;
    buildMenu();
    sync();
  });
  new MutationObserver(() => {
    if (loginState.hidden) account = null;
    sync();
  }).observe(loginState, { attributes: true, attributeFilter: ["hidden"] });

  const mobile = window.matchMedia("(max-width: 1023px)");

  const chatSettings = document.querySelector("#chat-settings");
  if (chatSettings && mobile.matches) chatSettings.open = false;

  const notifPanel = document.querySelector("#notification-panel");
  const notifHeading = document.querySelector("#notification-heading");
  if (notifPanel && notifHeading) {
    notifHeading.setAttribute("role", "button");
    notifHeading.setAttribute("tabindex", "0");
    notifHeading.classList.add("notif-toggle");
    const flip = () => {
      if (!mobile.matches) return;
      notifPanel.classList.toggle("notif-open");
      notifHeading.setAttribute("aria-expanded", String(notifPanel.classList.contains("notif-open")));
    };
    notifHeading.addEventListener("click", flip);
    notifHeading.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        flip();
      }
    });
  }
})();
