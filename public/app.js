const communityStatus = document.querySelector("#community-status");
const communityHeading = document.querySelector("#community-heading");
const communityPanel = document.querySelector("#community-panel");
const communityAccount = document.querySelector("#community-account");
const communityLayout = document.querySelector("#community-layout");
const roomsPanel = document.querySelector("#rooms-panel");
const loginForm = document.querySelector("#login-form");
const loginSubmit = document.querySelector("#login-submit");
const logoutButton = document.querySelector("#community-logout");
const accountPanel = document.querySelector("#account-panel");
const accountInfo = document.querySelector("#account-info");
const notificationPanel = document.querySelector("#notification-panel");
const notificationStatus = document.querySelector("#notification-status");
const notifications = document.querySelector("#notifications");
const notificationRefresh = document.querySelector("#notification-refresh");
const timelinePanel = document.querySelector("#timeline-panel");
const userPage = document.querySelector("#user-page");
const userPageStatus = document.querySelector("#user-page-status");
const userProfile = document.querySelector("#user-profile");
const userTimeline = document.querySelector("#user-timeline");
const timelineStatus = document.querySelector("#timeline-status");
const timelinePosts = document.querySelector("#timeline-posts");
const timelineCompose = document.querySelector("#timeline-compose");
const timelineComposeText = document.querySelector("#timeline-compose-text");
const composeToggle = document.querySelector("#compose-toggle");
const composeToggleMark = document.querySelector("#compose-toggle-mark");
const composeBody = document.querySelector("#compose-body");

function setComposeOpen(open, remember = true) {
  composeBody.hidden = !open;
  composeToggle.setAttribute("aria-expanded", String(open));
  composeToggleMark.textContent = open ? "折りたたむ ▲" : "開く ▼";
  if (!remember) return;
  try {
    localStorage.setItem("composeOpen", open ? "1" : "0");
  } catch {}
}
composeToggle.addEventListener("click", () => {
  setComposeOpen(composeBody.hidden);
});
try {
  const saved = localStorage.getItem("composeOpen");
  if (saved === "0") setComposeOpen(false, false);

  else if (saved === null && window.matchMedia("(max-width: 1023px)").matches) {
    setComposeOpen(false, false);
  }
} catch {}
const timelineImageInput = document.querySelector("#timeline-image-input");
const timelineAttachments = document.querySelector("#timeline-attachments");
const timelineQuoteSelection = document.querySelector("#timeline-quote-selection");
const timelineQuoteLabel = document.querySelector("#timeline-quote-label");
const timelineSubmit = document.querySelector("#timeline-submit");
const composeStatus = document.querySelector("#compose-status");
const timelineDetail = document.querySelector("#timeline-detail");
const timelineDetailContent = document.querySelector("#timeline-detail-content");
const roomStatus = document.querySelector("#room-status");
const roomsNode = document.querySelector("#rooms");
const refreshButton = document.querySelector("#refresh");
const searchButton = document.querySelector("#search");
const roomBrowser = document.querySelector("#room-browser");
const chatSessionTabs = document.querySelector("#chat-session-tabs");
const roomChatView = document.querySelector("#room-chat-view");
const roomChatHeading = document.querySelector("#room-chat-heading");
const roomChatMembers = document.querySelector("#room-chat-members");
const roomChatStatus = document.querySelector("#room-chat-status");
const roomMessages = document.querySelector("#room-messages");
const roomChatForm = document.querySelector("#room-chat-form");
const roomChatInput = document.querySelector("#room-chat-input");
const roomChatSubmit = document.querySelector("#room-chat-submit");
const roomImageForm = document.querySelector("#room-image-form");
const roomImageInput = document.querySelector("#room-image-input");
const roomImageSubmit = document.querySelector("#room-image-submit");
const roomNameForm = document.querySelector("#room-name-form");
const roomNameInput = document.querySelector("#room-name-input");
const roomNameSubmit = document.querySelector("#room-name-submit");
const roomNameStatus = document.querySelector("#room-name-status");
const sikibetuCode = document.querySelector("#sikibetu-code");
const sikibetuChange = document.querySelector("#sikibetu-change");
const sikibetuStatus = document.querySelector("#sikibetu-status");
const privateChatView = document.querySelector("#private-chat-view");
const privateChatHeading = document.querySelector("#private-chat-heading");
const privateChatStatus = document.querySelector("#private-chat-status");
const privateChatMessages = document.querySelector("#private-chat-messages");
const privateChatForm = document.querySelector("#private-chat-form");
const privateChatInput = document.querySelector("#private-chat-input");
const privateChatSubmit = document.querySelector("#private-chat-submit");
const privateImageForm = document.querySelector("#private-image-form");
const privateImageInput = document.querySelector("#private-image-input");
const privateImageSubmit = document.querySelector("#private-image-submit");
const roomDetails = document.querySelector("#room-details");
const roomDetailsHeading = document.querySelector("#room-details-heading");
const roomDetailsStatus = document.querySelector("#room-details-status");
const roomDetailsContent = document.querySelector("#room-details-content");
const roomEntryForm = document.querySelector("#room-entry-form");
const roomEntrySubmit = document.querySelector("#room-entry-submit");
const roomKeyLabel = document.querySelector("#room-key-label");
const roomKeyInput = document.querySelector("#room-key");
const roomDetailsById = new Map();
const joinedRooms = new Map();
const privateChats = new Map();
let activeRoom = null;
let activePrivateChat = null;
let privateInboxCursor = 0;
let privateInboxTimer = null;
let privateInboxPolling = false;
let privateInboxRefreshRequested = false;
let roomPollTimer = null;
let roomPollInFlight = null;
let roomPollRequested = null;
let renderedRoomMessageIds = new Set();
const uploadedTimelineImages = [];
const renderedTimelinePosts = new Map();
let selectedTimelineQuoteId = null;
let activeUserPageId = null;
let currentCommunityId = null;

const NAV_TAB_ON = "selected rounded-lg bg-cyan-700 px-3 py-2 text-sm text-white transition-colors";
const NAV_TAB_OFF = "rounded-lg bg-transparent px-3 py-2 text-sm text-slate-600 transition-colors hover:bg-slate-200";
const FEED_TAB_ON = "selected rounded-lg bg-white px-4 py-2.5 text-cyan-900 shadow-sm transition-colors";
const FEED_TAB_OFF = "rounded-lg bg-transparent px-4 py-2.5 text-slate-600 transition-colors hover:bg-slate-200";
const FEED_HINTS = {
  friends: "フレンドと自分の投稿を表示しています。",
  world: "全員が公開している投稿を表示しています。",
};
const setNavTab = (tab, on) => {
  tab.classList.toggle("selected", on);
  tab.className = on ? NAV_TAB_ON : NAV_TAB_OFF;
};

function checked(id, checkedValue, uncheckedValue) {
  return document.querySelector(`#${id}`).checked
    ? checkedValue
    : uncheckedValue;
}

const URL_PATTERN = /https?:\/\/[^\s<>"'「」『』（）()、。　]+/g;

function appendLinkedText(node, value) {
  const text = String(value ?? "");
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    let url = match[0].replace(/[.,!?;:]+$/, "");
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    } catch {
      continue;
    }
    if (match.index > last) node.append(text.slice(last, match.index));
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer nofollow";
    link.className = "break-all underline underline-offset-2";
    link.textContent = url;
    node.append(link);
    last = match.index + url.length;
  }
  if (last < text.length) node.append(text.slice(last));
}

