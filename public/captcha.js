
(() => {
  const nativeFetch = window.fetch.bind(window);
  const dialog = document.getElementById("captcha-dialog");
  if (!dialog || typeof dialog.showModal !== "function") return;

  const img = dialog.querySelector("[data-captcha-image]");
  const form = dialog.querySelector("form");
  const input = dialog.querySelector("input");
  const message = dialog.querySelector("[data-captcha-message]");
  const reloadButton = dialog.querySelector("[data-captcha-reload]");
  const cancelButton = dialog.querySelector("[data-captcha-cancel]");
  const submitButton = dialog.querySelector("[data-captcha-submit]");

  let pending = null;

  const isApi = (input) => {
    const url = typeof input === "string" ? input : input?.url || "";
    return url.startsWith("/api/") && !url.startsWith("/api/captcha");
  };

  function loadImage() {
    message.textContent = "";
    img.alt = "画像認証の画像を読み込み中";
    img.src = `/api/captcha/image?t=${Date.now()}`;
  }

  function ask() {
    if (pending) return pending;
    pending = new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        form.removeEventListener("submit", onSubmit);
        reloadButton.removeEventListener("click", loadImage);
        cancelButton.removeEventListener("click", onCancel);
        dialog.removeEventListener("cancel", onCancel);
        if (dialog.open) dialog.close();
        pending = null;
        resolve(ok);
      };
      const onCancel = (event) => {
        event?.preventDefault?.();
        finish(false);
      };
      const onSubmit = async (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        submitButton.disabled = true;
        try {
          const response = await nativeFetch("/api/captcha", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text }),
          });
          const data = await response.json().catch(() => ({}));
          if (response.ok && data.ok) return finish(true);
          message.textContent = data.error || "画像認証に失敗しました。";
          input.value = "";
          if (data.retry !== false) loadImage();
        } catch {
          message.textContent = "通信に失敗しました。";
        } finally {
          submitButton.disabled = false;
          input.focus();
        }
      };
      form.addEventListener("submit", onSubmit);
      reloadButton.addEventListener("click", loadImage);
      cancelButton.addEventListener("click", onCancel);
      dialog.addEventListener("cancel", onCancel);
      input.value = "";
      loadImage();
      dialog.showModal();
      input.focus();
    });
    return pending;
  }

  window.fetch = async (target, init) => {
    const response = await nativeFetch(target, init);
    if (response.status !== 403 || !isApi(target)) return response;
    const data = await response.clone().json().catch(() => null);
    if (!data?.captchaRequired) return response;
    if (!(await ask())) return response;
    return nativeFetch(target, init);
  };
})();
