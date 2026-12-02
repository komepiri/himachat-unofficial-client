(() => {
  "use strict";
  const parse = (value) =>
    [...new Set(String(value || "").split(/[,、，\n]+/).map((t) => t.trim()).filter(Boolean))].slice(0, 10);

  async function api(url, options) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "失敗しました。");
    return data;
  }
  const post = (url, body) =>
    api(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  function chips(tags) {
    const box = el("div", "tag-chips");
    for (const tag of tags || []) {
      const b = el("button", "tag-chip", `#${tag}`);
      b.type = "button";
      b.dataset.tag = tag;
      box.append(b);
    }
    return box;
  }

  function makeDialog(title) {
    const dlg = el("dialog", "manage-dialog");
    const head = el("div", "manage-head");
    head.append(el("strong", "", title));
    const close = el("button", "manage-close", "×");
    close.type = "button";
    close.addEventListener("click", () => dlg.close());
    head.append(close);
    const body = el("div", "manage-body");
    dlg.append(head, body);
    dlg.addEventListener("close", () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    return { dlg, body };
  }

  async function openSearch(tag, page = 1) {
    const { dlg, body } = makeDialog(`#${tag}（全体公開）`);
    body.textContent = "読み込み中…";
    const load = async (p) => {
      body.textContent = "読み込み中…";
      try {
        const r = await api(`/api/community/timeline/search?tag=${encodeURIComponent(tag)}&page=${p}`);
        body.textContent = "";
        if (!r.posts.length) body.append(el("p", "tag-note", "投稿がありません。"));
        for (const x of r.posts) {
          const card = el("article", "tag-result");
          card.append(el("div", "tag-meta", `${x.name || ""} · ${x.updated || ""}`));
          card.append(el("p", "tag-text", (x.text || "").replace(/<[^>]*>/g, "").slice(0, 200)));
          card.append(chips(x.tags));
          const b = el("button", "tag-chip", "詳細を見る");
          b.type = "button";
          b.addEventListener("click", () => {
            dlg.close();
            window.HimaApp?.showTimelineDetail(x.id);
          });
          card.append(b);
          body.append(card);
        }
        const nav = el("div", "tag-nav");
        const prev = el("button", "tag-chip", "← 前");
        prev.type = "button";
        prev.disabled = p <= 1;
        prev.onclick = () => load(p - 1);
        const next = el("button", "tag-chip", "次 →");
        next.type = "button";
        next.disabled = r.posts.length === 0;
        next.onclick = () => load(p + 1);
        nav.append(prev, el("span", "", `${p}ページ`), next);
        body.append(nav);
      } catch (e) {
        body.textContent = e.message;
      }
    };
    load(page);
  }

  async function openEdit(id) {
    const { dlg, body } = makeDialog("投稿を編集");
    body.textContent = "読み込み中…";
    let d;
    try {
      d = await api(`/api/community/timeline/${id}/edit`);
    } catch (e) {
      body.textContent = e.message;
      return;
    }
    body.textContent = "";
    const ta = el("textarea", "tag-input");
    ta.rows = 6;
    ta.maxLength = 5000;
    ta.value = d.text;
    const vis = el("select", "tag-input");
    for (const [v, t] of [["friends", "フレンドのみ"], ["public", "全員公開"]]) {
      const o = el("option", "", t);
      o.value = v;
      vis.append(o);
    }
    vis.value = d.visibility === "1" ? "public" : "friends";
    const tg = el("input", "tag-input");
    tg.placeholder = "タグ（カンマ区切り・10個まで）";
    tg.value = d.tags.join(", ");
    const dels = { img: new Set(), mv: new Set(), yt: new Set() };
    const att = el("div", "tag-att");
    const addDel = (kind, label, aid) => {
      const l = el("label", "tag-del");
      const c = document.createElement("input");
      c.type = "checkbox";
      c.addEventListener("change", () => (c.checked ? dels[kind].add(aid) : dels[kind].delete(aid)));
      l.append(c, ` ${label} を削除`);
      att.append(l);
    };
    d.images.forEach((i, n) => addDel("img", `画像${n + 1}`, i.id));
    d.movies.forEach((m, n) => addDel("mv", `動画${n + 1}`, m));
    d.youtubes.forEach((y, n) => addDel("yt", `YouTube${n + 1}`, y));
    const status = el("p", "tag-note");
    const save = el("button", "tag-chip", "保存");
    save.type = "button";
    save.addEventListener("click", async () => {
      save.disabled = true;
      status.textContent = "保存中…";
      try {
        await post(`/api/community/timeline/${id}/edit`, {
          text: ta.value,
          visibility: vis.value,
          quoteId: d.quoteId,
          tags: parse(tg.value),
          imgdel: [...dels.img],
          mvdel: [...dels.mv],
          ytdel: [...dels.yt],
        });
        dlg.close();
        window.HimaApp?.reload?.();
        window.HimaApp?.showTimelineDetail(id);
      } catch (e) {
        status.textContent = e.message;
        save.disabled = false;
      }
    });
    body.append(ta, vis, tg, att, status, save);
  }

  async function openHistory(input) {
    try {
      const r = await api("/api/community/tags/history");
      const box = input.parentElement.querySelector(".tag-history") || el("div", "tag-history");
      box.textContent = "";
      for (const t of r.tags.slice(0, 12)) {
        const b = el("button", "tag-chip", `#${t}`);
        b.type = "button";
        b.addEventListener("click", () => {
          const cur = parse(input.value);
          if (!cur.includes(t)) cur.push(t);
          input.value = cur.join(", ");
        });
        box.append(b);
      }
      input.after(box);
    } catch {}
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tag]");
    if (t) {
      openSearch(t.dataset.tag);
      return;
    }
    const ed = e.target.closest("[data-edit-post-id]");
    if (ed) openEdit(ed.dataset.editPostId);
  });
  document.addEventListener("focusin", (e) => {
    if (e.target.id === "timeline-tags" && !e.target.dataset.hist) {
      e.target.dataset.hist = "1";
      openHistory(e.target);
    }
  });

  window.HimaTags = { parse, chips, openSearch, openEdit };
})();
