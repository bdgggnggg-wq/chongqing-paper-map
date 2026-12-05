(() => {
  "use strict";
  const root = document.documentElement;
  const isWeChat = root.classList.contains("is-wechat") || /MicroMessenger/i.test(window.navigator?.userAgent || "");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const alreadyPainted = document.readyState === "complete" || (window.performance?.getEntriesByName?.("first-contentful-paint")?.length || 0) > 0;
  let transition = null;
  let snapshotTimer = null;
  let imageWaitTimer = null;
  let arrivalTimer = null;
  let poster = null;
  let paintReady = false;
  let posterFinished = false;
  let contentVisible = false;
  let posterAnimated = alreadyPainted;
  let imageWaitExpired = false;
  let stopped = false;

  if (!alreadyPainted) root.classList.add("is-detail-loading", "is-detail-entry-pending");

  function revealTitle() {
    if (stopped || !contentVisible || !root.classList.contains("is-detail-entry-pending")) return;
    root.classList.remove("is-detail-entry-pending");
    if (!reducedMotion.matches) root.classList.add("is-detail-visible");
  }

  function revealPoster() {
    if (stopped || !contentVisible || !posterFinished || posterAnimated || poster?.naturalWidth <= 0 || reducedMotion.matches) return;
    posterAnimated = true;
    root.classList.add("is-detail-poster-visible");
    if (!transition) {
      root.classList.add("is-detail-arriving");
      arrivalTimer = window.setTimeout(() => {
        root.classList.remove("is-detail-arriving");
        arrivalTimer = null;
      }, 260);
    }
  }

  function revealContent() {
    if (stopped || !paintReady || contentVisible) return;
    contentVisible = true;
    revealTitle();
    revealPoster();
  }

  function waitForPaint() {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (stopped) return;
      paintReady = true;
      if (transition) revealSnapshot();
      else revealContent();
    }));
  }

  function releaseSnapshot() {
    window.clearTimeout(snapshotTimer);
    snapshotTimer = null;
    window.clearTimeout(imageWaitTimer);
    imageWaitTimer = null;
    root.classList.remove("is-detail-entry-revealing");
    transition?.skipTransition();
    transition = null;
    revealContent();
  }

  function cleanup() {
    stopped = true;
    window.clearTimeout(arrivalTimer);
    arrivalTimer = null;
    root.classList.remove("is-detail-loading", "is-detail-arriving", "is-detail-entry-pending", "is-detail-visible", "is-detail-poster-visible");
    releaseSnapshot();
  }

  function revealSnapshot() {
    if (stopped || !paintReady || !transition || (!posterFinished && !imageWaitExpired)) return;
    if (reducedMotion.matches) { releaseSnapshot(); return; }
    if (root.classList.contains("is-detail-entry-revealing")) return;
    window.clearTimeout(snapshotTimer);
    window.clearTimeout(imageWaitTimer);
    imageWaitTimer = null;
    root.classList.add("is-detail-entry-revealing");
    revealContent();
    snapshotTimer = window.setTimeout(releaseSnapshot, 300);
  }

  window.addEventListener("pagereveal", (event) => {
    if (!event.viewTransition) return;
    event.viewTransition.ready.catch(() => {
      if (transition === event.viewTransition) releaseSnapshot();
    });
    if (isWeChat) { event.viewTransition.skipTransition(); return; }
    if (stopped || reducedMotion.matches) { event.viewTransition.skipTransition(); return; }
    transition = event.viewTransition;
    window.clearTimeout(arrivalTimer);
    arrivalTimer = null;
    root.classList.remove("is-detail-arriving");
    // A late native snapshot may have covered an already-started fallback arrival.
    // Paint its reset before beginning the actual native reveal.
    if (contentVisible) {
      contentVisible = false;
      posterAnimated = false;
      paintReady = false;
      root.classList.remove("is-detail-visible", "is-detail-poster-visible");
      root.classList.add("is-detail-entry-pending");
      waitForPaint();
    }
    imageWaitExpired = false;
    snapshotTimer = window.setTimeout(releaseSnapshot, 1000);
    // A slow poster should reveal the live waiting page instead of freezing the map.
    imageWaitTimer = window.setTimeout(() => {
      imageWaitTimer = null;
      imageWaitExpired = true;
      revealSnapshot();
    }, 180);
    revealSnapshot();
  });

  function initialize() {
    poster = document.querySelector("#poster");
    if (!poster) { cleanup(); return; }
    waitForPaint();
    const ready = poster.decode && !isWeChat ? poster.decode().catch(() => {}) : new Promise((resolve) => {
      if (poster.complete) resolve();
      else {
        poster.addEventListener("load", resolve, { once: true });
        poster.addEventListener("error", resolve, { once: true });
      }
    });
    ready.then(() => {
      if (stopped) return;
      posterFinished = true;
      root.classList.remove("is-detail-loading");
      revealTitle();
      revealPoster();
      revealSnapshot();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();

  window.addEventListener("pagehide", cleanup);
  window.addEventListener("pageshow", (event) => { if (event.persisted) cleanup(); });
  window.H5EntryReady = true;
})();
