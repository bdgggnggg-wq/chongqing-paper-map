(() => {
  "use strict";
  const requestedId = new URLSearchParams(window.location.search).get("id");
  const id = window.Travel.isSpot(requestedId) ? requestedId : "jiefangbei";
  const root = document.querySelector(".detail-canvas");
  document.title = `${window.SPOTS[id].name} · 重庆山城旅行地图`;
  const view = window.DetailView.mount(root, { id });
  const invalidNotice = root.querySelector("#invalidNotice");
  invalidNotice.hidden = window.Travel.isSpot(requestedId);
  invalidNotice.textContent = "没有找到这个景点，先带你看看解放碑。";

  window.addEventListener("pageshow", () => view.renderCollection());
  // Refreshing a same-document detail entry loads this standalone document.
  // Its older history URLs still need their own HTML, including the map.
  window.addEventListener("popstate", () => window.location.replace(window.location.href));
  window.addEventListener("storage", (event) => {
    if (event.key === "chongqing-visited-spots" || event.key === null) view.renderCollection();
  });

  window.Travel.initImages(root);
  window.H5Load?.ready();
})();
