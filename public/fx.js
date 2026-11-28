
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  for (const el of document.querySelectorAll(".split")) {
    const text = el.textContent.trim();
    el.textContent = "";
    const sr = document.createElement("span");
    sr.className = "sr-only";
    sr.textContent = text;
    el.append(sr);
    let i = 0;
    for (const part of text.match(/[A-Za-z0-9]+|\s+|[^A-Za-z0-9\s]/g) || []) {
      const wrap = /^[A-Za-z0-9]+$/.test(part) ? document.createElement("span") : el;
      if (wrap !== el) { wrap.className = "w"; wrap.setAttribute("aria-hidden", "true"); el.append(wrap); }
      if (/^\s+$/.test(part)) { el.append(" "); continue; }
      for (const ch of part) {
        const c = document.createElement("span");
        c.className = "c";
        c.setAttribute("aria-hidden", "true");
        c.style.setProperty("--cd", `${Math.min(i++ * 30, 1000)}ms`);
        c.textContent = ch;
        wrap.append(c);
      }
    }
  }

  const rvs = document.querySelectorAll(".rv");
  if (reduce || !("IntersectionObserver" in window)) {
    for (const el of rvs) el.classList.add("in");
  } else {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    }, { threshold: 0.01, rootMargin: "0px 0px -6% 0px" });
    for (const el of rvs) io.observe(el);
  }

  const bar = document.querySelector("#progress");
  if (bar && !reduce) {
    const update = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(scrollY / max, 1) : 0})`;
    };
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    update();
  }
})();