function addText(parent, tag, value, className) {
  const node = document.createElement(tag);
  if (tag === "p") appendLinkedText(node, value);
  else node.textContent = value;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function updatePageVisibility() {
  const isUserPage = /^\/users\/[1-9]\d{0,14}\/?$/.test(location.pathname);
  const roomsSelected =
    document.querySelector("[data-page].selected")?.dataset.page ===
    "rooms-panel";
  const authenticated = !communityAccount.hidden;
  communityPanel.hidden = authenticated || roomsSelected || isUserPage;
  communityLayout.hidden = !authenticated || roomsSelected || isUserPage;
  roomsPanel.hidden = !roomsSelected || isUserPage;
  userPage.hidden = !isUserPage || !authenticated;
}

function renderCommunity(community) {
  currentCommunityId = community?.id ?? null;
  communityHeading.textContent = community
    ? "コミュニティ"
    : "コミュニティにログイン";
  loginForm.hidden = Boolean(community);
  communityAccount.hidden = !community;
  logoutButton.hidden = !community;
  accountPanel.hidden = !community;
  notificationPanel.hidden = !community;
  timelinePanel.hidden = !community;
  updatePageVisibility();
  communityAccount.replaceChildren();
  if (community) {
    addText(
      communityAccount,
      "span",
      "ログイン中",
      "font-medium text-emerald-700",
    );
    addText(communityAccount, "span", `ID: ${community.loginId}`);
    communityAccount.append(logoutButton);
    communityStatus.textContent = "コミュニティにログインしています。";
    loadOwnData();
  } else {
    document.querySelector("#community-heading").textContent = "コミュニティにログイン";
    communityStatus.textContent = "コミュニティのログインIDでログインしてください。";
    accountInfo.replaceChildren();
    notifications.replaceChildren();
    notificationStatus.textContent = "";
    selectedTimelineQuoteId = null;
    timelineQuoteSelection.classList.add("hidden");
    timelineQuoteSelection.classList.remove("flex");
    timelineQuoteLabel.textContent = "";
    timelinePosts.replaceChildren();
    renderedTimelinePosts.clear();
    timelineComposeText.value = "";
    timelineImageInput.value = "";
    for (const image of uploadedTimelineImages) {
      if (image.previewUrl) URL.revokeObjectURL(image.previewUrl);
    }
    uploadedTimelineImages.length = 0;
    renderTimelineAttachments();
  }
}

function textFromMarkup(markup) {
  const documentFragment = new DOMParser().parseFromString(markup, "text/html");
  const blockTags = new Set([
    "ADDRESS",
    "ARTICLE",
    "BLOCKQUOTE",
    "DD",
    "DIV",
    "DL",
    "DT",
    "H1",
    "H2",
    "H3",
    "H4",
    "LI",
    "P",
    "SECTION",
    "TR",
  ]);
  const pieces = [];

  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t\f\v]+/g, " ");
      if (value) pieces.push(value);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (["SCRIPT", "STYLE", "TEMPLATE"].includes(node.tagName)) return;
    if (node.tagName === "BR") {
      pieces.push("\n");
      return;
    }
    const start = pieces.length;
    for (const child of node.childNodes) visit(child);
    if (blockTags.has(node.tagName) && pieces.length > start) {
      pieces.push("\n");
    }
  }

  for (const child of documentFragment.body.childNodes) visit(child);
  return pieces
    .join("")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function loadOwnData() {
  accountInfo.textContent = "アカウント情報を読み込み中…";
  timelineStatus.textContent = "タイムラインを読み込み中…";

  const [accountResult, timelineResult, notificationResult] =
    await Promise.allSettled([
      fetch("/api/community/me").then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.ok) {
          const error = new Error(
            result.error || "アカウント情報を取得できませんでした。",
          );
          error.status = response.status;
          throw error;
        }
        return result.account;
      }),
      loadTimeline(),
      loadNotifications(),
    ]);

  if (accountResult.status === "fulfilled") {
    const account = accountResult.value;
    const parser = new DOMParser();
    const profileDocument = parser.parseFromString(account.panel, "text/html");
    const profile = {
      id: profileDocument.querySelector("#co_mytopid")?.textContent.trim() || account.communityId,
      name: profileDocument.querySelector("#co_mytopname")?.textContent.trim() || "",
      sexage:
        profileDocument.querySelector("#co_mytopsexage")?.textContent.trim() ||
        "",
      hitokoto:
        profileDocument.querySelector("#co_mytophitokoto")?.textContent.trim() ||
        "",
      image: profileDocument.querySelector("#co_mytopimg")?.getAttribute("src") || "",
    };
    window.dispatchEvent(
      new CustomEvent("hima:account", {
        detail: {
          id: String(profile.id || account.communityId),
          name: profile.name,
          image: profile.image,
          loginId: account.loginId,
        },
      }),
    );
    accountInfo.replaceChildren();
    const profileHeader = document.createElement("div");
    profileHeader.className = "flex items-center gap-4";
    if (profile.image.startsWith("community/coimgs/")) {
      const imageUrl = new URL(profile.image, "https://himachat.jp/");
      if (imageUrl.origin === "https://himachat.jp") {
        const image = document.createElement("img");
        image.src = imageUrl.href;
        image.alt = "";
        image.className =
          "size-20 rounded-full border border-slate-200 object-cover";
        profileHeader.append(image);
      }
    }
    const profileDetails = document.createElement("div");
    profileDetails.className = "min-w-0";
    addText(
      profileDetails,
      "strong",
      profile.name || "プロフィール",
      "text-lg font-semibold",
    );
    addText(profileDetails, "p", profile.id, "my-1 text-sm text-slate-500");
    if (profile.sexage) {
      addText(profileDetails, "p", profile.sexage, "m-0 text-sm text-slate-600");
    }
    profileHeader.append(profileDetails);
    accountInfo.append(profileHeader);
    if (profile.hitokoto) {
      addText(
        accountInfo,
        "p",
        profile.hitokoto,
        "my-3 whitespace-pre-wrap text-slate-700",
      );
    }
    addText(
      accountInfo,
      "p",
      `ログインID: ${account.loginId}`,
      "m-0 text-sm text-slate-500",
    );
  } else {
    accountInfo.textContent = accountResult.reason.message;
    if (accountResult.reason.status === 401) {
      renderCommunity(null);
      history.replaceState({}, "", "/");
      communityStatus.textContent =
        "ヒマチャット側でログイン状態が終了したため、クライアントからログアウトしました。";
    }
  }
  if (timelineResult.status === "rejected") {
    timelineStatus.textContent = timelineResult.reason.message;
  }
  if (notificationResult.status === "rejected") {
    notificationStatus.textContent = notificationResult.reason.message;
  }
}

async function loadNotifications() {
  notificationRefresh.disabled = true;
  notificationStatus.textContent = "通知を読み込み中…";
  try {
    const response = await fetch("/api/community/notifications");
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "通知を取得できませんでした。");
    }

    const source = new DOMParser().parseFromString(result.source, "text/html");
    const items = [...source.querySelectorAll("li")]
      .map((item) => ({
        text: item.textContent.trim(),
        postId:
          item
            .getAttribute("onclick")
            ?.match(/TimelineWindow\(\s*['"]?([1-9]\d{0,14})['"]?\s*\)/)?.[1] ||
          null,
      }))
      .filter((item) => item.text);

    notifications.replaceChildren();
    if (items.length === 0) {
      addText(
        notifications,
        "li",
        "通知はありません。",
        "list-none py-3 text-sm text-slate-500",
      );
    } else {
      for (const item of items) {
        const row = document.createElement("li");
        row.className = "list-none py-3 text-sm";
        if (item.postId) {
          const button = addText(
            row,
            "button",
            item.text,
            "text-left text-cyan-800 underline-offset-2 hover:underline",
          );
          button.type = "button";
          button.dataset.postId = item.postId;
        } else {
          row.textContent = item.text;
        }
        notifications.append(row);
      }
    }
    notificationStatus.textContent = `${items.length} 件`;
  } finally {
    notificationRefresh.disabled = false;
  }
}

async function loadTimeline() {
  timelineStatus.textContent = "タイムラインを読み込み中…";
  const params = new URLSearchParams({
    page: document.querySelector("#timeline-page").value || "1",
    type: document.querySelector("[data-timeline-type].selected")
      ?.dataset.timelineType || "friends",
  });
  const response = await fetch(`/api/community/timeline?${params}`);
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(result.error || "タイムラインを取得できませんでした。");
  }

  timelinePosts.replaceChildren();
  renderedTimelinePosts.clear();
  if (result.posts.length === 0) {
    addText(
      timelinePosts,
      "p",
      "タイムラインがありません。フレンドの投稿が表示されます（3か月前の投稿を除く）。",
      "p-6 text-center text-slate-500",
    );
  }
  for (const post of result.posts) {
    renderedTimelinePosts.set(post.id, post);
    const card = document.createElement("article");
    card.className =
      "border-b border-slate-300 py-4 last:border-b-0";
    const header = document.createElement("div");
    header.className = "flex items-baseline justify-between gap-3 text-slate-600";
    addUserLink(header, post.name || "自分", post.userId);
    addText(header, "time", post.updated, "text-xs text-slate-500");
    card.append(header);
    addText(
      card,
      "p",
      textFromMarkup(post.text) || "（本文なし）",
      "my-3 line-clamp-5 whitespace-pre-wrap break-words text-slate-800",
    );
    appendQuotedTimelinePost(card, post);
    appendTimelineImages(card, post.images, "投稿画像");
    if (post.tags?.length && window.HimaTags) card.append(window.HimaTags.chips(post.tags));
    const meta = [];
    if (post.replies) meta.push(`コメント ${post.replies}`);
    if (post.reactions) meta.push(`いいね ${post.reactions}`);
    const footer = document.createElement("div");
    footer.className =
      "mt-3 flex items-center justify-between gap-3";
    if (meta.length) {
      addText(footer, "small", meta.join(" · "), "text-sm text-slate-500");
    }
    const detailButton = addText(
      footer,
      "button",
      "詳細を見る",
      "ml-auto rounded-lg border border-cyan-200 bg-white px-3 py-2 text-sm font-medium text-cyan-800 transition-colors hover:bg-cyan-50",
    );
    detailButton.type = "button";
    detailButton.dataset.postId = post.id;
    if (post.visibility === "1") {
      const quoteButton = addText(
        footer,
        "button",
        "引用",
        "rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100",
      );
      quoteButton.type = "button";
      quoteButton.dataset.quoteId = post.id;
    }
    card.append(footer);
    timelinePosts.append(card);
  }
  timelineStatus.textContent = `${result.posts.length} 件`;
}

