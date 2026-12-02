const crypto = require("node:crypto");
const { AsyncLocalStorage } = require("node:async_hooks");
const path = require("node:path");
const express = require("express");
const multer = require("multer");

if (typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile(path.join(__dirname, ".env"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const UPSTREAM = "https://himachat.jp";
const UPSTREAM_DEBUG = process.env.UPSTREAM_DEBUG !== "0";
const upstreamDebugContext = new AsyncLocalStorage();
const USER_AGENT = `Komepiri's Himachat Unofficial Client / Node.js ${process.version} / hc-client.komepiri.net`;
const SESSION_COOKIE = "himachat_client";

const SESSION_TTL_MS = Number(process.env.SESSION_IDLE_MS || 15 * 60 * 1000);
const COOKIE_MAX_AGE_MS = 4 * 60 * 60 * 1000;

const CLIENT_KEY_COOKIE = "himachat_client_key";
const UPSTREAM_KEY_COOKIE = "himachat_upstream_hkey";
const BROWSER_KEY_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

const CAPTCHA_REQUIRED_CODE = 0x198;
const CAPTCHA_WRONG_CODE = 0x6d;

const F5_MIN_CYCLE_MS = Number(process.env.F5_MIN_CYCLE_MS || 1500);

const MAX_ACTIVE_SESSIONS = Number(process.env.MAX_SESSIONS || 7);
const sessions = new Map();
const SESSION_CLEANUP_INTERVAL_MS = 60_000;
const KEY_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const timelineImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 64 * 1024 * 1024, files: 1, fields: 5, parts: 6 },
});

app.disable("x-powered-by");
app.use(express.json({ limit: "8kb" }));

app.use(
  express.static(path.join(__dirname, "public"), {
    setHeaders(res) {
      res.setHeader("cache-control", "no-cache");
    },
  }),
);
app.use((req, res, next) => {
  const context = { responses: [] };
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    if (UPSTREAM_DEBUG && body && typeof body === "object" && !Array.isArray(body)) {
      return sendJson({ ...body, upstreamResponses: context.responses });
    }
    return sendJson(body);
  };
  upstreamDebugContext.run(context, next);
});

function recordUpstreamResponse(response) {
  if (!UPSTREAM_DEBUG) return;
  const context = upstreamDebugContext.getStore();
  if (!context) return;
  context.responses.push(response);
}

function createHkey() {
  return Array.from({ length: 30 }, () =>
    KEY_CHARS[crypto.randomInt(KEY_CHARS.length)],
  ).join("");
}

function cleanupExpiredSessions(now = Date.now()) {
  for (const [id, session] of sessions) {
    if (session.expiresAt > now) continue;
    stopF5Polling(session);
    sessions.delete(id);
  }
}

const sessionCleanupTimer = setInterval(
  cleanupExpiredSessions,
  SESSION_CLEANUP_INTERVAL_MS,
);
sessionCleanupTimer.unref();

function readCookie(req, name) {
  const cookies = req.headers.cookie || "";
  return cookies
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge,
    path: "/",
  };
}

function getSession(req, res) {
  const value = readCookie(req, SESSION_COOKIE);
  let session = value ? sessions.get(value) : undefined;

  if (session && session.expiresAt <= Date.now()) {
    stopF5Polling(session);
    sessions.delete(value);
    session = undefined;
  }

  if (!session) {
    const id = crypto.randomBytes(32).toString("hex");
    let clientKey = readCookie(req, CLIENT_KEY_COOKIE);
    if (!/^[A-Za-z0-9]{30}$/.test(clientKey || "")) {
      clientKey = createHkey();
      res.cookie(CLIENT_KEY_COOKIE, clientKey, cookieOptions(BROWSER_KEY_MAX_AGE_MS));
    }
    const persistedHkey = readCookie(req, UPSTREAM_KEY_COOKIE);
    session = {
      clientKey,
      persistedHkey: /^[A-Za-z0-9._-]{1,128}$/.test(persistedHkey || "")
        ? persistedHkey
        : "",
      whiteflg: 0,
      captchaAttempts: [],
      cookies: new Map(),
      homeLoaded: false,
      initialized: false,
      initializing: null,
      expiresAt: Date.now() + SESSION_TTL_MS,
      f5Bmark: 0,
      f5Notifications: new Map(),
      f5Waiters: new Map(),
      f5Polling: false,
      f5PollTask: null,
      f5Controller: null,
      f5Unavailable: false,
      enteredRooms: new Map(),
      privateChatEnabled: false,
      privateMessages: new Map(),
    };
    sessions.set(id, session);
    res.cookie(SESSION_COOKIE, id, cookieOptions(COOKIE_MAX_AGE_MS));
  }

  if (
    session.loginHkey &&
    /^[A-Za-z0-9._-]{1,128}$/.test(session.loginHkey) &&
    readCookie(req, UPSTREAM_KEY_COOKIE) !== session.loginHkey
  ) {
    res.cookie(UPSTREAM_KEY_COOKIE, session.loginHkey, cookieOptions(BROWSER_KEY_MAX_AGE_MS));
  }

  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return session;
}

function recordUpstreamCookies(session, response) {
  for (const line of response.headers.getSetCookie()) {
    const [pair, ...attributes] = line.split(";");
    const separator = pair.indexOf("=");
    if (separator < 1) continue;

    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    const expiresImmediately = attributes.some((attribute) =>
      /^\s*max-age\s*=\s*0\s*$/i.test(attribute),
    );

    if (expiresImmediately || value === "") session.cookies.delete(name);
    else session.cookies.set(name, value);
  }
}

function throwIfCaptchaRequired(result) {
  if (
    result &&
    typeof result === "object" &&
    Number(result.error) === CAPTCHA_REQUIRED_CODE
  ) {
    const error = new Error("Image verification is required");
    error.code = "CAPTCHA_REQUIRED";
    throw error;
  }
}

async function postUpstream(session, pathname, data, options = {}) {
  const headers = {
    "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
    origin: UPSTREAM,
    referer: `${UPSTREAM}/`,
    "user-agent": USER_AGENT,
  };
  if (session.cookies.size) {
    headers.cookie = [...session.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      for (const item of value) body.append(`${key}[]`, String(item));
    } else {
      body.append(key, String(value));
    }
  }

  const response = await fetch(`${UPSTREAM}/${pathname}`, {
    method: "POST",
    headers,
    body,
    redirect: "manual",
    signal: options.signal
      ? AbortSignal.any([
          options.signal,
          AbortSignal.timeout(options.timeoutMs || 15_000),
        ])
      : AbortSignal.timeout(options.timeoutMs || 15_000),
  });
  recordUpstreamCookies(session, response);

  const text = await response.text();
  let upstreamResult;
  try {
    upstreamResult = JSON.parse(text);
  } catch {
    upstreamResult = text;
  }
  recordUpstreamResponse({
    url: `${UPSTREAM}/${pathname}`,
    method: "POST",
    httpStatus: response.status,
    ok: response.ok,
    body: upstreamResult,
  });

  if (!response.ok) {
    const error = new Error(`Upstream returned HTTP ${response.status}`);
    error.upstreamStatus = response.status;
    error.upstreamResult =
      upstreamResult && typeof upstreamResult === "object"
        ? upstreamResult
        : null;
    throw error;
  }

  if (typeof upstreamResult !== "object" || upstreamResult === null) {
    throw new Error("Upstream response was not valid JSON");
  }
  throwIfCaptchaRequired(upstreamResult);
  return upstreamResult;
}

function getUpstreamErrorDetails(result, error) {
  const details = {};
  const upstreamResult = result || error?.upstreamResult;
  if (
    upstreamResult &&
    (typeof upstreamResult.error === "number" ||
      typeof upstreamResult.error === "string")
  ) {
    details.code = upstreamResult.error;
  }
  if (typeof upstreamResult?.msg === "string") {
    details.message = upstreamResult.msg.slice(0, 500);
  } else if (error) {
    details.message = error.message.slice(0, 500);
  }
  if (Number.isInteger(error?.upstreamStatus)) {
    details.httpStatus = error.upstreamStatus;
  }
  return details;
}

async function uploadUpstream(session, pathname, data, file) {
  const headers = {
    accept: "application/json, text/javascript, */*; q=0.01",
    origin: UPSTREAM,
    referer: `${UPSTREAM}/`,
    "user-agent": USER_AGENT,
    "x-requested-with": "XMLHttpRequest",
  };
  if (session.cookies.size) {
    headers.cookie = [...session.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  const form = new FormData();
  for (const [key, value] of Object.entries(data)) {
    form.append(key, String(value));
  }
  form.append(
    "puri",
    new Blob([file.buffer], { type: file.mimetype }),
    file.originalname,
  );

  const response = await fetch(`${UPSTREAM}/${pathname}`, {
    method: "POST",
    headers,
    body: form,
    redirect: "manual",
    signal: AbortSignal.timeout(60_000),
  });
  recordUpstreamCookies(session, response);

  const text = await response.text();
  let upstreamResult;
  try {
    upstreamResult = JSON.parse(text);
  } catch {
    upstreamResult = text;
  }
  recordUpstreamResponse({
    url: `${UPSTREAM}/${pathname}`,
    method: "POST",
    httpStatus: response.status,
    ok: response.ok,
    body: upstreamResult,
  });

  if (!response.ok) {
    throw new Error(`Upstream returned HTTP ${response.status}`);
  }
  if (typeof upstreamResult !== "string") {
    throwIfCaptchaRequired(upstreamResult);
    return upstreamResult;
  }
  try {
    const parsed = JSON.parse(upstreamResult);
    throwIfCaptchaRequired(parsed);
    return parsed;
  } catch (parseError) {
    if (parseError.code === "CAPTCHA_REQUIRED") throw parseError;
    if (isUploadedImageMarkup(upstreamResult)) {
      return { error: 1, source: upstreamResult };
    }
    if (isEmptyHtmlResponse(upstreamResult)) {
      return { error: 1, source: "", attachmentPending: true };
    }
    const contentType = response.headers.get("content-type") || "不明なContent-Type";
    const title = upstreamResult.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
      ?.replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const message = upstreamResult
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/\s+/g, " ")
      .replace(
        /\b(marumie|mysession|hkey|fid|fpass|cookie)\s*[:=]\s*[^\s&<>]+/gi,
        "$1=[redacted]",
      )
      .trim()
      .slice(0, 240);
    const error = new Error(
      `Image upload endpoint returned non-JSON response (HTTP ${response.status}; ${contentType})`,
    );
    error.code = "UPSTREAM_NON_JSON";
    error.responseTitle = title || "";
    error.responseMessage = message;
    throw error;
  }
}

function handleTimelineImageUpload(req, res, next) {
  timelineImageUpload.single("puri")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      const message =
        error.code === "LIMIT_FILE_SIZE"
          ? "画像は64MB以内のファイルを選択してください。"
          : "画像ファイルを正しく送信できませんでした。";
      return res.status(status).json({ ok: false, error: message });
    }
    next(error);
  });
}

