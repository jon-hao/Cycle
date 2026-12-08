window.CycleState = {
  country: (function () {
    const raw = localStorage.getItem("cycle-country") || "US";
    if (raw === "GLOBAL" || (raw !== "US" && raw !== "CN")) {
      localStorage.setItem("cycle-country", "US");
      return "US";
    }
    return raw;
  })(),
  lang: (function () {
    const raw = localStorage.getItem("cycle-lang") || "zh";
    if (raw === "zh-Hans" || raw === "zh-CN") return "zh";
    if (raw === "zh-Hant" || raw === "zh-TW") return "zh-TW";
    if (raw === "en" || raw === "zh" || raw === "zh-TW") return raw;
    return "zh";
  })(),
  theme: localStorage.getItem("cycle-theme") || "light",
  page: "data",
  autoRefresh: false,
};

/** 只保留国家 / 语言 / 主题 / 登录会话；清掉历史杂项 */
(function scrubLocalStorage() {
  const keep = new Set([
    "cycle-country",
    "cycle-lang",
    "cycle-theme",
    "cycle-token",
    "cycle-email",
    "cycle-relations-pins",
    "cycle-page",
    "cycle-llm-cache-epoch",
    "cycle-llm-autoload",
  ]);
  try {
    const drop = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf("cycle") === 0 && !keep.has(k)) drop.push(k);
    }
    drop.forEach((k) => localStorage.removeItem(k));
  } catch (_) {}
})();

window.CycleUI = {
  openModal(html) {
    const modal = document.getElementById("modal");
    const sheet = document.getElementById("sheet");
    sheet.className = "sheet";
    sheet.innerHTML = html;
    modal.classList.remove("agent-modal");
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.documentElement.classList.add("modal-open");
    sheet.querySelectorAll("[data-close]").forEach((b) => {
      b.addEventListener("click", () => window.CycleUI.closeModal());
    });
  },
  setModalLoading(on, text) {
    const sheet = document.getElementById("sheet");
    if (!sheet || sheet.classList.contains("agent-sheet")) return;
    sheet.classList.toggle("is-loading", !!on);
    if (on) {
      let mask = sheet.querySelector(".sheet-loading-mask");
      if (!mask) {
        mask = document.createElement("div");
        mask.className = "sheet-loading-mask";
        mask.innerHTML = `<div class="sheet-loading-pill"></div>`;
        sheet.appendChild(mask);
      }
      const pill = mask.querySelector(".sheet-loading-pill");
      if (pill) pill.textContent = text || window.t("loading");
    } else {
      const mask = sheet.querySelector(".sheet-loading-mask");
      if (mask) mask.remove();
    }
  },
  closeModal() {
    if (modalHasAgent()) {
      window.CycleAgent.close();
      return;
    }
    const modal = document.getElementById("modal");
    const sheet = document.getElementById("sheet");
    const ae = document.activeElement;
    if (ae && modal.contains(ae) && typeof ae.blur === "function") ae.blur();
    if (sheet) {
      sheet.classList.remove("is-loading");
      const mask = sheet.querySelector(".sheet-loading-mask");
      if (mask) mask.remove();
    }
    modal.classList.remove("open", "agent-modal");
    modal.setAttribute("aria-hidden", "true");
    document.documentElement.classList.remove("modal-open");
  },
};

function modalHasAgent() {
  const sheet = document.getElementById("sheet");
  return sheet && sheet.classList.contains("agent-sheet");
}

