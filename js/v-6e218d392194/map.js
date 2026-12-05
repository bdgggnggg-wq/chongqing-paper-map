(() => {
  "use strict";
  const travel = window.Travel;
  const isWeChat = document.documentElement.classList.contains("is-wechat") || /MicroMessenger/i.test(window.navigator?.userAgent || "");
  const panels = [...document.querySelectorAll(".map-panel")];
  const stops = [...document.querySelectorAll(".journey-stop")];
  const links = [...document.querySelectorAll(".spot-link")];
  const orderedIds = links.map((link) => link.dataset.spot);
  const journey = document.querySelector("#journey");
  const route = document.querySelector("#journeyMapRoute");
  const progressText = document.querySelector("#progressText");
  const mapNavigation = document.querySelector(".map-nav");
  const collectionGrid = document.querySelector("#collectionGrid");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const mapPathname = window.location.pathname;
  let viewSuspended = false;
  let framePending = false;
  let resizePending = false;
  let arrivalTimer = null;
  let arrivalStop = null;
  let mapLeaving = false;
  let jumpAnimation = null;
  let warmPoster = null;
  let warmedSpotId = null;
  let warmTimer = null;
  let pendingWarmSpotId = null;
  let openingLink = null;
  let openingTimer = null;
  let bookmarkTimer = null;
  let pendingArrivalStop = null;
  const shownStops = new WeakSet();
  let lastNavigationBottom = navigationBottom();

  function navigationBottom() {
    return Math.ceil(mapNavigation?.getBoundingClientRect().bottom || 70);
  }

  function adjustNavigationClearance() {
    if (viewSuspended) return;
    const bottom = navigationBottom();
    const delta = bottom - lastNavigationBottom;
    const alignedStop = stops.find(stop => Math.abs(stop.getBoundingClientRect().top - lastNavigationBottom - 12) < 3);
    lastNavigationBottom = bottom;
    if (delta && alignedStop && !mapLeaving) window.scrollTo(0, Math.max(0, window.scrollY - delta));
  }

  function saveMapPosition() {
    window.clearTimeout(bookmarkTimer);
    bookmarkTimer = null;
    if (mapLeaving || openingLink || viewSuspended) return;
    let activePanel = panels[0];
    const focusY = Math.min(window.innerHeight * .44, 320);
    panels.forEach(panel => { if (panel.getBoundingClientRect().top <= focusY) activePanel = panel; });
    if (activePanel === panels[0]) { travel.clearBookmark(); return; }
    if (!travel.isSpot(activePanel.dataset.stop)) return;
    const rect = activePanel.getBoundingClientRect();
    if (rect.bottom <= navigationBottom()) return;
    travel.saveBookmark({ spotId: activePanel.dataset.stop, relativeY: -rect.top / activePanel.offsetHeight });
  }

  function clearOpening() {
    window.clearTimeout(openingTimer);
    openingTimer = null;
    openingLink?.classList.remove("is-opening");
    openingLink = null;
  }

  function prewarmPoster(id, priority = "low") {
    if (!travel.isSpot(id)) return;
    if (warmedSpotId !== id) {
      warmedSpotId = id;
      warmPoster = new window.Image();
      warmPoster.decoding = "async";
      warmPoster.fetchPriority = priority;
      warmPoster.src = "./images/posters/v-173cc886ba01/poster_" + id + ".webp";
    } else if (priority === "high") {
      warmPoster.fetchPriority = "high";
    }
  }

  function schedulePosterWarm(panel) {
    window.clearTimeout(warmTimer);
    warmTimer = null;
    const id = pendingWarmSpotId = panel.dataset.stop;
    if (mapLeaving || travel.isLimitedConnection() || !travel.isSpot(id) || warmedSpotId === id) return;
    const image = panel.querySelector("img[data-retry-image]");
    if (!image?.complete || !image.naturalWidth) return;
    // Wait for scrolling to settle, and leave visible map images the higher priority.
    warmTimer = window.setTimeout(() => {
      warmTimer = null;
      if (!mapLeaving && pendingWarmSpotId === id) prewarmPoster(id);
    }, 160);
  }

  function clearArrival() {
    window.clearTimeout(arrivalTimer);
    arrivalTimer = null;
    arrivalStop?.classList.remove("is-map-arriving");
    arrivalStop = null;
  }

  function revealPanel(panel, animate) {
    panel.classList.remove("is-map-loading");
    const root = document.documentElement;
    const rect = panel.getBoundingClientRect();
    if (animate && !mapLeaving && !reducedMotion.matches
      && rect.bottom > navigationBottom() && rect.top < window.innerHeight
      && !root.classList.contains("is-map-return-snapshot") && !root.classList.contains("is-cover-entry")) {
      clearArrival();
      arrivalStop = panel;
      panel.classList.add("is-map-arriving");
      arrivalTimer = window.setTimeout(clearArrival, 280);
    }
  }

  function clearPendingArrival() {
    pendingArrivalStop?.classList.remove("is-map-loading");
    pendingArrivalStop = null;
  }

  function preparePanel(panel) {
    const images = [...panel.querySelectorAll("img[data-retry-image]")];
    images.forEach((image) => {
      image.fetchPriority = "high";
      image.decoding = "async";
      image.loading = "eager";
      travel.loadImage(image);
    });
    const scene = panel.matches(".map-scene");
    const waiting = images.some((image) => !image.complete || !image.naturalWidth);
    if (scene && waiting) panel.classList.add("is-map-loading");
    const ready = images.map((image) => {
      if (image.decode && !isWeChat) return image.decode().catch(() => {});
      return new Promise((resolve) => {
        if (image.complete) resolve();
        else {
          image.addEventListener("load", resolve, { once: true });
          image.addEventListener("error", resolve, { once: true });
        }
      });
    });
    return Promise.all(ready).then(() => {
      const root = document.documentElement;
      const animate = scene && panel.classList.contains("is-map-loading") && images.some((image) => image.naturalWidth > 0);
      if (animate && !mapLeaving && !reducedMotion.matches
        && root.classList.contains("is-map-return-snapshot") && root.classList.contains("is-map-return-revealing")) {
        // Keep the local waiting surface until the old page has finished fading.
        if (pendingArrivalStop !== panel) clearPendingArrival();
        pendingArrivalStop = panel;
        return;
      }
      revealPanel(panel, animate);
    });
  }

  function scrollWithinMap(target, top) {
    clearPendingArrival();
    preparePanel(target);
    jumpAnimation?.cancel();
    jumpAnimation = null;
    const distant = Math.abs(top - window.scrollY) > window.innerHeight * 2;
    window.scrollTo({ top, behavior: reducedMotion.matches || distant ? "auto" : "smooth" });
    if (distant && !target.classList.contains("is-map-loading") && !reducedMotion.matches && target.animate) {
      const animation = target.animate([{ opacity: .35 }, { opacity: 1 }], {
        duration: 260, easing: "cubic-bezier(.22,.65,.3,1)"
      });
      jumpAnimation = animation;
      const finished = () => { if (jumpAnimation === animation) jumpAnimation = null; };
      animation.finished.then(finished, finished);
    }
  }

  function updateViewport() {
    framePending = false;
    if (viewSuspended) return;
    const focusY = Math.min(window.innerHeight * .44, 320);
    const margin = travel.isLimitedConnection() ? 0 : window.innerHeight;
    const nearby = [];
    const inset = navigationBottom();
    let current = panels[0];
    panels.forEach((panel) => {
      const rect = panel.getBoundingClientRect();
      if (rect.top <= focusY) current = panel;
      const visible = rect.bottom > inset && rect.top < window.innerHeight;
      if (rect.bottom > inset - margin && rect.top < window.innerHeight + margin) nearby.push(panel);
      if (visible && panel.dataset.stop && !panel.classList.contains("is-visible")) {
        if (shownStops.has(panel)) panel.classList.add("is-hotspot-ready");
        shownStops.add(panel);
      }
      panel.classList.toggle("is-visible", visible);
    });
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 3) {
      current = panels[panels.length - 1];
    }
    if (!mapLeaving) nearby.forEach((panel) => {
      panel.querySelectorAll("img[data-retry-image]").forEach((image) => {
        if (!panel.matches(".map-scene")) {
          const rect = image.getBoundingClientRect();
          if (rect.bottom <= inset - margin || rect.top >= window.innerHeight + margin) return;
        }
        travel.loadImage(image, panel === current ? "high" : "low");
      });
    });
    const spotId = current.dataset.stop;
    const label = spotId
      ? "第 " + (orderedIds.indexOf(spotId) + 1) + " 站 · " + window.SPOTS[spotId].name
      : current === panels[0] ? "旅程起点"
        : current.id === "collection" ? "我的旅行贴纸" : "旅程终点";
    if (progressText.textContent !== label) progressText.textContent = label;
    schedulePosterWarm(current);
  }

  function requestViewportUpdate() {
    if (framePending || viewSuspended) return;
    framePending = true;
    requestAnimationFrame(updateViewport);
  }

  function drawRoute() {
    if (!route) return;
    const bounds = journey.getBoundingClientRect();
    const points = stops.map((stop) => {
      const marker = stop.querySelector(".stop-marker").getBoundingClientRect();
      return { x: marker.left - bounds.left + marker.width / 2, y: marker.top - bounds.top + marker.height / 2 };
    });
    if (!bounds.width || !bounds.height || !points.length) return;
    route.setAttribute("viewBox", "0 0 " + bounds.width + " " + bounds.height);
    const first = points[0];
    let d = "M " + bounds.width / 2 + " 0 C " + bounds.width / 2 + " " + first.y * .5
      + " " + first.x + " " + first.y * .5 + " " + first.x + " " + first.y;
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const next = points[index];
      const middleY = (previous.y + next.y) / 2;
      d += " C " + previous.x + " " + middleY + " " + next.x + " " + middleY + " " + next.x + " " + next.y;
    }
    const last = points[points.length - 1];
    const middleY = (last.y + bounds.height) / 2;
    d += " C " + last.x + " " + middleY + " " + bounds.width / 2 + " " + middleY
      + " " + bounds.width / 2 + " " + bounds.height;
    route.querySelectorAll("path").forEach((path) => path.setAttribute("d", d));
  }

  function buildCollection() {
    orderedIds.forEach((id) => {
      const data = window.SPOTS[id];
      const item = document.createElement("li");
      item.dataset.stamp = id;
      const anchor = document.createElement("a");
      anchor.href = "#spot-" + id;
      const frame = document.createElement("span");
      frame.className = "stamp-image image-frame";
      frame.setAttribute("data-image-frame", "");
      const image = document.createElement("img");
      image.setAttribute("data-map-src", "./images/spots/v-b4cff1da5f48/spot_" + id + ".webp");
      image.alt = "";
      image.width = 240;
      image.height = 336;
      image.loading = "lazy";
      image.decoding = "async";
      image.setAttribute("data-retry-image", "");
      const fallback = document.createElement("span");
      fallback.className = "image-fallback";
      fallback.setAttribute("data-image-error", "");
      fallback.textContent = data.name;
      frame.append(image, fallback);
      const name = document.createElement("span");
      name.className = "stamp-name";
      name.textContent = data.name;
      const status = document.createElement("span");
      status.className = "stamp-status";
      anchor.append(frame, name, status);
      item.appendChild(anchor);
      collectionGrid.appendChild(item);
    });
  }

  function renderCollection() {
    const visited = new Set(travel.getVisited());
    const count = visited.size;
    const complete = count === orderedIds.length;
    document.querySelector("#exploredText").textContent = "贴纸 " + count + " / 8";
    document.querySelector(".collection-link").setAttribute("aria-label", "查看我的旅行贴纸，已收集 " + count + " 张，共 8 张");
    document.querySelector("#collectionTotal").textContent = count;
    links.forEach((link) => {
      const id = link.dataset.spot;
      const collected = visited.has(id);
      const data = window.SPOTS[id];
      link.dataset.spotName = data.name;
      link.classList.toggle("is-collected", collected);
      link.closest(".journey-stop").classList.toggle("is-collected", collected);
      link.querySelector(".spot-state").textContent = collected ? "已收集" : "待收集";
      link.querySelector(".stop-category").textContent = data.chapter;
      link.querySelector(".spot-teaser").textContent = data.teaser;
      link.setAttribute("aria-label", "打开" + data.name + "旅行札记，" + (collected ? "贴纸已收集" : "贴纸待收集"));
    });
    collectionGrid.querySelectorAll("[data-stamp]").forEach((item) => {
      const id = item.dataset.stamp;
      const collected = visited.has(id);
      item.classList.toggle("is-collected", collected);
      item.querySelector(".stamp-status").textContent = collected ? "已收集 ✓" : "去发现";
      item.querySelector("a").setAttribute("aria-label", window.SPOTS[id].name + "，" + (collected ? "已收集，再次探索" : "尚未收集，去探索"));
    });
    document.querySelector("#mapOutro").classList.toggle("is-complete", complete);
    document.querySelector("#outroEyebrow").textContent = complete ? "EIGHT LITTLE MEMORIES" : "MY CHONGQING COLLECTION";
    document.querySelector("#outroTitle").innerHTML = complete ? "八种山城印象<br>都在这里了" : "把山城<br>贴进你的旅程";
    document.querySelector("#outroCopy").textContent = complete
      ? "从碑下街市、石阶步道与古镇，到旧厂房、穿楼列车、江上车厢和江岸灯火，八站串起重庆的历史与日常。下一次，带着这些发现亲自抵达。"
      : count === 0 ? "打开景点札记，收下喜欢的旅行贴纸。"
        : "已收集 " + count + " 张，还有 " + (8 - count) + " 种山城印象等你发现。";
    const next = orderedIds.find((id) => !visited.has(id));
    const nextButton = document.querySelector("#nextSpot");
    nextButton.href = "#spot-" + (next || orderedIds[0]);
    nextButton.firstElementChild.textContent = complete ? "再看一眼山城" : count === 0 ? "去发现第一站" : "下一站，" + window.SPOTS[next].name;
    document.querySelector("#restartJourney").hidden = count === 0;
  }

  function topForSpot(id) {
    const stop = stops.find((item) => item.dataset.stop === id);
    return stop ? stop.getBoundingClientRect().top + window.scrollY - navigationBottom() - 12 : 0;
  }

  function restoreMapPosition() {
    if (viewSuspended) return;
    const params = new URLSearchParams(window.location.search);
    const explicitSpot = params.get("spot");
    const bookmark = travel.getBookmark();
    let top = 0;
    let target = panels[0];
    let restoringBookmark = false;
    if (params.has("start")) {
      travel.clearBookmark();
    } else if (window.location.hash === "#collection") {
      target = document.querySelector("#collection");
      top = target.getBoundingClientRect().top + window.scrollY - navigationBottom() - 12;
    } else if (window.location.hash.startsWith("#spot-") && travel.isSpot(window.location.hash.slice(6))) {
      target = document.getElementById(window.location.hash.slice(1));
      top = topForSpot(window.location.hash.slice(6));
    } else if (travel.isSpot(explicitSpot)) {
      const stop = stops.find((item) => item.dataset.stop === explicitSpot);
      target = stop;
      restoringBookmark = params.get("resume") === "1" && bookmark?.spotId === explicitSpot;
      top = restoringBookmark
        ? stop.getBoundingClientRect().top + window.scrollY + stop.offsetHeight * bookmark.relativeY
        : topForSpot(explicitSpot);
    } else if (bookmark && travel.isSpot(bookmark.spotId)) {
      const stop = stops.find((item) => item.dataset.stop === bookmark.spotId);
      target = stop;
      restoringBookmark = true;
      top = stop.getBoundingClientRect().top + window.scrollY + stop.offsetHeight * bookmark.relativeY;
    }
    if (restoringBookmark && !Number.isFinite(top)) top = topForSpot(target.dataset.stop);
    window.scrollTo(0, Math.max(0, top));
    if (restoringBookmark) {
      // Rotation or an old bookmark must not leave the destination outside the viewport.
      const rect = target.getBoundingClientRect();
      if (rect.bottom <= navigationBottom() || rect.top >= window.innerHeight) {
        window.scrollTo(0, Math.max(0, topForSpot(target.dataset.stop)));
      }
    }
    lastNavigationBottom = navigationBottom();
    if (params.get("resume") === "1") target.classList.add("is-hotspot-ready");
    // Protect the actual destination and prioritize the images visible beside it.
    window.MapEntryReady = preparePanel(target);
    window.MapReturnReady = window.MapEntryReady;
    panels.forEach((panel) => {
      const rect = panel.getBoundingClientRect();
      const image = panel.querySelector("img[data-retry-image]");
      if (!image || rect.bottom <= navigationBottom() || rect.top >= window.innerHeight) return;
      image.fetchPriority = panel === target ? "high" : "low";
      if (panel === target) image.decoding = "async";
      travel.loadImage(image);
    });
    // Entry links are consumed once; a later browser Back must use the latest bookmark.
    try { history.replaceState(history.state, "", mapPathname); } catch {}
    updateViewport();
  }

  links.forEach((link) => {
    link.addEventListener("pointerdown", (event) => {
      if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      prewarmPoster(link.dataset.spot, "high");
    });
    link.addEventListener("focus", () => prewarmPoster(link.dataset.spot, "high"));
    link.addEventListener("click", (event) => {
      if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (openingLink) { event.preventDefault(); return; }
      prewarmPoster(link.dataset.spot, "high");
      openingLink = link;
      link.classList.add("is-opening");
      // Do not leave every hotspot locked if the browser cancels navigation.
      openingTimer = window.setTimeout(clearOpening, 2000);
      const stop = link.closest(".journey-stop");
      const stopTop = stop.getBoundingClientRect().top + window.scrollY;
      travel.saveBookmark({ spotId: link.dataset.spot, relativeY: (window.scrollY - stopTop) / stop.offsetHeight });
    });
  });
  panels.forEach((panel) => panel.querySelector("img[data-retry-image]")?.addEventListener("load", requestViewportUpdate));

  document.querySelector("#restartJourney").addEventListener("click", () => {
    travel.reset();
    renderCollection();
    try { history.replaceState(history.state, "", mapPathname); } catch {}
    scrollWithinMap(panels[0], 0);
  });

  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  buildCollection();
  renderCollection();
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = document.getElementById(link.getAttribute("href").slice(1));
      if (!target) return;
      event.preventDefault();
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      scrollWithinMap(target, Math.max(0, target.getBoundingClientRect().top + window.scrollY - navigationBottom() - 12));
    });
  });
  travel.initImages(document);
  drawRoute();
  restoreMapPosition();
  document.documentElement.classList.remove("is-map-return");
  window.addEventListener("mapreturnsnapshotend", (event) => {
    const panel = pendingArrivalStop;
    pendingArrivalStop = null;
    if (panel) revealPanel(panel, event.detail?.reason !== "pagehide");
  });
  window.addEventListener("scroll", () => {
    if (viewSuspended) return;
    requestViewportUpdate();
    window.clearTimeout(bookmarkTimer);
    if (!mapLeaving) bookmarkTimer = window.setTimeout(saveMapPosition, 250);
  }, { passive: true });
  window.addEventListener("resize", () => {
    if (resizePending) return;
    resizePending = true;
    requestAnimationFrame(() => {
      resizePending = false;
      drawRoute();
      updateViewport();
    });
  });
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(() => { adjustNavigationClearance(); drawRoute(); requestViewportUpdate(); });
    observer.observe(journey);
    if (mapNavigation) observer.observe(mapNavigation);
  }
  window.addEventListener("pagehide", () => {
    saveMapPosition();
    mapLeaving = true;
    window.clearTimeout(openingTimer);
    openingTimer = null;
    window.clearTimeout(warmTimer);
    warmTimer = null;
    pendingWarmSpotId = null;
    clearPendingArrival();
    clearArrival();
    jumpAnimation?.cancel();
    jumpAnimation = null;
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveMapPosition(); });
  window.addEventListener("pageshow", (event) => {
    mapLeaving = false;
    clearOpening();
    if (event.persisted) clearArrival();
    renderCollection();
    requestAnimationFrame(() => {
      drawRoute();
      if (event.persisted && !viewSuspended) restoreMapPosition();
      else updateViewport();
    });
  });
  window.addEventListener("storage", (event) => {
    if (event.key === "chongqing-visited-spots" || event.key === null) renderCollection();
  });
  // Layered map reading views stay in this document and own their own scroll.
  window.MapPilot = {
    mapPathname,
    refreshCollection: renderCollection,
    suspend() {
      viewSuspended = true;
      window.clearTimeout(bookmarkTimer);
      bookmarkTimer = null;
      window.clearTimeout(warmTimer);
      warmTimer = null;
      pendingWarmSpotId = null;
      clearOpening();
      clearArrival();
      clearPendingArrival();
      jumpAnimation?.cancel();
      jumpAnimation = null;
    },
    resume() {
      viewSuspended = false;
      renderCollection();
      adjustNavigationClearance();
      updateViewport();
    }
  };
  window.H5Load?.ready();
})();
