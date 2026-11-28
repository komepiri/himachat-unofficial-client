
(() => {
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

  async function api(url, method = "GET", body) {
    const response = await fetch(url, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "操作できませんでした。");
    }
    return result;
  }

  const decodeHtml = (value) =>
    new DOMParser().parseFromString(String(value ?? ""), "text/html").documentElement.textContent;

  const btn = (label, onclick, extra = "") =>
    el("button", { type: "button", class: `manage-btn ${extra}`.trim(), text: label, onclick });

  async function mountUserActions(container, userId) {
    const box = el("div", { class: "user-actions" });
    container.append(box);
    const status = el("p", { class: "manage-status", role: "status", "aria-live": "polite" });

    async function run(label, fn) {
      status.textContent = `${label}…`;
      try {
        await fn();
        status.textContent = "";
        await render();
      } catch (error) {
        status.textContent = error.message;
      }
    }

    async function render() {
      let data;
      try {
        data = await api(`/api/community/users/${encodeURIComponent(userId)}/relation`);
      } catch (error) {
        box.replaceChildren(el("p", { class: "manage-status", text: error.message }));
        return;
      }
      const rows = [];
      const profile = data.profile;
      const facts = [
        profile.zyuusho && ["住所", profile.zyuusho],
        profile.many && ["フレンド", profile.many],
        profile.tlsuu && ["投稿", profile.tlsuu],
      ].filter(Boolean);
      if (facts.length) {
        rows.push(
          el("ul", { class: "manage-facts-list" },
            ...facts.map(([label, value]) =>
              el("li", {}, el("small", { text: label }), el("span", { text: decodeHtml(value) })),
            ),
          ),
        );
      }
      if (profile.shoukai) {
        const text = decodeHtml(profile.shoukai);
        const body = el("div", { class: "manage-intro-body", text });
        const wrap = el("div", { class: "manage-intro-box" }, el("small", { text: "紹介文" }), body);
        if (text.length > 160 || text.split("\n").length > 5) {
          body.classList.add("clamped");
          wrap.append(btn("続きを読む", (event) => {
            const open = body.classList.toggle("clamped");
            event.target.textContent = open ? "続きを読む" : "閉じる";
          }, "manage-more"));
        }
        rows.push(wrap);
      }

      const actions = el("div", { class: "manage-row" });
      if (data.isSelf) {
        actions.append(
          el("span", { class: "manage-badge", text: "自分" }),
          btn("プロフィールを編集", () => open("profile")),
        );
      } else if (data.friend) {
        actions.append(
          el("span", { class: "manage-badge", text: "フレンド" }),
          btn("メッセージ", () => openMessages(userId)),
          btn("フレンドを解除", () => {
            if (!confirm("フレンドを解除しますか？")) return;
            run("解除しています", () => api(`/api/community/friends/${userId}/remove`, "POST"));
          }),
        );
      } else if (data.incoming) {
        const appeal = el("p", { class: "manage-intro" });
        appeal.textContent = `申請されています: ${decodeHtml(data.incoming.appeal)}`;
        rows.push(appeal);
        actions.append(
          btn("承認する", () => run("承認しています", () => api(`/api/community/friends/${userId}/accept`, "POST"))),
          btn("拒否する", () => run("拒否しています", () => api(`/api/community/friends/${userId}/reject`, "POST"))),
        );
      } else if (data.outgoing) {
        actions.append(
          el("span", { class: "manage-badge", text: "フレンド申請中" }),
          btn("申請を取り消す", () =>
            run("取り消しています", () => api(`/api/community/friends/${data.outgoing.sinseiid}/cancel`, "POST")),
          ),
        );
      } else {
        const appeal = el("textarea", {
          class: "manage-input",
          rows: "2",
          maxlength: "200",
          placeholder: "一言添える(任意)",
        });
        rows.push(appeal);
        actions.append(
          btn("フレンド申請", () =>
            run("申請しています", () =>
              api(`/api/community/friends/${userId}/request`, "POST", { appeal: appeal.value }),
            ),
          ),
        );
      }
      if (!data.isSelf) {
        actions.append(
          btn("ブロック", () => {
            if (!confirm("このユーザーをブロックしますか？")) return;
            run("ブロックしています", () => api("/api/community/blocks", "POST", { id: userId }));
          }, "manage-danger"),
          btn("非表示", () => {
            if (!confirm("このユーザーの投稿を非表示にしますか？")) return;
            run("設定しています", () => api("/api/community/hides", "POST", { id: userId }));
          }),
        );
      }
      rows.push(actions, status);
      box.replaceChildren(...rows);
    }
    await render();
  }

  const dialog = el("dialog", { class: "manage-dialog", "aria-labelledby": "manage-title" });
  const tabs = el("div", { class: "manage-tabs", role: "tablist" });
  const panel = el("div", { class: "manage-panel" });
  dialog.append(
    el("div", { class: "manage-head" },
      el("h2", { id: "manage-title", text: "フレンド・メッセージ・設定" }),
      btn("閉じる", () => dialog.close()),
    ),
    tabs,
    panel,
  );

  const TABS = [
    ["friends", "フレンド", renderFriends],
    ["blocks", "ブロック", () => renderUserList("blocks", "ブロック", "解除")],
    ["hides", "非表示", () => renderUserList("hides", "非表示", "解除")],
    ["search", "ユーザー検索", renderSearch],
    ["messages", "メッセージ", renderMessages],
    ["profile", "プロフィール編集", renderProfileEdit],
  ];
  let currentTab = "friends";

  function openTab(key) {
    stopThreadTimer();
    currentTab = key;
    for (const node of tabs.children) {
      node.setAttribute("aria-selected", String(node.dataset.tab === key));
    }
    panel.replaceChildren(el("p", { class: "manage-status", text: "読み込み中…" }));
    TABS.find(([k]) => k === key)[2]().catch((error) => {
      panel.replaceChildren(el("p", { class: "manage-status", text: error.message }));
    });
  }
  for (const [key, label] of TABS) {
    const tab = el("button", { type: "button", role: "tab", "data-tab": key, text: label, onclick: () => openTab(key) });
    tabs.append(tab);
  }

  const userLink = (row) =>
    el("a", { href: `/users/${row.id}`, class: "manage-link", text: `${decodeHtml(row.name) || "(名前なし)"}  ID:${row.id}` });

  let friendPage = 0;
  async function renderFriends() {
    const data = await api(`/api/community/friends?page=${friendPage}`);
    const status = el("p", { class: "manage-status", role: "status" });
    const reload = () => openTab("friends");
    const act = async (label, url) => {
      status.textContent = `${label}…`;
      try {
        await api(url, "POST");
        reload();
      } catch (error) {
        status.textContent = error.message;
      }
    };
    const list = el("div", { class: "manage-list" });
    for (const row of data.requests) {
      const appeal = el("div", { class: "manage-intro" });
      appeal.textContent = decodeHtml(row.appeal);
      list.append(
        el("div", { class: "manage-item manage-item-request" },
          userLink(row), el("small", { text: "フレンド申請" }), appeal,
          el("div", { class: "manage-row" },
            btn("承認", () => act("承認しています", `/api/community/friends/${row.id}/accept`)),
            btn("拒否", () => act("拒否しています", `/api/community/friends/${row.id}/reject`)),
            btn("ブロック", () => {
              if (!confirm("このユーザーをブロックしますか？")) return;
              api("/api/community/blocks", "POST", { id: row.id }).then(reload).catch((e) => (status.textContent = e.message));
            }, "manage-danger"),
          ),
        ),
      );
    }
    for (const row of data.friends) {
      list.append(
        el("div", { class: "manage-item" },
          userLink(row), el("small", { text: row.updated }),
          btn("解除", () => {
            if (!confirm("フレンドを解除しますか？")) return;
            act("解除しています", `/api/community/friends/${row.id}/remove`);
          }),
        ),
      );
    }
    if (!data.requests.length && !data.friends.length) {
      list.append(el("p", { class: "manage-status", text: "表示できるフレンドはいません。" }));
    }
    const pager = el("div", { class: "manage-row" },
      btn("前へ", () => { friendPage = Math.max(0, friendPage - 1); openTab("friends"); }),
      el("span", { class: "manage-status", text: `${friendPage + 1} ページ` }),
      btn("次へ", () => { friendPage += 1; openTab("friends"); }),
    );
    panel.replaceChildren(list, pager, status);
  }

  async function renderUserList(kind, title, removeLabel) {
    const data = await api(`/api/community/${kind}`);
    const status = el("p", { class: "manage-status", role: "status" });
    const input = el("input", { class: "manage-input", inputmode: "numeric", placeholder: "ユーザーID", "aria-label": "ユーザーID" });
    const list = el("div", { class: "manage-list" });
    for (const row of data.list) {
      list.append(
        el("div", { class: "manage-item" },
          userLink(row), el("small", { text: row.updated }),
          btn(removeLabel, async () => {
            status.textContent = "解除しています…";
            try {
              await api(`/api/community/${kind}/${row.id}/remove`, "POST");
              openTab(kind);
            } catch (error) {
              status.textContent = error.message;
            }
          }),
        ),
      );
    }
    if (!data.list.length) list.append(el("p", { class: "manage-status", text: `${title}しているユーザーはいません。` }));
    const add = el("div", { class: "manage-row" }, input,
      btn(`${title}に追加`, async () => {
        status.textContent = "追加しています…";
        try {
          await api(`/api/community/${kind}`, "POST", { id: input.value.trim() });
          openTab(kind);
        } catch (error) {
          status.textContent = error.message;
        }
      }),
    );
    panel.replaceChildren(list, add, status);
  }

  async function renderProfileEdit() {
    const data = await api("/api/community/profile/edit");
    const doc = new DOMParser().parseFromString(data.source, "text/html");
    const imgid = doc.querySelector(".imgid")?.textContent.trim() || "0";

    doc.querySelectorAll("script,style,link,iframe,object,embed,img,a,form,button").forEach((n) => n.remove());
    for (const node of doc.body.querySelectorAll("*")) {
      for (const attr of [...node.attributes]) {
        if (/^on/i.test(attr.name) || /^(href|src|style)$/i.test(attr.name)) node.removeAttribute(attr.name);
      }
    }
    const form = el("form", { class: "manage-profile" });
    form.append(...doc.body.childNodes);
    const need = ["editform_name", "editform_nazo1"];
    if (need.some((cls) => !form.querySelector(`.${cls}`))) {
      throw new Error("プロフィール編集フォームの形式が想定と違うため、表示できませんでした。");
    }

    const others = ".editform_name,.editform_shoukai,.editform_nazo1,.editform_nazo2,.editform_zyuusho";
    const removeBlock = (node) => {
      let target = node;
      while (target.parentElement && target.parentElement !== form && !target.parentElement.querySelector(others)) {
        target = target.parentElement;
      }
      target.remove();
    };
    const moziField = form.querySelector(".editform_mozi");
    if (moziField) removeBlock(moziField);
    for (const node of [...form.querySelectorAll("*")]) {
      if (!node.isConnected || node.querySelector(others) || node.querySelector("input,select,textarea")) continue;
      if (/募集/.test(node.textContent)) removeBlock(node);
    }
    const setValue = (cls, value) => {
      const node = form.querySelector(`.${cls}`);
      if (node) node.value = decodeHtml(value);
    };
    setValue("editform_name", data.name);
    setValue("editform_shoukai", data.shoukai);
    setValue("editform_nazo2", data.hitokoto);

    const status = el("p", { class: "manage-status", role: "status", "aria-live": "polite" });
    const checked = (cls) => form.querySelector(`.${cls}:checked`)?.value ?? "";
    const val = (cls) => form.querySelector(`.${cls}`)?.value ?? "";
    const save = btn("保存", async () => {
      save.disabled = true;
      status.textContent = "保存しています…";
      try {
        await api("/api/community/profile", "POST", {
          name: val("editform_name"),
          seibetu: checked("editform_seibetu"),
          nennrei: val("editform_nazo1"),
          zyuusho: val("editform_zyuusho"),
          shoukai: val("editform_shoukai"),
          hitokoto: val("editform_nazo2"),
          mozi: decodeHtml(data.yobikomi),
          iyayo: checked("editform_iyayo"),
          koukaihani: checked("editform_koukaihani"),
          imgid,
        });
        status.textContent = "保存しました。";
        document.querySelector("#account-refresh")?.click();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    });
    panel.replaceChildren(
      el("p", { class: "manage-status", text: "プロフィール画像の変更は、このクライアントではまだできません(現在の画像は維持されます)。" }),
      form, el("div", { class: "manage-row" }, save), status,
    );
  }

  let thread = null;
  let threadTimer = null;
  const stopThreadTimer = () => {
    clearInterval(threadTimer);
    threadTimer = null;
  };

  async function renderMessages() {
    stopThreadTimer();
    if (thread) return renderThread();
    const data = await api("/api/community/messages?page=1");
    const list = el("div", { class: "manage-list" });
    for (const row of data.list) {
      list.append(
        el("button", {
          type: "button",
          class: "manage-item manage-msgrow",
          onclick: () => { thread = { id: row.id, name: row.name }; openTab("messages"); },
        },
          el("strong", { text: `${decodeHtml(row.name)}  ID:${row.id}` }),
          row.unread ? el("span", { class: "manage-badge", text: `未読 ${row.unread}` }) : el("span"),
          el("small", { class: "manage-last", text: decodeHtml(row.last) }),
        ),
      );
    }
    if (!data.list.length) list.append(el("p", { class: "manage-status", text: "メッセージはありません。" }));
    panel.replaceChildren(list);
  }

  function messageNode(msg, onDelete) {
    const body = el("div", { class: "manage-intro-body" });
    body.textContent = decodeHtml(msg.text);
    const node = el("div", { class: "manage-msg" },
      el("div", { class: "manage-msg-head" },
        el("strong", { text: decodeHtml(msg.name) }),
        el("small", { text: `${msg.read ? "既読 " : ""}${msg.updated}` }),
      ),
      body,
    );
    for (const path of msg.images) {
      node.append(el("a", { class: "manage-link", href: new URL(path, "https://himachat.jp/").href, target: "_blank", rel: "noopener noreferrer", text: "[画像]" }));
    }
    node.append(el("small", { class: "manage-del", text: "削除", onclick: () => onDelete(msg, node) }));
    return node;
  }

  async function renderThread() {
    const { id } = thread;
    const status = el("p", { class: "manage-status", role: "status", "aria-live": "polite" });
    const box = el("div", { class: "manage-thread" });
    const input = el("textarea", { class: "manage-input", rows: "3", maxlength: "5000", placeholder: "メッセージ" });
    const send = btn("送信", async () => {
      if (!input.value.trim()) return;
      send.disabled = true;
      status.textContent = "送信しています…";
      try {
        await api(`/api/community/messages/${id}/send`, "POST", { text: input.value });
        input.value = "";
        status.textContent = "";
        await load();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        send.disabled = false;
      }
    });
    const onDelete = async (msg, node) => {
      if (!confirm("このメッセージを削除しますか？")) return;
      try {
        await api(`/api/community/messages/${msg.id}/delete`, "POST");
        node.remove();
      } catch (error) {
        status.textContent = error.message;
      }
    };
    async function load(more = 0, append = false) {
      const data = await api(`/api/community/messages/${id}?more=${more}`);
      thread.name = data.name || thread.name;
      title.textContent = decodeHtml(thread.name) || `ID:${id}`;
      const nodes = data.messages.map((msg) => messageNode(msg, onDelete));
      if (append) {
        box.querySelector(".manage-more")?.remove();
        box.append(...nodes);
      } else {
        box.replaceChildren(...nodes);
        api(`/api/community/messages/${id}/read`, "POST").catch(() => {});
      }
      if (!nodes.length && !append) box.append(el("p", { class: "manage-status", text: "メッセージはまだありません。" }));
      if (data.more) box.append(btn("さらに読み込む", () => load(data.more, true).catch((e) => (status.textContent = e.message)), "manage-more"));
    }
    const title = el("strong", { text: decodeHtml(thread.name) || `ID:${id}` });
    panel.replaceChildren(
      el("div", { class: "manage-row" },
        btn("← 一覧", () => { thread = null; openTab("messages"); }),
        title,
        btn("更新", () => load().catch((e) => (status.textContent = e.message))),
      ),
      input, el("div", { class: "manage-row" }, send), status, box,
    );
    await load();

    threadTimer = setInterval(() => {
      if (document.hidden || !dialog.open || input.value) return;
      load().catch(() => {});
    }, 30_000);
  }

  function openMessages(targetId, name = "") {
    thread = targetId ? { id: String(targetId), name } : null;
    open("messages");
  }

  let searchState = { word: "", type: "0", page: 1 };
  async function renderSearch() {
    const status = el("p", { class: "manage-status", role: "status", "aria-live": "polite" });
    const results = el("div", { class: "search-results" });
    const pager = el("div", { class: "manage-row search-pager" });
    const input = el("input", { class: "manage-input", type: "search", maxlength: "100", placeholder: "検索語(空欄で一覧)", "aria-label": "検索語", value: searchState.word });
    const types = [["0", "名前"], ["1", "一言"], ["2", "ID"]];
    const radios = types.map(([value, label]) =>
      el("label", { class: "manage-radio" },
        el("input", { type: "radio", name: "search-type", value, ...(searchState.type === value ? { checked: "" } : {}) }),
        label,
      ),
    );
    const clean = (text) => text.replace(/[ \t\r]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

    async function run(page) {
      searchState = {
        word: input.value.trim(),
        type: radios.find((r) => r.querySelector("input").checked).querySelector("input").value,
        page,
      };
      status.textContent = "検索しています…";
      results.replaceChildren();
      pager.replaceChildren();
      try {
        const query = new URLSearchParams({ word: searchState.word, type: searchState.type, page: String(page) });
        const data = await api(`/api/community/search?${query}`);
        const doc = new DOMParser().parseFromString(data.source, "text/html");
        let count = 0;
        for (const card of doc.querySelectorAll(".co_serchuserul")) {
          const id = /CoUserWindow\(\s*(\d{1,15})\s*\)/.exec(card.getAttribute("onclick") || "")?.[1];
          if (!id) continue;
          count += 1;
          const heading = card.querySelector("h4");
          const idTag = heading?.querySelector(".small_coid");
          idTag?.remove();
          const name = clean(heading?.textContent || "") || "(名前なし)";
          const profile = clean(card.querySelector(".profile")?.textContent || "");
          const hitokoto = clean(card.querySelector(".hitokoto")?.textContent || "");
          const body = el("div", { class: "search-hitokoto", text: hitokoto });
          if (hitokoto.length > 80 || hitokoto.split("\n").length > 2) body.classList.add("pr-clamped");
          results.append(
            el("a", { href: `/users/${id}`, class: "search-card" },
              el("div", { class: "search-head" },
                el("strong", { text: name }),
                el("small", { text: `ID:${id}` }),
              ),
              profile ? el("div", { class: "search-profile", text: profile }) : "",
              hitokoto ? body : "",
            ),
          );
        }
        status.textContent = count ? "" : "該当するユーザーはいません。";
        const pages = new DOMParser().parseFromString(data.pagenation || "", "text/html");
        for (const link of pages.querySelectorAll("a.page")) {
          const target = Number(/SerchUser\([^,]*,\s*\d+\s*,\s*(\d+)/.exec(link.getAttribute("onclick") || "")?.[1]);
          if (!target) continue;
          const current = link.classList.contains("now");
          const button = btn(String(target), () => run(target), current ? "manage-current" : "");
          if (current) button.disabled = true;
          pager.append(button);
        }
      } catch (error) {
        status.textContent = error.message;
      }
    }
    const form = el("form", { class: "manage-searchform", onsubmit: (event) => { event.preventDefault(); run(1); } },
      input, el("div", { class: "manage-row" }, ...radios, el("button", { type: "submit", class: "manage-btn", text: "検索" })),
    );
    panel.replaceChildren(form, status, results, pager);
    if (searchState.word) run(searchState.page);
  }

  function open(key = currentTab) {
    if (!dialog.isConnected) document.body.append(dialog);
    if (!dialog.open) dialog.showModal();
    openTab(key);
  }

  function addOpenButton() {
    const refresh = document.querySelector("#account-refresh");
    if (!refresh || document.querySelector("#manage-open")) return;
    const open_ = btn("フレンド・ブロック・設定", () => open("friends"));
    open_.id = "manage-open";
    refresh.parentElement.append(open_);
  }

  dialog.addEventListener("close", stopThreadTimer);
  window.HimaManage = { mountUserActions, open, openMessages };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addOpenButton);
  else addOpenButton();
})();
