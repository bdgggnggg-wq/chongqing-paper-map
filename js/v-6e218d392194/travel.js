(() => {
  const visitedKey = "chongqing-visited-spots";
  const bookmarkKey = "chongqing-map-bookmark";
  const memory = new Map();
  const volatile = new Set();
  const initializedFrames = new WeakSet();
  const imageWatchers = new WeakMap();
  let lastUpdated = 0;

  function isLimitedConnection() {
    try {
      const connection = window.navigator?.connection;
      return !!(connection?.saveData || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType));
    } catch { return false; }
  }

  function loadImage(image, priority) {
    if (!image) return;
    if (priority) image.fetchPriority = priority;
    const source = image.getAttribute("data-map-src");
    if (!source || image.getAttribute("src")) return;
    image.loading = "eager";
    image.src = source;
    imageWatchers.get(image)?.start();
  }

  function isSpot(id) {
    return typeof id === "string"
      && Object.prototype.hasOwnProperty.call(window.SPOTS, id);
  }

  function readValue(key, isValid) {
    if (volatile.has(key)) return memory.get(key);
    let latest = null;
    for (const storageName of ["sessionStorage", "localStorage"]) {
      try {
        const raw = window[storageName].getItem(key);
        if (raw === null) continue;
        const saved = JSON.parse(raw);
        const wrapped = saved && saved.version === 1 && Number.isFinite(saved.updatedAt)
          && Object.prototype.hasOwnProperty.call(saved, "value");
        const value = wrapped ? saved.value : saved;
        const updatedAt = wrapped ? saved.updatedAt : 0;
        if (isValid(value) && (!latest || updatedAt > latest.updatedAt)) {
          latest = { value, updatedAt };
        }
      } catch {
        // Restricted storage and damaged records must not block the journey.
      }
    }
    if (latest) {
      lastUpdated = Math.max(lastUpdated, latest.updatedAt);
      memory.set(key, latest.value);
      return latest.value;
    }
    return memory.get(key);
  }

  function writeValue(key, value) {
    memory.set(key, value);
    lastUpdated = Math.max(Date.now(), lastUpdated + 1);
    const record = JSON.stringify({ version: 1, updatedAt: lastUpdated, value });
    let saved = false;
    for (const storageName of ["localStorage", "sessionStorage"]) {
      try {
        window[storageName].setItem(key, record);
        saved = true;
      } catch {
        // Keep the current page usable when neither storage is available.
      }
    }
    if (saved) volatile.delete(key);
    else volatile.add(key);
  }

  function getVisited() {
    const saved = readValue(visitedKey, Array.isArray) || [];
    return [...new Set(saved.filter(isSpot))];
  }

  function collect(id) {
    if (!isSpot(id)) return false;
    const visited = getVisited();
    if (visited.includes(id)) return false;
    writeValue(visitedKey, [...visited, id]);
    return true;
  }

  function validBookmark(value) {
    return value === null || (value && isSpot(value.spotId)
      && Number.isFinite(value.relativeY));
  }

  function getBookmark() {
    const bookmark = readValue(bookmarkKey, validBookmark);
    return bookmark ? { spotId: bookmark.spotId, relativeY: bookmark.relativeY } : null;
  }

  function saveBookmark(bookmark) {
    if (!bookmark || !validBookmark(bookmark)) return;
    writeValue(bookmarkKey, { spotId: bookmark.spotId, relativeY: bookmark.relativeY });
  }

  function clearBookmark() {
    writeValue(bookmarkKey, null);
    for (const key of ["chongqing-map-scroll", "chongqing-map-spot"]) {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        // Older pixel-based bookmarks are optional state.
      }
    }
  }

  function reset() {
    writeValue(visitedKey, []);
    clearBookmark();
  }

  function initImages(root = document) {
    root.querySelectorAll("[data-image-frame]").forEach((frame) => {
      if (initializedFrames.has(frame)) return;
      const image = frame.querySelector("img[data-retry-image]");
      if (!image) return;
      initializedFrames.add(frame);
      const retry = frame.querySelector("[data-image-retry]");
      const retryLabel = retry?.textContent || "重新加载";
      let imageTimer = null;
      const stopWaiting = () => {
        window.clearTimeout(imageTimer);
        imageTimer = null;
      };
      const showError = () => {
        stopWaiting();
        frame.classList.remove("is-map-loading");
        frame.classList.add("is-image-error");
        if (retry) { retry.disabled = false; retry.textContent = retryLabel; }
      };
      const showImage = () => {
        stopWaiting();
        frame.classList.remove("is-image-error");
        if (retry) { retry.disabled = false; retry.textContent = retryLabel; }
      };
      const startWaiting = () => {
        stopWaiting();
        if (!image.getAttribute("src")) return;
        if (image.complete && image.naturalWidth > 0) { showImage(); return; }
        imageTimer = window.setTimeout(() => {
          if (image.complete && image.naturalWidth > 0) showImage();
          else showError();
        }, 12000);
      };
      imageWatchers.set(image, { start: startWaiting });
      window.addEventListener("pagehide", stopWaiting);
      window.addEventListener("pageshow", startWaiting);
      image.addEventListener("error", showError);
      image.addEventListener("load", showImage);
      if (retry) {
        retry.addEventListener("click", (event) => {
          event.preventDefault();
          if (retry.disabled) return;
          const source = image.getAttribute("src") || image.getAttribute("data-map-src");
          if (!source) return;
          retry.disabled = true;
          retry.textContent = "正在重试…";
          const url = new URL(source, window.location.href);
          url.searchParams.set("_retry", String(Date.now()));
          image.loading = "eager";
          image.src = url.href;
          startWaiting();
        });
      }
      if (image.complete && image.getAttribute("src")) {
        if (image.naturalWidth > 0) showImage();
        else showError();
      } else startWaiting();
    });
  }

  window.Travel = {
    getVisited, collect, reset, getBookmark, saveBookmark, clearBookmark, isSpot, initImages, isLimitedConnection, loadImage,
    refreshImage: (image) => imageWatchers.get(image)?.start(),
    isCollectionPersistent: () => !volatile.has(visitedKey)
  };
})();
