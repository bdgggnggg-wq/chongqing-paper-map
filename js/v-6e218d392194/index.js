const cover = document.querySelector("#cover");
const startButton = document.querySelector("#startButton");
const startLabel = document.querySelector("#startLabel");
const restartButton = document.querySelector("#restartButton");
const coverProgress = document.querySelector("#coverProgress");
const coverImage = document.querySelector(".cover__image");
const coverCopy = document.querySelectorAll(".cover__content, .cover__action");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const spotIds = Object.keys(window.SPOTS)
  .sort((a, b) => Number(window.SPOTS[a].number) - Number(window.SPOTS[b].number));
let navigationTimer = null;
let navigationTarget = null;
let navigationRecoveryTimer = null;

window.Travel.initImages();

function renderCover() {
  const count = window.Travel.getVisited().length;
  startLabel.textContent = count === spotIds.length ? "查看我的旅程" : count > 0 ? "继续探索" : "开始探索";
  coverProgress.textContent = count > 0
    ? `已收集 ${count} / ${spotIds.length} 张旅行贴纸`
    : "打开旅行札记，收下喜欢的贴纸";
  restartButton.hidden = count === 0;
  startButton.href = nextMapTarget();
}

function resetTransition() {
  cancelNavigation();
  window.CoverEntry?.clear();
  cover.classList.remove("is-leaving");
  coverImage.style.removeProperty("--cover-start-transform");
  coverCopy.forEach((node) => {
    node.style.removeProperty("--cover-start-opacity");
    node.style.removeProperty("--cover-start-transform");
  });
  startButton.disabled = false;
  restartButton.disabled = false;
}

function cancelNavigation() {
  window.clearTimeout(navigationTimer);
  window.clearTimeout(navigationRecoveryTimer);
  navigationTimer = null;
  navigationRecoveryTimer = null;
  navigationTarget = null;
}

function goToMap() {
  if (!navigationTarget) return;
  const target = navigationTarget;
  navigationTarget = null;
  window.clearTimeout(navigationTimer);
  navigationTimer = null;
  window.CoverEntry?.prepare(target);
  // A cancelled navigation may never emit pagehide or pageshow. Permit a new tap.
  navigationRecoveryTimer = window.setTimeout(resetTransition, 2000);
  window.location.href = target;
}

function nextMapTarget() {
  const visited = window.Travel.getVisited();
  if (visited.length === 0) return "./map.html?start=1";
  const nextSpot = spotIds.find((id) => !visited.includes(id));
  return nextSpot ? `./map.html?spot=${encodeURIComponent(nextSpot)}` : "./map.html#collection";
}

function startJourney(restart) {
  if (navigationTarget || cover.classList.contains("is-leaving")) return;
  if (restart) window.Travel.reset();
  const visited = window.Travel.getVisited();
  if (visited.length === 0) {
    window.Travel.clearBookmark();
  }
  navigationTarget = nextMapTarget();
  startButton.disabled = true;
  restartButton.disabled = true;
  window.CoverEntry?.warmup?.(navigationTarget);
  // Continue from the current entrance animation, even when the user taps early.
  if (!reducedMotion.matches) {
    coverImage.style.setProperty("--cover-start-transform", window.getComputedStyle(coverImage).transform);
  }
  coverCopy.forEach((node) => {
    const current = window.getComputedStyle(node);
    node.style.setProperty("--cover-start-opacity", current.opacity);
    node.style.setProperty("--cover-start-transform", current.transform);
  });
  cover.classList.add("is-leaving");
  navigationTimer = window.setTimeout(goToMap, reducedMotion.matches ? 100 : 200);
}

startButton.addEventListener("click", (event) => {
  if (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  startJourney(false);
});
restartButton.addEventListener("click", () => startJourney(true));
coverImage.addEventListener("animationend", (event) => {
  if (event.target === coverImage && event.animationName === "cover-enter-map") goToMap();
});
// Keep the last painted frame intact until the destination takes over.
window.addEventListener("pagehide", cancelNavigation);
window.addEventListener("pageshow", (event) => {
  if (!event.persisted && cover.classList.contains("is-leaving")) return;
  resetTransition();
  renderCover();
});
window.addEventListener("storage", (event) => {
  if (event.key === "chongqing-visited-spots" || event.key === null) renderCover();
});

// Keep the cover image first; prepare only the two map segments visible on arrival.
if (coverImage.complete) window.CoverEntry?.warmup?.(nextMapTarget());
else coverImage.addEventListener("load", () => window.CoverEntry?.warmup?.(nextMapTarget()), { once: true });

renderCover();
window.H5Load?.ready();
