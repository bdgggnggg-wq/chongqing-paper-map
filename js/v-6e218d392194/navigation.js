(() => {
  "use strict";
  // Native transitions are opt-in; a failed compatibility script stays usable.
  if (/MicroMessenger/i.test(window.navigator.userAgent || "")) {
    document.documentElement.classList.add("is-wechat");
    return;
  }
  if (!("onpagereveal" in window) || !("onpageswap" in window)) return;
  const style = document.createElement("style");
  style.textContent = "@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }";
  document.head.appendChild(style);
})();