/** 方形自定义下拉 */
window.CycleSelect = (function () {
  function mount(root, options, value, onChange) {
    root.classList.add("sq-select");
    root.innerHTML = "";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sq-select-btn";
    btn.setAttribute("aria-haspopup", "listbox");
    const list = document.createElement("div");
    list.className = "sq-select-list";
    list.setAttribute("role", "listbox");
    list.hidden = true;

    function labelHtml(opt) {
      if (!opt) return "";
      const flag = opt.flag ? `<span class="flag">${opt.flag}</span>` : "";
      return `${flag}<span class="opt-text">${opt.label}</span>`;
    }

    function labelOf(v) {
      const opt = options.find((o) => o.value === v);
      return labelHtml(opt) || v;
    }

    function setValue(v, silent) {
      root.dataset.value = v;
      btn.innerHTML = `<span class="sq-label">${labelOf(v)}</span><span class="sq-caret" aria-hidden="true"></span>`;
      list.querySelectorAll(".sq-option").forEach((el) => {
        el.classList.toggle("active", el.dataset.value === v);
      });
      if (!silent && typeof onChange === "function") onChange(v);
    }

    options.forEach((opt) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "sq-option";
      item.dataset.value = opt.value;
      item.setAttribute("role", "option");
      item.innerHTML = labelHtml(opt);
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        list.hidden = true;
        root.classList.remove("open");
        setValue(opt.value);
      });
      list.appendChild(item);
    });

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      document.querySelectorAll(".sq-select.open").forEach((el) => {
        if (el !== root) {
          el.classList.remove("open");
          const l = el.querySelector(".sq-select-list");
          if (l) l.hidden = true;
        }
      });
      const open = list.hidden;
      list.hidden = !open;
      root.classList.toggle("open", open);
    });

    root.appendChild(btn);
    root.appendChild(list);
    setValue(value, true);

    return {
      setValue: (v) => setValue(v, true),
      setDisabled(disabled) {
        const on = !!disabled;
        root.classList.toggle("is-disabled", on);
        btn.disabled = on;
        if (on) {
          list.hidden = true;
          root.classList.remove("open");
        }
      },
      refresh(opts, v) {
        options = opts;
        list.innerHTML = "";
        options.forEach((opt) => {
          const item = document.createElement("button");
          item.type = "button";
          item.className = "sq-option";
          item.dataset.value = opt.value;
          item.setAttribute("role", "option");
          item.innerHTML = labelHtml(opt);
          item.addEventListener("click", (e) => {
            e.stopPropagation();
            list.hidden = true;
            root.classList.remove("open");
            setValue(opt.value);
          });
          list.appendChild(item);
        });
        setValue(v != null ? v : root.dataset.value, true);
      },
    };
  }

  document.addEventListener("click", () => {
    document.querySelectorAll(".sq-select.open").forEach((el) => {
      el.classList.remove("open");
      const l = el.querySelector(".sq-select-list");
      if (l) l.hidden = true;
    });
  });

  return { mount };
})();