function isUploadedImageMarkup(markup) {
  const inputFor = (className) =>
    markup.match(
      new RegExp(
        `<input\\b[^>]*class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`,
        "i",
      ),
    )?.[0] || "";
  const idInput = inputFor("imgid");
  const urlInput = inputFor("imgurl");
  const id = idInput.match(/\bvalue=["']([1-9]\d{0,14})["']/i)?.[1];
  const imagePath = urlInput.match(/\bvalue=["']([^"']+)["']/i)?.[1];
  const normalizedPath = imagePath?.replace(/^\/+/, "");

  return Boolean(
    id &&
      normalizedPath &&
      /^community\/coimgs\/[A-Za-z0-9._/-]+$/.test(normalizedPath) &&
      !normalizedPath.split("/").includes(".."),
  );
}

function isEmptyHtmlResponse(markup) {
  const content = markup
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;|&#x0*a0;/gi, "")
    .trim();
  return content === "";
}

function deliverF5Command(session, command) {
  if (["c", "7", "8", "9"].includes(String(command?.type))) {
    const userId = String(command.uid ?? "");
    const mark = Number(command.bmark);
    if (!/^[1-9]\d{0,14}$/.test(userId) || !Number.isFinite(mark)) return;
    const messages = session.privateMessages.get(userId) || [];
    if (messages.some((entry) => entry.cursor === mark)) return;
    messages.push({
      cursor: mark,
      message: {
        id: String(command.msgid ?? mark),
        type: String(command.type),
        name: String(command.name ?? ""),
        text: String(command.mozi ?? ""),
        date: String(command.hiduke ?? ""),
        remote: String(command.remote ?? ""),
        sender: String(command.sender ?? ""),
        incoming: String(command.sender ?? "") !== session.myid,
      },
    });
    while (messages.length > 100) messages.shift();
    session.privateMessages.set(userId, messages);
    return;
  }
  if (command?.type !== "NTMP" || typeof command.source !== "string") return;
  const ntmpid = String(command.ntmpid ?? "");
  if (!/^\d+$/.test(ntmpid)) return;

  const waiter = session.f5Waiters.get(ntmpid);
  if (waiter) {
    clearTimeout(waiter.timeout);
    session.f5Waiters.delete(ntmpid);
    waiter.resolve(command.source);
    return;
  }
  session.f5Notifications.set(ntmpid, command.source);
  while (session.f5Notifications.size > 20) {
    session.f5Notifications.delete(session.f5Notifications.keys().next().value);
  }
}

function processF5Response(session, result) {
  if (result?.e !== 1 || !Array.isArray(result.cmds)) {
    throw new Error("F5 notification response was invalid");
  }

  const previousBmark = session.f5Bmark;
  let highestBmark = previousBmark;
  for (const command of result.cmds) {
    const mark = Number(command?.bmark);
    if (Number.isFinite(mark)) {
      highestBmark = Math.max(highestBmark, mark);
      if (mark <= previousBmark) continue;
    }
    deliverF5Command(session, command);
  }
  session.f5Bmark = highestBmark;
}

async function pollF5(session) {
  while (
    session.f5Polling &&
    (session.community || session.privateChatEnabled || session.enteredRooms.size)
  ) {
    const controller = new AbortController();
    session.f5Controller = controller;
    const cycleStartedAt = Date.now();
    try {
      const result = await postUpstream(
        session,
        "F5.php",
        {
          myid: session.myid,
          seskey: session.mysession,
          bmark: String(session.f5Bmark),
        },
        { timeoutMs: 30_000, signal: controller.signal },
      );
      processF5Response(session, result);
    } catch (error) {
      if (!session.f5Polling || controller.signal.aborted) break;
      if (error.code === "CAPTCHA_REQUIRED") {

        stopF5Polling(session);
        break;
      }
      session.f5Unavailable = true;
      console.error(
        "F5 notification polling stopped; the upstream session may have expired:",
        error.message,
      );
      stopF5Polling(session);
      break;
    } finally {
      if (session.f5Controller === controller) session.f5Controller = null;
    }

    const wait = F5_MIN_CYCLE_MS - (Date.now() - cycleStartedAt);
    if (wait > 0 && session.f5Polling && !controller.signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

function startF5Polling(session) {
  if (
    session.f5Unavailable ||
    session.f5Polling ||
    (!session.community &&
      !session.privateChatEnabled &&
      session.enteredRooms.size === 0)
  ) return;
  session.f5Polling = true;
  const pollTask = () => pollF5(session).finally(() => {
    session.f5PollTask = null;
  });
  session.f5PollTask = upstreamDebugContext
    ? upstreamDebugContext.exit(pollTask)
    : pollTask();
}

function stopF5Polling(session) {
  session.f5Polling = false;
  session.f5Controller?.abort();
  for (const waiter of session.f5Waiters.values()) {
    clearTimeout(waiter.timeout);
    waiter.resolve(null);
  }
  session.f5Waiters.clear();
}

function waitForUploadedPhoto(session, ntmpid, timeoutMs = 30_000) {
  const cached = session.f5Notifications.get(ntmpid);
  if (cached) {
    session.f5Notifications.delete(ntmpid);
    return Promise.resolve(cached);
  }

  return new Promise((resolve) => {
    const waiter = {
      resolve,
      timeout: setTimeout(() => {
        if (session.f5Waiters.get(ntmpid) !== waiter) return;
        session.f5Waiters.delete(ntmpid);
        resolve(null);
      }, timeoutMs),
    };
    session.f5Waiters.set(ntmpid, waiter);
  });
}

function cancelPhotoNotificationWait(session, ntmpid) {
  const waiter = session.f5Waiters.get(ntmpid);
  if (!waiter) return;
  clearTimeout(waiter.timeout);
  session.f5Waiters.delete(ntmpid);
  waiter.resolve(null);
}

function getImageMimeType(buffer) {
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 6 &&
    ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))
  ) {
    return "image/gif";
  }
  return null;
}

async function initializeSession(session) {
  if (session.initialized) return session.profile;

  if (!session.homeLoaded) {
    if (session.persistedHkey && !session.cookies.has("hkey")) {
      session.cookies.set("hkey", session.persistedHkey);
    }
    const homeHeaders = {
      referer: `${UPSTREAM}/`,
      "user-agent": USER_AGENT,
    };
    if (session.cookies.size) {
      homeHeaders.cookie = [...session.cookies]
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");
    }
    const response = await fetch(`${UPSTREAM}/`, {
      headers: homeHeaders,
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    recordUpstreamCookies(session, response);
    const homeResponse = await response.text();
    recordUpstreamResponse({
      url: `${UPSTREAM}/`,
      method: "GET",
      httpStatus: response.status,
      ok: response.ok,
      body: homeResponse,
    });
    if (!response.ok) {
      throw new Error(`Upstream returned HTTP ${response.status}`);
    }
    session.homeLoaded = true;
    session.loginHkey = session.cookies.get("hkey") || "";
  }

  const result = await postUpstream(session, "entrance.php?mode=entry", {
    mode: "otukare",
    hkey: session.clientKey,
  });
  if (result?.error !== 1 || result.myuid == null || !result.mysession) {
    const message =
      typeof result?.msg === "string"
        ? result.msg
        : "サイトの初期化に失敗しました。";
    throw new Error(message);
  }

  session.myid = String(result.myuid);
  session.mysession = String(result.mysession);
  session.whiteflg = Number(result.whiteflg) === 1 ? 1 : 0;
  session.sikibetu = typeof result.sikibetu === "string" ? result.sikibetu : "";
  session.profile = {
    name: typeof result.myname === "string" ? result.myname : "ゲスト",
    color: typeof result.mycolor === "string" ? result.mycolor : "#000000",
  };
  session.initialized = true;
  return session.profile;
}

function activeSessionCount(now = Date.now()) {
  let count = 0;
  for (const other of sessions.values()) {
    if (other.expiresAt > now && (other.initialized || other.initializing)) count += 1;
  }
  return count;
}

function initialize(session) {
  if (session.initialized) return Promise.resolve(session.profile);
  if (!session.initializing) {
    if (MAX_ACTIVE_SESSIONS > 0 && activeSessionCount() >= MAX_ACTIVE_SESSIONS) {
      const error = new Error("Concurrent session limit reached");
      error.code = "SESSION_LIMIT";
      return Promise.reject(error);
    }
    session.initializing = initializeSession(session).finally(() => {
      session.initializing = null;
    });
  }
  return session.initializing;
}

function parsePage(value, defaultPage = 0) {
  const page = Number.parseInt(value || String(defaultPage), 10);
  if (!Number.isInteger(page) || page < 0 || page > 1000) return 0;
  return page;
}

function parseFilter(value, enabledValue, disabledValue) {
  if (value === enabledValue || value === disabledValue) return value;
  if (value === "true") return enabledValue;
  if (value === "false") return disabledValue;
  return enabledValue;
}

function extractTimelineImages(images) {
  if (!Array.isArray(images)) return [];

  return images
    .filter(
      (image) =>
        image?.dflg === 0 ||
        image?.dflg === "0" ||
        image?.dflg === false,
    )
    .map((image) => {
      const filepath =
        typeof image.filepath === "string" ? image.filepath : "";
      const relativePath = filepath.startsWith("/")
        ? filepath.slice(1)
        : filepath;
      if (
        !/^community\/coimgs\/[A-Za-z0-9._/-]+$/.test(relativePath) ||
        relativePath.split("/").includes("..")
      ) {
        return null;
      }

      const url = new URL(relativePath, `${UPSTREAM}/`);
      if (url.origin !== UPSTREAM || !url.pathname.startsWith("/community/coimgs/")) {
        return null;
      }

      return {
        id: String(image.imgid ?? ""),
        url: url.href,
      };
    })
    .filter((image) => image !== null);
}

app.post("/api/init", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    const profile = await initialize(session);
    res.json({ ok: true, profile });
  } catch (error) {
    next(error);
  }
});

app.post("/api/community/login", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    const fid = typeof req.body?.fid === "string" ? req.body.fid : "";
    const fpass = typeof req.body?.fpass === "string" ? req.body.fpass : "";
    if (!/^[a-z0-9]+$/.test(fid) || !/^[a-z0-9]+$/.test(fpass)) {
      return res.status(400).json({
        ok: false,
        error: "IDとパスワードは小文字のa-z・数字で入力してください。",
      });
    }

    await initialize(session);

    const result = await postUpstream(session, "community/top_Login.php", {
      marumie: session.myid,
      mysession: session.mysession,
      fid,
      fpass,
      hkey: session.loginHkey || "",
    });

    if (result?.error !== 1) {
      const message =
        result?.error === 0x65
          ? "そのユーザーIDは見つかりませんでした。"
          : result?.error === 0x66
            ? "パスワードが正しくありません。"
            : typeof result?.msg === "string"
              ? result.msg
              : "コミュニティにログインできませんでした。";
      return res.status(401).json({ ok: false, error: message });
    }

    session.community = {
      id: String(result.coid),
      loginId: fid,
    };
    startF5Polling(session);
    res.json({ ok: true, community: session.community });
  } catch (error) {
    next(error);
  }
});

