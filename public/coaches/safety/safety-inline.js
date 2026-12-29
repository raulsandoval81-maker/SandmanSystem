/* Lazy same-origin presentation of the four existing safety tools.
   Their original scripts, protected requests, and role checks are not replaced. */
(() => {
  "use strict";
  const paths = {
    lookup: "/coaches/safety/lookup.html",
    protocols: "/coaches/safety/protocols.html",
    medical: "/coaches/safety/medical.html",
    facility: "/coaches/safety/facility.html"
  };
  const cards = [...document.querySelectorAll(".safety-accordion > details[data-tool]")];
  const active = new Map();
  function close(card) {
    const record = active.get(card);
    if (!record) return;
    record.observer?.disconnect();
    clearTimeout(record.timer);
    record.frame.remove();
    active.delete(card);
  }
  function expand(key) {
    const target = cards.find(card => card.dataset.tool === key);
    if (!target) return;
    for (const card of cards) if (card !== target) { card.open = false; close(card); }
    target.open = true;
    mount(target);
    target.querySelector("summary")?.focus({preventScroll:true});
    target.scrollIntoView({block:"nearest"});
  }
  function mount(card) {
    if (active.has(card) || !card.open) return;
    const key = card.dataset.tool;
    const path = paths[key];
    const slot = card.querySelector("[data-safety-frame-slot]");
    const status = card.querySelector("[data-safety-inline-status]");
    if (!Object.hasOwn(paths,key) || !slot || !status) return;
    status.hidden = true;
    const frame = document.createElement("iframe");
    frame.className = "safety-inline-frame";
    frame.title = card.querySelector("h2")?.textContent || "Emergency tool";
    frame.referrerPolicy = "same-origin";
    const record = {frame,observer:null,timer:null};
    active.set(card, record);
    const unavailable = () => {
      if (active.get(card) !== record) return;
      close(card);
      status.hidden = false;
    };
    record.timer = setTimeout(unavailable,15000);
    frame.addEventListener("load", () => {
      if (active.get(card) !== record || !card.open) return;
      try {
        const child = frame.contentWindow;
        const url = new URL(child.location.href);
        if (url.origin !== location.origin || url.pathname !== path) return unavailable();
        const doc = child.document;
        const main = doc.querySelector("main.safety-page");
        if (!main) return unavailable();
        // Strip redundant navigation only inside the exact displayed child page.
        // The standalone page, authentication and content modules are unchanged.
        const style = doc.createElement("style");
        style.textContent = `
          .coach-shell__drawer,.coach-shell__header,.coach-shell__backdrop,.coach-shell__context-nav-wrap,.safety-back {display:none!important}
          html,body,.coach-shell,.coach-shell__workspace {min-height:0!important;height:auto!important;margin:0!important;overflow:visible!important}
          .coach-shell__main {width:100%!important;max-width:none!important;padding:0!important;margin:0!important}
          main.safety-page {padding:4px 0 12px!important}
        `;
        doc.head.append(style);
        const resize = () => {
          if (active.get(card) !== record || !card.open) return;
          const height = Math.ceil(main.getBoundingClientRect().height + 12);
          if (height > 0) frame.style.height = Math.max(180,height) + "px";
        };
        record.observer?.disconnect();
        record.observer = new ResizeObserver(resize);
        record.observer.observe(main);
        resize();
        clearTimeout(record.timer);
        // Known safety cross-links stay within the parent accordion. Any other
        // navigation uses the visible full-page fallback, never an auth bypass.
        doc.addEventListener("click", event => {
          const link = event.target.closest?.("a[href]");
          if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const dest = new URL(link.href);
          if (dest.origin !== location.origin) return;
          const targetKey = Object.keys(paths).find(k => paths[k] === dest.pathname);
          if (targetKey) {event.preventDefault();expand(targetKey);}
        });
      } catch (_) { unavailable(); }
    });
    frame.src = path;
    slot.append(frame);
  }
  for (const card of cards) card.addEventListener("toggle", () => {
    if (!card.open) {close(card);return;}
    for (const other of cards) if (other !== card) {other.open = false;close(other);}
    mount(card);
  });
  // Release embedded athlete data on page departure; not cached by this script.
  window.addEventListener("pagehide", () => cards.forEach(close));
})();
