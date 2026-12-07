// ==UserScript==
// @name           zen-colorscheme-toggle (moon/sun variant)
// @description    Two-state website appearance toggle with per-workspace defaults.
//                 Left-click to toggle. Right-click to set a default for the current workspace.
//                 Drag it anywhere via the customize toolbar screen.
// @author         ravenothere
// @version        1.1.0
// @grant          none
// ==/UserScript==


(function () {
  "use strict";

  const PREF        = "layout.css.prefers-color-scheme.content-override";
  const WIDGET_ID   = "zen-colorscheme-toggle";
  const WS_MAP_PREF = "mod.zensiteappearancetoggle.workspacemap";

  function makeSrc(svgContent) {
    return "data:image/svg+xml;utf8," + encodeURIComponent(svgContent);
  }

  // Gecko 159 (Zen 1.24) no longer applies context-fill to data: images in the
  // browser window, so the embedded icons below render black on every theme.
  // The same icons shipped as files in icons/ next to this script load from a
  // chrome:// address, which keeps the toolbar's icon colour. If the file isn't
  // there (for example only the script was copied), the embedded icon is used.
  function packagedSrc(name, svgContent) {
    const scripts = [Components.stack.filename];
    for (const script of scripts) {
      try {
        const uri = Services.io.newURI("icons/" + name + ".svg", null, Services.io.newURI(script));
        if (!uri.schemeIs("chrome")) continue;
        const file = Cc["@mozilla.org/chrome/chrome-registry;1"]
          .getService(Ci.nsIChromeRegistry)
          .convertChromeURL(uri)
          .QueryInterface(Ci.nsIFileURL).file;
        if (file.exists()) return uri.spec;
      } catch {}
    }
    return makeSrc(svgContent);
  }

  const MOON_SRC = packagedSrc("moon", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="context-fill" fill-opacity="context-fill-opacity">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
  </svg>`);


  const SUN_SRC = packagedSrc("sun", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="context-fill" fill-opacity="context-fill-opacity">
    <circle cx="12" cy="12" r="4.5"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25" transform="rotate(45 12 12)"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25" transform="rotate(90 12 12)"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25" transform="rotate(135 12 12)"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25" transform="rotate(180 12 12)"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25" transform="rotate(225 12 12)"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25" transform="rotate(270 12 12)"/>
    <rect x="10.75" y="1"  width="2.5" height="4" rx="1.25" ry="1.25" transform="rotate(315 12 12)"/>
  </svg>`);

  function getWorkspaceMap() {
    try { return JSON.parse(Services.prefs.getStringPref(WS_MAP_PREF, "{}")); }
    catch { return {}; }
  }

  function setWorkspaceMap(map) {
    Services.prefs.setStringPref(WS_MAP_PREF, JSON.stringify(map));
  }

  function getActiveWorkspaceId() {
    // Essentials are shared across workspaces and have no tab workspace ID.
    try { return window.gZenWorkspaces?.activeWorkspace || null; }
    catch { return null; }
  }

  function startWorkspaceTracking() {
    gBrowser.tabContainer.addEventListener("TabSelect", onTabSelect);
    // Zen's UI event also covers workspace data updates; actual switches use
    // the change-listener API even when the same Essential stays selected.
    window.addEventListener("ZenWorkspacesUIUpdate", onTabSelect);
    window.gZenWorkspaces?.addChangeListeners?.(onTabSelect);
    window.addEventListener("activate", onWindowActivate);
    Services.prefs.addObserver(WS_MAP_PREF, onSavedDefaults);
    window.addEventListener("unload", () => {
      Services.prefs.removeObserver(WS_MAP_PREF, onSavedDefaults);
      window.removeEventListener("activate", onWindowActivate);
      gBrowser.tabContainer.removeEventListener("TabSelect", onTabSelect);
      window.removeEventListener("ZenWorkspacesUIUpdate", onTabSelect);
      window.gZenWorkspaces?.removeChangeListeners?.(onTabSelect);
    }, { once: true });
    onTabSelect();
    window.gZenWorkspaces?.promiseInitialized?.then(() => {
      if (!window.closed) onTabSelect();
    });
  }

  function getWorkspaceDefault(uuid) {
    if (!uuid) return 0;
    return getWorkspaceMap()[uuid] ?? 0;
  }

  // Saved defaults live only in the shared preference, so every window sees
  // the same choice. The per-window map below holds only temporary toolbar
  // overrides; when a workspace's saved default changes (in any window), this
  // window's temporary override for that workspace is dropped.
  function setWorkspaceDefault(uuid, value) {
    if (!uuid) return;
    const map = getWorkspaceMap();
    map[uuid] = value;
    _sessionState.delete(uuid);
    setWorkspaceMap(map);
  }

  const _sessionState = new Map();
  let _savedMap = getWorkspaceMap();

  function onSavedDefaults() {
    const map = getWorkspaceMap();
    for (const uuid of new Set([...Object.keys(map), ...Object.keys(_savedMap)])) {
      if (map[uuid] !== _savedMap[uuid]) _sessionState.delete(uuid);
    }
    _savedMap = map;
  }

  function getEffectiveState(uuid) {
    if (_sessionState.has(uuid)) return _sessionState.get(uuid);
    return getWorkspaceDefault(uuid);
  }

  function applyWorkspaceState(uuid) {
    // Do not reset the global preference while Zen is starting, or in Firefox.
    if (!uuid) return;
    const state = getEffectiveState(uuid);
    if (state === 1) {
      Services.prefs.setIntPref(PREF, 1);
    } else if (state === 2) {
      Services.prefs.setIntPref(PREF, 0);
    } else {
      Services.prefs.setIntPref(PREF, 3);
    }
    refreshAll();
  }

  let _lastWorkspaceId = null;

  // The preference is shared by every window, so only the window in front
  // applies its workspace's appearance, and applies it again whenever it comes
  // back to the front.
  function isFrontWindow() {
    const active = Services.focus.activeWindow;
    return active ? active === window : Services.wm.getMostRecentBrowserWindow() === window;
  }

  function onTabSelect() {
    const currentId = getActiveWorkspaceId();
    if (!currentId || !isFrontWindow()) return;
    if (currentId !== _lastWorkspaceId) {
      _lastWorkspaceId = currentId;
      applyWorkspaceState(currentId);
    }
  }

  function onWindowActivate() {
    const currentId = getActiveWorkspaceId();
    if (!currentId) return;
    _lastWorkspaceId = currentId;
    applyWorkspaceState(currentId);
  }

  function systemPrefersDark() {
    try { return window.matchMedia("(prefers-color-scheme: dark)").matches; }
    catch { return false; }
  }

  function getCurrentPref() {
    try { return Services.prefs.getIntPref(PREF, 3); }
    catch { return 3; }
  }

  function websitesAreDark() {
    const p = getCurrentPref();
    if (p === 0) return true;
    if (p === 1) return false;
    return systemPrefersDark();
  }

  function getState(lightSrc) {
    const dark   = websitesAreDark();
    const isAuto = getCurrentPref() === 3;
    return {
      src:     dark ? MOON_SRC : lightSrc,
      tooltip: dark ? "Switch to Light" : "Switch to Dark",
      next:    isAuto ? (dark ? 1 : 0) : 3,
    };
  }

  function refreshBtn(btn, lightSrc) {
    if (!btn) return;
    const s = getState(lightSrc);
    btn.setAttribute("tooltiptext", s.tooltip);
    btn.setAttribute("aria-label",  s.tooltip);
    const img = btn.querySelector(".toolbarbutton-icon");
    if (img) img.setAttribute("src", s.src);
  }

  const WS_OPTIONS = [
    { label: "Workspace: Auto",  value: 0, id: "zen-ws-item-auto"  },
    { label: "Workspace: Dark",  value: 2, id: "zen-ws-item-dark"  },
    { label: "Workspace: Light", value: 1, id: "zen-ws-item-light" },
  ];

  function setupContextMenu(btn) {
    if (!btn || document.getElementById("zen-ws-sep")) return;
    const toolbarCtx = document.getElementById("toolbar-context-menu");
    if (!toolbarCtx) return;

    const sep = document.createXULElement("menuseparator");
    sep.id = "zen-ws-sep";
    sep.hidden = true;
    toolbarCtx.appendChild(sep);

    for (const opt of WS_OPTIONS) {
      const item = document.createXULElement("menuitem");
      item.id = opt.id;
      item.setAttribute("label", opt.label);
      item.setAttribute("type", "radio");
      item.setAttribute("name", "zen-ws-appearance");
      item.hidden = true;
      item.addEventListener("command", () => {
        const uuid = getActiveWorkspaceId();
        setWorkspaceDefault(uuid, opt.value);
        applyWorkspaceState(uuid);
      });
      toolbarCtx.appendChild(item);
    }

    let _fromOurBtn = false;
    btn.addEventListener("contextmenu", () => { _fromOurBtn = true; }, true);

    toolbarCtx.addEventListener("popupshowing", () => {
      const show = _fromOurBtn;
      _fromOurBtn = false;
      document.getElementById("zen-ws-sep").hidden = !show;
      const uuid    = getActiveWorkspaceId();
      const current = getWorkspaceDefault(uuid);
      for (const opt of WS_OPTIONS) {
        const item = document.getElementById(opt.id);
        item.hidden = !show;
        // Menus treat any checked attribute as checked, even checked="false".
        if (show) {
          if (current === opt.value) item.setAttribute("checked", "true");
          else item.removeAttribute("checked");
        }
      }
    });
  }

  function refreshAll() {
    UC_API.Windows.forEach(doc => {
      refreshBtn(doc.getElementById(WIDGET_ID), SUN_SRC);
    });
  }

  function toggle() {
    const uuid = getActiveWorkspaceId();
    const s = getState(SUN_SRC);
    Services.prefs.setIntPref(PREF, s.next);
    if (uuid) {
      const sessionVal = s.next === 1 ? 1 : s.next === 0 ? 2 : 0;
      _sessionState.set(uuid, sessionVal);
    }
    refreshAll();
  }

  function init() {
    if (!window.UC_API) { window.setTimeout(init, 500); return; }

    // If the script runs a second time in the same window, keep the first copy,
    // so the button, its menu and workspace tracking share one state.
    if (window.__zenSiteAppearanceToggle) return;
    window.__zenSiteAppearanceToggle = { toggle };
    // The widget registry is shared by all browser windows.
    if (!CustomizableUI.getWidget(WIDGET_ID)?.source) {

      UC_API.Utils.createWidget({
        id:        WIDGET_ID,
        type:      "toolbarbutton",
        label:     "Website Appearance",
        tooltip:   "Toggle Website Appearance",
        allEvents: false,
        callback: function (event) {
          const win = event.target.ownerDocument.defaultView;
          win.__zenSiteAppearanceToggle?.toggle();
        },
      });

    }

    UC_API.Runtime.startupFinished().then(() => {
      const btn = document.getElementById(WIDGET_ID);
      // Draw the icon now: workspace tracking only refreshes it once Zen
      // reports a workspace, which never happens outside Zen.
      refreshAll();
      startWorkspaceTracking();
      setupContextMenu(btn);
    });
  }

  if (document.readyState === "complete") {
    init();
  } else {
    window.addEventListener("load", init, { once: true });
  }

})();