app.get("/api/community/status", (req, res) => {
  const session = getSession(req, res);
  res.json({
    ok: true,
    initialized: session.initialized,
    captchaVerified: session.whiteflg === 1,
    community: session.community || null,
    maxSessions: MAX_ACTIVE_SESSIONS > 0 ? MAX_ACTIVE_SESSIONS : null,
  });
});

function requireCommunitySession(req, res) {
  const session = getSession(req, res);
  if (!session.initialized || !session.community) {
    res.status(401).json({
      ok: false,
      error: "コミュニティにログインしてください。",
    });
    return null;
  }
  return session;
}

const PROFILE_SEX = ["男性", "女性", "嬲性", "嫐性"];

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function profileToHtml(result, userId, own = false) {
  if (typeof result?.source === "string" && result.source) return result.source;
  const p = result?.profile;
  if (!p || typeof p !== "object") return "";
  const sex = PROFILE_SEX[Number(p.seibetu)] || "";
  const sexage = [sex, p.nennrei].filter((v) => v !== undefined && v !== "").join(" ");
  let img = typeof p.imgurl === "string" ? p.imgurl : "";
  img = img.replace(/^https:\/\/himachat\.jp\//, "");
  const ids = own
    ? { id: "co_mytopid", name: "co_mytopname", sexage: "co_mytopsexage", hitokoto: "co_mytophitokoto", img: "co_mytopimg" }
    : null;
  const attr = (key, cls) => (ids ? `id="${ids[key]}" class="${cls}"` : `class="${cls}"`);
  return (
    `<div class="profile_img"><img ${ids ? `id="${ids.img}" ` : ""}src="${escapeHtml(img)}"></div>` +
    `<div ${attr("name", "profile_name")}>${escapeHtml(p.name)}</div>` +
    `<div ${attr("id", "profile_userid")}>${escapeHtml(userId)}</div>` +
    `<div ${attr("sexage", "profile_sexage")}>${escapeHtml(sexage)}</div>` +
    `<div ${attr("hitokoto", "profile_hitokoto")}>${escapeHtml(p.hitokoto)}</div>`
  );
}

app.get("/api/community/me", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;

    const result = await postUpstream(session, "community/top_MyPage.php", {
      marumie: session.myid,
      mysession: session.mysession,
    });
    if (result?.error === 0x194) {
      session.community = null;
      if (!session.privateChatEnabled && session.enteredRooms.size === 0) {
        stopF5Polling(session);
      }
      return res.status(401).json({
        ok: false,
        error: "ヒマチャット側でコミュニティのログイン状態が終了しています。",
      });
    }
    if (result?.error !== 1) {
      return res.status(502).json({
        ok: false,
        error: "自分のアカウント情報を取得できませんでした。",
      });
    }

    let panel = typeof result.toppanel === "string" ? result.toppanel : "";
    if (!panel) {
      const profile = await postUpstream(session, "community/profile_Window.php", {
        marumie: session.myid,
        mysession: session.mysession,
        targetid: session.community.id,
      });
      if (profile?.error === 1) {
        panel = profileToHtml(profile, session.community.id, true);
      }
    }
    if (!panel) {
      return res.status(502).json({
        ok: false,
        error: "自分のアカウント情報を取得できませんでした。",
      });
    }

    res.json({
      ok: true,
      account: {
        loginId: session.community.loginId,
        communityId: session.community.id,
        panel,
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/community/notifications", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;

    const result = await postUpstream(session, "community/top_AnataLoad.php", {
      marumie: session.myid,
      mysession: session.mysession,
    });

    let source = typeof result?.source === "string" ? result.source : "";
    if (!source && Array.isArray(result?.list)) {
      source = result.list
        .map((item) => {
          const tid = /^[1-9]\d{0,14}$/.test(String(item?.tid)) ? String(item.tid) : "";
          const onclick =
            Number(item?.youto) === 3 && tid ? ` onclick="TimelineWindow(${tid})"` : "";
          return `<li class="anatali"${onclick}>${String(item?.mozi ?? "")}</li>`;
        })
        .join("");
    }
    if (result?.error !== 1 || (!source && !Array.isArray(result?.list))) {
      return res.status(502).json({
        ok: false,
        error: "通知を取得できませんでした。",
      });
    }

    res.json({ ok: true, source });
  } catch (error) {
    next(error);
  }
});

app.get("/api/community/users/:id", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;
    if (!/^[1-9]\d{0,14}$/.test(req.params.id)) {
      return res.status(400).json({
        ok: false,
        error: "ユーザーIDが正しくありません。",
      });
    }

    const profilePromise = postUpstream(
      session,
      "community/profile_Window.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        targetid: req.params.id,
      },
    );
    const timelinePromise = postUpstream(
      session,
      "community/timeline_Serch.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        targetid: req.params.id,
        page: "0",
        layerid: "0",
        selecta: ".profile_timelinelist",
      },
    );
    const [profileResult, timelineResult] = await Promise.all([
      profilePromise,
      timelinePromise,
    ]);
    const profileHtml =
      profileResult?.error === 1
        ? profileToHtml(profileResult, req.params.id)
        : "";
    if (!profileHtml) {
      const message =
        profileResult?.error === 0x194
          ? "ユーザーが見つかりませんでした。"
          : typeof profileResult?.msg === "string"
            ? profileResult.msg
            : "プロフィールを取得できませんでした。";
      return res.status(404).json({ ok: false, error: message });
    }
    if (
      timelineResult?.error !== 1 &&
      timelineResult?.error !== 0x192
    ) {
      return res.status(502).json({
        ok: false,
        error: "ユーザーのタイムラインを取得できませんでした。",
      });
    }

    const posts = (timelineResult.tls || []).map(serializeTimelinePost);
    res.json({
      ok: true,
      userId: req.params.id,
      profileSource: profileHtml,
      timelineUnavailable: timelineResult.error === 0x192,
      posts: await Promise.all(
        posts.map(async (post) => ({
          ...post,
          ...(await loadQuotedTimelinePost(session, post.quoteId)),
        })),
      ),
    });
  } catch (error) {
    next(error);
  }
});

function serializeTimelinePost(post, fallbackId = "") {
  const quoteId = String(post.inyou ?? "");
  return {
    id: String(post.tmlnid ?? fallbackId),
    userId: /^[1-9]\d{0,14}$/.test(String(post.coid ?? ""))
      ? String(post.coid)
      : null,
    name: String(post.name ?? ""),
    updated: String(post.updated ?? ""),
    text: String(post.naiyou ?? ""),
    visibility: String(post.hani ?? ""),
    replies: String(post.rescount ?? ""),
    reactions: String(post.eene ?? ""),
    views: String(post.eturan ?? ""),
    images: extractTimelineImages(post.imgs),
    tags: Array.isArray(post.tags)
      ? post.tags.map((item) => String(item?.tag ?? "")).filter(Boolean).slice(0, 20)
      : [],
    quoteId: /^[1-9]\d{0,14}$/.test(quoteId) ? quoteId : null,
  };
}