(function () {
  const els = {
    loginView: document.getElementById("loginView"),
    loginForm: document.getElementById("loginForm"),
    loginEmail: document.getElementById("loginEmail"),
    loginPassword: document.getElementById("loginPassword"),
    loginBtn: document.getElementById("loginBtn"),
    loginErr: document.getElementById("loginErr"),
    showPwdForm: document.getElementById("showPwdForm"),
    pwdForm: document.getElementById("pwdForm"),
    pwdEmail: document.getElementById("pwdEmail"),
    pwdCurrent: document.getElementById("pwdCurrent"),
    pwdNew: document.getElementById("pwdNew"),
    pwdConfirm: document.getElementById("pwdConfirm"),
    pwdSave: document.getElementById("pwdSave"),
    pwdErr: document.getElementById("pwdErr"),
    backToLogin: document.getElementById("backToLogin"),
    loginLang: document.getElementById("loginLangSelect"),
    appShell: document.getElementById("appShell"),
    lang: document.getElementById("langSelect"),
    themeBtn: document.getElementById("themeBtn"),
    main: document.getElementById("main"),
    modal: document.getElementById("modal"),
    footer: document.getElementById("siteFooter"),
    indicator: document.getElementById("navIndicator"),
    refreshFab: document.getElementById("refreshFab"),
    modelFab: document.getElementById("modelFab"),
    modelFabLabel: document.getElementById("modelFabLabel"),
    modelFabRing: document.getElementById("modelFabRing"),
  };

  let langCtl = null;
  let loginLangCtl = null;
  let autoTimer = null;
  let appReady = false;
  // 自动刷新：每 5 分钟；宽屏 force 刷三栏，窄屏 force 刷当前页
  const AUTO_MS = 5 * 60 * 1000;

  function langOptions() {
    return [
      { value: "zh", label: "简体中文" },
      { value: "zh-TW", label: "繁體中文" },
      { value: "en", label: "English" },
    ];
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", window.CycleState.theme);
    if (els.themeBtn) {
      els.themeBtn.title =
        window.CycleState.theme === "dark" ? "Light" : "Dark";
    }
  }

  function setLang(v, opts) {
    const next = v || "zh";
    window.CycleState.lang = next;
    localStorage.setItem("cycle-lang", next);
    applyLang({ softPage: !!(opts && opts.softPage) });
  }

  function applyLang(opts) {
    const lang = window.CycleState.lang;
    document.documentElement.lang =
      lang === "zh-TW" ? "zh-TW" : lang === "en" ? "en" : "zh-CN";
    document.querySelectorAll("[data-i18n]").forEach((node) => {
      node.textContent = window.t(node.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-title]").forEach((node) => {
      const title = window.t(node.getAttribute("data-i18n-title"));
      node.title = title;
      node.setAttribute("aria-label", title);
    });
    if (langCtl) {
      langCtl.refresh(langOptions(), window.CycleState.lang);
    }
    if (loginLangCtl) {
      loginLangCtl.refresh(langOptions(), window.CycleState.lang);
    }
    if (appReady) {
      paintRefreshFab();
      moveIndicator(false);
      if (opts && opts.softPage) {
        renderPage(false, { soft: true });
      }
    }
  }

  function paintRefreshFab() {
    if (!els.refreshFab) return;
    const on = !!window.CycleState.autoRefresh;
    els.refreshFab.dataset.on = on ? "1" : "0";
    els.refreshFab.setAttribute("aria-pressed", on ? "true" : "false");
    const title = on
      ? window.t("autoRefreshOn") + " · " + window.t("autoRefreshHint")
      : window.t("autoRefreshOff") + " · " + window.t("autoRefreshHint");
    els.refreshFab.title = title;
    els.refreshFab.setAttribute("aria-label", title);
  }

  function setAutoRefresh(on) {
    window.CycleState.autoRefresh = !!on;
    paintRefreshFab();
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    if (window.CycleState.autoRefresh) {
      autoTimer = setInterval(() => {
        if (document.hidden) return;
        renderPage(false, { force: true });
      }, AUTO_MS);
    }
  }

  function wireRefreshFab() {
    if (!els.refreshFab) return;
    els.refreshFab.addEventListener("click", () => {
      setAutoRefresh(!window.CycleState.autoRefresh);
    });
    paintRefreshFab();
  }

  function wireLongPressCopy() {
    let timer = null;
    let startX = 0;
    let startY = 0;
    const CLEAR_MS = 520;

    function clear() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function textFrom(el) {
      if (!el) return "";
      if (el.closest("input, textarea, button, a, .sq-select, canvas, .rel-drag")) {
        return "";
      }
      const t = (el.innerText || el.textContent || "").trim();
      return t.length > 1 ? t : "";
    }

    async function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.left = "-9999px";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
      } catch (_) {}
    }

    document.addEventListener(
      "touchstart",
      (e) => {
        clear();
        if (!e.touches || e.touches.length !== 1) return;
        const t = e.touches[0];
        startX = t.clientX;
        startY = t.clientY;
        const el = e.target;
        const text = textFrom(el.nodeType === 3 ? el.parentElement : el);
        if (!text) return;
        timer = setTimeout(() => {
          copyText(text);
        }, CLEAR_MS);
      },
      { passive: true }
    );
    document.addEventListener(
      "touchmove",
      (e) => {
        if (!timer || !e.touches || !e.touches[0]) return;
        const t = e.touches[0];
        if (Math.abs(t.clientX - startX) > 10 || Math.abs(t.clientY - startY) > 10) {
          clear();
        }
      },
      { passive: true }
    );
    document.addEventListener("touchend", clear, { passive: true });
    document.addEventListener("touchcancel", clear, { passive: true });
  }

  function moveIndicator(animate) {
    const active = document.querySelector(".nav-btn.active");
    if (!active || !els.indicator) return;
    const pill = active.parentElement;
    const pr = pill.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    els.indicator.style.width = ar.width + "px";
    els.indicator.style.transform = `translateX(${ar.left - pr.left}px)`;
    els.indicator.classList.toggle("no-anim", !animate);
  }

  let pageRenderSeq = 0;
  const VALID_PAGES = ["data", "relations", "insight"];
  const WIDE_MQ = window.matchMedia("(min-width: 1441px)");

  function isWideLayout() {
    return WIDE_MQ.matches;
  }

  function resolvePageFromHash() {
    const h = (location.hash || "").replace(/^#/, "");
    if (VALID_PAGES.includes(h)) return h;
    if (h === "news" || h === "calendar") return "insight";
    try {
      const saved = localStorage.getItem("cycle-page");
      if (VALID_PAGES.includes(saved)) return saved;
    } catch (_) {}
    return "data";
  }

  function persistPage(page) {
    try {
      localStorage.setItem("cycle-page", page);
    } catch (_) {}
  }

  function paintModelFab(st) {
    if (!els.modelFab) return;
    const status = (st && st.status) || "idle";
    els.modelFab.dataset.status = status;
    const pct = Math.round(((st && st.progress) || 0) * 100);
    if (els.modelFabRing) {
      els.modelFabRing.style.setProperty(
        "--p",
        String((st && st.progress) || 0)
      );
    }
    if (els.modelFabLabel) els.modelFabLabel.textContent = "AI";
    if (status === "ready") {
      els.modelFab.title = window.t("modelReady");
    } else if (status === "downloading") {
      els.modelFab.title =
        window.t("modelDownloading") +
        " " +
        pct +
        "%" +
        (st && st.text ? " · " + st.text : "");
    } else if (status === "error") {
      els.modelFab.title =
        window.t("modelError") + (st && st.text ? ": " + st.text : "");
    } else {
      els.modelFab.title = window.t("modelDownload");
    }
  }

  function wireModelFab() {
    if (!els.modelFab || els.modelFab.dataset.wired) return;
    els.modelFab.dataset.wired = "1";
    if (window.CycleLLM && window.CycleLLM.onState) {
      window.CycleLLM.onState(paintModelFab);
    }
    paintModelFab(
      window.CycleLLM && window.CycleLLM.getStatus
        ? window.CycleLLM.getStatus()
        : { status: "idle" }
    );
    els.modelFab.addEventListener("click", (ev) => {
      if (ev) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      const st =
        window.CycleLLM && window.CycleLLM.getStatus
          ? window.CycleLLM.getStatus()
          : { status: "idle" };
      // idle / error：拉起下载；downloading：不打断
      // ready：ensureEngine 幂等；若引擎被系统回收则从 Cache 重建（进度条可能再走一遍，但不是重新下包）
      if (
        st.status !== "ready" &&
        st.status !== "downloading" &&
        window.CycleLLM &&
        window.CycleLLM.startDownload
      ) {
        Promise.resolve(window.CycleLLM.startDownload()).catch((e) => {
          console.warn("[Cycle] model download", e);
        });
      } else if (
        st.status === "ready" &&
        window.CycleLLM &&
        window.CycleLLM.ensureEngine
      ) {
        Promise.resolve(window.CycleLLM.ensureEngine()).catch((e) => {
          console.warn("[Cycle] engine ensure", e);
        });
      }
      // 始终打开 Agent（下载中也可进面板看状态）
      try {
        if (window.CycleAgent && typeof window.CycleAgent.open === "function") {
          window.CycleAgent.open();
        } else {
          console.warn("[Cycle] CycleAgent.open missing");
        }
      } catch (e) {
        console.warn("[Cycle] open agent", e);
      }
    });
  }

  async function renderWide(opts) {
    els.main.classList.add("is-wide");
    els.main.innerHTML = `
      <div class="wide-grid">
        <section class="wide-pane page-loading" id="pane-data" data-pane="data"></section>
        <section class="wide-pane page-loading" id="pane-relations" data-pane="relations"></section>
        <section class="wide-pane page-loading" id="pane-insight" data-pane="insight"></section>
      </div>`;
    const panes = {
      data: document.getElementById("pane-data"),
      relations: document.getElementById("pane-relations"),
      insight: document.getElementById("pane-insight"),
    };
    // 先见闻/数据，关系稍后半拍，降低同域并发把 news 挤掉的概率
    const runPane = async (page, delayMs) => {
      const view = window.CyclePages[page];
      const pane = panes[page];
      if (!view || !view.render || !pane) return;
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      try {
        await view.render(pane, opts || {});
      } catch (e) {
        console.warn("[Cycle] wide pane", page, e);
        const msg = String(e && e.message ? e.message : e);
        pane.innerHTML = `<button type="button" class="empty empty-retry" data-page-retry="${page}">${window.t(
          "loadError"
        )}<br/><span class="tiny">${msg
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")}</span></button>`;
      } finally {
        pane.classList.remove("page-loading");
      }
    };
    await Promise.all([
      runPane("data", 0),
      runPane("insight", 0),
      runPane("relations", 120),
    ]);
    els.main.querySelectorAll("[data-page-retry]").forEach((btn) => {
      btn.addEventListener("click", () => renderPage(false, { force: true }));
    });
  }

  async function renderPage(withFx, opts) {
    const seq = ++pageRenderSeq;
    const page = window.CycleState.page;
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.page === page);
    });
    moveIndicator(true);

    if (withFx && !isWideLayout()) {
      els.main.classList.remove("page-enter");
      els.main.classList.add("page-exit");
      await new Promise((r) => setTimeout(r, 160));
      if (seq !== pageRenderSeq) return;
    }

    els.main.classList.remove("page-exit");
    els.main.classList.add("page-enter");

    if (isWideLayout()) {
      try {
        await renderWide(opts || {});
      } catch (e) {
        console.warn("[Cycle] wide render", e);
      }
      return;
    }

    els.main.classList.remove("is-wide");
    const view = window.CyclePages[page];
    if (view && view.render) {
      try {
        await view.render(els.main, opts || {});
      } catch (e) {
        console.warn("[Cycle] page render", page, e);
        if (seq === pageRenderSeq) {
          const msg = String(e && e.message ? e.message : e);
          els.main.innerHTML =
            `<button type="button" class="empty empty-retry" data-page-retry>${window.t("loadError")}<br/><span class="tiny">${msg
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")}</span></button>`;
          const retry = els.main.querySelector("[data-page-retry]");
          if (retry) {
            retry.addEventListener("click", () =>
              renderPage(false, { force: true })
            );
          }
        }
      }
    }
  }

  function setPage(page) {
    if (window.CycleState.page === page) return;
    window.CycleState.page = page;
    persistPage(page);
    if (location.hash.replace(/^#/, "") !== page) {
      location.hash = page;
    }
    // footer 切换复用内存，不重复拉网；自动刷新 / 换国家才 force
    renderPage(true, { soft: true });
  }

  function wirePwdToggles(root) {
    (root || document).querySelectorAll("[data-pwd-toggle]").forEach((btn) => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = "1";
      btn.addEventListener("click", () => {
        const wrap = btn.closest(".pwd-wrap");
        const input = wrap && wrap.querySelector("input");
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        const eyeShow = btn.querySelector(".pwd-eye-show");
        const eyeHide = btn.querySelector(".pwd-eye-hide");
        if (eyeShow) eyeShow.hidden = show;
        if (eyeHide) eyeHide.hidden = !show;
        btn.setAttribute(
          "aria-label",
          show ? window.t("hidePassword") : window.t("showPassword")
        );
      });
    });
  }

  function showLoginCard() {
    if (els.loginForm) els.loginForm.hidden = false;
    if (els.pwdForm) els.pwdForm.hidden = true;
    if (els.pwdErr) els.pwdErr.textContent = "";
  }

  function showPwdCard() {
    if (els.loginForm) els.loginForm.hidden = true;
    if (els.pwdForm) els.pwdForm.hidden = false;
    if (els.loginErr) els.loginErr.textContent = "";
    if (els.pwdEmail && els.loginEmail && !els.pwdEmail.value) {
      els.pwdEmail.value = els.loginEmail.value;
    }
  }

  function wire() {
    langCtl = window.CycleSelect.mount(
      els.lang,
      langOptions(),
      window.CycleState.lang,
      (v) => setLang(v, { softPage: true })
    );

    els.themeBtn.addEventListener("click", () => {
      window.CycleState.theme =
        window.CycleState.theme === "dark" ? "light" : "dark";
      localStorage.setItem("cycle-theme", window.CycleState.theme);
      applyTheme();
    });

    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.addEventListener("click", () => setPage(b.dataset.page));
    });

    els.modal.addEventListener("click", (e) => {
      if (e.target === els.modal) window.CycleUI.closeModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") window.CycleUI.closeModal();
    });

    window.addEventListener("hashchange", () => {
      const page = resolvePageFromHash();
      if (window.CycleState.page !== page) {
        window.CycleState.page = page;
        persistPage(page);
        renderPage(true, { soft: true });
      }
    });

    window.addEventListener("resize", () => moveIndicator(false));

    const onWideChange = () => {
      if (!appReady) return;
      renderPage(false, { soft: true });
    };
    if (WIDE_MQ.addEventListener) {
      WIDE_MQ.addEventListener("change", onWideChange);
    } else if (WIDE_MQ.addListener) {
      WIDE_MQ.addListener(onWideChange);
    }

    document.addEventListener(
      "touchmove",
      (e) => {
        if (document.documentElement.classList.contains("modal-open")) {
          if (!e.target.closest(".sheet")) e.preventDefault();
          return;
        }
        if (
          !e.target.closest(".site-main") &&
          !e.target.closest(".wide-pane") &&
          !e.target.closest(".sheet")
        ) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
  }

  function showLogin() {
    if (els.loginView) els.loginView.hidden = false;
    if (els.appShell) els.appShell.hidden = true;
  }

  function showApp() {
    if (els.loginView) els.loginView.hidden = true;
    if (els.appShell) els.appShell.hidden = false;
  }

  async function enterApp() {
    showApp();
    if (!appReady) {
      applyTheme();
      wire();
      wireRefreshFab();
      wireModelFab();
      wireLongPressCopy();
      appReady = true;
    }
    applyLang();

    // 进页稍后静默加载模型，避免和首屏 HApi（关系/见闻）抢连接
    const bootModel = () => {
      if (window.CycleLLM && window.CycleLLM.autoload) {
        Promise.resolve(window.CycleLLM.autoload()).catch((e) => {
          console.warn("[Cycle] model autoload", e);
        });
      } else if (window.CycleLLM && window.CycleLLM.resumeIfNeeded) {
        window.CycleLLM.resumeIfNeeded();
      }
    };
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(bootModel, { timeout: 2500 });
    } else {
      setTimeout(bootModel, 1500);
    }
    paintModelFab(
      window.CycleLLM && window.CycleLLM.getStatus
        ? window.CycleLLM.getStatus()
        : { status: "idle" }
    );

    // 刷新后回到上次页面（hash 优先，其次 localStorage）
    const page = resolvePageFromHash();
    window.CycleState.page = page;
    persistPage(page);
    if (location.hash.replace(/^#/, "") !== page) {
      location.hash = page;
    }

    await renderPage(false);
    if (window.CycleBoard && window.CycleBoard.warmInBackground) {
      window.CycleBoard.warmInBackground();
    }
    requestAnimationFrame(() => moveIndicator(false));
  }

  async function init() {
    applyTheme();
    wirePwdToggles(document);
    if (els.loginLang) {
      loginLangCtl = window.CycleSelect.mount(
        els.loginLang,
        langOptions(),
        window.CycleState.lang,
        (v) => setLang(v)
      );
    }
    applyLang();
    showLoginCard();

    if (els.showPwdForm) {
      els.showPwdForm.addEventListener("click", showPwdCard);
    }
    if (els.backToLogin) {
      els.backToLogin.addEventListener("click", showLoginCard);
    }

    if (els.loginForm) {
      els.loginForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (!els.loginBtn) return;
        els.loginErr.textContent = "";
        els.loginBtn.disabled = true;
        try {
          await window.CycleAPI.login(
            els.loginEmail.value.trim(),
            els.loginPassword.value
          );
          await enterApp();
        } catch (err) {
          els.loginErr.textContent = String(err.message || err);
        } finally {
          els.loginBtn.disabled = false;
        }
      });
    }

    if (els.pwdForm) {
      els.pwdForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        if (!els.pwdSave) return;
        els.pwdErr.textContent = "";
        const email = els.pwdEmail.value.trim();
        const cur = els.pwdCurrent.value;
        const next = els.pwdNew.value;
        const conf = els.pwdConfirm.value;
        if (next.length < 8) {
          els.pwdErr.textContent = window.t("passwordTooShort");
          return;
        }
        if (next !== conf) {
          els.pwdErr.textContent = window.t("passwordMismatch");
          return;
        }
        els.pwdSave.disabled = true;
        try {
          await window.CycleAPI.changePassword(email, cur, next);
          els.pwdErr.textContent = window.t("passwordChanged");
          els.pwdCurrent.value = "";
          els.pwdNew.value = "";
          els.pwdConfirm.value = "";
          if (els.loginEmail) els.loginEmail.value = email;
          setTimeout(showLoginCard, 800);
        } catch (err) {
          els.pwdErr.textContent = String(err.message || err);
        } finally {
          els.pwdSave.disabled = false;
        }
      });
    }

    if (window.CycleAPI.getToken()) {
      showApp();
      const sess = await window.CycleAPI.check();
      if (!sess) {
        showLogin();
        return;
      }
      await enterApp();
      return;
    }
    showLogin();
  }

  init().catch((err) => {
    showLogin();
    if (els.loginErr) {
      els.loginErr.textContent = String(err && err.message ? err.message : err);
    }
  });
})();
