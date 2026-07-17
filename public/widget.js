/*
 * Hospitality Core — embeddable "Book Direct" widget.
 *
 * Paste the snippet from your admin console's Property page onto any page
 * of your own website. It reads its own <script> tag's data-src/data-label
 * attributes, so nothing else needs to be configured here.
 *
 * Deliberately plain, dependency-free JS (no build step, no framework) —
 * this has to run unmodified on any hotel's own site regardless of what
 * they're built with (WordPress, Wix, static HTML, anything).
 */
(function () {
  var scripts = document.getElementsByTagName("script");
  var thisScript = scripts[scripts.length - 1];
  var src = thisScript.getAttribute("data-src");
  var label = thisScript.getAttribute("data-label") || "Book Direct";
  if (!src) {
    console.warn("[hospitality-core widget] missing data-src attribute — nothing to embed.");
    return;
  }

  var PREFIX = "hc-widget-";

  var button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.className = PREFIX + "button";
  button.setAttribute("aria-label", label);

  var overlay = null;

  function close() {
    if (!overlay) return;
    document.body.removeChild(overlay);
    document.removeEventListener("keydown", onKeydown);
    overlay = null;
  }

  function onKeydown(e) {
    if (e.key === "Escape") close();
  }

  function open() {
    if (overlay) return;

    overlay = document.createElement("div");
    overlay.className = PREFIX + "overlay";
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) close();
    });

    var panel = document.createElement("div");
    panel.className = PREFIX + "panel";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = PREFIX + "close";
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.innerHTML = "&times;";
    closeBtn.addEventListener("click", close);

    var iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.className = PREFIX + "iframe";
    iframe.title = label;

    panel.appendChild(closeBtn);
    panel.appendChild(iframe);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKeydown);
  }

  button.addEventListener("click", open);

  var style = document.createElement("style");
  style.textContent =
    "." + PREFIX + "button{position:fixed;right:20px;bottom:20px;z-index:2147483000;" +
    "padding:14px 22px;border:0;border-radius:999px;background:#111;color:#f2c879;" +
    "font:600 14px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;letter-spacing:.02em;" +
    "cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35);}" +
    "." + PREFIX + "button:hover{background:#000;}" +
    "." + PREFIX + "overlay{position:fixed;inset:0;z-index:2147483000;" +
    "background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;}" +
    "." + PREFIX + "panel{position:relative;width:100%;max-width:480px;height:min(90vh,860px);" +
    "border-radius:16px;overflow:hidden;background:#0a0a0a;box-shadow:0 20px 60px rgba(0,0,0,.5);}" +
    "." + PREFIX + "iframe{width:100%;height:100%;border:0;}" +
    "." + PREFIX + "close{position:absolute;top:8px;right:8px;z-index:1;width:32px;height:32px;" +
    "border:0;border-radius:999px;background:rgba(255,255,255,.12);color:#fff;font-size:20px;" +
    "line-height:1;cursor:pointer;}" +
    "." + PREFIX + "close:hover{background:rgba(255,255,255,.22);}";

  document.head.appendChild(style);
  document.body.appendChild(button);
})();