async function loadQuotedTimelinePost(session, quoteId) {
  if (!quoteId) return { quotedPost: null, quoteUnavailable: false };
  const result = await postUpstream(
    session,
    "community/timeline_InyouWindow.php",
    {
      marumie: session.myid,
      mysession: session.mysession,
      tmlnid: quoteId,
    },
  );
  if (result?.error !== 1 || !result.tl) {
    return { quotedPost: null, quoteUnavailable: true };
  }
  return {
    quotedPost: serializeTimelinePost(result.tl, quoteId),
    quoteUnavailable: false,
  };
}

app.get("/api/community/timeline", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;

    const type = req.query.type === "world" ? "world" : "friends";
    const endpoint =
      type === "world"
        ? "community/timeline_WorldList.php"
        : "community/timeline_MyList.php";

    const uiPage = parsePage(req.query.page, 1);
    const upstreamPage = Math.max(1, uiPage);
    const result = await postUpstream(
      session,
      endpoint,
      {
        marumie: session.myid,
        mysession: session.mysession,
        page: String(upstreamPage),
      },
    );
    if (result?.error !== 1 || !Array.isArray(result.tls)) {
      return res.status(502).json({
        ok: false,
        error: "自分のタイムラインを取得できませんでした。",
      });
    }

    const posts = await Promise.all(
      result.tls.map(async (post) => {
        const timelinePost = serializeTimelinePost(post);
        return {
          ...timelinePost,
          ...(await loadQuotedTimelinePost(session, timelinePost.quoteId)),
        };
      }),
    );
    res.json({
      ok: true,
      type,
      page: parsePage(req.query.page, 1),
      posts,
      hasPosts: posts.length > 0,
    });
  } catch (error) {
    next(error);
  }
});

function parseTags(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) return null;
  const tags = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const tag = item
      .replace(/"/g, "”")
      .replace(/'/g, "’")
      .replace(/</g, "＜")
      .replace(/>/g, "＞")
      .replace(/!/g, "！")
      .replace(/\?/g, "？")
      .trim();
    if (!tag) continue;
    if (tag.length > 30) return null;
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

const idList = (value) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50) return null;
  return value.every((item) => /^[1-9]\d{0,14}$/.test(String(item))) ? value.map(String) : null;
};

communityRoute(
  "get",
  "/api/community/timeline/search",
  "community/timeline_SerchTag.php",
  (req) => {
    const tag = typeof req.query.tag === "string" ? req.query.tag.trim() : "";
    const page = Number(req.query.page ?? 1);
    if (!tag || tag.length > 30) return null;
    if (!Number.isInteger(page) || page < 1 || page > 1000) return null;
    return { tag, page: String(page) };
  },
  (result) => ({ posts: (result.tls || []).map((post) => serializeTimelinePost(post)) }),
);

communityRoute("get", "/api/community/tags/history", "Tag_Rireki.php", () => ({}), (result) => ({
  tags: (Array.isArray(result.tags) ? result.tags : [])
    .sort((a, b) => Number(b?.utime || 0) - Number(a?.utime || 0))
    .map((item) => String(item?.tag ?? ""))
    .filter(Boolean)
    .slice(0, 50),
}));

communityRoute("post", "/api/community/tags/history/delete", "Tag_RirekiDelete.php", (req) => {
  const tag = typeof req.body?.tag === "string" ? req.body.tag.trim() : "";
  return tag && tag.length <= 30 ? { tag } : null;
});

communityRoute(
  "get",
  "/api/community/timeline/:id/edit",
  "community/timeline_Edit.php",
  (req) => {
    const tmlnid = targetId(req);
    return tmlnid ? { tmlnid } : null;
  },
  (result) => {
    const tl = result.tl || {};
    return {
      text: String(tl.naiyou ?? ""),
      visibility: String(tl.hani ?? "0"),
      quoteId: /^[1-9]\d{0,14}$/.test(String(tl.inyou ?? "")) ? String(tl.inyou) : "0",
      images: (Array.isArray(tl.imgs) ? tl.imgs : [])
        .map((img) => ({ id: String(img?.imgid ?? "") }))
        .filter((img) => /^[1-9]\d{0,14}$/.test(img.id)),
      movies: (Array.isArray(tl.mvs) ? tl.mvs : []).map((mv) => String(mv?.mvid ?? "")).filter((id) => /^[1-9]\d{0,14}$/.test(id)),
      youtubes: (Array.isArray(tl.ytbs) ? tl.ytbs : []).map((yt) => String(yt?.yid ?? "")).filter((id) => /^[1-9]\d{0,14}$/.test(id)),
      tags: (Array.isArray(tl.tags) ? tl.tags : []).map((item) => String(item?.tag ?? "")).filter(Boolean),
    };
  },
);

communityRoute(
  "post",
  "/api/community/timeline/:id/edit",
  "community/timeline_Edited.php",
  (req) => {
    const tmlnid = targetId(req);
    const b = req.body || {};
    const text = typeof b.text === "string" ? b.text.trim() : "";
    const hani = b.visibility === "public" ? "1" : b.visibility === "friends" ? "0" : null;
    const inyou = /^(0|[1-9]\d{0,14})$/.test(String(b.quoteId ?? "0")) ? String(b.quoteId ?? "0") : null;
    const tags = parseTags(b.tags);
    const imgdel = idList(b.imgdel);
    const mvdel = idList(b.mvdel);
    const ytdel = idList(b.ytdel);
    if (!tmlnid || !text || text.length > 5000 || hani === null || inyou === null) return null;
    if ([tags, imgdel, mvdel, ytdel].includes(null)) return null;
    return { tmlnid, fnaiyou: text, hani, inyou, imgdel, mvdel, ytdel, tags };
  },
  (result) => ({ id: String(result.tmlnid ?? "") }),
);

app.get("/api/community/timeline/:id", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;

    if (!/^[1-9]\d{0,14}$/.test(req.params.id)) {
      return res.status(400).json({
        ok: false,
        error: "投稿IDが正しくありません。",
      });
    }

    const result = await postUpstream(session, "community/timeline_Window.php", {
      marumie: session.myid,
      mysession: session.mysession,
      tmlnid: req.params.id,
    });
    if (result?.error !== 1 || !result.tl || !Array.isArray(result.ress)) {
      const error =
        result?.error === 0x191
          ? "この投稿は削除されています。"
          : typeof result?.msg === "string"
            ? result.msg
            : "投稿詳細を取得できませんでした。";
      return res.status(404).json({ ok: false, error });
    }

    const post = serializeTimelinePost(result.tl, req.params.id);
    const replies = result.ress.map((reply) => ({
      id: String(reply.resid ?? ""),
      userId: /^[1-9]\d{0,14}$/.test(String(reply.coid ?? ""))
        ? String(reply.coid)
        : null,
      name: String(reply.name ?? ""),
      updated: String(reply.updated ?? ""),
      text: String(reply.naiyou ?? ""),
      images: extractTimelineImages(reply.imgs),
    }));
    res.json({
      ok: true,
      post: {
        ...post,
        replies: post.replies || String(replies.length),
        ...(await loadQuotedTimelinePost(session, post.quoteId)),
      },
      comments: replies,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/community/timeline/:id/viewers", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;
    if (!/^[1-9]\d{0,14}$/.test(req.params.id)) {
      return res.status(400).json({
        ok: false,
        error: "投稿IDが正しくありません。",
      });
    }

    const postResult = await postUpstream(
      session,
      "community/timeline_Window.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        tmlnid: req.params.id,
      },
    );
    if (
      postResult?.error !== 1 ||
      !postResult.tl ||
      String(postResult.tl.coid) !== session.community.id
    ) {
      return res.status(403).json({
        ok: false,
        error: "自分の投稿の閲覧者だけ確認できます。",
      });
    }

    const result = await postUpstream(
      session,
      "community/timeline_Eturan.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        tmlnid: req.params.id,
      },
    );
    if (result?.error !== 1 || !Array.isArray(result.eturans)) {
      return res.status(502).json({
        ok: false,
        error: "投稿閲覧者を取得できませんでした。",
      });
    }

    const viewers = result.eturans.map((viewer) => ({
      userId: /^[1-9]\d{0,14}$/.test(String(viewer.coid ?? ""))
        ? String(viewer.coid)
        : null,
      name: String(viewer.name ?? ""),
      viewedAt: String(viewer.updated ?? ""),
    }));
    res.json({ ok: true, viewers });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/community/timeline/:id", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;
    if (!/^[1-9]\d{0,14}$/.test(req.params.id)) {
      return res.status(400).json({
        ok: false,
        error: "投稿IDが正しくありません。",
      });
    }

    const postResult = await postUpstream(
      session,
      "community/timeline_Window.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        tmlnid: req.params.id,
      },
    );
    if (
      postResult?.error !== 1 ||
      !postResult.tl ||
      String(postResult.tl.coid) !== session.community.id
    ) {
      return res.status(403).json({
        ok: false,
        error: "自分の投稿だけ削除できます。",
      });
    }

    const result = await postUpstream(
      session,
      "community/timeline_Remove.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        tmlnid: req.params.id,
      },
    );
    if (result?.error !== 1) {
      const message =
        result?.error === 2 && typeof result.msg === "string"
          ? result.msg
          : "投稿を削除できませんでした。";
      return res.status(502).json({ ok: false, error: message });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/community/timeline/:id/comments", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;

    if (!/^[1-9]\d{0,14}$/.test(req.params.id)) {
      return res.status(400).json({
        ok: false,
        error: "投稿IDが正しくありません。",
      });
    }
    const { text } = req.body ?? {};
    if (typeof text !== "string" || text.trim() === "") {
      return res.status(400).json({
        ok: false,
        error: "コメントを入力してください。",
      });
    }
    if (text.length > 5000) {
      return res.status(400).json({
        ok: false,
        error: "コメントは5000文字以内で入力してください。",
      });
    }

    const result = await postUpstream(
      session,
      "community/timeline_Response.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        fnaiyou: text,
        tmlnid: req.params.id,
        imgarray: [],
        mvarray: [],
        youarray: [],
      },
    );
    if (result?.error !== 1) {
      const message =
        result?.error === 2 && typeof result.msg === "string"
          ? result.msg
          : "コメントを送信できませんでした。";
      return res.status(502).json({ ok: false, error: message });
    }

    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/community/timeline/images",
  (req, res, next) => {
    if (!requireCommunitySession(req, res)) return;
    handleTimelineImageUpload(req, res, next);
  },
  async (req, res, next) => {
    try {
      const session = requireCommunitySession(req, res);
      if (!session) return;
      if (!req.file) {
        return res.status(400).json({
          ok: false,
          error: "添付する画像を選択してください。",
        });
      }

      const mimeType = getImageMimeType(req.file.buffer);
      if (!mimeType) {
        return res.status(400).json({
          ok: false,
          error: "JPG、PNG、GIF画像を選択してください。",
        });
      }
      const extensionByMimeType = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/gif": ".gif",
      };
      req.file.mimetype = mimeType;
      const originalName = path
        .basename(req.file.originalname.replace(/\\/g, "/"))
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .slice(0, 255);
      req.file.originalname = `${
        path.parse(originalName).name || "image"
      }${extensionByMimeType[mimeType]}`;

      const uploadId = (session.timelineUploadId || 0) + 1;
      session.timelineUploadId = uploadId;
      const notificationPromise = waitForUploadedPhoto(
        session,
        String(uploadId),
      );
      let result;
      try {
        result = await uploadUpstream(
          session,
          "community/UploadPhoto.php",
          {
            marumie: session.myid,
            mysession: session.mysession,
            ntmpid: String(uploadId),
            blog: "0",
            ftype: "newsubmi",
          },
          req.file,
        );
      } catch (error) {
        cancelPhotoNotificationWait(session, String(uploadId));
        throw error;
      }
      if (result?.error === 1 && result.attachmentPending === true) {
        const source = await notificationPromise;
        if (source) result = { error: 1, source };
      } else {
        cancelPhotoNotificationWait(session, String(uploadId));
      }
      if (result?.error !== 1 || typeof result.source !== "string") {
        const message =
          typeof result?.msg === "string"
            ? result.msg
            : "画像をアップロードできませんでした。";
        return res.status(502).json({ ok: false, error: message });
      }

      res.json({
        ok: true,
        source: result.source,
        attachmentPending: result.attachmentPending === true,
      });
    } catch (error) {
      if (error.code === "UPSTREAM_NON_JSON") {
        console.error(
          "Timeline image upload failed:",
          JSON.stringify({
            error: error.message,
            title: error.responseTitle,
            message: error.responseMessage,
          }),
        );
        return res.status(502).json({
          ok: false,
          error: "画像サーバーから想定外の応答がありました。しばらくして再度お試しください。",
        });
      }
      next(error);
    }
  },
);

