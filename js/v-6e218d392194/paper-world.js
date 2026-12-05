(() => {
  "use strict";
  let handlesHistory = false;
  window.addEventListener("popstate", () => {
    // Static routing still works if this optional enhancement cannot initialize.
    if (!handlesHistory && window.MapPilot && window.location.pathname !== window.MapPilot.mapPathname) {
      window.location.replace(window.location.href);
    }
  });
  const gsap = window.gsap;
  const styles = document.querySelector("#hyStyles");
  const template = document.querySelector("#hyDetailTemplate");
  const mapCanvas = document.querySelector("#mapCanvas");
  const mapNav = document.querySelector(".map-nav");
  if (!gsap || !window.MapPilot || !window.DetailView || !template
    || !styles?.sheet || styles.dataset.failed === "1"
    || !mapCanvas || !mapNav || !("inert" in mapCanvas)) return;

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const isWeChat = /MicroMessenger/i.test(window.navigator.userAgent);
  const token = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const mapTitle = document.title;
  const stops = new Map();
  const detailPositions = new Map();
  let current = null;
  let active = false;
  let wanted = false;
  let closeRequested = false;
  let returnRelativeY = 0;
  let detailY = 0;
  let overlay = null;
  let scroll = null;
  let view = null;
  let renderedId = null;
  let preparedId = null;
  let timeline = null;
  let flight = null;
  let flightStop = null;
  let lockedStyles = null;
  let parallaxFrame = null;
  let prepareTimer = null;
  let prepareFrame = null;

  function entryKey(state = history.state?.hyPilot) {
    return state?.token === token && state.entryId;
  }

  function rememberDetailPosition() {
    if (!active || !scroll) return;
    detailY = scroll.scrollTop;
    if (current.entryId) detailPositions.set(current.entryId, detailY);
  }

  function animateIdle(stop) {
    const playing = stop.ready && stop.scene.classList.contains("is-visible")
      && !document.hidden && !active && !stop.hovering && !motion.matches;
    if (playing && stop.idle.paused()) stop.idle.restart();
    else if (!playing) stop.idle.pause();
    if (!stop.scene.classList.contains("is-visible") || document.hidden || active || motion.matches) {
      stop.parallax.tween.pause();
    }
    stop.lift.style.willChange = playing || stop.hovering ? "transform" : "";
  }

  function refreshIdle() { stops.forEach(animateIdle); }

  function settlePaper(stop) {
    stop.hovering = false;
    stop.idle.pause();
    stop.liftTween?.kill();
    stop.liftTween = gsap.to(stop.lift, {
      y: 0, z: 0, scale: 1, duration: motion.matches ? 0 : .24,
      ease: "power2.out", overwrite: "auto", onComplete: () => animateIdle(stop)
    });
    gsap.to(stop.shadow, { x: 3, y: 6, scale: 1, opacity: .12, duration: .24, overwrite: "auto" });
  }

  // Read visible rectangles together, then write only transforms. No device sensors.
  function updateParallax() {
    parallaxFrame = null;
    if (active || document.hidden) return;
    const positions = [];
    stops.forEach((stop) => {
      if (!stop.ready || !stop.scene.classList.contains("is-visible")) return;
      const rect = stop.scene.getBoundingClientRect();
      const offset = (window.innerHeight * .5 - rect.top - rect.height * stop.cy) / window.innerHeight;
      positions.push([stop, motion.matches ? 0 : Math.max(-1.5, Math.min(1.5, offset * 3))]);
    });
    positions.forEach(([stop, y]) => stop.parallax(y));
  }

  function requestParallax() {
    if (parallaxFrame === null && !active && !document.hidden) {
      parallaxFrame = window.requestAnimationFrame(updateParallax);
    }
  }

  function waitImage(image) {
    return new Promise((resolve) => {
      let ended = false;
      const timer = window.setTimeout(() => finish(false), 12000);
      function finish(success) {
        if (ended) return;
        ended = true;
        window.clearTimeout(timer);
        image.removeEventListener("load", loaded);
        image.removeEventListener("error", failed);
        if (!success || isWeChat || !image.decode) { resolve(success); return; }
        const decodeTimer = window.setTimeout(() => resolve(true), 180);
        image.decode().then(() => { window.clearTimeout(decodeTimer); resolve(true); },
          () => { window.clearTimeout(decodeTimer); resolve(false); });
      }
      const loaded = () => finish(image.naturalWidth > 0);
      const failed = () => finish(false);
      image.addEventListener("load", loaded);
      image.addEventListener("error", failed);
      image.src = image.dataset.hySrc;
      if (image.complete) finish(image.naturalWidth > 0);
    });
  }

  function createStop(scene, index) {
    const id = scene.dataset.stop;
    const link = scene.querySelector(".spot-hotspot");
    const world = scene.querySelector(".hy-world");
    const landmark = scene.querySelector(".hy-landmark");
    const lift = scene.querySelector(".hy-lift");
    const shadow = scene.querySelector(".hy-shadow");
    const layerScene = scene.querySelector(".hy-scene");
    if (!window.Travel.isSpot(id) || !link || !world || !landmark || !lift || !shadow || !layerScene) return;
    const stop = {
      id, scene, link, world, landmark, lift, shadow, layerScene,
      ready: false, loading: null, hovering: false, liftTween: null,
      cx: Number(scene.dataset.hyCx), cy: Number(scene.dataset.hyCy)
    };
    if (!Number.isFinite(stop.cx) || !Number.isFinite(stop.cy)) return;
    stop.idle = gsap.to(lift, {
      y: -2, duration: 2.8 + index % 3 * .2,
      repeat: -1, yoyo: true, ease: "sine.inOut", paused: true
    });
    stop.parallax = gsap.quickTo(landmark, "y", { duration: .35, ease: "power2.out" });
    stops.set(id, stop);

    stop.load = () => {
      if (stop.loading) return stop.loading;
      const images = [...scene.querySelectorAll("img[data-hy-src]")];
      stop.loading = Promise.all(images.map(waitImage)).then((results) => {
        stop.ready = results.every(Boolean) && styles.dataset.failed !== "1" && !styles.disabled;
        layerScene.hidden = !stop.ready;
        scene.classList.toggle("is-hy-ready", stop.ready);
        scene.dataset.hyState = stop.ready ? "map" : "fallback";
        animateIdle(stop);
        requestParallax();
        schedulePreparation(stop);
        return stop.ready;
      });
      return stop.loading;
    };
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) { stop.load(); observer.disconnect(); }
      }, { rootMargin: window.Travel.isLimitedConnection() ? "0px" : "240px 0px" });
      observer.observe(scene);
    } else stop.load();
    new MutationObserver(() => { animateIdle(stop); requestParallax(); schedulePreparation(stop); })
      .observe(scene, { attributes: true, attributeFilter: ["class"] });

    link.addEventListener("focus", () => { stop.load(); prepareDetail(stop); });
    link.addEventListener("pointerenter", () => {
      stop.load();
      prepareDetail(stop);
      if (!stop.ready || active || motion.matches || !finePointer.matches) return;
      stop.hovering = true;
      stop.idle.pause();
      stop.liftTween?.kill();
      lift.style.willChange = "transform";
      stop.liftTween = gsap.to(lift, { y: -3, z: 10, scale: 1, duration: .09, ease: "power2.out" });
      gsap.to(shadow, { x: 4, y: 9, scale: 1.02, opacity: .16, duration: .12, overwrite: "auto" });
    });
    link.addEventListener("pointerleave", () => { if (!active) settlePaper(stop); });
    link.addEventListener("pointerdown", (event) => {
      stop.load();
      prepareDetail(stop);
      if (!stop.ready || active || motion.matches || event.button > 0) return;
      stop.idle.pause();
      stop.liftTween?.kill();
      stop.liftTween = gsap.to(lift, { y: 1, z: 0, scale: .985, duration: .1, ease: "power2.out" });
      gsap.to(shadow, { y: 4, opacity: .09, duration: .1, overwrite: "auto" });
    });
    for (const name of ["pointerup", "pointercancel", "blur"]) {
      link.addEventListener(name, () => { if (!active) settlePaper(stop); });
    }
    link.addEventListener("click", (event) => openFromLink(event, stop), true);
    scene.dataset.hyState = "map";
  }

  [...document.querySelectorAll(".journey-stop")].forEach(createStop);
  if (!stops.size) return;
  handlesHistory = true;

  function setPhase(phase) {
    current.scene.dataset.hyState = phase;
    if (overlay) { overlay.dataset.state = phase; overlay.dataset.spot = current.id; }
  }

  function createDetail() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.id = "hyDetail";
    overlay.className = "hy-detail";
    overlay.hidden = true;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "name");
    scroll = document.createElement("div");
    scroll.className = "hy-detail-scroll";
    scroll.addEventListener("scroll", () => { if (wanted) rememberDetailPosition(); }, { passive: true });
    scroll.appendChild(template.content.cloneNode(true));
    overlay.appendChild(scroll);
    document.body.appendChild(overlay);
    const poster = overlay.querySelector("#poster");
    poster.addEventListener("load", () => overlay.classList.remove("is-detail-loading"));
    poster.addEventListener("error", () => overlay.classList.remove("is-detail-loading"));
    overlay.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); requestClose(); }
      if (event.key !== "Tab") return;
      const targets = [...overlay.querySelectorAll('a[href], button:not([disabled]), [tabindex="0"]')]
        .filter((node) => node.getClientRects().length);
      const first = targets[0], last = targets[targets.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    });
  }

  function renderDetail(id = current.id) {
    createDetail();
    if (renderedId !== id) {
      overlay.querySelector(".detail-hero").classList.remove("is-image-error");
      view = window.DetailView.mount(overlay, {
        id, onCollect: () => window.MapPilot.refreshCollection(), onReturn: requestClose
      });
      if (renderedId === null) window.Travel.initImages(overlay);
      else window.Travel.refreshImage(overlay.querySelector("#poster"));
      renderedId = id;
      preparedId = null;
    }
    view.renderCollection();
  }

  function prepareDetail(stop) {
    if (active || !stop.ready || document.hidden || styles.disabled || styles.dataset.failed === "1") return;
    if (renderedId !== stop.id) renderDetail(stop.id);
    if (!motion.matches) prepareFlight(stop);
    if (preparedId === stop.id) return;
    window.cancelAnimationFrame(prepareFrame);
    // Warm text layout and image decoding before the click, without exposing a dialog.
    prepareFrame = window.requestAnimationFrame(() => {
      prepareFrame = null;
      if (active || document.hidden || renderedId !== stop.id) return;
      overlay.classList.add("is-preparing");
      overlay.setAttribute("aria-hidden", "true");
      overlay.setAttribute("inert", "");
      overlay.hidden = false;
      overlay.querySelector(".detail-hero").getBoundingClientRect();
      overlay.hidden = true;
      overlay.classList.remove("is-preparing");
      overlay.removeAttribute("aria-hidden");
      overlay.removeAttribute("inert");
      preparedId = stop.id;
      const poster = overlay.querySelector("#poster");
      if (!isWeChat && poster.decode) poster.decode().catch(() => {});
    });
  }

  function schedulePreparation(stop) {
    if (active || !stop.ready || preparedId === stop.id || document.hidden || window.Travel.isLimitedConnection()
      || !stop.scene.classList.contains("is-visible")) return;
    const rect = stop.scene.getBoundingClientRect();
    const focusY = Math.min(window.innerHeight * .44, 320);
    if (rect.top > focusY || rect.bottom <= focusY) return;
    window.clearTimeout(prepareTimer);
    prepareTimer = window.setTimeout(() => {
      prepareTimer = null;
      const latest = stop.scene.getBoundingClientRect();
      const latestFocusY = Math.min(window.innerHeight * .44, 320);
      if (stop.scene.classList.contains("is-visible") && latest.top <= latestFocusY && latest.bottom > latestFocusY) prepareDetail(stop);
    }, 160);
  }

  function lockMap(scrollbarWidth) {
    window.MapPilot.suspend();
    lockedStyles = {
      html: document.documentElement.style.overflow, body: document.body.style.overflow,
      padding: document.body.style.paddingRight
    };
    if (scrollbarWidth > 0) document.body.style.paddingRight = scrollbarWidth + "px";
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    mapCanvas.setAttribute("inert", "");
    mapNav.setAttribute("inert", "");
    document.body.classList.add("is-hy-detail");
  }

  function removeFlight() { flight?.remove(); flight = null; flightStop = null; }

  function prepareFlight(stop) {
    if (flightStop === stop) return;
    removeFlight();
    flight = document.createElement("div");
    flight.className = "hy-flight";
    flight.hidden = true;
    flight.setAttribute("aria-hidden", "true");
    const proxy = stop.world.cloneNode(true);
    proxy.className = "hy-flight-world";
    flight.appendChild(proxy);
    document.body.appendChild(flight);
    flightStop = stop;
  }

  function finishOpen() {
    if (!wanted) return;
    gsap.set(overlay, { opacity: 1 });
    gsap.set(overlay.querySelector(".detail-title"), { opacity: 1, y: 0 });
    gsap.set(overlay.querySelector(".detail-sheet"), { opacity: 1, y: 0 });
    setPhase("detail");
    if (flight) flight.hidden = true;
  }

  function finishClose() {
    if (wanted || !active) return;
    timeline?.kill();
    timeline = null;
    removeFlight();
    overlay.hidden = true;
    overlay.style.removeProperty("opacity");
    document.body.classList.remove("is-hy-detail");
    mapCanvas.removeAttribute("inert");
    mapNav.removeAttribute("inert");
    document.documentElement.style.overflow = lockedStyles?.html || "";
    document.body.style.overflow = lockedStyles?.body || "";
    document.body.style.paddingRight = lockedStyles?.padding || "";
    lockedStyles = null;
    const rect = current.scene.getBoundingClientRect();
    window.scrollTo(0, window.scrollY + rect.top + current.scene.offsetHeight * returnRelativeY);
    active = false;
    closeRequested = false;
    document.title = mapTitle;
    window.MapPilot.resume();
    setPhase("map");
    current.link.focus({ preventScroll: true });
    settlePaper(current);
    refreshIdle();
    requestParallax();
  }

  function buildOpening() {
    const rect = current.scene.getBoundingClientRect();
    const hero = overlay.querySelector(".detail-hero").getBoundingClientRect();
    const computed = window.getComputedStyle(current.scene);
    prepareFlight(current);
    Object.assign(flight.style, {
      left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px"
    });
    // CSS custom properties must travel with the clone, outside its original section.
    for (const name of ["left", "top", "width", "height", "cx", "cy"]) {
      flight.style.setProperty("--hy-" + name, computed.getPropertyValue("--hy-" + name));
    }
    const proxy = flight.querySelector(".hy-flight-world");
    // A prepared clone must start from the latest pressed/hovered transforms.
    for (const name of ["hy-landmark", "hy-lift", "hy-shadow"]) {
      proxy.querySelector("." + name).style.cssText = current.world.querySelector("." + name).style.cssText;
    }
    flight.hidden = false;
    const proxyLift = proxy.querySelector(".hy-lift");
    const title = overlay.querySelector(".detail-title");
    const sheet = overlay.querySelector(".detail-sheet");
    const sourceY = rect.top + rect.height * current.cy;
    const targetY = hero.top + hero.height * .48;
    const shiftY = Math.max(-48, Math.min(12, (targetY - sourceY) * .25));
    const shiftX = Math.max(-24, Math.min(24, hero.left + hero.width * .5 - rect.left - rect.width * current.cx));
    gsap.set(proxy, { transformOrigin: `${current.cx * 100}% ${current.cy * 100}%`, scale: 1, x: 0, y: 0 });
    gsap.set(overlay, { opacity: 0 });
    gsap.set(title, { opacity: 0, y: 12 });
    gsap.set(sheet, { opacity: 0, y: 10 });
    timeline = gsap.timeline({ paused: true, onComplete: finishOpen, onReverseComplete: finishClose });
    timeline.addLabel("touch", 0)
      .to(proxyLift, { scale: 1, y: -3, z: 10, duration: .14, ease: "power2.out" }, "touch")
      .addLabel("push", .08)
      .to(proxy, { scale: 1.24, x: shiftX, y: shiftY, duration: .46, ease: "power2.inOut" }, "push")
      .addLabel("page", .38)
      .to(overlay, { opacity: 1, duration: .32, ease: "power1.inOut" }, .28)
      .to(flight, { opacity: 0, duration: .24, ease: "power1.inOut" }, "page")
      .to(title, { opacity: 1, y: 0, duration: .22, ease: "power2.out" }, .44)
      .to(sheet, { opacity: 1, y: 0, duration: .2, ease: "power2.out" }, .48);
  }

  function showDetail(stop, state) {
    // Multi-step history jumps may land on a different station while closing.
    if (active && (current !== stop || current.entryId !== entryKey(state))) {
      rememberDetailPosition(); wanted = false; finishClose();
    }
    current = stop;
    wanted = true;
    closeRequested = false;
    window.clearTimeout(prepareTimer);
    window.cancelAnimationFrame(prepareFrame);
    prepareTimer = prepareFrame = null;
    if (active) {
      renderDetail();
      setPhase("opening");
      if (flight) flight.hidden = false;
      if (timeline && !motion.matches && !document.hidden) timeline.timeScale(1).play();
      else finishOpen();
      scroll.scrollTop = detailPositions.get(entryKey(state)) || 0;
      return;
    }
    const rect = stop.scene.getBoundingClientRect();
    const scrollbarWidth = window.innerWidth - document.body.getBoundingClientRect().width;
    renderDetail();
    returnRelativeY = Number.isFinite(state?.relativeY) ? state.relativeY : -rect.top / stop.scene.offsetHeight;
    window.scrollTo(0, window.scrollY + rect.top + stop.scene.offsetHeight * returnRelativeY);
    active = true;
    stops.forEach((item) => {
      item.idle.pause();
      item.liftTween?.kill();
      item.parallax.tween.pause();
      item.lift.style.willChange = "";
    });
    lockMap(scrollbarWidth);
    overlay.hidden = false;
    stop.entryId = entryKey(state);
    detailY = detailPositions.get(stop.entryId) || 0;
    scroll.scrollTop = detailY;
    document.title = `${window.SPOTS[stop.id].name} · 重庆山城旅行地图`;
    const poster = overlay.querySelector("#poster");
    overlay.classList.toggle("is-detail-loading", !poster.complete || !poster.naturalWidth);
    setPhase("opening");
    if (motion.matches || document.hidden) finishOpen();
    else { buildOpening(); timeline.play(); }
    overlay.querySelector("#backToMap").focus({ preventScroll: true });
  }

  function hideDetail() {
    rememberDetailPosition();
    wanted = false;
    closeRequested = false;
    if (!active) return;
    setPhase("closing");
    if (motion.matches || document.hidden || !timeline || timeline.time() === 0) { finishClose(); return; }
    scroll.scrollTop = 0;
    if (flight) flight.hidden = false;
    timeline.timeScale(1.8).reverse();
  }

  function requestClose() {
    if (!wanted || closeRequested) return;
    closeRequested = true;
    const state = history.state?.hyPilot;
    if (state?.token === token && state.view === "detail") history.back();
    else window.location.href = `./map.html?spot=${encodeURIComponent(current.id)}&resume=1`;
  }

  function openFromLink(event, stop) {
    if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!stop.ready || styles.dataset.failed === "1" || styles.disabled) return;
    if (active) { event.preventDefault(); return; }
    const rect = stop.scene.getBoundingClientRect();
    const relativeY = -rect.top / stop.scene.offsetHeight;
    window.Travel.saveBookmark({ spotId: stop.id, relativeY });
    const previous = history.state && typeof history.state === "object" ? history.state : {};
    const base = {
      version: 2, token, spotId: stop.id, returnY: window.scrollY, relativeY,
      entryId: Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    };
    try {
      history.replaceState({ ...previous, hyPilot: { ...base, view: "map" } }, "", window.MapPilot.mapPathname);
      history.pushState({ ...previous, hyPilot: { ...base, view: "detail" } }, "", stop.link.href);
    } catch { return; }
    event.preventDefault();
    showDetail(stop, base);
  }

  window.addEventListener("popstate", (event) => {
    const state = event.state?.hyPilot;
    const stop = state?.token === token && stops.get(state.spotId);
    // After a refreshed detail's Back, this is a fresh map document/token.
    // Forward to its older detail entry must load that entry's standalone HTML.
    if ((!stop || state.view !== "detail") && window.location.pathname !== window.MapPilot.mapPathname) {
      window.location.replace(window.location.href);
      return;
    }
    if (stop && state.view === "detail") showDetail(stop, state);
    else {
      if (stop === current && Number.isFinite(state.relativeY)) returnRelativeY = state.relativeY;
      hideDetail();
      // Another owned map entry can be reached by a multi-entry browser history jump.
      if (stop && state.view === "map" && stop !== current && Number.isFinite(state.relativeY)) {
        if (active) finishClose();
        current = stop;
        returnRelativeY = state.relativeY;
        const rect = stop.scene.getBoundingClientRect();
        window.scrollTo(0, window.scrollY + rect.top + stop.scene.offsetHeight * state.relativeY);
        window.MapPilot.resume();
        setPhase("map");
        stop.link.focus({ preventScroll: true });
      }
    }
  });
  window.addEventListener("scroll", requestParallax, { passive: true });
  window.addEventListener("pagehide", () => {
    window.clearTimeout(prepareTimer);
    window.cancelAnimationFrame(prepareFrame);
    prepareTimer = prepareFrame = null;
    window.cancelAnimationFrame(parallaxFrame);
    parallaxFrame = null;
    stops.forEach((stop) => { stop.idle.pause(); stop.parallax.tween.pause(); });
    timeline?.pause();
    rememberDetailPosition();
  });
  window.addEventListener("pageshow", () => {
    if (active) {
      view.renderCollection();
      scroll.scrollTop = detailY;
      if (wanted && timeline) { timeline.progress(1); finishOpen(); }
      else if (!wanted) finishClose();
    }
    refreshIdle();
    requestParallax();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stops.forEach((stop) => { stop.idle.pause(); stop.parallax.tween.pause(); });
      if (active) {
        rememberDetailPosition();
        if (wanted && timeline) { timeline.progress(1); finishOpen(); }
        else if (!wanted) finishClose();
      }
    } else { refreshIdle(); requestParallax(); }
  });
  window.addEventListener("storage", (event) => {
    if (view && (event.key === "chongqing-visited-spots" || event.key === null)) view.renderCollection();
  });
  window.addEventListener("resize", () => {
    if (active && timeline) {
      if (wanted) {
        timeline.progress(1);
        finishOpen();
        timeline.kill();
        timeline = null;
        removeFlight();
      } else finishClose();
    }
    stops.forEach((stop) => { if (!active) settlePaper(stop); });
    requestParallax();
  });
  const motionChanged = () => {
    if (active && motion.matches) {
      if (wanted) { timeline?.progress(1); finishOpen(); }
      else finishClose();
    }
    stops.forEach((stop) => { settlePaper(stop); if (motion.matches) gsap.set(stop.landmark, { y: 0 }); });
    requestParallax();
  };
  if (motion.addEventListener) motion.addEventListener("change", motionChanged);
  else motion.addListener?.(motionChanged);
})();