async function showTimelineDetail(postId) {
  timelineDetailContent.textContent = "投稿詳細を読み込み中…";
  if (!timelineDetail.open) timelineDetail.showModal();

  try {
    const response = await fetch(
      `/api/community/timeline/${encodeURIComponent(postId)}`,
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "投稿詳細を取得できませんでした。");
    }

    timelineDetailContent.replaceChildren();
    renderedTimelinePosts.set(result.post.id, result.post);
    const post = document.createElement("article");
    post.className =
      "mb-5 rounded-lg border border-slate-300 border-l-4 border-l-cyan-600 bg-white px-4 py-4 shadow-sm";
    const header = document.createElement("div");
    header.className = "flex items-baseline justify-between gap-3 text-slate-600";
    addUserLink(header, result.post.name || "投稿者", result.post.userId);
    addText(header, "time", result.post.updated, "text-xs text-slate-500");
    post.append(header);
    addText(
      post,
      "p",
      textFromMarkup(result.post.text) || "（本文なし）",
      "my-3 whitespace-pre-wrap break-words text-slate-800",
    );
    appendQuotedTimelinePost(post, result.post);
    appendTimelineImages(post, result.post.images, "投稿画像");
    const visibility =
      result.post.visibility === "1" ? "全員公開" : "フレンドのみ";
    const meta = [`公開範囲: ${visibility}`];
    if (result.post.reactions) meta.push(`いいね ${result.post.reactions}`);
    if (result.post.views) meta.push(`閲覧 ${result.post.views}`);
    const postFooter = document.createElement("div");
    postFooter.className =
      "mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-500";
    addText(postFooter, "small", meta.join(" · "));
    if (result.post.userId === currentCommunityId) {
      const viewersButton = addText(
        postFooter,
        "button",
        "閲覧者を見る",
        "rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 transition-colors hover:bg-slate-100",
      );
      viewersButton.type = "button";
      viewersButton.dataset.viewersPostId = result.post.id;
      const editButton = addText(
        postFooter,
        "button",
        "編集",
        "rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 transition-colors hover:bg-slate-100",
      );
      editButton.type = "button";
      editButton.dataset.editPostId = result.post.id;
      const deleteButton = addText(
        postFooter,
        "button",
        "投稿を削除",
        "rounded-lg border border-rose-200 px-3 py-1.5 text-xs text-rose-700 transition-colors hover:bg-rose-50",
      );
      deleteButton.type = "button";
      deleteButton.dataset.deletePostId = result.post.id;
    }
    if (result.post.tags?.length && window.HimaTags) post.append(window.HimaTags.chips(result.post.tags));
    post.append(postFooter);
    const viewersList = document.createElement("div");
    viewersList.className = "mt-3";
    viewersList.dataset.viewersList = result.post.id;
    post.append(viewersList);
    if (result.post.visibility === "1") {
      const quoteButton = addText(
        post,
        "button",
        "この投稿を引用",
        "mt-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-100",
      );
      quoteButton.type = "button";
      quoteButton.dataset.quoteId = result.post.id;
    }
    timelineDetailContent.append(post);

    const repliesHeading = document.createElement("h3");
    repliesHeading.className = "mb-3 text-base font-semibold";
    repliesHeading.textContent = `コメント (${result.comments.length})`;
    timelineDetailContent.append(repliesHeading);
    if (result.comments.length === 0) {
      addText(
        timelineDetailContent,
        "p",
        "コメントはありません。",
        "mb-4 text-sm text-slate-500",
      );
    } else {
      const replies = document.createElement("div");
      replies.className = "mb-5 divide-y divide-slate-200";
      for (const comment of result.comments) {
        const reply = document.createElement("article");
        reply.className = "py-4";
        const replyHeader = document.createElement("div");
        replyHeader.className =
          "flex items-baseline justify-between gap-3 text-slate-600";
        addUserLink(replyHeader, comment.name || "ユーザー", comment.userId);
        addText(replyHeader, "time", comment.updated, "text-xs text-slate-500");
        reply.append(replyHeader);
        addText(
          reply,
          "p",
          textFromMarkup(comment.text) || "（本文なし）",
          "my-3 whitespace-pre-wrap break-words text-slate-800",
        );
        appendTimelineImages(reply, comment.images, "コメント画像");
        replies.append(reply);
      }
      timelineDetailContent.append(replies);
    }

    const commentForm = document.createElement("form");
    commentForm.className = "grid gap-2 border-t border-slate-200 pt-4";
    commentForm.dataset.commentPostId = result.post.id;
    addText(
      commentForm,
      "label",
      "コメントを書く",
      "text-sm font-semibold",
    ).htmlFor = `timeline-comment-${result.post.id}`;
    const commentInput = document.createElement("textarea");
    commentInput.id = `timeline-comment-${result.post.id}`;
    commentInput.name = "text";
    commentInput.rows = 3;
    commentInput.maxLength = 5000;
    commentInput.required = true;
    commentInput.placeholder = "コメントを入力";
    commentInput.className =
      "w-full resize-y rounded-lg border border-slate-300 bg-white p-3 leading-relaxed text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-500";
    commentForm.append(commentInput);
    const formFooter = document.createElement("div");
    formFooter.className =
      "flex items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch";
    const commentStatus = addText(
      formFooter,
      "p",
      "",
      "m-0 min-h-5 text-sm text-slate-600",
    );
    commentStatus.setAttribute("role", "status");
    const commentSubmit = addText(
      formFooter,
      "button",
      "コメントする",
      "self-end rounded-lg bg-cyan-700 px-4 py-2 text-sm text-white hover:bg-cyan-800 disabled:cursor-wait disabled:opacity-55",
    );
    commentSubmit.type = "submit";
    commentForm.append(formFooter);
    timelineDetailContent.append(commentForm);
  } catch (error) {
    timelineDetailContent.replaceChildren();
    addText(
      timelineDetailContent,
      "p",
      error.message,
      "p-6 text-center text-slate-500",
    );
  }
}

function appendTimelineImages(parent, images, label) {
  if (!Array.isArray(images) || images.length === 0) return;
  const gallery = document.createElement("div");
  gallery.className = "mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3";
  for (const image of images) {
    if (
      typeof image?.url !== "string" ||
      new URL(image.url).origin !== "https://himachat.jp"
    ) {
      continue;
    }
    const link = document.createElement("a");
    link.className =
      "block overflow-hidden rounded-lg border border-slate-200 bg-slate-100";
    link.href = image.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `${label}を別タブで開く`);
    const img = document.createElement("img");
    img.className =
      "aspect-[4/3] max-h-72 w-full object-contain transition-transform hover:scale-[1.03]";
    img.src = image.url;
    img.alt = label;
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      link.remove();
    });
    link.append(img);
    gallery.append(link);
  }
  if (gallery.childElementCount) parent.append(gallery);
}

function appendQuotedTimelinePost(parent, post) {
  if (!post.quoteId) return;
  const quote = document.createElement("article");
  quote.className =
    "my-3 border-l-2 border-cyan-500 bg-slate-100 px-3 py-3";
  addText(quote, "p", "引用した投稿", "mb-2 text-xs font-semibold text-slate-500");
  if (!post.quotedPost) {
    addText(
      quote,
      "p",
      "引用元の投稿を表示できません。",
      "m-0 text-sm text-slate-500",
    );
  } else {
    const quotedPost = post.quotedPost;
    const header = document.createElement("div");
    header.className = "flex items-baseline justify-between gap-3 text-slate-600";
    addUserLink(header, quotedPost.name || "投稿者", quotedPost.userId);
    addText(header, "time", quotedPost.updated, "text-xs text-slate-500");
    quote.append(header);
    addText(
      quote,
      "p",
      textFromMarkup(quotedPost.text) || "（本文なし）",
      "my-2 whitespace-pre-wrap break-words text-sm text-slate-800",
    );
    appendTimelineImages(quote, quotedPost.images, "引用元の投稿画像");
    const openButton = addText(
      quote,
      "button",
      "引用元の詳細を見る",
      "mt-2 text-xs text-cyan-800 underline-offset-2 hover:underline",
    );
    openButton.type = "button";
    openButton.dataset.postId = quotedPost.id;
  }
  parent.append(quote);
}

function selectTimelineQuote(post) {
  selectedTimelineQuoteId = post.id;
  const excerpt = textFromMarkup(post.text).replace(/\s+/g, " ").trim();
  timelineQuoteLabel.textContent = `引用する投稿: ${post.name || "投稿者"} — ${
    excerpt.slice(0, 100) || "（本文なし）"
  }`;
  timelineQuoteSelection.classList.remove("hidden");
  timelineQuoteSelection.classList.add("flex");
  timelineCompose.scrollIntoView({ behavior: "smooth", block: "center" });
  if (composeBody.hidden) setComposeOpen(true);
  timelineComposeText.focus({ preventScroll: true });
}

document
  .querySelector("#timeline-quote-clear")
  .addEventListener("click", () => {
    selectedTimelineQuoteId = null;
    timelineQuoteSelection.classList.add("hidden");
    timelineQuoteSelection.classList.remove("flex");
    timelineQuoteLabel.textContent = "";
  });

timelinePosts.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const quoteButton = target?.closest("[data-quote-id]");
  if (quoteButton) {
    const post = renderedTimelinePosts.get(quoteButton.dataset.quoteId);
    if (post) selectTimelineQuote(post);
    return;
  }
  const postButton = target?.closest("[data-post-id]");
  if (postButton) showTimelineDetail(postButton.dataset.postId);
});

userTimeline.addEventListener("click", (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest("[data-post-id]")
      : null;
  if (button) showTimelineDetail(button.dataset.postId);
});

timelineDetailContent.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const deleteButton = target?.closest("[data-delete-post-id]");
  if (deleteButton) {
    deleteTimelinePost(deleteButton.dataset.deletePostId, deleteButton);
    return;
  }
  const viewersButton = target?.closest("[data-viewers-post-id]");
  if (viewersButton) {
    loadTimelineViewers(
      viewersButton.dataset.viewersPostId,
      viewersButton,
    );
    return;
  }
  const quoteButton = target?.closest("[data-quote-id]");
  if (quoteButton) {
    const post = renderedTimelinePosts.get(quoteButton.dataset.quoteId);
    if (!post) return;
    timelineDetail.close();
    selectTimelineQuote(post);
    return;
  }
  const postButton = target?.closest("[data-post-id]");
  if (postButton) showTimelineDetail(postButton.dataset.postId);
});