app.post("/api/community/timeline", async (req, res, next) => {
  try {
    const session = requireCommunitySession(req, res);
    if (!session) return;

    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const imageIds = req.body?.imageIds === undefined ? [] : req.body.imageIds;
    const quoteId =
      req.body?.quoteId === undefined ? "0" : String(req.body.quoteId);
    const visibility =
      req.body?.visibility === "public" ? "1" : req.body?.visibility === "friends" ? "0" : null;
    if (!text) {
      return res.status(400).json({
        ok: false,
        error: "投稿内容を入力してください。",
      });
    }
    if (text.length > 5000) {
      return res.status(400).json({
        ok: false,
        error: "投稿は5000文字以内で入力してください。",
      });
    }
    if (visibility === null) {
      return res.status(400).json({
        ok: false,
        error: "公開範囲を選択してください。",
      });
    }
    if (quoteId !== "0" && !/^[1-9]\d{0,14}$/.test(quoteId)) {
      return res.status(400).json({
        ok: false,
        error: "引用する投稿を確認できません。",
      });
    }
    if (quoteId !== "0") {
      const quotedPostResult = await postUpstream(
        session,
        "community/timeline_InyouWindow.php",
        {
          marumie: session.myid,
          mysession: session.mysession,
          tmlnid: quoteId,
        },
      );
      if (
        quotedPostResult?.error !== 1 ||
        !quotedPostResult.tl ||
        String(quotedPostResult.tl.hani) !== "1"
      ) {
        return res.status(400).json({
          ok: false,
          error: "引用できるのは全員公開の投稿だけです。",
        });
      }
    }
    if (
      !Array.isArray(imageIds) ||
      imageIds.length > 20 ||
      imageIds.some(
        (imageId) =>
          typeof imageId !== "string" || !/^[1-9]\d{0,14}$/.test(imageId),
      )
    ) {
      return res.status(400).json({
        ok: false,
        error: "添付画像の情報が正しくありません。",
      });
    }

    const tags = parseTags(req.body?.tags);
    if (tags === null) {
      return res.status(400).json({
        ok: false,
        error: "タグは10個まで、1つ30文字以内で入力してください。",
      });
    }

    const result = await postUpstream(
      session,
      "community/timeline_Edited.php",
      {
        marumie: session.myid,
        mysession: session.mysession,
        tmlnid: "0",
        fnaiyou: text,
        hani: visibility,
        inyou: quoteId,
        imgarray: imageIds,
        mvarray: [],
        youarray: [],
        imgdel: [],
        mvdel: [],
        ytdel: [],
        tags,
      },
    );
    if (result?.error !== 1) {
      const message =
        result?.error === 2 && typeof result.msg === "string"
          ? result.msg
          : "タイムラインに投稿できませんでした。";
      return res.status(502).json({ ok: false, error: message });
    }

    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/community/logout", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    let upstreamLoggedOut = true;
    let upstreamError = null;
    if (session.community && session.initialized) {
      try {
        const result = await postUpstream(session, "community/top_Logout.php", {
          marumie: session.myid,
          mysession: session.mysession,
        });
        upstreamLoggedOut = result?.error === 1;
        if (!upstreamLoggedOut) {
          upstreamError = getUpstreamErrorDetails(result);
        }
      } catch (error) {
        upstreamLoggedOut = false;
        upstreamError = getUpstreamErrorDetails(null, error);
        console.error(
          "Community upstream logout could not be confirmed:",
          upstreamError,
        );
      }
    }
    session.community = null;
    if (!session.privateChatEnabled && session.enteredRooms.size === 0) {
      stopF5Polling(session);
    }
    res.json({
      ok: true,
      upstreamLoggedOut,
      upstreamError,
      warning: upstreamLoggedOut
        ? null
        : "ログアウトに失敗したため、強制ログアウト処理を実行しました。",
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/rooms", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);

    const result = await postUpstream(session, "room_List.php?mode=load", {
      page: String(Math.max(0, parsePage(req.query.page, 1) - 1)),
      marumie: session.myid,
      mysession: session.mysession,
      muzin: parseFilter(req.query.muzin, "1", "0"),
      kagituki: parseFilter(req.query.kagituki, "1", "0"),
      kaiwa: parseFilter(req.query.kaiwa, "2", "3"),
      tuuwa: parseFilter(req.query.tuuwa, "2", "3"),
      word: String(req.query.word || "").slice(0, 100),
    });

    if (!Array.isArray(result?.roomdata)) {
      throw new Error("サイトからルーム一覧を取得できませんでした。");
    }

    const rooms = result.roomdata.map((room) => {
      const rid = String(room.rid);
      const members = result.memberdata?.[rid];
      return {
        rid,
        name: String(room.rname ?? ""),
        count: String(room.many ?? ""),
        capacity: String(room.ninzuu ?? ""),
        members: Array.isArray(members)
          ? members.map((member) => String(member.name ?? ""))
          : [],
        voice: String(room.tuuwa) === "1",
        locked: String(room.roomtype) === "1",
        archiveUnavailable: String(room.kakolog) !== "0",
      };
    });
    res.json({ ok: true, rooms });
  } catch (error) {
    next(error);
  }
});

function isValidRoomId(value) {
  return /^[1-9]\d{0,14}$/.test(value);
}

function serializeRoomMember(member, currentUserId = "") {
  const userId = /^\d{1,15}$/.test(String(member.uid ?? ""))
    ? String(member.uid)
    : null;
  return {
    userId,
    canMessage: Boolean(userId && userId !== currentUserId),
    name: String(member.name ?? ""),
    color: /^#[0-9A-Fa-f]{6}$/.test(String(member.color ?? ""))
      ? String(member.color)
      : "#334155",
    remote: String(member.remote ?? ""),
  };
}

function serializeRoomMessage(message) {
  return {
    id: String(message.msgid ?? ""),
    type: String(message.type ?? ""),
    name: String(message.name ?? ""),
    text: String(message.mozi ?? ""),
    date: String(message.hiduke ?? ""),
    remote: String(message.remote ?? ""),
  };
}

function getLatestRoomMessageId(messages) {
  return (messages || []).reduce((latest, message) => {
    const id = String(message?.msgid ?? "");
    if (!/^\d+$/.test(id)) return latest;
    return BigInt(id) > BigInt(latest) ? id : latest;
  }, "0");
}

app.get("/api/rooms/:id/details", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    if (!isValidRoomId(req.params.id)) {
      return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
    }

    const result = await postUpstream(session, "room_Entrance.php", {
      marumie: session.myid,
      mysession: session.mysession,
      rid: req.params.id,
    });
    if (result?.error !== 1 || !result.roomdata) {
      const message =
        result?.error === 0x199
          ? "このルームへのアクセスは拒否されました。"
          : result?.error === 0x1f6
            ? "ルームが見つかりません。"
            : result?.error === 0x1f7
              ? "このルームは削除されています。"
              : typeof result?.msg === "string"
                ? result.msg
                : "ルーム詳細を取得できませんでした。";
      return res.status(404).json({ ok: false, error: message });
    }

    const room = result.roomdata;
    res.json({
      ok: true,
      room: {
        id: req.params.id,
        name: String(room.rname ?? ""),
        description: String(room.shoukai ?? ""),
        count: String(room.many ?? ""),
        capacity: String(room.ninzuu ?? ""),
        locked: String(room.roomtype) === "1",
        voice: String(room.tuuwa) === "1",
        sameIpAllowed: String(room.douituip) === "1",
        archiveUnavailable: String(room.kakolog) !== "0",
        members: Array.isArray(result.member)
          ? result.member.map((member) => serializeRoomMember(member, session.myid))
          : [],
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/rooms/:id/enter", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const roomId = req.params.id;
    if (!isValidRoomId(roomId)) {
      return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
    }
    if (session.enteredRooms.has(roomId)) {
      return res.status(409).json({ ok: false, error: "すでに入室しています。" });
    }
    if (session.enteredRooms.size >= 5) {
      return res.status(400).json({ ok: false, error: "同時に入室できるのは5ルームまでです。" });
    }
    const roomKey = typeof req.body?.roomKey === "string" ? req.body.roomKey : "";
    if (roomKey.length > 50 || (roomKey && !/^[a-z0-9]+$/.test(roomKey))) {
      return res.status(400).json({ ok: false, error: "ルーム鍵は小文字の英字と数字で入力してください。" });
    }

    const result = await postUpstream(
      session,
      "room_Entry.php?mode=entryuroom",
      {
        mode: "entryuroom",
        marumie: session.myid,
        mysession: session.mysession,
        roomid: roomId,
        roomkagi: roomKey,
        kanripass: "",
      },
    );
    if (result?.error !== 1) {
      const message =
        result?.error === 0xcb
          ? "ルーム鍵が違います。"
          : result?.error === 0x195
            ? "同時に入室できるのは5ルームまでです。"
            : result?.error === 0x199
              ? "このルームへの入室は制限されています。"
              : result?.error === 0x1a4
                ? "ルームが満員です。"
                : typeof result?.msg === "string"
                  ? result.msg
                  : "ルームに入室できませんでした。";
      return res.status(400).json({ ok: false, error: message });
    }

    const enteredRoom = {
      id: String(result.roomid ?? roomId),
      name: String(result.roomname ?? ""),
      cursor: String(result.bmark ?? "0"),
      entryMessageId: getLatestRoomMessageId(result.msgs),
      voice: String(result.tuuwa) === "1",
    };
    session.enteredRooms.set(roomId, enteredRoom);
    startF5Polling(session);
    res.json({
      ok: true,
      room: {
        ...enteredRoom,
        myName: session.profile.name,
        members: Array.isArray(result.members)
          ? result.members.map((member) => serializeRoomMember(member, session.myid))
          : [],
        messages: Array.isArray(result.msgs)
          ? result.msgs.map(serializeRoomMessage)
          : [],
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/rooms/:id/messages", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const roomId = req.params.id;
    if (!isValidRoomId(roomId)) {
      return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
    }
    const room = session.enteredRooms.get(roomId);
    if (!room) {
      return res.status(409).json({ ok: false, error: "先にルームへ入室してください。" });
    }

    const result = await postUpstream(session, "RoomChatGet.php", {
      marumie: session.myid,
      mysession: session.mysession,
      roomid: room.id,
      bmark: room.cursor,
    });
    if (result?.error !== 1 || !Array.isArray(result.msgs)) {
      return res.status(502).json({ ok: false, error: "ルームの発言を取得できませんでした。" });
    }
    room.cursor = String(result.bmark ?? room.cursor);
    const messages = result.msgs
      .filter((message) => {
        if (!["1", "2", "3"].includes(String(message.type))) return true;
        const id = String(message.msgid ?? "");
        return !/^\d+$/.test(id) || BigInt(id) > BigInt(room.entryMessageId);
      })
      .map(serializeRoomMessage);
    res.json({
      ok: true,
      cursor: room.cursor,
      messages,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/rooms/:id/members", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const roomId = req.params.id;
    if (!isValidRoomId(roomId)) {
      return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
    }
    const room = session.enteredRooms.get(roomId);
    if (!room) {
      return res.status(409).json({ ok: false, error: "先にルームへ入室してください。" });
    }

    const result = await postUpstream(session, "room_MemberList.php", {
      mode: "getmember",
      marumie: session.myid,
      mysession: session.mysession,
      roomid: room.id,
    });
    if (result?.error !== 1 || !Array.isArray(result.member)) {
      return res.status(502).json({ ok: false, error: "参加者を取得できませんでした。" });
    }
    res.json({
      ok: true,
      members: result.member.map((member) =>
        serializeRoomMember(member, session.myid),
      ),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/rooms/:id/messages", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const roomId = req.params.id;
    if (!isValidRoomId(roomId)) {
      return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
    }
    const room = session.enteredRooms.get(roomId);
    if (!room) {
      return res.status(409).json({ ok: false, error: "先にルームへ入室してください。" });
    }
    const text =
      typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text || text.length > 150) {
      return res.status(400).json({ ok: false, error: "発言は1〜150文字で入力してください。" });
    }

    const result = await postUpstream(session, "gomitame.php?mode=monku", {
      roomid: room.id,
      marumie: session.myid,
      mysession: session.mysession,
      waruguti: text,
    });
    if (result?.error !== 1) {
      const message =
        result?.error === 2 && typeof result.msg === "string"
          ? result.msg
          : "発言を送信できませんでした。";
      return res.status(502).json({ ok: false, error: message });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/rooms/:id/images",
  handleTimelineImageUpload,
  async (req, res, next) => {
    try {
      const session = getSession(req, res);
      await initialize(session);
      const roomId = req.params.id;
      if (!isValidRoomId(roomId)) {
        return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
      }
      const room = session.enteredRooms.get(roomId);
      if (!room) {
        return res.status(409).json({ ok: false, error: "先にルームへ入室してください。" });
      }
      if (!req.file) {
        return res.status(400).json({ ok: false, error: "送信する画像を選択してください。" });
      }
      const mimeType = getImageMimeType(req.file.buffer);
      if (!mimeType) {
        return res.status(400).json({ ok: false, error: "JPG、PNG、GIF画像を選択してください。" });
      }
      const extensionByMimeType = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/gif": ".gif",
      };
      req.file.mimetype = mimeType;
      const originalName = path
        .basename(req.file.originalname.replace(/\\/g, "/"))
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .slice(0, 255);
      req.file.originalname = `${
        path.parse(originalName).name || "image"
      }${extensionByMimeType[mimeType]}`;

      startF5Polling(session);
      const result = await uploadUpstream(
        session,
        "Uploadroom.php",
        {
          roomid: room.id,
          marumie: session.myid,
          mysession: session.mysession,
          ftype: "photosubmir",
        },
        req.file,
      );
      if (result?.error !== 1) {
        return res.status(502).json({
          ok: false,
          error:
            typeof result?.msg === "string"
              ? result.msg
              : "ルームに画像を送信できませんでした。",
        });
      }
      res.json({ ok: true });
    } catch (error) {
      if (error.code === "UPSTREAM_NON_JSON") {
        return res.status(502).json({
          ok: false,
          error: "画像サーバーから想定外の応答がありました。",
        });
      }
      next(error);
    }
  },
);

async function changeChatName(session, name) {
  const result = await postUpstream(session, "User_NameChange.php", {
    marumie: session.myid,
    mysession: session.mysession,
    name,
    color: session.profile.color,
  });
  if (result?.error !== 1) return false;
  session.profile.name = name;
  return true;
}

app.post("/api/rooms/:id/name", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const roomId = req.params.id;
    if (!isValidRoomId(roomId)) {
      return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
    }
    if (!session.enteredRooms.has(roomId)) {
      return res.status(409).json({ ok: false, error: "先にルームへ入室してください。" });
    }

    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 10) {
      return res.status(400).json({ ok: false, error: "名前は1〜10文字で入力してください。" });
    }
    if (!(await changeChatName(session, name))) {
      return res.status(502).json({ ok: false, error: "名前を変更できませんでした。" });
    }
    res.json({ ok: true, name: session.profile.name });
  } catch (error) {
    next(error);
  }
});

app.get("/api/chat/name", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    res.json({
      ok: true,
      name: session.profile.name,
      sikibetu: session.sikibetu || "",
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/chat/sikibetu", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const result = await postUpstream(session, "User_SikibetuChange.php", {
      marumie: session.myid,
      mysession: session.mysession,
    });
    if (result?.error === 1 && typeof result.sikibetu === "string") {
      session.sikibetu = result.sikibetu;
      return res.json({ ok: true, sikibetu: session.sikibetu });
    }
    if (result?.error === 2 && typeof result.msg === "string") {
      return res.status(400).json({ ok: false, error: result.msg });
    }
    res.status(502).json({ ok: false, error: "識別コードを変更できませんでした。" });
  } catch (error) {
    next(error);
  }
});

app.post("/api/chat/name", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 10) {
      return res.status(400).json({ ok: false, error: "名前は1〜10文字で入力してください。" });
    }
    if (!(await changeChatName(session, name))) {
      return res.status(502).json({ ok: false, error: "名前を変更できませんでした。" });
    }
    res.json({ ok: true, name: session.profile.name });
  } catch (error) {
    next(error);
  }
});

app.post("/api/rooms/:id/exit", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const roomId = req.params.id;
    if (!isValidRoomId(roomId)) {
      return res.status(400).json({ ok: false, error: "ルームIDが正しくありません。" });
    }
    const room = session.enteredRooms.get(roomId);
    if (!room) return res.json({ ok: true });

    const result = await postUpstream(session, "ExitRoom.php", {
      mode: "ure",
      marumie: session.myid,
      mysession: session.mysession,
      roomid: room.id,
    });
    if (result?.error !== 1) {
      return res.status(502).json({ ok: false, error: "ルームから退室できませんでした。" });
    }
    session.enteredRooms.delete(roomId);
    if (!session.community && !session.privateChatEnabled && session.enteredRooms.size === 0) {
      stopF5Polling(session);
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

const COMMUNITY_ID_PATTERN = /^[1-9]\d{0,14}$/;

function textField(value, max) {
  return typeof value === "string" && value.length <= max ? value : null;
}

function communityRoute(method, route, pathname, build, shape) {
  app[method](route, async (req, res, next) => {
    try {
      const session = requireCommunitySession(req, res);
      if (!session) return;
      const payload = build(req, session);
      if (!payload) {
        return res.status(400).json({ ok: false, error: "入力内容が正しくありません。" });
      }
      const result = await postUpstream(session, pathname, {
        marumie: session.myid,
        mysession: session.mysession,
        ...payload,
      });
      if (result?.error === 0x194) {
        return res.status(401).json({
          ok: false,
          error: "ヒマチャット側でコミュニティのログイン状態が終了しています。",
        });
      }
      if (result?.error === 0x192) {
        return res.status(400).json({ ok: false, error: "相手がフレンドではありません。" });
      }
      if (result?.error === 2) {
        return res.status(400).json({
          ok: false,
          error: typeof result.msg === "string" && result.msg ? result.msg : "操作できませんでした。",
        });
      }
      if (result?.error !== 1) {
        return res.status(502).json({ ok: false, error: "操作を完了できませんでした。" });
      }
      res.json({ ok: true, ...(shape ? shape(result, session, req) : {}) });
    } catch (error) {
      next(error);
    }
  });
}

const targetId = (req) => (COMMUNITY_ID_PATTERN.test(req.params.id) ? req.params.id : null);
const bodyId = (req) => {
  const id = String(req.body?.id ?? "").trim();
  return COMMUNITY_ID_PATTERN.test(id) ? id : null;
};
const userRow = (row) => ({
  id: String(row?.coid ?? ""),
  name: String(row?.name ?? ""),
  updated: String(row?.updated ?? ""),
});

communityRoute(
  "get",
  "/api/community/friends",
  "community/top_MyFriend.php",
  (req) => {
    const page = Number(req.query.page ?? 0);
    return Number.isInteger(page) && page >= 0 && page <= 1000 ? { page: String(page) } : null;
  },
  (result, session) => ({
    requests: (result.sinseis || []).map((row) => ({
      id: String(row.coid ?? ""),
      name: String(row.name ?? ""),
      appeal: String(row.appeal ?? ""),
    })),
    friends: (result.friends || [])
      .filter((row) => String(row.coid) !== session.community.id)
      .map(userRow),
  }),
);
communityRoute("post", "/api/community/friends/:id/request", "community/friend_Sinsei.php", (req) => {
  const targetid = targetId(req);
  const appeal = textField(req.body?.appeal ?? "", 200);
  return targetid && appeal !== null ? { targetid, appeal } : null;
});
communityRoute("post", "/api/community/friends/:id/accept", "community/friend_SinseiOK.php", (req) => {
  const targetid = targetId(req);
  return targetid ? { targetid } : null;
});
communityRoute("post", "/api/community/friends/:id/reject", "community/friend_SinseiNO.php", (req) => {
  const targetid = targetId(req);
  return targetid ? { targetid } : null;
});
communityRoute("post", "/api/community/friends/:id/remove", "community/friend_Kaizyo.php", (req) => {
  const targetid = targetId(req);
  return targetid ? { targetid } : null;
});

communityRoute("post", "/api/community/friends/:id/cancel", "community/friend_Torikesi.php", (req) => {
  const sinseiid = targetId(req);
  return sinseiid ? { sinseiid } : null;
});

communityRoute("get", "/api/community/blocks", "community/Block_Window.php", () => ({}), (result) => ({
  list: (result.list || []).map(userRow),
}));
communityRoute("post", "/api/community/blocks", "community/Block_Add.php", (req, session) => {
  const id = bodyId(req);
  return id && id !== session.community.id ? { targetid: id } : null;
});
communityRoute("post", "/api/community/blocks/:id/remove", "community/Block_Kaizyo.php", (req) => {
  const targetid = targetId(req);
  return targetid ? { targetid } : null;
});

communityRoute("get", "/api/community/hides", "community/hihyouji_Window.php", () => ({}), (result) => ({
  list: (result.list || []).map(userRow),
}));
communityRoute("post", "/api/community/hides", "community/hihyouji_Add.php", (req, session) => {
  const id = bodyId(req);
  return id && id !== session.community.id ? { targetid: id } : null;
});
communityRoute("post", "/api/community/hides/:id/remove", "community/hihyouji_Kaizyo.php", (req) => {
  const targetid = targetId(req);
  return targetid ? { targetid } : null;
});

communityRoute("get", "/api/community/profile/edit", "community/profile_EditWindow.php", () => ({}), (result) => ({
  source: String(result.source ?? ""),
  name: String(result.name ?? ""),
  shoukai: String(result.shoukai ?? ""),
  hitokoto: String(result.hitokoto ?? ""),
  yobikomi: String(result.yobikomi ?? ""),
}));
communityRoute("post", "/api/community/profile", "community/profile_EditComplete.php", (req) => {
  const b = req.body || {};
  const name = textField(b.name, 20);
  const seibetu = textField(String(b.seibetu ?? ""), 4);
  const nennrei = textField(String(b.nennrei ?? ""), 8);
  const zyuusho = textField(String(b.zyuusho ?? ""), 20);
  const shoukai = textField(b.shoukai ?? "", 5000);
  const hitokoto = textField(b.hitokoto ?? "", 500);
  const mozi = textField(b.mozi ?? "", 500);
  const iyayo = textField(String(b.iyayo ?? ""), 4);
  const koukaihani = textField(String(b.koukaihani ?? ""), 4);
  const imgid = /^\d{1,12}$/.test(String(b.imgid ?? "0")) ? String(b.imgid ?? "0") : null;
  if (!name?.trim() || !nennrei || [seibetu, zyuusho, shoukai, hitokoto, mozi, iyayo, koukaihani, imgid].includes(null)) {
    return null;
  }
  return {
    fname: name,
    fseibetu: seibetu,
    fnennrei: nennrei,
    fzyuusho: zyuusho,
    fshoukai: shoukai,
    fhitokoto: hitokoto,
    fmozi: mozi,
    fiyayo: iyayo,
    fkoukaihani: koukaihani,
    fimgid: imgid,
  };
});

const messageRow = (m) => ({
  id: String(m?.msgid ?? ""),
  name: String(m?.name ?? ""),
  updated: String(m?.updated ?? ""),
  read: Number(m?.kidoku) === 1,
  mine: m?.sousin !== undefined ? false : null,
  text: String(m?.naiyou ?? ""),
  images: (Array.isArray(m?.imgs) ? m.imgs : [])
    .filter((img) => Number(img?.dflg) === 0 && /^[\w\-./]{1,200}$/.test(String(img?.filepath ?? "")) && !String(img.filepath).startsWith("/") && !String(img.filepath).includes(".."))
    .map((img) => String(img.filepath)),
});

communityRoute(
  "get",
  "/api/community/messages",
  "community/message_List.php",
  (req) => {
    const page = Number(req.query.page ?? 1);
    return Number.isInteger(page) && page >= 1 && page <= 1000 ? { page: String(page) } : null;
  },
  (result) => ({
    list: (result.lists || []).map((row) => ({
      id: String(row.friend ?? ""),
      name: String(row.name ?? ""),
      unread: Number(row.midoku) || 0,
      last: String(row.lastmozi ?? ""),
    })),
  }),
);
communityRoute(
  "get",
  "/api/community/messages/:id",
  "community/message_Window.php",
  (req) => {
    const targetid = targetId(req);
    const more = Number(req.query.more ?? 0);
    return targetid && Number.isInteger(more) && more >= 0 && more < 1e9
      ? { targetid, more: String(more) }
      : null;
  },
  (result, session) => {
    const match = /MessageMore\([^,]*,\s*\d+\s*,\s*(\d+)\s*\)/.exec(String(result.morebtn ?? ""));
    return {
      name: String(result.tname ?? ""),
      messages: (result.msgs || []).map(messageRow),
      more: match ? Number(match[1]) : null,
      me: session.community.id,
    };
  },
);
communityRoute("post", "/api/community/messages/:id/read", "community/message_Kidoku.php", (req) => {
  const targetid = targetId(req);
  return targetid ? { targetid } : null;
});
communityRoute("post", "/api/community/messages/:id/send", "community/message_Toukou.php", (req) => {
  const targetid = targetId(req);
  const text = typeof req.body?.text === "string" ? req.body.text : "";
  return targetid && text.trim() && text.length <= 5000 ? { targetid, fnaiyou: text } : null;
}, (result) => ({ id: String(result.msgid ?? "") }));
communityRoute("post", "/api/community/messages/:id/delete", "community/message_Delete.php", (req) => {
  const msgid = targetId(req);
  return msgid ? { msgid } : null;
});

communityRoute(
  "get",
  "/api/community/search",
  "community/profile_Serch.php",
  (req) => {
    const word = typeof req.query.word === "string" ? req.query.word.trim() : "";
    const type = Number(req.query.type ?? 0);
    const page = Number(req.query.page ?? 1);
    if (word.length > 100 || ![0, 1, 2].includes(type)) return null;
    if (!Number.isInteger(page) || page < 1 || page > 1000) return null;

    return { layerid: "1", word, type: word ? String(type) : "99", page: String(page) };
  },
  (result) => ({
    source: String(result.source ?? ""),
    pagenation: String(result.pagenation ?? ""),
  }),
);

communityRoute("get", "/api/community/users/:id/relation", "community/profile_Window.php", (req) => {
  const targetid = targetId(req);
  return targetid ? { targetid } : null;
}, (result, session, req) => {
  const me = session.community.id;
  const other = req.params.id;
  let incoming = null;
  let outgoing = null;
  for (const row of result.sinseis || []) {
    if (String(row.coid) === me && String(row.sinseisha) === other) {
      incoming = { appeal: String(row.appeal ?? "") };
    } else if (String(row.coid) === other && String(row.sinseisha) === me) {
      outgoing = { sinseiid: String(row.sinseiid ?? ""), appeal: String(row.appeal ?? "") };
    }
  }
  const p = result.profile || {};
  return {
    isSelf: other === me,
    friend: Number(result.friendflg) === 1,
    incoming,
    outgoing,
    profile: {
      zyuusho: String(p.zyuusho ?? ""),
      shoukai: String(p.shoukai ?? ""),
      many: String(p.many ?? ""),
      tlsuu: String(p.tlsuu ?? ""),
      blogsuu: String(p.blogsuu ?? ""),
    },
  };
});

app.get("/api/captcha/image", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);

    const headers = {
      accept: "image/*",
      referer: `${UPSTREAM}/`,
      "user-agent": USER_AGENT,
    };
    if (session.cookies.size) {
      headers.cookie = [...session.cookies]
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");
    }
    const response = await fetch(`${UPSTREAM}/captcha.php?t=${Date.now()}`, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    recordUpstreamCookies(session, response);

    const type = (response.headers.get("content-type") || "").split(";")[0].trim();
    if (!response.ok || !/^image\/(png|jpeg|gif|webp)$/i.test(type)) {
      return res.status(502).json({
        ok: false,
        error: "画像認証の画像を取得できませんでした。",
      });
    }
    const image = Buffer.from(await response.arrayBuffer());
    if (image.length === 0 || image.length > 512 * 1024) {
      return res.status(502).json({
        ok: false,
        error: "画像認証の画像を取得できませんでした。",
      });
    }
    res.set({ "content-type": type, "cache-control": "no-store" });
    res.send(image);
  } catch (error) {
    next(error);
  }
});

app.post("/api/captcha", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);

    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!/^[\x21-\x7e]{1,16}$/.test(text)) {
      return res.status(400).json({
        ok: false,
        error: "画像の文字を入力してください。",
      });
    }
    const now = Date.now();
    session.captchaAttempts = session.captchaAttempts.filter(
      (time) => now - time < 10 * 60_000,
    );
    if (session.captchaAttempts.length >= 10) {
      return res.status(429).json({
        ok: false,
        error: "試行回数が多すぎます。しばらくしてからお試しください。",
      });
    }
    session.captchaAttempts.push(now);

    const result = await postUpstream(session, "captchaDo.php", {
      marumie: session.myid,
      mysession: session.mysession,
      fcap: text,
    });
    if (result?.error === 1) {
      session.whiteflg = 1;
      startF5Polling(session);
      return res.json({ ok: true });
    }
    const message =
      typeof result?.msg === "string" && result.msg
        ? result.msg
        : "画像の文字が違います。もう一度お試しください。";
    if (result?.error === CAPTCHA_WRONG_CODE || result?.error === 2) {
      return res.status(400).json({
        ok: false,
        retry: result.error === CAPTCHA_WRONG_CODE,
        error: message,
      });
    }
    res.status(502).json({ ok: false, error: "画像認証を完了できませんでした。" });
  } catch (error) {
    next(error);
  }
});

