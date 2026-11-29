/* ==========================================================================
   VEXORA LABS — Live TV Web Player Controller
   Fully wired to live-tv.html layout + Google Apps Script API + HLS.js
   ========================================================================== */
(function () {
  "use strict";

  /**
   * Paste your permanent Google Apps Script Web App URL ending with /exec:
   *   "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
   *
   * Note: Do NOT use the temporary "script.googleusercontent.com/macros/echo?..." link
   * because its user_content_key expires. Until you paste your /exec URL (or if the
   * API is unreachable), the built-in Sri Lankan channel list works automatically.
   */
  var API_URL = "PASTE_YOUR_APPS_SCRIPT_EXEC_URL_HERE";

  var LOGO_PATH = "assets/images/channels/";
  var FAV_STORAGE_KEY = "vexora_live_tv_favs_v1";

  // Built-in Sri Lankan channels matching VEXORA_LIVE_TV_DATABASE
  var FALLBACK_CHANNELS = [
    { id: "derana", name: "Derana TV", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/derana/stream_0/index.m3u8", status: "ACTIVE", order: 1 },
    { id: "itn", name: "ITN", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/itn/stream_0/index.m3u8", status: "ACTIVE", order: 2 },
    { id: "rupavahini", name: "Rupavahini", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/rupavahini/stream_0/index.m3u8", status: "ACTIVE", order: 3 },
    { id: "hiru", name: "Hiru TV", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/hiru/stream_0/index.m3u8", status: "ACTIVE", order: 4 },
    { id: "sirasa", name: "Sirasa TV", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/sirasa/stream_0/index.m3u8", status: "ACTIVE", order: 5 },
    { id: "siyatha", name: "Siyatha TV", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/siyatha/stream_0/index.m3u8", status: "ACTIVE", order: 6 },
    { id: "shakthi", name: "Shakthi TV", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/shakthi/stream_0/index.m3u8", status: "ACTIVE", order: 7 },
    { id: "verbum", name: "Verbum", category: "Sri Lankan", logo: "", stream: "https://video-eu1.streamerr.co/hls/scb80244b91/live.m3u8", status: "ACTIVE", order: 8 },
    { id: "vasantham", name: "Vasantham TV", category: "Sri Lankan", logo: "", stream: "https://str001.peotv.lk/ndrm/live/vasantham/stream_0/index.m3u8", status: "ACTIVE", order: 9 }
  ];

  // Channels that carry major Sri Lankan news bulletins (for the "News" filter tab)
  var NEWS_CHANNEL_IDS = ["derana", "hiru", "sirasa", "itn", "rupavahini", "siyatha", "shakthi"];

  var state = {
    channels: [],
    filtered: [],
    favorites: loadFavorites(),
    activeChannel: null,
    filter: "all",
    search: "",
    hls: null,
    retries: 0
  };

  var els = {};

  function toast(msg, type) {
    if (window.Vexora && typeof window.Vexora.toast === "function") {
      window.Vexora.toast(msg, type);
    }
  }

  function loadFavorites() {
    try {
      var raw = localStorage.getItem(FAV_STORAGE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(state.favorites));
    } catch (e) {}
  }

  function isFav(id) {
    return state.favorites.indexOf(id) !== -1;
  }

  function toggleFav(id) {
    var idx = state.favorites.indexOf(id);
    if (idx === -1) {
      state.favorites.push(id);
      toast("Added to favorites");
    } else {
      state.favorites.splice(idx, 1);
      toast("Removed from favorites");
    }
    saveFavorites();
    updateFavButton();
    applyFilters();
  }

  function cacheDOM() {
    els = {
      sourceStatus: document.getElementById("source-status"),
      statusText: document.getElementById("status-text"),
      quickSelect: document.getElementById("quick-channel-select"),
      nowChannelName: document.getElementById("now-channel-name"),
      qualityBadge: document.getElementById("quality-badge"),
      liveTag: document.getElementById("live-tag"),
      videoStage: document.getElementById("video-stage"),
      video: document.getElementById("live-video"),
      placeholder: document.getElementById("player-placeholder"),
      placeholderPlayBtn: document.getElementById("placeholder-play-btn"),
      loading: document.getElementById("player-loading"),
      loadingText: document.getElementById("player-loading-text"),
      errorBox: document.getElementById("player-error"),
      errorMessage: document.getElementById("player-error-message"),
      errorRetryBtn: document.getElementById("error-retry-btn"),
      errorNextBtn: document.getElementById("error-next-btn"),
      currentLogo: document.getElementById("current-channel-logo"),
      currentTitle: document.getElementById("current-channel-title"),
      currentSubtitle: document.getElementById("current-channel-subtitle"),
      qualitySelectWrap: document.getElementById("quality-select-wrap"),
      qualitySelect: document.getElementById("quality-select"),
      prevBtn: document.getElementById("prev-channel-btn"),
      nextBtn: document.getElementById("next-channel-btn"),
      favBtn: document.getElementById("fav-channel-btn"),
      reloadBtn: document.getElementById("reload-stream"),
      fullscreenBtn: document.getElementById("fullscreen-btn"),
      channelCount: document.getElementById("channel-count"),
      refreshBtn: document.getElementById("refresh-channels-btn"),
      searchInput: document.getElementById("channel-search"),
      filtersWrap: document.getElementById("channel-filters"),
      channelList: document.getElementById("channel-list")
    };
  }

  function bindEvents() {
    // Placeholder play button starts the first available channel
    if (els.placeholderPlayBtn) {
      els.placeholderPlayBtn.addEventListener("click", function () {
        var first = state.filtered[0] || state.channels[0];
        if (first) playChannel(first);
      });
    }

    // Quick dropdown selector
    if (els.quickSelect) {
      els.quickSelect.addEventListener("change", function (e) {
        var ch = findChannelById(e.target.value);
        if (ch) playChannel(ch);
      });
    }

    // Search input
    if (els.searchInput) {
      els.searchInput.addEventListener("input", function (e) {
        state.search = e.target.value.trim().toLowerCase();
        applyFilters();
      });
    }

    // Filter tabs (event delegation so dynamic tabs also work)
    if (els.filtersWrap) {
      els.filtersWrap.addEventListener("click", function (e) {
        var btn = e.target.closest(".channel-filter");
        if (!btn) return;
        state.filter = btn.getAttribute("data-filter") || "all";
        els.filtersWrap.querySelectorAll(".channel-filter").forEach(function (el) {
          el.classList.toggle("active", el === btn);
        });
        applyFilters();
      });
    }

    // Quality switcher
    if (els.qualitySelect) {
      els.qualitySelect.addEventListener("change", function (e) {
        if (!state.hls) return;
        var lvl = Number(e.target.value);
        state.hls.currentLevel = lvl;
        if (lvl === -1) {
          els.qualityBadge.textContent = "AUTO";
          toast("Quality set to Auto");
        } else if (state.hls.levels[lvl] && state.hls.levels[lvl].height) {
          els.qualityBadge.textContent = state.hls.levels[lvl].height + "p";
          toast("Switched to " + state.hls.levels[lvl].height + "p");
        }
      });
    }

    // Prev / Next / Favorite / Reload / Fullscreen / Refresh
    if (els.prevBtn) els.prevBtn.addEventListener("click", function () { switchChannel(-1); });
    if (els.nextBtn) els.nextBtn.addEventListener("click", function () { switchChannel(1); });

    if (els.favBtn) {
      els.favBtn.addEventListener("click", function () {
        if (!state.activeChannel) {
          toast("Select a channel first");
          return;
        }
        toggleFav(state.activeChannel.id);
      });
    }

    if (els.reloadBtn) {
      els.reloadBtn.addEventListener("click", function () {
        if (state.activeChannel) {
          toast("Reloading " + state.activeChannel.name + "…");
          playChannel(state.activeChannel);
        } else if (state.channels[0]) {
          playChannel(state.channels[0]);
        }
      });
    }

    if (els.errorRetryBtn) {
      els.errorRetryBtn.addEventListener("click", function () {
        if (state.activeChannel) playChannel(state.activeChannel);
      });
    }

    if (els.errorNextBtn) {
      els.errorNextBtn.addEventListener("click", function () {
        switchChannel(1);
      });
    }

    if (els.fullscreenBtn) {
      els.fullscreenBtn.addEventListener("click", toggleFullscreen);
    }

    if (els.refreshBtn) {
      els.refreshBtn.addEventListener("click", function () {
        els.refreshBtn.classList.add("spinning");
        loadChannels(true).finally(function () {
          setTimeout(function () {
            els.refreshBtn.classList.remove("spinning");
          }, 400);
        });
      });
    }

    // Native <video> playback state events
    els.video.addEventListener("playing", function () {
      hideLoading();
      hideError();
      els.liveTag.classList.add("is-playing");
    });

    els.video.addEventListener("canplay", function () {
      hideLoading();
    });

    els.video.addEventListener("timeupdate", function () {
      if (!els.loading.hidden) hideLoading();
    });

    els.video.addEventListener("waiting", function () {
      if (state.activeChannel && els.errorBox.hidden && els.placeholder.hidden) {
        showLoading("Buffering " + state.activeChannel.name + "…");
      }
    });

    // Update fullscreen button state
    document.addEventListener("fullscreenchange", updateFullscreenButton);
    document.addEventListener("webkitfullscreenchange", updateFullscreenButton);

    // Keyboard shortcuts
    document.addEventListener("keydown", function (e) {
      var tag = document.activeElement ? document.activeElement.tagName : "";
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        switchChannel(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        switchChannel(-1);
      } else if (e.key >= "1" && e.key <= "9") {
        var idx = Number(e.key) - 1;
        if (state.channels[idx]) playChannel(state.channels[idx]);
      } else if (e.key.toLowerCase() === "f") {
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "r") {
        if (state.activeChannel) playChannel(state.activeChannel);
      } else if (e.key.toLowerCase() === "m") {
        els.video.muted = !els.video.muted;
        toast(els.video.muted ? "Muted" : "Unmuted");
      }
    });
  }

  function hasConfiguredApiUrl() {
    var override = new URLSearchParams(window.location.search).get("api");
    var url = override || API_URL;
    return (
      url &&
      url.indexOf("PASTE_YOUR_APPS_SCRIPT_EXEC_URL_HERE") === -1 &&
      url.indexOf("http") === 0
    );
  }

  function getApiEndpoint() {
    var override = new URLSearchParams(window.location.search).get("api");
    var base = override || API_URL;
    var sep = base.indexOf("?") === -1 ? "?" : "&";
    return base + sep + "action=channels";
  }

  async function loadChannels(isRefresh) {
    setStatus("connecting", "Connecting to channel list…");

    if (!hasConfiguredApiUrl()) {
      onChannelsLoaded(FALLBACK_CHANNELS, false, isRefresh);
      return;
    }

    try {
      var res = await fetch(getApiEndpoint(), { redirect: "follow" });
      if (!res.ok) throw new Error("HTTP " + res.status);

      var data = await res.json();
      if (!data.success || !Array.isArray(data.channels)) {
        throw new Error(data.error || "Invalid API format");
      }

      var list = data.channels.length ? data.channels : FALLBACK_CHANNELS;
      onChannelsLoaded(list, true, isRefresh);
    } catch (err) {
      console.warn("Live TV API fetch failed, using built-in channels:", err);
      onChannelsLoaded(FALLBACK_CHANNELS, false, isRefresh);
    }
  }

  function onChannelsLoaded(list, fromApi, isRefresh) {
    state.channels = list.slice().sort(function (a, b) {
      return (Number(a.order) || 0) - (Number(b.order) || 0);
    });

    if (fromApi) {
      setStatus("online", state.channels.length + " channels live");
    } else {
      setStatus("fallback", state.channels.length + " channels ready");
    }

    populateQuickSelect();
    applyFilters();

    if (isRefresh) {
      toast("Channel list refreshed");
    }

    // If URL has ?channel=<id>, start that channel automatically
    var requestedId = new URLSearchParams(window.location.search).get("channel");
    if (requestedId && !state.activeChannel) {
      var found = findChannelById(requestedId);
      if (found) playChannel(found);
    }
  }

  function populateQuickSelect() {
    if (!els.quickSelect) return;
    els.quickSelect.innerHTML = '<option value="">Select a TV channel…</option>';
    state.channels.forEach(function (ch, idx) {
      var opt = document.createElement("option");
      opt.value = ch.id;
      opt.textContent = "CH " + padNum(idx + 1) + " — " + ch.name;
      els.quickSelect.appendChild(opt);
    });
    if (state.activeChannel) {
      els.quickSelect.value = state.activeChannel.id;
    }
  }

  function applyFilters() {
    var filter = state.filter;
    var q = state.search;

    state.filtered = state.channels.filter(function (ch) {
      var cat = String(ch.category || "").toLowerCase();
      var id = String(ch.id || "").toLowerCase();
      var name = String(ch.name || "").toLowerCase();

      var matchesFilter = true;
      if (filter === "local") {
        matchesFilter = cat.indexOf("sri") !== -1 || cat.indexOf("local") !== -1 || cat === "" || cat === "general";
      } else if (filter === "news") {
        matchesFilter = cat.indexOf("news") !== -1 || NEWS_CHANNEL_IDS.indexOf(id) !== -1;
      } else if (filter === "favorites") {
        matchesFilter = isFav(ch.id);
      } else if (filter !== "all") {
        matchesFilter = cat === filter.toLowerCase();
      }

      var matchesSearch =
        !q ||
        name.indexOf(q) !== -1 ||
        id.indexOf(q) !== -1 ||
        cat.indexOf(q) !== -1;

      return matchesFilter && matchesSearch;
    });

    renderChannelList();
  }

  function renderChannelList() {
    var count = state.filtered.length;
    els.channelCount.textContent = String(count);
    els.channelList.innerHTML = "";

    if (count === 0) {
      var empty = document.createElement("div");
      empty.className = "channel-empty";
      empty.innerHTML =
        '<i class="fa-solid fa-tv" style="font-size:20px;color:#6b7280"></i>' +
        "<span>" +
        (state.filter === "favorites"
          ? "No favorite channels yet. Tap the star icon on any channel."
          : "No channels match your search.") +
        "</span>";
      els.channelList.appendChild(empty);
      return;
    }

    state.filtered.forEach(function (ch) {
      var globalIdx = state.channels.indexOf(ch);
      var active = state.activeChannel && state.activeChannel.id === ch.id;
      var fav = isFav(ch.id);

      var item = document.createElement("div");
      item.className = "channel-item" + (active ? " active" : "");
      item.dataset.channelId = ch.id;

      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "channel-item-btn";
      btn.addEventListener("click", function () {
        playChannel(ch);
      });

      var logo = document.createElement("span");
      logo.className = "channel-item-logo";
      renderLogo(logo, ch);

      var meta = document.createElement("div");
      meta.className = "channel-item-meta";

      var nameEl = document.createElement("div");
      nameEl.className = "channel-item-name";
      nameEl.textContent = ch.name;

      var subEl = document.createElement("div");
      subEl.className = "channel-item-sub";
      subEl.innerHTML =
        '<span class="channel-item-num">CH ' + padNum(globalIdx + 1) + "</span>" +
        "<span>&bull;</span>" +
        "<span>" + escapeHtml(ch.category || "Sri Lankan") + "</span>";

      meta.appendChild(nameEl);
      meta.appendChild(subEl);

      var livePill = document.createElement("span");
      livePill.className = "channel-item-live";
      livePill.textContent = "LIVE";

      btn.appendChild(logo);
      btn.appendChild(meta);
      btn.appendChild(livePill);

      var favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = "channel-fav-btn" + (fav ? " is-fav" : "");
      favBtn.title = fav ? "Remove from favorites" : "Add to favorites";
      favBtn.setAttribute("aria-label", favBtn.title);
      favBtn.innerHTML = fav ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star"></i>';
      favBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        toggleFav(ch.id);
      });

      item.appendChild(btn);
      item.appendChild(favBtn);
      els.channelList.appendChild(item);
    });
  }

  function playChannel(channel) {
    if (!channel || !channel.stream) return;

    state.activeChannel = channel;
    state.retries = 0;

    var chIdx = state.channels.indexOf(channel);
    var chNum = "CH " + padNum(chIdx >= 0 ? chIdx + 1 : 1);

    // Update UI headers & controls
    els.nowChannelName.textContent = channel.name;
    els.currentTitle.textContent = channel.name;
    els.currentSubtitle.textContent = chNum + " • " + (channel.category || "Sri Lankan") + " • Live Stream";
    renderLogo(els.currentLogo, channel);
    updateFavButton();

    if (els.quickSelect && els.quickSelect.value !== channel.id) {
      els.quickSelect.value = channel.id;
    }

    // Highlight active channel card
    els.channelList.querySelectorAll(".channel-item").forEach(function (row) {
      row.classList.toggle("active", row.dataset.channelId === channel.id);
    });

    // Update URL query cleanly without page reload
    try {
      var u = new URL(window.location.href);
      u.searchParams.set("channel", channel.id);
      window.history.replaceState({}, "", u.toString());
    } catch (e) {}

    // Reset overlays & quality selector
    els.placeholder.hidden = true;
    hideError();
    showLoading("Connecting to " + channel.name + "…");
    resetQualityControls();

    // Cleanly tear down previous HLS instance
    if (state.hls) {
      state.hls.destroy();
      state.hls = null;
    }
    els.video.pause();
    els.video.removeAttribute("src");
    els.video.load();

    var streamUrl = channel.stream;

    if (window.Hls && window.Hls.isSupported()) {
      var hls = new window.Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30
      });

      state.hls = hls;
      hls.loadSource(streamUrl);
      hls.attachMedia(els.video);

      hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
        populateQualityControls(hls.levels);
        els.video.play().catch(function () {
          els.video.muted = true;
          els.video.play().catch(function () {});
          toast("Autoplay muted — click player to unmute");
        });
      });

      hls.on(window.Hls.Events.LEVEL_SWITCHED, function (_, data) {
        var lvl = hls.levels[data.level];
        if (lvl && lvl.height) {
          els.qualityBadge.textContent = lvl.height + "p";
          els.qualityBadge.hidden = false;
        }
      });

      hls.on(window.Hls.Events.ERROR, function (_, data) {
        if (!data.fatal) return;

        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && state.retries < 2) {
          state.retries += 1;
          showLoading("Reconnecting to " + channel.name + " (" + state.retries + "/2)…");
          hls.startLoad();
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          hls.destroy();
          state.hls = null;
          showError(
            channel.name + " could not be loaded right now. The stream source may be temporarily offline or geo-restricted."
          );
        }
      });
    } else if (els.video.canPlayType("application/vnd.apple.mpegurl")) {
      // Safari / iOS native HLS playback
      els.video.src = streamUrl;
      els.video.addEventListener(
        "error",
        function onNativeErr() {
          els.video.removeEventListener("error", onNativeErr);
          showError(channel.name + " stream failed to load on this device.");
        },
        { once: true }
      );
      els.video.play().catch(function () {
        els.video.muted = true;
        els.video.play().catch(function () {});
      });
    } else {
      showError("Your browser does not support HLS (.m3u8) live TV playback.");
    }
  }

  function switchChannel(step) {
    var list = state.filtered.length ? state.filtered : state.channels;
    if (!list.length) return;

    var curIdx = -1;
    for (var i = 0; i < list.length; i++) {
      if (state.activeChannel && list[i].id === state.activeChannel.id) {
        curIdx = i;
        break;
      }
    }
    var nextIdx = curIdx === -1 ? 0 : (curIdx + step + list.length) % list.length;
    playChannel(list[nextIdx]);
  }

  function resetQualityControls() {
    els.qualityBadge.hidden = true;
    els.qualityBadge.textContent = "AUTO";
    els.qualitySelectWrap.hidden = true;
    els.qualitySelect.innerHTML = '<option value="-1">Auto</option>';
  }

  function populateQualityControls(levels) {
    resetQualityControls();
    if (!levels || levels.length <= 1) {
      els.qualityBadge.textContent = levels && levels[0] && levels[0].height ? levels[0].height + "p" : "HD";
      els.qualityBadge.hidden = false;
      return;
    }

    levels.forEach(function (lvl, idx) {
      var opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = lvl.height ? lvl.height + "p" : "Quality " + (idx + 1);
      els.qualitySelect.appendChild(opt);
    });

    els.qualitySelectWrap.hidden = false;
    els.qualityBadge.hidden = false;
  }

  function toggleFullscreen() {
    var doc = document;
    var stage = els.videoStage;

    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) doc.exitFullscreen().catch(function () {});
      else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
      return;
    }

    if (stage.requestFullscreen) {
      stage.requestFullscreen().catch(function () {});
    } else if (stage.webkitRequestFullscreen) {
      stage.webkitRequestFullscreen();
    } else if (els.video.webkitEnterFullscreen) {
      els.video.webkitEnterFullscreen();
    }
  }

  function updateFullscreenButton() {
    var isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    els.fullscreenBtn.innerHTML = isFs
      ? '<i class="fa-solid fa-compress"></i><span>Exit</span>'
      : '<i class="fa-solid fa-expand"></i><span>Fullscreen</span>';
    els.fullscreenBtn.setAttribute("aria-label", isFs ? "Exit fullscreen" : "Enter fullscreen");
  }

  function updateFavButton() {
    if (!els.favBtn) return;
    var fav = state.activeChannel && isFav(state.activeChannel.id);
    els.favBtn.classList.toggle("is-fav", Boolean(fav));
    els.favBtn.innerHTML = fav ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star"></i>';
  }

  function findChannelById(id) {
    if (!id) return null;
    var needle = String(id).toLowerCase();
    for (var i = 0; i < state.channels.length; i++) {
      if (String(state.channels[i].id).toLowerCase() === needle) return state.channels[i];
    }
    return null;
  }

  function renderLogo(container, channel) {
    container.innerHTML = "";
    var src =
      channel.logo && String(channel.logo).trim()
        ? String(channel.logo).trim()
        : LOGO_PATH + encodeURIComponent(channel.id) + ".png";

    var img = document.createElement("img");
    img.src = src;
    img.alt = channel.name + " logo";
    img.loading = "lazy";
    img.addEventListener("error", function () {
      container.innerHTML = "";
      container.textContent = getInitials(channel.name);
    });
    container.appendChild(img);
  }

  function getInitials(name) {
    return String(name || "TV")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); })
      .join("");
  }

  function padNum(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function setStatus(mode, text) {
    els.sourceStatus.classList.remove("is-online", "is-fallback", "is-error");
    if (mode === "online") els.sourceStatus.classList.add("is-online");
    if (mode === "fallback") els.sourceStatus.classList.add("is-fallback");
    if (mode === "error") els.sourceStatus.classList.add("is-error");
    els.statusText.textContent = text;
  }

  function showLoading(msg) {
    els.loadingText.textContent = msg || "Loading stream…";
    els.loading.hidden = false;
  }

  function hideLoading() {
    els.loading.hidden = true;
  }

  function showError(msg) {
    hideLoading();
    els.liveTag.classList.remove("is-playing");
    els.errorMessage.textContent = msg || "Please try another channel.";
    els.errorBox.hidden = false;
  }

  function hideError() {
    els.errorBox.hidden = true;
  }

  function init() {
    cacheDOM();
    bindEvents();
    loadChannels(false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