async function deleteTimelinePost(postId, button) {
  if (!window.confirm("この投稿を削除しますか？この操作は取り消せません。")) {
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch(
      `/api/community/timeline/${encodeURIComponent(postId)}`,
      { method: "DELETE" },
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "投稿を削除できませんでした。");
    }

    timelineDetail.close();
    renderedTimelinePosts.delete(postId);
    if (!userPage.hidden) {
      try {
        await showUserPage(activeUserPageId);
      } catch (error) {
        userPageStatus.textContent = error.message;
      }
    } else {
      try {
        await loadTimeline();
      } catch (error) {
        timelineStatus.textContent = error.message;
      }
    }
    timelineStatus.textContent = "投稿を削除しました。";
  } catch (error) {
    addText(
      button.parentElement,
      "span",
      error.message,
      "text-xs text-rose-700",
    );
    button.disabled = false;
  }
}

async function loadTimelineViewers(postId, button) {
  const list = timelineDetailContent.querySelector(
    `[data-viewers-list="${CSS.escape(postId)}"]`,
  );
  if (!list || button.disabled) return;
  button.disabled = true;
  list.textContent = "閲覧者を読み込み中…";
  try {
    const response = await fetch(
      `/api/community/timeline/${encodeURIComponent(postId)}/viewers`,
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "閲覧者を取得できませんでした。");
    }

    list.replaceChildren();
    addText(
      list,
      "h3",
      `閲覧者 (${result.viewers.length})`,
      "mb-2 text-sm font-semibold text-slate-700",
    );
    if (result.viewers.length === 0) {
      addText(list, "p", "閲覧者はいません。", "m-0 text-sm text-slate-500");
    } else {
      const viewers = document.createElement("ul");
      viewers.className = "m-0 divide-y divide-slate-200 p-0";
      for (const viewer of result.viewers) {
        const item = document.createElement("li");
        item.className =
          "flex items-center justify-between gap-3 py-2 text-sm";
        addUserLink(item, viewer.name || "ユーザー", viewer.userId);
        if (viewer.viewedAt) {
          addText(item, "time", viewer.viewedAt, "text-xs text-slate-500");
        }
        viewers.append(item);
      }
      list.append(viewers);
    }
  } catch (error) {
    list.replaceChildren();
    addText(list, "p", error.message, "m-0 text-sm text-rose-700");
    button.disabled = false;
  }
}

notifications.addEventListener("click", (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest("[data-post-id]")
      : null;
  if (button) showTimelineDetail(button.dataset.postId);
});

notificationRefresh.addEventListener("click", () => {
  loadNotifications().catch((error) => {
    notificationStatus.textContent = error.message;
  });
});

document
  .querySelector("#timeline-detail-close")
  .addEventListener("click", () => timelineDetail.close());

timelineDetailContent.addEventListener("submit", async (event) => {
  const form =
    event.target instanceof HTMLFormElement &&
    event.target.matches("[data-comment-post-id]")
      ? event.target
      : null;
  if (!form) return;
  event.preventDefault();

  const text = new FormData(form).get("text");
  const submit = form.querySelector('button[type="submit"]');
  const status = form.querySelector('[role="status"]');
  submit.disabled = true;
  status.textContent = "コメント送信中…";
  try {
    const response = await fetch(
      `/api/community/timeline/${encodeURIComponent(form.dataset.commentPostId)}/comments`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      },
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "コメントを送信できませんでした。");
    }
    await showTimelineDetail(form.dataset.commentPostId);
    try {
      await loadTimeline();
    } catch (error) {
      timelineStatus.textContent = error.message;
    }
  } catch (error) {
    status.textContent = error.message;
    submit.disabled = false;
  }
});

timelineCompose.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (uploadedTimelineImages.some((image) => !image.id)) {
    composeStatus.textContent =
      "添付情報を取得できていない画像があります。投稿に含められないため、添付一覧から削除してください。";
    return;
  }
  timelineSubmit.disabled = true;
  composeStatus.textContent = "投稿中…";

  try {
    const response = await fetch("/api/community/timeline", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: timelineComposeText.value,
        imageIds: uploadedTimelineImages.map((image) => image.id),
        quoteId: selectedTimelineQuoteId || "0",
        tags: window.HimaTags ? window.HimaTags.parse(document.querySelector("#timeline-tags")?.value) : [],
        visibility: timelineCompose.querySelector(
          'input[name="visibility"]:checked',
        ).value,
      }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "投稿できませんでした。");
    }

    timelineComposeText.value = "";
    const tagInput = document.querySelector("#timeline-tags");
    if (tagInput) tagInput.value = "";
    selectedTimelineQuoteId = null;
    timelineQuoteSelection.classList.add("hidden");
    timelineQuoteSelection.classList.remove("flex");
    timelineQuoteLabel.textContent = "";
    for (const image of uploadedTimelineImages) {
      if (image.previewUrl) URL.revokeObjectURL(image.previewUrl);
    }
    uploadedTimelineImages.length = 0;
    renderTimelineAttachments();
    composeStatus.textContent = "投稿しました。";
    document.querySelector("#timeline-page").value = "1";
    await loadTimeline();
  } catch (error) {
    composeStatus.textContent = error.message;
  } finally {
    timelineSubmit.disabled = false;
  }
});

function safeCommunityImageUrl(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value, "https://himachat.jp/");
    if (
      url.origin !== "https://himachat.jp" ||
      !url.pathname.startsWith("/community/coimgs/")
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function parseUploadedTimelineImage(source, filename) {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const idElement = parsed.querySelector(".imgid");
  const imageId =
    idElement instanceof HTMLInputElement
      ? idElement.value
      : idElement?.textContent.trim();
  if (!imageId || !/^[1-9]\d{0,14}$/.test(imageId)) {
    throw new Error("アップロードした画像のIDを取得できませんでした。");
  }

  const urlElement = parsed.querySelector(".imgurl");
  const imagePath =
    urlElement instanceof HTMLInputElement
      ? urlElement.value
      : urlElement?.textContent.trim();
  const imageElement = parsed.querySelector("img[src]");
  const url = safeCommunityImageUrl(
    imagePath || imageElement?.getAttribute("src"),
  );
  if (!url) {
    throw new Error("アップロードした画像のURLを確認できませんでした。");
  }
  return { id: imageId, url, filename };
}

function renderTimelineAttachments() {
  timelineAttachments.replaceChildren();
  uploadedTimelineImages.forEach((image, index) => {
    const item = document.createElement("div");
    item.className =
      "flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 bg-white p-2";
    const preview = document.createElement("img");
    preview.className = "size-14 shrink-0 rounded-md bg-slate-100 object-cover";
    preview.src = image.previewUrl || image.url;
    preview.alt = "";
    preview.loading = "lazy";
    preview.referrerPolicy = "no-referrer";
    item.append(preview);
    const description = document.createElement("div");
    description.className = "min-w-0 flex-1";
    addText(description, "span", image.filename, "block truncate text-sm");
    if (!image.id) {
      addText(
        description,
        "span",
        "添付情報を取得できません",
        "block text-xs text-amber-700",
      );
    }
    item.append(description);
    const removeButton = addText(
      item,
      "button",
      "削除",
      "rounded-md px-2 py-1 text-sm text-rose-700 hover:bg-rose-50",
    );
    removeButton.type = "button";
    removeButton.dataset.removeImageIndex = String(index);
    removeButton.setAttribute("aria-label", `${image.filename}を添付から削除`);
    timelineAttachments.append(item);
  });
}

timelineAttachments.addEventListener("click", (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest("[data-remove-image-index]")
      : null;
  if (!button) return;
  const [removed] = uploadedTimelineImages.splice(
    Number(button.dataset.removeImageIndex),
    1,
  );
  if (removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
  renderTimelineAttachments();
});

timelineImageInput.addEventListener("change", async () => {
  const files = Array.from(timelineImageInput.files || []);
  if (files.length === 0) return;
  if (uploadedTimelineImages.length + files.length > 20) {
    composeStatus.textContent = "画像は合計20枚まで添付できます。";
    timelineImageInput.value = "";
    return;
  }
  timelineImageInput.disabled = true;
  timelineSubmit.disabled = true;
  composeStatus.textContent = "画像をアップロードしています…";

  const failures = [];
  try {
    for (const file of files) {
      try {
        const body = new FormData();
        body.append("puri", file);
        const response = await fetch("/api/community/timeline/images", {
          method: "POST",
          body,
        });
        const result = await response.json();
        if (!response.ok || !result.ok) {
          throw new Error(result.error || `${file.name}をアップロードできませんでした。`);
        }
        if (result.attachmentPending) {
          const previewUrl = URL.createObjectURL(file);
          uploadedTimelineImages.push({
            id: null,
            url: previewUrl,
            previewUrl,
            filename: file.name,
          });
        } else {
          uploadedTimelineImages.push(
            parseUploadedTimelineImage(result.source, file.name),
          );
        }
        renderTimelineAttachments();
      } catch (error) {
        failures.push(`${file.name}: ${error.message}`);
      }
    }
    if (failures.length > 0) {
      composeStatus.textContent = `添付できなかった画像: ${failures.join(" / ")}`;
    } else if (uploadedTimelineImages.some((image) => !image.id)) {
      composeStatus.textContent =
        "画像は送信されましたが、投稿に添付する情報が返りませんでした。投稿前に添付情報のない画像を削除してください。";
    } else {
      composeStatus.textContent = "画像を添付しました。";
    }
  } finally {
    timelineImageInput.value = "";
    timelineImageInput.disabled = false;
    timelineSubmit.disabled = false;
  }
});

async function loadCommunityStatus() {
  communityStatus.textContent = "ログイン状態を確認しています…";
  try {
    const response = await fetch("/api/community/status");
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "状態を取得できませんでした。");
    }
    const capacityNotice = document.querySelector("#login-notice-capacity");
    capacityNotice.hidden = !result.maxSessions;
    if (result.maxSessions) {
      capacityNotice.textContent = `ヒマチャットへの負荷を抑えるため、同時に利用できるのは最大${result.maxSessions}人までです。満員の際は、しばらくしてからお試しください。`;
    }
    renderCommunity(result.community);
  } catch (error) {
    loginForm.hidden = true;
    communityStatus.textContent = error.message;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginSubmit.disabled = true;
  communityStatus.textContent = "ログイン中…";

  try {
    const response = await fetch("/api/community/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fid: document.querySelector("#login-id").value,
        fpass: document.querySelector("#login-password").value,
      }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "ログインできませんでした。");
    }

    loginForm.reset();
    renderCommunity(result.community);
    renderCurrentRoute();
  } catch (error) {
    communityStatus.textContent = error.message;
  } finally {
    loginSubmit.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;
  communityStatus.textContent = "ログアウト中…";
  try {
    const response = await fetch("/api/community/logout", { method: "POST" });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "ログアウトできませんでした。");
    }
    renderCommunity(null);
    history.replaceState({}, "", "/");
    if (!result.upstreamLoggedOut) {
      console.error("ヒマチャットのコミュニティのログアウト応答:", result.upstreamError);
      communityStatus.textContent =
        result.warning ||
        "クライアントからはログアウトしましたが、ヒマチャット側のログアウトは確認できませんでした。";
    }
  } catch (error) {
    communityStatus.textContent = error.message;
  } finally {
    logoutButton.disabled = false;
  }
});