app.get("/users/:id", (req, res, next) => {
  res.sendFile(path.join(__dirname, "public", "index.html"), (error) => {
    if (error) next(error);
  });
});

app.get("/api/private/:id/messages", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const userId = req.params.id;
    if (!/^[1-9]\d{0,14}$/.test(userId) || userId === session.myid) {
      return res.status(400).json({ ok: false, error: "ユーザーIDが正しくありません。" });
    }
    const after = Number(req.query.after || 0);
    if (!Number.isSafeInteger(after) || after < 0) {
      return res.status(400).json({ ok: false, error: "取得位置が正しくありません。" });
    }

    session.privateChatEnabled = true;
    startF5Polling(session);
    const messages = session.privateMessages.get(userId) || [];
    res.json({
      ok: true,
      messages: messages
        .filter((entry) => entry.cursor > after)
        .map((entry) => ({ ...entry.message, cursor: entry.cursor })),
      cursor: messages.at(-1)?.cursor ?? after,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/private/inbox", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const after = Number(req.query.after || 0);
    if (!Number.isSafeInteger(after) || after < 0) {
      return res.status(400).json({ ok: false, error: "取得位置が正しくありません。" });
    }
    session.privateChatEnabled = true;
    startF5Polling(session);
    const messages = [...session.privateMessages.entries()]
      .flatMap(([userId, entries]) =>
        entries
          .filter((entry) => entry.message.incoming && entry.cursor > after)
          .map((entry) => ({ ...entry.message, userId, cursor: entry.cursor })),
      )
      .sort((a, b) => a.cursor - b.cursor);
    res.json({ ok: true, messages, cursor: session.f5Bmark });
  } catch (error) {
    next(error);
  }
});

