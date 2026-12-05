(() => {
  "use strict";
  // A one-navigation visual handoff; collection and scroll storage stay separate.
  const key = "chongqing-cover-entry";
  const page = document.currentScript.dataset.page;
  const entryURL = window.H5Load?.entryURL || window.location.href;
  const root = document.documentElement;
  const isWeChat = root.classList.contains("is-wechat") || /MicroMessenger/i.test(window.navigator?.userAgent || "");
  const mapSegments = { jiefangbei: "02", shibatiti: "05", shanchengtrail: "06", elingfactory: "08", liziba: "07", ciqikou: "09", cableway: "04", hongyadong: "03" };
  const returningToMap = page === "map" && new URL(entryURL).searchParams.get("resume") === "1";
  if (returningToMap && !isWeChat && !window.MapEntryReady) root.classList.add("is-map-return");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const properties = ["left", "top", "width", "height", "position", "transform", "wash", "wash-opacity"];
  let outgoing = false;
  let incomingTransition = null;
  let entry = null;
  let started = false;
  let cleanupTimer = null;
  let animations = [];
  let bridgeReady = null;
  let imageReady = null;
  let warmupPromise = null;
  let warmedTarget = null;
  const warmImages = [];

  function mapSegment(id) {
    return typeof mapSegments[id] === "string" ? mapSegments[id] : null;
  }

  function isLimitedConnection() {
    try {
      const connection = window.navigator?.connection;
      return !!(connection?.saveData || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType));
    } catch { return false; }
  }

  function preloadMapDestination() {
    const destination = new URL(entryURL);
    const params = destination.searchParams;
    let segment;
    if (params.has("start")) segment = "01";
    else if (destination.hash === "#collection") return;
    else if (destination.hash.startsWith("#spot-") && mapSegment(destination.hash.slice(6))) {
      segment = mapSegment(destination.hash.slice(6));
    } else if (mapSegment(params.get("spot"))) segment = mapSegment(params.get("spot"));
    if (!segment) return;
    const preload = document.createElement("link");
    preload.rel = "preload";
    preload.as = "image";
    preload.fetchPriority = "high";
    preload.href = "./images/map/v-7a6a3faa9868/map_bg_" + segment + ".webp";
    document.head.appendChild(preload);
  }

  function decodeImage(image) {
    if (!image) return Promise.resolve(false);
    if (isWeChat) return new Promise((resolve) => {
      if (image.complete) resolve(image.naturalWidth > 0);
      else {
        image.addEventListener("load", () => resolve(image.naturalWidth > 0), { once: true });
        image.addEventListener("error", () => resolve(false), { once: true });
      }
    });
    if (!image.decode) return Promise.resolve(image.complete && image.naturalWidth > 0);
    return image.decode().then(() => true, () => false);
  }

  function warmup(target) {
    if (page !== "cover" || reducedMotion.matches) return Promise.resolve(false);
    const destination = new URL(target || "./map.html?start=1", window.location.href);
    const segment = mapSegment(destination.searchParams.get("spot"));
    const segments = destination.hash === "#collection" ? [] : segment ? [segment] : isLimitedConnection() ? ["01"] : ["01", "02"];
    const nextTarget = segments.join(",");
    if (!warmupPromise || warmedTarget !== nextTarget) {
      warmedTarget = nextTarget;
      warmupPromise = Promise.all(segments.map((segment) => {
        const image = new window.Image();
        image.fetchPriority = "low";
        image.decoding = "async";
        image.src = "./images/map/v-7a6a3faa9868/map_bg_" + segment + ".webp";
        warmImages.push(image);
        return decodeImage(image);
      })).then((results) => results.every(Boolean));
    }
    return warmupPromise;
  }

  function prepareBridge() {
    const bridgeImage = document.querySelector("#coverBridge img");
    if (entry && bridgeImage && !bridgeReady) {
      bridgeImage.decoding = "async";
      bridgeImage.src = "./images/cover/v-3101d9a45db0/cover_bg.webp";
      bridgeReady = decodeImage(bridgeImage);
    }
    return bridgeImage;
  }

  function prepareImages() {
    if (!imageReady) {
      const bridgeImage = prepareBridge();
      imageReady = Promise.all([
        bridgeReady || decodeImage(bridgeImage),
        window.MapEntryReady || decodeImage(document.querySelector(".map-intro__visual img"))
      ]).then(([coverReady]) => coverReady);
    }
    return imageReady;
  }

  function clear() {
    outgoing = false;
    try { window.sessionStorage.removeItem(key); } catch {}
  }

  function prepare(target) {
    clear();
    if (isWeChat || reducedMotion.matches) return;
    const cover = document.querySelector("#cover");
    const image = document.querySelector(".cover__image");
    if (!cover || !image?.naturalWidth) return;
    const bounds = cover.getBoundingClientRect();
    const imageStyle = window.getComputedStyle(image);
    const wash = window.getComputedStyle(document.querySelector(".cover__wash"));
    const record = {
      target: new URL(target, window.location.href).href,
      createdAt: Date.now(),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
      position: imageStyle.objectPosition,
      transform: imageStyle.transform,
      wash: wash.backgroundImage,
      washOpacity: wash.opacity
    };
    try {
      window.sessionStorage.setItem(key, JSON.stringify(record));
      outgoing = true;
    } catch {
      // Navigation still works if this optional visual state cannot be saved.
    }
  }

  function consume() {
    let record;
    try {
      record = JSON.parse(window.sessionStorage.getItem(key));
      window.sessionStorage.removeItem(key);
    } catch { return null; }
    const navigationType = window.performance.getEntriesByType("navigation")[0]?.type;
    if (isWeChat || reducedMotion.matches || (navigationType && navigationType !== "navigate")) return null;
    if (!record || record.target !== entryURL || Date.now() - record.createdAt > 5000
      || Date.now() < record.createdAt || !Number.isFinite(record.createdAt)) return null;
    if (["left", "top", "width", "height", "viewportWidth", "viewportHeight"].some((name) => !Number.isFinite(record[name]))) return null;
    if (record.width <= 0 || record.height <= 0 || record.width > 520 || record.height > 5000) return null;
    if (Math.abs(record.viewportWidth - window.innerWidth) > 1 || Math.abs(record.viewportHeight - window.innerHeight) > 1) return null;
    if (typeof record.transform !== "string" || typeof record.position !== "string"
      || typeof record.wash !== "string" || !Number.isFinite(Number(record.washOpacity))) return null;
    return record;
  }

  function cleanup() {
    started = true;
    window.clearTimeout(cleanupTimer);
    animations.forEach((animation) => animation.cancel());
    animations = [];
    root.classList.remove("is-cover-entry", "is-entry-revealing");
    properties.forEach((name) => root.style.removeProperty("--bridge-" + name));
    incomingTransition?.skipTransition();
    incomingTransition = null;
  }

  function animate(element, frames, options) {
    const animation = element.animate(frames, { duration: 260, easing: "cubic-bezier(.22,.65,.3,1)", fill: "both", ...options });
    animations.push(animation);
    return animation;
  }

  function reveal() {
    if (started || !entry) return;
    started = true;
    const bridge = document.querySelector("#coverBridge");
    const ready = prepareImages();
    // map.js restores its target on this first frame; decode has already started.
    window.requestAnimationFrame(async () => {
      if (!root.classList.contains("is-cover-entry")) return;
      if (!await ready) { cleanup(); return; }
      if (!root.classList.contains("is-cover-entry")) return;
      incomingTransition?.skipTransition();
      // Paint the copied last frame once, then reveal the map without a reverse zoom.
      window.requestAnimationFrame(() => {
        if (!root.classList.contains("is-cover-entry")) return;
        if (reducedMotion.matches || !bridge.animate) { cleanup(); return; }
        root.classList.add("is-entry-revealing");
        animate(bridge, [{ opacity: 1 }, { opacity: 0 }]);
        Promise.all(animations.map((animation) => animation.finished)).then(cleanup, cleanup);
      });
    });
  }

  window.CoverEntry = { prepare, clear, warmup, prepareBridge };
  window.addEventListener("pageswap", (event) => {
    event.viewTransition?.ready.catch(() => {});
    if (!event.viewTransition) return;
    if (isWeChat) { event.viewTransition.skipTransition(); return; }
    const target = event.activation?.entry?.url;
    const destination = target ? new URL(target, window.location.href) : null;
    const detail = new URL("./detail.html", window.location.href);
    const exploring = page === "map" && destination?.origin === detail.origin && destination?.pathname === detail.pathname;
    if (reducedMotion.matches || (!(page === "cover" && outgoing) && !exploring)) event.viewTransition.skipTransition();
  });
  window.addEventListener("pagereveal", (event) => {
    if (!event.viewTransition) return;
    event.viewTransition.ready.catch(() => {});
    if (isWeChat) { event.viewTransition.skipTransition(); return; }
    if (!entry && returningToMap) {
      const transition = event.viewTransition;
      let released = false;
      let paintReady = false;
      let imageReady = false;
      let imageWaitExpired = false;
      let paintFrame = null;
      let fadeTimer = null;
      let imageWaitTimer = null;
      const stop = (reason = "finish") => {
        if (released) return;
        released = true;
        window.clearTimeout(timeout);
        window.clearTimeout(fadeTimer);
        window.clearTimeout(imageWaitTimer);
        window.cancelAnimationFrame(paintFrame);
        document.removeEventListener("DOMContentLoaded", release);
        window.removeEventListener("pagehide", leave);
        root.classList.remove("is-map-return-revealing");
        root.classList.remove("is-map-return-snapshot");
        transition.skipTransition();
        window.dispatchEvent(new window.CustomEvent("mapreturnsnapshotend", { detail: { imageReady, reason } }));
      };
      const revealReturn = () => {
        if (released || !paintReady || (!imageReady && !imageWaitExpired)) return;
        if (reducedMotion.matches) { stop("reduced-motion"); return; }
        if (root.classList.contains("is-map-return-revealing")) return;
        window.clearTimeout(timeout);
        window.clearTimeout(imageWaitTimer);
        root.classList.add("is-map-return-revealing");
        fadeTimer = window.setTimeout(() => stop(), 300);
      };
      const leave = () => stop("pagehide");
      const release = () => {
        if (released) return;
        Promise.resolve(window.MapReturnReady).then(() => {
          if (released) return;
          imageReady = true;
          revealReturn();
        }, () => stop("image-error"));
        paintFrame = window.requestAnimationFrame(() => {
          if (released) return;
          paintFrame = window.requestAnimationFrame(() => {
            paintFrame = null;
            if (released) return;
            paintReady = true;
            revealReturn();
          });
        });
      };
      let timeout = window.setTimeout(() => stop("timeout"), 1000);
      imageWaitTimer = window.setTimeout(() => {
        if (released) return;
        imageWaitTimer = null;
        imageWaitExpired = true;
        revealReturn();
      }, 180);
      root.classList.add("is-map-return-snapshot");
      document.querySelectorAll(".is-map-arriving").forEach((scene) => scene.classList.remove("is-map-arriving"));
      window.addEventListener("pagehide", leave, { once: true });
      transition.ready.catch(() => stop("native-error"));
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", release, { once: true });
      else release();
    } else if (!entry) event.viewTransition.skipTransition();
    else incomingTransition = event.viewTransition;
  });

  window.H5EntryReady = true;
  if (page !== "map") return;
  preloadMapDestination();
  entry = consume();
  if (!entry) return;
  for (const name of ["left", "top", "width", "height"]) root.style.setProperty("--bridge-" + name, entry[name] + "px");
  root.style.setProperty("--bridge-position", entry.position);
  root.style.setProperty("--bridge-transform", entry.transform);
  root.style.setProperty("--bridge-wash", entry.wash);
  root.style.setProperty("--bridge-wash-opacity", entry.washOpacity);
  prepareBridge();
  root.classList.add("is-cover-entry");
  cleanupTimer = window.setTimeout(cleanup, 1800);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", reveal, { once: true });
  else reveal();
  window.addEventListener("pageshow", (event) => event.persisted ? cleanup() : reveal());
  window.addEventListener("pagehide", cleanup);
  if (document.readyState === "complete") reveal();
})();