document
  .querySelector("#account-refresh")
  .addEventListener("click", loadOwnData);
document
  .querySelector("#timeline-page")
  .addEventListener("change", () => {
    loadTimeline().catch((error) => {
      timelineStatus.textContent = error.message;
    });
  });

for (const button of document.querySelectorAll("[data-timeline-type]")) {
  button.addEventListener("click", () => {
    for (const feedButton of document.querySelectorAll("[data-timeline-type]")) {
      const selected = feedButton === button;
      feedButton.className = selected ? FEED_TAB_ON : FEED_TAB_OFF;
      feedButton.setAttribute("aria-pressed", String(selected));
      if (selected) {
        document.querySelector("#timeline-feed-hint").textContent =
          FEED_HINTS[feedButton.dataset.timelineType] || "";
      }
    }
    document.querySelector("#timeline-page").value = "1";
    loadTimeline().catch((error) => {
      timelineStatus.textContent = error.message;
    });
  });
}

function renderRooms(rooms) {
  roomsNode.replaceChildren();
  roomDetailsById.clear();
  if (rooms.length === 0) {
    addText(
      roomsNode,
      "p",
      "条件に一致するルームはありません。",
      "p-6 text-center text-slate-500",
    );
    return;
  }

  for (const room of rooms) {
    roomDetailsById.set(room.rid, room);
    const card = document.createElement("article");
    card.className = "border-b border-slate-200 py-4 last:border-b-0";
    const titleRow = document.createElement("div");
    titleRow.className = "flex items-center justify-between gap-4";
    addText(
      titleRow,
      "h3",
      room.name || "（無題）",
      "m-0 break-words font-semibold",
    );
    addText(
      titleRow,
      "span",
      `${room.count}/${room.capacity}`,
      "shrink-0 text-slate-500",
    );
    card.append(titleRow);

    const labels = [];
    if (room.locked) labels.push("鍵付き");
    if (room.voice) labels.push("通話");
    if (labels.length) {
      addText(card, "p", labels.join(" · "), "mt-2 text-sm text-cyan-800");
    }
    addText(
      card,
      "p",
      room.members.length ? room.members.join("、") : "参加者なし",
      "mt-2 break-words text-sm text-slate-600",
    );
    const detailsButton = addText(
      card,
      "button",
      "詳細・入室",
      "mt-3 rounded-lg border border-cyan-200 bg-white px-3 py-2 text-sm text-cyan-800 transition-colors hover:bg-cyan-50",
    );
    detailsButton.type = "button";
    detailsButton.dataset.roomId = room.rid;
    roomsNode.append(card);
  }
}

async function showRoomDetails(roomId) {
  if (!/^[1-9]\d{0,14}$/.test(roomId)) return;
  roomDetailsHeading.textContent =
    roomDetailsById.get(roomId)?.name || "ルーム詳細";
  roomDetailsStatus.textContent = "ルーム情報を読み込み中…";
  roomDetailsContent.replaceChildren();
  roomEntryForm.hidden = true;
  roomKeyInput.value = "";
  if (!roomDetails.open) roomDetails.showModal();

  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/details`);
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "ルーム詳細を取得できませんでした。");
    }
    const room = result.room;
    roomDetailsHeading.textContent = room.name || "ルーム詳細";
    roomDetailsStatus.textContent = "";
    const details = document.createElement("dl");
    details.className = "grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm";
    addText(details, "dt", "種類", "font-medium text-slate-600");
    addText(details, "dd", room.voice ? "通話ルーム（このクライアントでは未対応）" : "チャットルーム", "m-0");
    addText(details, "dt", "参加人数", "font-medium text-slate-600");
    addText(details, "dd", `${room.count}/${room.capacity}`, "m-0");
    addText(details, "dt", "ルーム鍵", "font-medium text-slate-600");
    addText(details, "dd", room.locked ? "必要" : "不要", "m-0");
    addText(details, "dt", "過去ログ", "font-medium text-slate-600");
    addText(details, "dd", room.archiveUnavailable ? "閲覧不可" : "閲覧可能", "m-0");
    roomDetailsContent.append(details);
    if (room.description) {
      addText(
        roomDetailsContent,
        "p",
        room.description,
        "my-4 whitespace-pre-wrap break-words text-slate-700",
      );
    }

    const memberHeading = document.createElement("div");
    memberHeading.className = "mb-2 mt-5 flex items-center justify-between gap-3";
    addText(
      memberHeading,
      "h3",
      `参加者 (${room.members.length})`,
      "m-0 text-base font-semibold",
    );
    const memberRefresh = addText(
      memberHeading,
      "button",
      "更新",
      "rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100",
    );
    memberRefresh.type = "button";
    memberRefresh.dataset.refreshRoomMembers = roomId;
    roomDetailsContent.append(memberHeading);
    renderRoomMembers(roomDetailsContent, room.members);

    roomKeyLabel.hidden = !room.locked;
    roomEntryForm.hidden = room.voice;
    roomEntryForm.dataset.roomId = roomId;
    if (room.voice) {
      addText(
        roomDetailsContent,
        "p",
        "通話ルームへの入室はまだ利用できません。",
        "mt-4 text-sm text-amber-700",
      );
    }
  } catch (error) {
    roomDetailsStatus.textContent = error.message;
  }
}

function renderRoomMembers(parent, members) {
  parent.querySelector("[data-room-members]")?.remove();
  const list = document.createElement("ul");
  list.dataset.roomMembers = "";
  list.className = "m-0 divide-y divide-slate-200 p-0";
  if (members.length === 0) {
    addText(list, "li", "参加者はいません。", "list-none py-2 text-sm text-slate-500");
  } else {
    for (const member of members) {
      addText(
        list,
        "li",
        `${member.name || "ユーザー"}${member.remote ? ` · ${member.remote}` : ""}`,
        "list-none py-2 text-sm text-slate-700",
      );
    }
  }
  parent.append(list);
}

async function refreshRoomMembers(roomId, button) {
  if (!activeRoom || activeRoom.id !== roomId) {
    await showRoomDetails(roomId);
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/members`);
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "参加者を取得できませんでした。");
    }
    const heading = roomDetailsContent.querySelector("h3");
    heading.textContent = `参加者 (${result.members.length})`;
    renderRoomMembers(roomDetailsContent, result.members);
  } catch (error) {
    roomDetailsStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function renderRoomMessages(messages, { prepend = false } = {}) {
  const fragment = document.createDocumentFragment();
  for (const message of messages) {
    const messageId = String(message.id ?? "");
    if (messageId && renderedRoomMessageIds.has(messageId)) continue;
    const item = document.createElement("article");
    item.className = "my-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm";
    if (message.type === "0") {
      const header = document.createElement("div");
      header.className = "flex items-baseline justify-between gap-3";
      addText(header, "strong", message.name || "ユーザー", "text-sm font-semibold");
      addText(header, "time", [message.date, message.remote].filter(Boolean).join(" · "), "text-xs text-slate-500");
      item.append(header);
      addText(item, "p", message.text, "mb-0 mt-1 whitespace-pre-wrap break-words text-slate-800");
    } else if (message.type === "7") {
      const header = document.createElement("div");
      header.className = "flex items-baseline justify-between gap-3";
      addText(header, "strong", message.name || "ユーザー", "text-sm font-semibold");
      addText(header, "time", [message.date, message.remote].filter(Boolean).join(" · "), "text-xs text-slate-500");
      item.append(header);
      const imageUrl = getChatImageUrl(message.text);
      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = `${message.name || "ユーザー"}から届いた画像`;
        image.loading = "lazy";
        image.className = "mt-2 max-h-80 max-w-full rounded-md object-contain";
        item.append(image);
      } else {
        addText(item, "p", "画像を表示できません。", "mb-0 mt-1 text-sm text-slate-500");
      }
    } else if (message.text) {
      addText(item, "p", message.text, "m-0 whitespace-pre-wrap break-words text-sm text-slate-500");
    }
    if (item.childElementCount) {
      fragment.append(item);
      if (messageId) renderedRoomMessageIds.add(messageId);
    }
  }
  if (prepend) roomMessages.prepend(fragment);
  else roomMessages.append(fragment);
  while (roomMessages.children.length > 100) {
    roomMessages.firstElementChild.remove();
  }
  if (!prepend) roomMessages.scrollTop = roomMessages.scrollHeight;
}