app.post("/api/private/:id/messages", async (req, res, next) => {
  try {
    const session = getSession(req, res);
    await initialize(session);
    const userId = req.params.id;
    if (!/^[1-9]\d{0,14}$/.test(userId) || userId === session.myid) {
      return res.status(400).json({ ok: false, error: "ユーザーIDが正しくありません。" });
    }
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text || text.length > 150) {
      return res.status(400).json({ ok: false, error: "メッセージは1〜150文字で入力してください。" });
    }

    session.privateChatEnabled = true;
    startF5Polling(session);
    const result = await postUpstream(session, "ichaicha.php?mode=sadness", {
      nerai: userId,
      marumie: session.myid,
      mysession: session.mysession,
      ichaicha: text,
    });
    if (result?.error !== 1) {
      return res.status(502).json({ ok: false, error: "個人チャットを送信できませんでした。" });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/api/private/:id/images",
  handleTimelineImageUpload,
  async (req, res, next) => {
    try {
      const session = getSession(req, res);
      await initialize(session);
      const userId = req.params.id;
      if (!/^[1-9]\d{0,14}$/.test(userId) || userId === session.myid) {
        return res.status(400).json({ ok: false, error: "ユーザーIDが正しくありません。" });
      }
      if (!req.file) {
        return res.status(400).json({ ok: false, error: "送信する画像を選択してください。" });
      }
      const mimeType = getImageMimeType(req.file.buffer);
      if (!mimeType) {
        return res.status(400).json({ ok: false, error: "JPG、PNG、GIF画像を選択してください。" });
      }
      const extensionByMimeType = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/gif": ".gif",
      };
      req.file.mimetype = mimeType;
      const originalName = path
        .basename(req.file.originalname.replace(/\\/g, "/"))
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .slice(0, 255);
      req.file.originalname = `${
        path.parse(originalName).name || "image"
      }${extensionByMimeType[mimeType]}`;

      session.privateChatEnabled = true;
      startF5Polling(session);
      const result = await uploadUpstream(
        session,
        "Uploadicha.php",
        {
          ftype: "photosubmii",
          nerai: userId,
          marumie: session.myid,
          mysession: session.mysession,
          MAX_FILE_SIZE: "64000000",
        },
        req.file,
      );
      if (result?.error !== 1) {
        return res.status(502).json({
          ok: false,
          error:
            typeof result?.msg === "string"
              ? result.msg
              : "個人チャットに画像を送信できませんでした。",
        });
      }
      res.json({ ok: true });
    } catch (error) {
      if (error.code === "UPSTREAM_NON_JSON") {
        return res.status(502).json({
          ok: false,
          error: "画像サーバーから想定外の応答がありました。",
        });
      }
      next(error);
    }
  },
);

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === "CAPTCHA_REQUIRED") {
    return res.status(403).json({
      ok: false,
      captchaRequired: true,
      error: "画像認証が必要です。",
    });
  }
  if (error.code === "SESSION_LIMIT") {
    return res.status(503).json({
      ok: false,
      error: `現在、同時に利用できる人数の上限(${MAX_ACTIVE_SESSIONS}人)に達しています。しばらくしてからもう一度お試しください。`,
    });
  }
  console.error("Client request failed:", error.message);
  const status = Number(error.status || error.statusCode);
  if (status >= 400 && status < 500) {
    return res.status(status).json({
      ok: false,
      error:
        status === 413
          ? "リクエストが大きすぎます。"
          : "リクエストの形式が正しくありません。",
    });
  }
  res.status(502).json({
    ok: false,
    error: "サイトとの通信に失敗しました。時間をおいて再度お試しください。",
  });
});

app.listen(PORT, HOST, () => {
  console.log(`Himachat Simple Client: http://${HOST}:${PORT}`);
});
