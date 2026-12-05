(() => {
  "use strict";
  const mountedViews = new WeakMap();

  function mount(root, { id: requestedId, onCollect, onReturn } = {}) {
    mountedViews.get(root)?.destroy();
    const travel = window.Travel;
    const id = travel.isSpot(requestedId) ? requestedId : "jiefangbei";
    const data = window.SPOTS[id];
    const returnUrl = `./map.html?spot=${encodeURIComponent(id)}&resume=1`;
    const collectButton = root.querySelector("#collectButton");
    const collectStatus = root.querySelector("#collectStatus");
    const collectionCount = root.querySelector("#collectionCount");
    const returnLinks = ["#backToMap", "#bottomBack"].map((selector) => root.querySelector(selector));
    let destroyed = false;

    const poster = root.querySelector("#poster");
    poster.src = `./images/posters/v-173cc886ba01/poster_${id}.webp`;
    poster.alt = `${data.name}手绘插画`;
    poster.style.objectPosition = data.posterPosition || "50% 50%";
    for (const field of ["type", "name", "summary", "number", "intro", "reason", "photo", "time", "memory"]) {
      root.querySelector(`#${field}`).textContent = data[field] || "";
    }
    const tags = root.querySelector("#tags");
    tags.replaceChildren();
    data.tags.forEach((tag, index) => {
      const item = (root.ownerDocument || document).createElement("span");
      item.textContent = `# ${tag}`;
      item.style.animationDelay = `${0.35 + index * 0.08}s`;
      tags.appendChild(item);
    });

    function renderCollection(announce = false) {
      if (destroyed) return;
      const visited = travel.getVisited();
      const collected = visited.includes(id);
      collectButton.disabled = collected;
      collectButton.classList.toggle("is-collected", collected);
      collectButton.textContent = collected ? "已收集 ✓" : "收下这张贴纸 ＋";
      collectionCount.textContent = `已收集 ${visited.length} / ${Object.keys(window.SPOTS).length}`;
      collectStatus.textContent = collected
        ? travel.isCollectionPersistent()
          ? `${announce ? "收集成功！" : ""}${data.name}已加入你的山城印象。`
          : `${data.name}已收集。本次仅在当前页面有效，当前环境无法保存进度。`
        : "喜欢这里，就把这张旅行贴纸收进你的山城印象。";
    }

    function collect() {
      if (destroyed || collectButton.disabled) return;
      const added = travel.collect(id);
      renderCollection(added);
      if (added) onCollect?.(id);
    }

    function returnToMap(event) {
      if (destroyed || event.defaultPrevented || event.button > 0
        || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onReturn(event);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      collectButton.removeEventListener("click", collect);
      if (onReturn) returnLinks.forEach((link) => link.removeEventListener("click", returnToMap));
      mountedViews.delete(root);
    }

    collectButton.addEventListener("click", collect);
    returnLinks.forEach((link) => {
      link.href = returnUrl;
      if (onReturn) link.addEventListener("click", returnToMap);
    });
    const view = { renderCollection, destroy };
    mountedViews.set(root, view);
    renderCollection();
    return view;
  }

  window.DetailView = { mount };
})();