function getChatImageUrl(value) {
  const parts = String(value ?? "").split(":");
  if (parts.length < 3) return null;
  const imagePath = parts[2].replace(/^\/+/, "");
  if (
    !/^[A-Za-z0-9._/-]+$/.test(imagePath) ||
    imagePath.split("/").includes("..") ||
    !imagePath.startsWith("imgs/")
  ) {
    return null;
  }
  return `https://himachat.jp/${imagePath}`;
}

function addRoomMessages(room, messages) {
  const added = [];
  for (const message of messages) {
    const id = String(message.id ?? "");
    if (id && room.seenIds.has(id)) continue;
    if (id) room.seenIds.add(id);
    room.messages.push(message);
    added.push(message);
  }
  if (room.messages.length > 100) room.messages.splice(0, room.messages.length - 100);
  return added;
}

function renderChatSessionTabs() {
  chatSessionTabs.replaceChildren();
  for (const room of joinedRooms.values()) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.chatKind = "room";
    button.dataset.chatId = room.id;
    button.textContent = room.name || `ルーム ${room.id}`;
    button.className = `rounded-lg border px-3 py-2 text-sm ${activeRoom === room ? "border-cyan-700 bg-cyan-50 text-cyan-900" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`;
    chatSessionTabs.append(button);
  }
  for (const chat of privateChats.values()) {
    const group = document.createElement("div");
    group.className = "inline-flex items-center overflow-hidden rounded-lg border border-slate-300";
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.chatKind = "private";
    button.dataset.chatId = chat.id;
    button.textContent = `個人: ${chat.name}`;
    button.className = `px-3 py-2 text-sm ${activePrivateChat === chat ? "bg-cyan-50 text-cyan-900" : "bg-white text-slate-700 hover:bg-slate-100"}`;
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.dataset.closePrivateChat = chat.id;
    closeButton.setAttribute("aria-label", `${chat.name}との個人チャットタブを閉じる`);
    closeButton.className = "border-l border-slate-300 px-2 py-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700";
    closeButton.textContent = "×";
    group.append(button, closeButton);
    chatSessionTabs.append(group);
  }
  chatSessionTabs.hidden = joinedRooms.size + privateChats.size === 0;
}

function activateRoom(room) {
  if (roomPollTimer) window.clearTimeout(roomPollTimer);
  if (activePrivateChat?.pollTimer) window.clearTimeout(activePrivateChat.pollTimer);
  roomPollTimer = null;
  activeRoom = room;
  activePrivateChat = null;
  roomBrowser.hidden = true;
  roomChatView.hidden = false;
  privateChatView.hidden = true;
  roomChatHeading.textContent = room.name || "ルーム";
  roomNameInput.value = room.myName || "";
  roomMessages.replaceChildren();
  renderedRoomMessageIds = new Set();
  renderRoomMessages(room.messages);
  roomChatMembers.replaceChildren();
  renderChatSessionTabs();
  pollRoomMessages();
}

function activatePrivateChat(chat) {
  if (roomPollTimer) window.clearTimeout(roomPollTimer);
  if (activePrivateChat?.pollTimer) window.clearTimeout(activePrivateChat.pollTimer);
  roomPollTimer = null;
  activeRoom = null;
  activePrivateChat = chat;
  roomBrowser.hidden = true;
  roomChatView.hidden = true;
  privateChatView.hidden = false;
  privateChatHeading.textContent = chat.name;
  privateChatMessages.replaceChildren();
  renderPrivateMessages(chat, chat.messages);
  privateChatStatus.textContent = "";
  renderChatSessionTabs();
  pollPrivateMessages();
}

async function pollRoomMessages() {
  const room = activeRoom;
  if (!room) return;
  if (roomPollInFlight === room) {
    roomPollRequested = room;
    return;
  }
  roomPollInFlight = room;
  try {
    const response = await fetch(
      `/api/rooms/${encodeURIComponent(room.id)}/messages`,
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "発言を更新できませんでした。");
    }
    if (activeRoom !== room) return;
    const newMessages = addRoomMessages(room, result.messages);
    renderRoomMessages(newMessages);
    roomChatStatus.textContent = "";
  } catch (error) {
    if (activeRoom === room) roomChatStatus.textContent = error.message;
  } finally {
    if (roomPollInFlight === room) roomPollInFlight = null;
    if (activeRoom === room) {
      updateActiveRoomMembers(room);
      const delay = roomPollRequested === room ? 0 : 4000;
      if (roomPollRequested === room) roomPollRequested = null;
      roomPollTimer = window.setTimeout(() => {
        roomPollTimer = null;
        if (activeRoom === room) pollRoomMessages();
      }, delay);
    }
  }
}

function renderPrivateMessages(chat, messages) {
  const fragment = document.createDocumentFragment();
  for (const message of messages) {
    const item = document.createElement("article");
    item.className = "my-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm";
    const header = document.createElement("div");
    header.className = "flex items-baseline justify-between gap-3";
    addText(
      header,
      "strong",
      message.name || (message.sender === chat.id ? chat.name : "自分"),
      "text-sm font-semibold",
    );
    addText(
      header,
      "time",
      [message.date, message.remote].filter(Boolean).join(" · "),
      "text-xs text-slate-500",
    );
    item.append(header);
    const photoUrl =
      message.type === "7" ? getChatImageUrl(message.text) : null;
    if (photoUrl) {
      const image = document.createElement("img");
      image.src = photoUrl;
      image.alt = `${message.name || chat.name}から届いた画像`;
      image.loading = "lazy";
      image.className = "mt-2 max-h-80 max-w-full rounded-md object-contain";
      item.append(image);
    } else {
      addText(item, "p", message.text || "（テキスト以外のメッセージ）", "mb-0 mt-1 whitespace-pre-wrap break-words text-slate-800");
    }
    fragment.append(item);
  }
  privateChatMessages.append(fragment);
  while (privateChatMessages.children.length > 100) {
    privateChatMessages.firstElementChild.remove();
  }
  privateChatMessages.scrollTop = privateChatMessages.scrollHeight;
}

async function pollPrivateMessages() {
  const chat = activePrivateChat;
  if (!chat) return;
  if (chat.polling) {
    chat.refreshRequested = true;
    return;
  }
  chat.polling = true;
  try {
    const response = await fetch(
      `/api/private/${encodeURIComponent(chat.id)}/messages?after=${chat.cursor}`,
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "個人チャットを更新できませんでした。");
    }
    if (activePrivateChat !== chat) return;
    const known = new Set(chat.messages.map((message) => String(message.id)));
    const added = result.messages.filter((message) => {
      if (known.has(String(message.id))) return false;
      known.add(String(message.id));
      return true;
    });
    chat.messages.push(...added);
    if (chat.messages.length > 100) chat.messages.splice(0, chat.messages.length - 100);
    chat.cursor = Math.max(chat.cursor, Number(result.cursor) || 0);
    if (added.length) {
      privateChatMessages.replaceChildren();
      renderPrivateMessages(chat, chat.messages);
    }
    privateChatStatus.textContent = "";
  } catch (error) {
    if (activePrivateChat === chat) privateChatStatus.textContent = error.message;
  } finally {
    chat.polling = false;
    if (activePrivateChat === chat) {
      const delay = chat.refreshRequested ? 0 : 3000;
      chat.refreshRequested = false;
      chat.pollTimer = window.setTimeout(() => pollPrivateMessages(), delay);
    }
  }
}

async function pollPrivateInbox() {
  if (privateInboxPolling) {
    privateInboxRefreshRequested = true;
    return;
  }
  if (privateInboxTimer) window.clearTimeout(privateInboxTimer);
  privateInboxTimer = null;
  privateInboxPolling = true;
  try {
    const response = await fetch(
      `/api/private/inbox?after=${privateInboxCursor}`,
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "個人チャットの受信を更新できませんでした。");
    }
    privateInboxCursor = Math.max(
      privateInboxCursor,
      Number(result.cursor) || 0,
    );
    let newlyOpenedChat = null;
    for (const message of result.messages) {
      let chat = privateChats.get(message.userId);
      if (!chat) {
        chat = {
          id: message.userId,
          name: message.name || `ユーザー ${message.userId}`,
          color: message.color || "#334155",
          cursor: 0,
          messages: [],
          polling: false,
          refreshRequested: false,
          pollTimer: null,
        };
        privateChats.set(chat.id, chat);
        newlyOpenedChat = chat;
      }
      const id = String(message.id ?? message.cursor);
      if (!chat.messages.some((entry) => String(entry.id) === id)) {
        chat.messages.push({ ...message, id });
        if (chat.messages.length > 100) chat.messages.shift();
      }
      chat.cursor = Math.max(chat.cursor, Number(message.cursor) || 0);
      chat.name = message.name || chat.name;
      if (activePrivateChat === chat) {
        privateChatMessages.replaceChildren();
        renderPrivateMessages(chat, chat.messages);
      }
    }
    renderChatSessionTabs();
    if (newlyOpenedChat) activatePrivateChat(newlyOpenedChat);
  } catch (error) {
    (activePrivateChat ? privateChatStatus : roomStatus).textContent =
      error.message;
  } finally {
    privateInboxPolling = false;
    const delay = privateInboxRefreshRequested ? 0 : 3000;
    privateInboxRefreshRequested = false;
    privateInboxTimer = window.setTimeout(() => {
      privateInboxTimer = null;
      pollPrivateInbox();
    }, delay);
  }
}

async function enterRoom(roomId, roomKey) {
  const existingRoom = joinedRooms.get(roomId);
  if (existingRoom) {
    roomDetails.close();
    activateRoom(existingRoom);
    return;
  }
  roomEntrySubmit.disabled = true;
  roomDetailsStatus.textContent = "入室しています…";
  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/enter`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ roomKey }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "ルームに入室できませんでした。");
    }
    const room = {
      ...result.room,
      messages: [],
      seenIds: new Set(),
      members: result.room.members || [],
    };
    const entryMessages = (result.room.messages || []).filter(
      (message) => !["1", "2", "3"].includes(String(message.type)),
    );
    addRoomMessages(room, entryMessages);
    joinedRooms.set(room.id, room);
    roomDetails.close();
    activateRoom(room);
    roomChatInput.value = "";
    roomChatStatus.textContent = "";
    await updateActiveRoomMembers();
  } catch (error) {
    roomDetailsStatus.textContent = error.message;
  } finally {
    roomEntrySubmit.disabled = false;
  }
}

async function updateActiveRoomMembers(room = activeRoom) {
  if (!room) return;
  try {
    const response = await fetch(
      `/api/rooms/${encodeURIComponent(room.id)}/members`,
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "参加者を取得できませんでした。");
    }
    room.members = result.members;
    if (activeRoom !== room) return;
    roomChatMembers.replaceChildren();
    addText(roomChatMembers, "span", result.members.length ? "参加者:" : "参加者なし", "self-center");
    for (const member of result.members) {
      if (!member.userId || !member.canMessage) {
        addText(roomChatMembers, "span", member.name || "ユーザー", "self-center");
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.privateId = member.userId;
      button.dataset.privateName = member.name || `ユーザー ${member.userId}`;
      button.dataset.privateColor = member.color || "#334155";
      button.className = "rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100";
      button.textContent = `${member.name || "ユーザー"} · 個人チャット`;
      roomChatMembers.append(button);
    }
  } catch (error) {
    if (activeRoom === room) roomChatMembers.textContent = error.message;
  }
}

function openPrivateChat(userId, name, color) {
  let chat = privateChats.get(userId);
  if (!chat) {
    chat = {
      id: userId,
      name,
      color,
      cursor: 0,
      messages: [],
      polling: false,
      refreshRequested: false,
      pollTimer: null,
    };
    privateChats.set(userId, chat);
  } else if (name) {
    chat.name = name;
  }
  activatePrivateChat(chat);
}

async function loadRooms() {
  roomStatus.textContent = "ルーム一覧を読み込み中…";
  roomsNode.replaceChildren();
  refreshButton.disabled = true;
  searchButton.disabled = true;

  const params = new URLSearchParams({
    page: document.querySelector("#page").value || "1",
    muzin: checked("muzin", "1", "0"),
    kagituki: checked("kagituki", "1", "0"),
    kaiwa: checked("kaiwa", "2", "3"),
    tuuwa: checked("tuuwa", "2", "3"),
    word: document.querySelector("#word").value,
  });

  try {
    const response = await fetch(`/api/rooms?${params}`);
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "通信に失敗しました。");
    }
    renderRooms(result.rooms);
    roomStatus.textContent = `${result.rooms.length} 件のルームを表示中`;
  } catch (error) {
    roomStatus.textContent = error.message;
  } finally {
    refreshButton.disabled = false;
    searchButton.disabled = false;
  }
}

roomsNode.addEventListener("click", (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest("[data-room-id]")
      : null;
  if (button) showRoomDetails(button.dataset.roomId);
});

chatSessionTabs.addEventListener("click", (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest("[data-chat-kind][data-chat-id], [data-close-private-chat]")
      : null;
  if (!button) return;
  if (button.dataset.closePrivateChat) {
    const chat = privateChats.get(button.dataset.closePrivateChat);
    if (chat?.pollTimer) window.clearTimeout(chat.pollTimer);
    privateChats.delete(button.dataset.closePrivateChat);
    if (activePrivateChat === chat) {
      activePrivateChat = null;
      privateChatView.hidden = true;
      const nextRoom = joinedRooms.values().next().value;
      if (nextRoom) activateRoom(nextRoom);
      else {
        roomBrowser.hidden = false;
        renderChatSessionTabs();
      }
    } else {
      renderChatSessionTabs();
    }
    return;
  }
  if (button.dataset.chatKind === "room") {
    const room = joinedRooms.get(button.dataset.chatId);
    if (room) activateRoom(room);
  } else if (button.dataset.chatKind === "private") {
    const chat = privateChats.get(button.dataset.chatId);
    if (chat) activatePrivateChat(chat);
  }
});

roomChatMembers.addEventListener("click", (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest("[data-private-id]")
      : null;
  if (button) {
    openPrivateChat(
      button.dataset.privateId,
      button.dataset.privateName,
      button.dataset.privateColor,
    );
  }
});

roomDetailsContent.addEventListener("click", (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest("[data-refresh-room-members]")
      : null;
  if (button) refreshRoomMembers(button.dataset.refreshRoomMembers, button);
});

privateChatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const chat = activePrivateChat;
  if (!chat) return;
  const text = privateChatInput.value.trim();
  if (!text || text.length > 150) {
    privateChatStatus.textContent = "メッセージは1〜150文字で入力してください。";
    return;
  }
  privateChatSubmit.disabled = true;
  privateChatStatus.textContent = "送信中…";
  try {
    const response = await fetch(
      `/api/private/${encodeURIComponent(chat.id)}/messages`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      },
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "個人チャットを送信できませんでした。");
    }
    privateChatInput.value = "";
    privateChatStatus.textContent = "送信しました。更新しています…";
    await pollPrivateMessages();
  } catch (error) {
    privateChatStatus.textContent = error.message;
  } finally {
    privateChatSubmit.disabled = false;
    privateChatInput.focus();
  }
});

function showRoomBrowser() {
  roomBrowser.hidden = false;
  roomChatView.hidden = true;
  privateChatView.hidden = true;
}

document
  .querySelector("#room-browser-open")
  .addEventListener("click", showRoomBrowser);
document
  .querySelector("#private-room-browser-open")
  .addEventListener("click", showRoomBrowser);

roomEntryForm.addEventListener("submit", (event) => {
  event.preventDefault();
  enterRoom(roomEntryForm.dataset.roomId, roomKeyInput.value);
});

roomChatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeRoom) return;
  const text = roomChatInput.value.trim();
  if (!text) {
    roomChatStatus.textContent = "発言を入力してください。";
    return;
  }
  roomChatSubmit.disabled = true;
  roomChatStatus.textContent = "送信中…";
  try {
    const response = await fetch(
      `/api/rooms/${encodeURIComponent(activeRoom.id)}/messages`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      },
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "発言を送信できませんでした。");
    }
    roomChatInput.value = "";
    roomChatStatus.textContent = "発言しました。更新しています…";
    if (roomPollTimer) window.clearTimeout(roomPollTimer);
    roomPollTimer = null;
    await pollRoomMessages();
  } catch (error) {
    roomChatStatus.textContent = error.message;
  } finally {
    roomChatSubmit.disabled = false;
    roomChatInput.focus();
  }
});

roomImageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const room = activeRoom;
  const file = roomImageInput.files?.[0];
  if (!room) return;
  if (!file) {
    roomChatStatus.textContent = "送信する画像を選択してください。";
    return;
  }

  roomImageSubmit.disabled = true;
  roomChatStatus.textContent = "画像を送信しています…";
  try {
    const form = new FormData();
    form.append("puri", file);
    const response = await fetch(
      `/api/rooms/${encodeURIComponent(room.id)}/images`,
      { method: "POST", body: form },
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "画像を送信できませんでした。");
    }
    roomImageInput.value = "";
    roomChatStatus.textContent = "画像を送信しました。表示を更新しています…";
    if (roomPollTimer) window.clearTimeout(roomPollTimer);
    roomPollTimer = null;
    await pollRoomMessages();
  } catch (error) {
    roomChatStatus.textContent = error.message;
  } finally {
    roomImageSubmit.disabled = false;
  }
});

roomNameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = roomNameInput.value.trim();
  if (!name || name.length > 10) {
    roomNameStatus.textContent = "名前は1〜10文字で入力してください。";
    return;
  }

  roomNameSubmit.disabled = true;
  roomNameStatus.textContent = "名前を変更しています…";
  try {
    const response = await fetch("/api/chat/name", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "名前を変更できませんでした。");
    }
    roomNameInput.value = result.name;
    for (const room of joinedRooms.values()) room.myName = result.name;
    roomNameStatus.textContent = "名前を変更しました。";
  } catch (error) {
    roomNameStatus.textContent = error.message;
  } finally {
    roomNameSubmit.disabled = false;
  }
});

privateImageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const chat = activePrivateChat;
  const file = privateImageInput.files?.[0];
  if (!chat) return;
  if (!file) {
    privateChatStatus.textContent = "送信する画像を選択してください。";
    return;
  }
  privateImageSubmit.disabled = true;
  privateChatStatus.textContent = "画像を送信しています…";
  try {
    const form = new FormData();
    form.append("puri", file);
    const response = await fetch(
      `/api/private/${encodeURIComponent(chat.id)}/images`,
      { method: "POST", body: form },
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "画像を送信できませんでした。");
    }
    privateImageInput.value = "";
    privateChatStatus.textContent = "画像を送信しました。表示を更新しています…";
    await pollPrivateMessages();
    await pollPrivateInbox();
  } catch (error) {
    privateChatStatus.textContent = error.message;
  } finally {
    privateImageSubmit.disabled = false;
  }
});

document.querySelector("#room-exit").addEventListener("click", async () => {
  if (!activeRoom) return;
  const room = activeRoom;
  roomChatStatus.textContent = "退室しています…";
  try {
    const response = await fetch(
      `/api/rooms/${encodeURIComponent(room.id)}/exit`,
      { method: "POST" },
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "退室できませんでした。");
    }
    if (roomPollTimer) window.clearTimeout(roomPollTimer);
    roomPollTimer = null;
    joinedRooms.delete(room.id);
    activeRoom = null;
    const nextRoom = joinedRooms.values().next().value;
    if (nextRoom) activateRoom(nextRoom);
    else {
      roomChatView.hidden = true;
      roomBrowser.hidden = false;
      roomMessages.replaceChildren();
      renderedRoomMessageIds.clear();
      renderChatSessionTabs();
      await loadRooms();
    }
  } catch (error) {
    roomChatStatus.textContent = error.message;
  }
});

document
  .querySelector("#room-details-close")
  .addEventListener("click", () => roomDetails.close());

refreshButton.addEventListener("click", loadRooms);
searchButton.addEventListener("click", loadRooms);
document.querySelector("#word").addEventListener("keydown", (event) => {
  if (event.key === "Enter") loadRooms();
});
document.querySelector("#page").addEventListener("change", loadRooms);

for (const tab of document.querySelectorAll("[data-page]")) {
  tab.addEventListener("click", () => {
    for (const button of document.querySelectorAll("[data-page]")) {
      setNavTab(button, button === tab);
    }
    history.pushState({}, "", "/");
    updatePageVisibility();
  });
}

function addUserLink(parent, name, userId, className = "") {
  if (!userId || !/^[1-9]\d{0,14}$/.test(userId)) {
    return addText(parent, "strong", name || "ユーザー", className);
  }
  const link = addText(
    parent,
    "a",
    name || "ユーザー",
    `font-semibold text-slate-900 underline-offset-2 hover:text-cyan-800 hover:underline ${className}`.trim(),
  );
  link.href = `/users/${userId}`;
  link.dataset.userId = userId;
  return link;
}

async function showUserPage(userId) {
  if (!/^[1-9]\d{0,14}$/.test(userId)) return;
  activeUserPageId = userId;
  updatePageVisibility();
  userPageStatus.textContent = "プロフィールを読み込み中…";
  userProfile.replaceChildren();
  userTimeline.replaceChildren();
  try {
    const response = await fetch(
      `/api/community/users/${encodeURIComponent(userId)}`,
    );
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "プロフィールを取得できませんでした。");
    }
    if (activeUserPageId !== userId || location.pathname !== `/users/${userId}`) {
      return;
    }

    const source = new DOMParser().parseFromString(
      result.profileSource,
      "text/html",
    );
    const name = source.querySelector(".profile_name")?.textContent.trim();
    const sexage = source.querySelector(".profile_sexage")?.textContent.trim();
    const description =
      source.querySelector(".profile_hitokoto")?.textContent.trim();
    const profileId =
      source.querySelector(".profile_userid")?.textContent.trim() || userId;
    const imagePath =
      source.querySelector(".profile_img img[src]")?.getAttribute("src");
    const imageUrl = safeCommunityImageUrl(imagePath);

    userProfile.replaceChildren();
    const header = document.createElement("div");
    header.className = "flex items-start gap-4 border-b border-slate-200 pb-5";
    if (imageUrl) {
      const image = document.createElement("img");
      image.src = imageUrl;
      image.alt = "";
      image.className = "size-20 shrink-0 rounded-full border border-slate-200 object-cover";
      image.referrerPolicy = "no-referrer";
      header.append(image);
    }
    const details = document.createElement("div");
    details.className = "min-w-0";
    addText(details, "h3", name || "プロフィール", "m-0 text-xl font-semibold");
    addText(details, "p", `ID: ${profileId}`, "my-1 text-sm text-slate-500");
    if (sexage) addText(details, "p", sexage, "m-0 text-sm text-slate-600");
    header.append(details);
    userProfile.append(header);
    if (description) {
      const pr = addText(
        userProfile,
        "p",
        description,
        "my-4 whitespace-pre-wrap break-words text-slate-700",
      );

      if (description.length > 100 || description.split("\n").length > 3) {
        pr.classList.add("pr-clamped");
        const more = document.createElement("button");
        more.type = "button";
        more.className = "manage-btn";
        more.textContent = "続きを読む";
        more.addEventListener("click", () => {
          const clamped = pr.classList.toggle("pr-clamped");
          more.textContent = clamped ? "続きを読む" : "閉じる";
        });
        userProfile.append(more);
      }
    }

    window.HimaManage?.mountUserActions(userProfile, userId);

    if (result.timelineUnavailable) {
      userTimeline.textContent = "このユーザーのタイムラインはフレンドのみ表示です。";
    } else if (result.posts.length === 0) {
      userTimeline.textContent = "タイムライン投稿はありません。";
    } else {
      for (const post of result.posts) {
        renderedTimelinePosts.set(post.id, post);
        const card = document.createElement("article");
        card.className =
          "border-b border-slate-300 py-4 last:border-b-0";
        const postHeader = document.createElement("div");
        postHeader.className =
          "flex items-baseline justify-between gap-3 text-slate-600";
        addUserLink(postHeader, post.name, post.userId);
        addText(postHeader, "time", post.updated, "text-xs text-slate-500");
        card.append(postHeader);
        addText(
          card,
          "p",
          textFromMarkup(post.text) || "（本文なし）",
          "my-3 line-clamp-5 whitespace-pre-wrap break-words text-slate-800",
        );
        appendQuotedTimelinePost(card, post);
        appendTimelineImages(card, post.images, "投稿画像");
        const detailButton = addText(
          card,
          "button",
          "詳細を見る",
          "rounded-lg border border-cyan-200 bg-white px-3 py-2 text-sm font-medium text-cyan-800 transition-colors hover:bg-cyan-50",
        );
        detailButton.type = "button";
        detailButton.dataset.postId = post.id;
        userTimeline.append(card);
      }
    }
    userPageStatus.textContent = "";
    document.querySelector("#user-page-heading").textContent =
      `${name || "ユーザーページ"}`;
  } catch (error) {
    if (activeUserPageId === userId) userPageStatus.textContent = error.message;
  }
}

function renderCurrentRoute() {
  const match = location.pathname.match(/^\/users\/([1-9]\d{0,14})\/?$/);
  if (match && !communityAccount.hidden) {
    showUserPage(match[1]);
  } else {
    activeUserPageId = null;
    updatePageVisibility();
  }
}

document.addEventListener("click", (event) => {
  const link =
    event.target instanceof Element
      ? event.target.closest("a[data-user-id]")
      : null;
  if (!link || event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  for (const tab of document.querySelectorAll("[data-page]")) {
    setNavTab(tab, tab.dataset.page === "community-panel");
  }
  history.pushState({}, "", link.href);
  showUserPage(link.dataset.userId);
});

document.querySelector("#user-page-back").addEventListener("click", () => {
  history.back();
});

window.addEventListener("popstate", renderCurrentRoute);
loadCommunityStatus().then(renderCurrentRoute);
fetch("/api/chat/name")
  .then((response) => response.json())
  .then((result) => {
    if (!result.ok) throw new Error(result.error || "名前を取得できませんでした。");
    roomNameInput.value = result.name;
    sikibetuCode.textContent = result.sikibetu || "—";
  })
  .catch((error) => {
    roomNameStatus.textContent = error.message;
  });

sikibetuChange.addEventListener("click", async () => {
  sikibetuChange.disabled = true;
  sikibetuStatus.textContent = "識別コードを変更しています…";
  try {
    const response = await fetch("/api/chat/sikibetu", { method: "POST" });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error(result.error || "識別コードを変更できませんでした。");
    }
    sikibetuCode.textContent = result.sikibetu || "—";
    sikibetuStatus.textContent = "識別コードを変更しました。";
  } catch (error) {
    sikibetuStatus.textContent = error.message;
  } finally {
    sikibetuChange.disabled = false;
  }
});
pollPrivateInbox();

window.HimaApp = { showTimelineDetail, reload: () => loadTimeline() };
