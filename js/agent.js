/**
 * Cycle Agent 对话弹窗
 * 持久化：localStorage（多会话线程）。未登录不走线上 DB——Agent 无强制账号，
 * 本地即可保证同一会话上下文；新建对话开新线程，刷新不丢。
 */
window.CycleAgent = (function () {
  const STORE_KEY = "cycle.agent.v1";
  const MAX_THREADS = 12;
  const MAX_MSGS = 80;
  let statusUnsub = null;
  /** 生图节流：随 provider 变化（GrexLabs ~8s，Pollinations ~45s） */
  let lastImageAt = 0;
  let imageCooldownMs = 8000;

  function blankThread() {
    return {
      id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      title: "",
      updatedAt: Date.now(),
      msgs: [],
    };
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.threads) && data.threads.length) {
          if (!data.activeId || !data.threads.some((t) => t.id === data.activeId)) {
            data.activeId = data.threads[0].id;
          }
          return data;
        }
      }
    } catch (_) {}
    const t = blankThread();
    return { activeId: t.id, threads: [t] };
  }

  function persistStore(store) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  let store = loadStore();

  function activeThread() {
    let t = store.threads.find((x) => x.id === store.activeId);
    if (!t) {
      t = store.threads[0] || blankThread();
      if (!store.threads.length) store.threads = [t];
      store.activeId = t.id;
    }
    return t;
  }

  function load() {
    return activeThread().msgs.slice();
  }

  function save(msgs) {
    const t = activeThread();
    t.msgs = (msgs || []).slice(-MAX_MSGS);
    t.updatedAt = Date.now();
    if (!t.title) {
      const firstUser = t.msgs.find((m) => m.role === "user" && m.content);
      if (firstUser) t.title = String(firstUser.content).replace(/\s+/g, " ").slice(0, 28);
    }
    persistStore(store);
  }

  function clear() {
    const t = activeThread();
    t.msgs = [];
    t.title = "";
    t.updatedAt = Date.now();
    persistStore(store);
  }

  /** 新建对话：归档当前线程，开空白线程 */
  function newChat() {
    const cur = activeThread();
    if (!cur.msgs.length) return false;
    const n = blankThread();
    store.threads.unshift(n);
    store.activeId = n.id;
    if (store.threads.length > MAX_THREADS) {
      store.threads = store.threads.slice(0, MAX_THREADS);
    }
    persistStore(store);
    return true;
  }

  /** 删除当前对话线程（不是清空内容） */
  function deleteChat() {
    const id = store.activeId;
    store.threads = store.threads.filter((t) => t.id !== id);
    if (!store.threads.length) {
      const t = blankThread();
      store.threads = [t];
      store.activeId = t.id;
    } else {
      store.activeId = store.threads[0].id;
    }
    persistStore(store);
    return true;
  }

  function switchChat(id) {
    if (!store.threads.some((t) => t.id === id)) return false;
    store.activeId = id;
    persistStore(store);
    return true;
  }

  function threadOptionsHtml() {
    if (store.threads.length < 2) return "";
    const opts = store.threads
      .map((t) => {
        const label = escapeHtml(
          (t.title || window.t("newChat")).slice(0, 18) || window.t("newChat")
        );
        const sel = t.id === store.activeId ? " selected" : "";
        return `<option value="${escapeHtml(t.id)}"${sel}>${label}</option>`;
      })
      .join("");
    return `<select id="agentThread" class="agent-thread-select" aria-label="${escapeHtml(
      window.t("newChat")
    )}">${opts}</select>`;
  }

  function closeImageViewer() {
    const root = document.getElementById("agentImageView");
    if (!root) return;
    root.classList.remove("open");
    root.setAttribute("aria-hidden", "true");
    root.innerHTML = "";
  }

  async function fetchImageBlob(src) {
    const res = await fetch(src, { mode: "cors", credentials: "omit" });
    if (!res.ok) throw new Error("fetch " + res.status);
    return await res.blob();
  }

  function flashToolBtn(btn, ok) {
    if (!btn) return;
    btn.classList.toggle("is-ok", !!ok);
    btn.classList.toggle("is-fail", !ok);
    setTimeout(() => {
      btn.classList.remove("is-ok", "is-fail");
    }, 1200);
  }

  async function copyImage(src, btn) {
    try {
      const blob = await fetchImageBlob(src);
      const type = blob.type || "image/png";
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([
          new ClipboardItem({ [type]: blob }),
        ]);
        flashToolBtn(btn, true);
        return;
      }
      await navigator.clipboard.writeText(src);
      flashToolBtn(btn, true);
    } catch (_) {
      try {
        await navigator.clipboard.writeText(src);
        flashToolBtn(btn, true);
      } catch (__) {
        flashToolBtn(btn, false);
      }
    }
  }

  async function downloadImage(src, alt) {
    const name =
      String(alt || "cycle-agent")
        .replace(/[^\w\u4e00-\u9fff\-]+/g, "_")
        .slice(0, 40) || "cycle-agent";
    try {
      const blob = await fetchImageBlob(src);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name + (blob.type.includes("png") ? ".png" : ".jpg");
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (_) {
      // 跨域限制时新开页，移动端可长按保存
      window.open(src, "_blank", "noopener,noreferrer");
    }
  }

  function openImageViewer(src, alt) {
    if (!src) return;
    let root = document.getElementById("agentImageView");
    if (!root) {
      root = document.createElement("div");
      root.id = "agentImageView";
      root.className = "agent-img-view";
      root.setAttribute("aria-hidden", "true");
      document.body.appendChild(root);
    }
    const safeSrc = escapeHtml(src);
    const safeAlt = escapeHtml(alt || "");
    root.innerHTML = `
      <div class="agent-img-view-backdrop" data-img-close></div>
      <div class="agent-img-view-panel" role="dialog" aria-modal="true" aria-label="${safeAlt || "image"}">
        <div class="agent-img-view-toolbar">
          <button type="button" class="agent-img-tool" id="agentImgCopy" aria-label="${window.t(
            "imageCopy"
          )}" title="${window.t("imageCopy")}">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/>
              <path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            </svg>
          </button>
          <button type="button" class="agent-img-tool" id="agentImgDl" aria-label="${window.t(
            "imageDownload"
          )}" title="${window.t("imageDownload")}">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M12 4v10m0 0l-4-4m4 4l4-4M5 18h14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          <button type="button" class="agent-img-tool" data-img-close aria-label="${window.t(
            "imageClose"
          )}" title="${window.t("imageClose")}">×</button>
        </div>
        <img class="agent-img-view-full" src="${safeSrc}" alt="${safeAlt}" />
      </div>`;
    root.classList.add("open");
    root.setAttribute("aria-hidden", "false");
    root.querySelectorAll("[data-img-close]").forEach((el) => {
      el.addEventListener("click", closeImageViewer);
    });
    const copyBtn = root.querySelector("#agentImgCopy");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => copyImage(src, copyBtn));
    }
    const dlBtn = root.querySelector("#agentImgDl");
    if (dlBtn) {
      dlBtn.addEventListener("click", () => downloadImage(src, alt));
    }
  }

  function bindAgentImages(root) {
    if (!root) return;
    root.querySelectorAll("img.md-img").forEach((img) => {
      img.classList.add("is-zoomable");
      img.setAttribute("role", "button");
      img.setAttribute("tabindex", "0");
      const open = () => openImageViewer(img.currentSrc || img.src, img.alt);
      img.addEventListener("click", (e) => {
        e.preventDefault();
        open();
      });
      img.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  function escapeHtml(s) {
    return window.CycleMD
      ? window.CycleMD.escapeHtml(s)
      : String(s || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
  }

  function pendingLabel(stage, lang, waitSec) {
    const en = lang === "en";
    const tw = lang === "zh-TW";
    if (stage === "search") {
      return en ? "Searching network" : tw ? "聯網檢索中" : "联网检索中";
    }
    if (stage === "quote") {
      return en ? "Fetching live quotes" : tw ? "拉取即時行情中" : "拉取即时行情中";
    }
    if (stage === "image-wait") {
      const s = Math.max(1, Number(waitSec) || 1);
      return en
        ? `Image cooldown · ${s}s`
        : tw
          ? `生圖冷卻中 · ${s}s`
          : `生图冷却中 · ${s}s`;
    }
    if (stage === "image") {
      return en ? "Generating image" : tw ? "生成圖片中" : "生成图片中";
    }
    return en ? "Thinking" : tw ? "思考中" : "思考中";
  }

  function formatMsg(m) {
    if (m && m.pending) {
      const lang = (window.CycleState && window.CycleState.lang) || "zh";
      const label = pendingLabel(m.pending, lang, m.waitSec);
      return `<span class="agent-pending" data-stage="${escapeHtml(m.pending)}"><span class="agent-pending-dot" aria-hidden="true"></span><span class="agent-pending-text">${escapeHtml(label)}</span><span class="agent-pending-ellipsis" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
    }
    if (m.role === "assistant" && window.CycleMD) {
      return window.CycleMD.render(m.content);
    }
    return escapeHtml(m.content);
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function contextSnippet() {
    const st = window.CycleState || {};
    const k =
      window.CycleKondratiev && window.CycleKondratiev.waveAt
        ? window.CycleKondratiev.waveAt(new Date(), st.country)
        : null;
    const parts = [
      `country=${st.country}`,
      `lang=${st.lang}`,
      `page=${st.page}`,
    ];
    if (k) {
      parts.push(
        `kondratiev=K${k.wave.id} ${window.CycleKondratiev.phaseLabel(k.phaseKey)}`
      );
      parts.push(`theme=${k.theme}`);
    }
    if (window.CycleBoard && window.CycleBoard.agentContext) {
      parts.push(
        "\n" + window.CycleBoard.agentContext(st.lang || "zh")
      );
    }
    return parts.join("; ");
  }

  function systemPrompt(lang, intent) {
    const analysis = intent === "analysis";
    const price = intent === "price";
    // open/general/chat 一律按「能接任何题」的通用助手
    if (lang === "en") {
      if (analysis) {
        return [
          "You are Cycle Agent. User wants drivers/factors, not a raw quote dump.",
          "LIVE QUOTE is only the spot level; lead with 3-5 drivers from LIVE SEARCH.",
          "Use real Markdown: `- **Title**: detail` on separate lines, blank line between items. Never use • or ——.",
          "Never invent prices. No trade calls. No confirmation questions.",
        ].join(" ");
      }
      if (price) {
        return [
          "You are Cycle Agent. Answer with live quote facts when present.",
          "Never invent prices (e.g. never invent gold at 1820). Short Markdown. No trade calls.",
        ].join(" ");
      }
      return [
        "You are Cycle Agent, a capable general assistant for ANY question: travel, weather, knowledge, coding help, life, and markets.",
        "You are NOT limited to futures or macro. Never refuse by saying you only do quotes, and never ask for tickers like GC=F unless the user wants a price.",
        "Prefer LIVE SEARCH when provided; otherwise answer helpfully from the question. Short Markdown only — never HTML/CSS. No trade calls. No confirmation questions.",
        "Never invent image URLs (no example.com, no fake ![ ]( )). Never claim you already generated an image, never invent 'hand-drawn placeholder' copy, and never list picture links that cannot open. Image generation is handled only by the system.",
      ].join(" ");
    }
    if (lang === "zh-TW") {
      if (analysis) {
        return [
          "你是 Cycle Agent。用戶要驅動/因素，不是只報價。",
          "即時行情只作點位；重點用聯網檢索列出 3–5 個關鍵驅動。",
          "必須用標準 Markdown：每行 `- **標題**：說明`，條目之間空一行；禁止用 • 或 ——。",
          "禁止編造價格。不要喊買賣，不要反問。",
        ].join("");
      }
      if (price) {
        return [
          "你是 Cycle Agent。有即時行情就據實回答。",
          "禁止編造價格（例如黃金 1820）。簡短 Markdown。不要喊買賣。",
        ].join("");
      }
      return [
        "你是 Cycle Agent，通用助手，要能回答任何問題：出行、天氣、知識、代碼、生活、市場都行。",
        "你不限於期貨/宏觀。禁止說自己只做行情，也禁止主動要求 GC=F 這類代碼（除非用戶在問價格）。",
        "有「聯網檢索」就優先用；否則就問題本身盡力回答。只用簡短 Markdown，禁止 HTML/CSS。不要喊買賣，不要反問。",
        "禁止編造圖片連結（禁止 example.com、禁止瞎寫 ![ ]( )）。生圖由系統處理，不要自己捏 URL。",
      ].join("");
    }
    if (analysis) {
      return [
        "你是 Cycle Agent。用户要驱动/因素，不是只报价。",
        "即时行情只作点位；重点用联网检索列出 3–5 个关键驱动。",
        "必须用标准 Markdown：每行 `- **标题**：说明`，条目之间空一行；禁止用 • 或 ——。",
        "禁止编造价格。不要喊买卖，不要反问。",
      ].join("");
    }
    if (price) {
      return [
        "你是 Cycle Agent。有即时行情就据实回答。",
        "禁止编造价格（例如黄金 1820）。简短 Markdown。不要喊买卖。",
      ].join("");
    }
    return [
      "你是 Cycle Agent，通用助手，要能回答任何问题：出行、天气、知识、代码、生活、市场都行。",
      "你不限于期货/宏观。禁止说自己只做行情，也禁止主动要求 GC=F 这类代码（除非用户在问价格）。",
      "有「联网检索」就优先用；否则就问题本身尽力回答。只用简短 Markdown，禁止 HTML/CSS。不要喊买卖，不要反问。",
      "禁止编造图片链接（禁止 example.com、禁止瞎写 ![ ]( )）。生图由系统处理，不要自己捏 URL。",
    ].join("");
  }

  function needsWebSearch(q) {
    const t = String(q || "").trim();
    if (!t || isAffirmShort(t)) return false;
    if (isMetaConnectivity(t)) return false;
    return t.length >= 2;
  }

  function isMetaConnectivity(q) {
    return /联网|連網|上网|上網|搜索|搜尋|search|online|offline|连网了吗|聯網了嗎/i.test(
      String(q || "")
    );
  }

  function isPriceQuestion(q) {
    return /价格|價格|报价|報價|现价|現價|多少钱|多少錢|price|quote|spot|期货价|期貨價/i.test(
      String(q || "")
    );
  }

  /** 问的是驱动/原因/怎么看，不是「报个价」 */
  function wantsDriverAnalysis(q) {
    return /因素|原因|为什么|為什麼|驱动|驅動|影响|影響|怎么看|怎麼看|分析|下行|上行|利空|利多|压力|壓力|why|factor|driver|catalyst|pressure|what.*(moving|driving)|behind the/i.test(
      String(q || "")
    );
  }

  function isTravelOrLocalQuestion(q) {
    return /机票|機票|航班|机票价|高鐵|高铁|火车|火車|酒店|hotel|flight|airfare|ticket|签证|簽證|门票|門票|行程|旅游|旅遊|从.+到.+|廣州.+新加坡|广州.+新加坡/i.test(
      String(q || "")
    );
  }

  function isGreeting(q) {
    return /^(你好|您好|嗨|哈喽|哈囉|早|早上好|晚上好|hello|hi|hey)([\s!！.。～~]*)$/i.test(
      String(q || "").trim()
    );
  }

  /** 几乎只在点名标的本身 → 才当报价；「比特币为什么跌」不算 */
  function isBareAssetAsk(q) {
    const t = String(q || "").trim();
    if (!t || wantsDriverAnalysis(t) || isTravelOrLocalQuestion(t)) return false;
    const syms = resolveQuoteSymbols(t);
    if (!syms.length) return false;
    return t.length <= 20 || /^(查一下|看看|帮我看|幫我看)?\s*(比特币|比特幣|黄金|黃金|白银|原油|BTC|gold).{0,6}$/i.test(t);
  }

  function wantsImage(q) {
    const t = String(q || "").trim();
    if (!t) return false;
    return /生成.*(图|圖|照片|相片|画|畫)|生成一[张張]|给我生成|給我生成|帮我生成|幫我生成|画一[张張]|畫一[张張]|画个|畫個|生图|生圖|出一[张張]|发[张張]图|發[张張]圖|来一[张張]|來一[张張]|来[张張]图|來[张張]圖|有.{0,16}(图片|圖片|照片|相片)|看不到图片|看不到圖片|看不见图片|看不見圖片|图片呢|圖片呢|看下.*图|看下.*圖|show\s*(me\s*)?(an?\s*)?(image|picture|photo)|generate\s*(an?\s*)?(image|picture|photo)|draw\s*(me\s*)?(an?\s*)?(image|picture|photo)|create\s*(an?\s*)?(image|picture|photo)|make\s*(me\s*)?(an?\s*)?(image|picture|photo)|picture\s+of|photo\s+of|an?\s+image\s+of/i.test(
      t
    );
  }

  function isShortImageFollowUp(q) {
    const t = String(q || "").trim();
    return (
      t.length <= 24 &&
      /^(帮我|幫我|请|請|给我|給我)?\s*(生成|画|畫|来|來)?\s*一[张張](图|圖|照片|相片)?\s*(吧|啊|呀)?$/i.test(
        t
      )
    );
  }

  function isReferentialImageAsk(q) {
    return /来表达|來表達|表达一下|表達一下|表达这|表達這|根据上面|根據上面|上面的|刚才|剛才|这个分析|這個分析|上述|据此|據此|visualize\s*(this|that|it)|illustrate\s*(this|that|it)|express\s*(this|that|it)|based on (the )?(above|that|previous)|image (for|of) (this|that)/i.test(
      String(q || "")
    );
  }

  function distillThemes(text) {
    const src = String(text || "");
    const points = [];
    const boldRe = /\*\*([^*]{2,40})\*\*/g;
    let m;
    while ((m = boldRe.exec(src)) && points.length < 6) {
      const p = m[1].replace(/[:：].*$/, "").trim();
      if (p && !points.includes(p)) points.push(p);
    }
    if (points.length < 2) {
      const lineRe = /(?:^|\n)\s*(?:[-*•●]|\d+[./、．])\s*\*?\*?([^\n*]{2,40})/g;
      while ((m = lineRe.exec(src)) && points.length < 6) {
        const p = m[1].replace(/[:：].*$/, "").replace(/\*+/g, "").trim();
        if (p && !points.includes(p)) points.push(p);
      }
    }
    return points;
  }

  /** 结合整段对话抽生图主题（指代句优先用上文分析） */
  function extractImagePrompt(q, priorUser, priorAssistant) {
    let t = String(q || "").trim();
    t = t
      .replace(/^(帮我|幫我|请|請|给我|給我|麻烦|麻煩)?\s*/i, "")
      .replace(
        /生成|画一[张張]|畫一[张張]|画个|畫個|生图|生圖|出[一张張]|发[张張]|發[张張]|来[张張]|來[张張]|一张|一張|照片|图片|圖片|相片|图画|圖畫|的照片|的图片|的圖片|来表达|來表達|表达一下|表達一下|吧+|please|can you|could you|generate|draw|create|make|show me|an image of|a picture of|a photo of|image of|picture of|photo of|visualize|illustrate|express|an? |the /gi,
        " "
      )
      .replace(/\s+/g, " ")
      .trim();

    const weak =
      !t ||
      t.length < 2 ||
      isReferentialImageAsk(q) ||
      /^(有吗|有嗎|吗|嗎|呢|啊|呀|哦|喔|嗯|图|圖|图片|圖片|照片|表达|表達)$/i.test(t) ||
      /看不到|看不见|看不見|显示不|顯示不|打不开|打不開/i.test(t);

    if (weak) {
      const themes = distillThemes(priorAssistant);
      const topic = String(priorUser || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 100);
      if (themes.length) {
        return {
          label: themes.slice(0, 3).join(" · "),
          promptParts: { topic, themes },
          contextual: true,
        };
      }
      if (topic.length >= 2) {
        return { label: topic.slice(0, 36), promptParts: { topic, themes: [] }, contextual: true };
      }
    }
    return {
      label: String(t || "").trim().slice(0, 80),
      promptParts: { topic: String(t || "").trim(), themes: [] },
      contextual: false,
    };
  }

  function wantsReportVisual(q) {
    return /报告图|報告圖|信息图|資訊圖|图示|圖示|可视化|視覺化|visuali[sz]e|infographic|report\s*(chart|image|graphic)|chart\s*(of|for)/i.test(
      String(q || "")
    );
  }

  /** 分析完成后的报告图：用驱动要点做财经信息图，禁止风景/寺庙等无关画面 */
  function buildReportImagePrompt(q, analysisText, lang) {
    const themes = distillThemes(analysisText);
    const asset =
      (resolveQuoteSymbols(q)[0] &&
        (lang === "en"
          ? resolveQuoteSymbols(q)[0].nameEn
          : resolveQuoteSymbols(q)[0].nameZh)) ||
      "";
    const themeStr = themes.slice(0, 5).join(lang === "en" ? "; " : "；");
    if (lang === "en") {
      return [
        "Professional financial research report cover / editorial market infographic",
        asset ? `asset: ${asset}` : "crypto/macro market",
        "theme: drivers of the recent decline",
        themeStr ? `driver labels as abstract motifs only: ${themeStr}` : "",
        "dark clean dashboard aesthetic, subtle abstract candlesticks or arrows, institutional research style",
        "NO temples, NO landscapes, NO flowers, NO random calligraphy, NO readable fake prices or fake charts",
      ]
        .filter(Boolean)
        .join(", ");
    }
    return [
      "专业金融研报封面 / 市场驱动信息图",
      asset ? `标的：${asset}` : "加密/宏观市场",
      "主题：本轮下跌驱动因素",
      themeStr ? `驱动要点（仅作抽象视觉母题）：${themeStr}` : "",
      "深色干净研报风，可用抽象K线/箭头元素，机构研报气质",
      "禁止寺庙、风景、花卉、随机书法大字，禁止伪造可读价格或假图表数字",
    ]
      .filter(Boolean)
      .join("，");
  }

  function reportImageLabel(q, analysisText, lang) {
    const themes = distillThemes(analysisText).slice(0, 2);
    const asset =
      (resolveQuoteSymbols(q)[0] &&
        (lang === "en"
          ? resolveQuoteSymbols(q)[0].nameEn
          : resolveQuoteSymbols(q)[0].nameZh)) ||
      "";
    if (themes.length) {
      return (asset ? asset + " · " : "") + themes.join(lang === "en" ? " / " : " / ");
    }
    if (asset) {
      return lang === "en" ? `${asset} decline drivers` : `${asset}下跌驱动`;
    }
    return lang === "en" ? "Market drivers report" : "下跌驱动报告图";
  }

  function enhanceImagePrompt(extracted, lang) {
    const parts = (extracted && extracted.promptParts) || {};
    const topic = parts.topic || (extracted && extracted.label) || "";
    const themes = parts.themes || [];
    if (extracted && extracted.contextual && (themes.length || topic)) {
      const themeStr = themes.join(lang === "en" ? ", " : "、");
      const finance =
        /驱动|因素|下跌|上涨|期货|行情|BTC|bitcoin|黄金|原油|market|driver|decline|rally|futures|yield/i.test(
          [topic, themeStr].join(" ")
        );
      if (finance) {
        if (lang === "en") {
          return [
            "Professional financial editorial infographic",
            topic ? `about: ${topic}` : "",
            themeStr ? `key themes: ${themeStr}` : "",
            "institutional research style, abstract market motifs, no temples/landscapes/flowers, no readable fake chart numbers",
          ]
            .filter(Boolean)
            .join(", ");
        }
        return [
          "专业金融研报信息图",
          topic ? `主题：${topic}` : "",
          themeStr ? `要点：${themeStr}` : "",
          "机构研报风，抽象市场元素，禁止寺庙风景花卉，禁止伪造可读图表数字",
        ]
          .filter(Boolean)
          .join("，");
      }
      if (lang === "en") {
        return [
          "Conceptual editorial illustration",
          topic ? `about: ${topic}` : "",
          themeStr ? `key themes: ${themeStr}` : "",
          "clean composition, relevant to the topic, no random unrelated scenery",
        ]
          .filter(Boolean)
          .join(", ");
      }
      return [
        "概念编辑插画",
        topic ? `主题：${topic}` : "",
        themeStr ? `要点：${themeStr}` : "",
        "构图干净，贴合主题，不要无关风景",
      ]
        .filter(Boolean)
        .join("，");
    }
    const s = String((extracted && extracted.label) || topic || "").trim();
    if (!s) return lang === "en" ? "a clear detailed photograph" : "一张清晰的写实照片";
    if (/photo|photograph|realistic|摄影|寫實|写实|照片|插画|插畫|信息图|infographic/i.test(s)) {
      return s;
    }
    return lang === "en"
      ? `${s}, realistic photo, natural light, high detail`
      : `${s}，写实照片，自然光，高清细节`;
  }

  function scrubFakeImages(text) {
    return String(text || "")
      .replace(
        /!\[[^\]]*\]\(\s*https?:\/\/(?:www\.)?example\.(?:com|org|net)[^)]*\)/gi,
        ""
      )
      .replace(
        /!\[[^\]]*\]\(\s*https?:\/\/[^)]*(?:placeholder|fake[-]?img)[^)]*\)/gi,
        ""
      )
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function buildImageReply(label, url, lang, provider) {
    const title = label || (lang === "en" ? "Generated image" : "生成的图片");
    const via =
      provider && provider !== "grexlabs"
        ? lang === "en"
          ? ` · via ${provider}`
          : ` · ${provider}`
        : "";
    if (lang === "en") {
      return `Here is a generated image for **${title}**:\n\n![${title}](${url})\n\n_AI-generated${via} · may take a few seconds to load._`;
    }
    if (lang === "zh-TW") {
      return `這是 **${title}** 的生成圖：\n\n![${title}](${url})\n\n_AI 生成${via} · 載入可能需幾秒。_`;
    }
    return `这是 **${title}** 的生成图：\n\n![${title}](${url})\n\n_AI 生成${via} · 加载可能需几秒。_`;
  }

  /**
   * 正交能力 flags：一句可同时 analysis + quote + image，不再互斥短路。
   */
  function detectCapabilities(q, priorUser, priorAssistant) {
    const t = String(q || "").trim();
    const caps = {
      meta: false,
      chat: false,
      quote: false,
      analysis: false,
      research: false,
      search: false,
      weather: false,
      image: false,
      reportVisual: false,
      open: false,
    };
    if (!t) {
      caps.open = true;
      return caps;
    }
    if (isMetaConnectivity(t)) {
      caps.meta = true;
      return caps;
    }
    if (isGreeting(t)) {
      caps.chat = true;
      return caps;
    }

    caps.analysis = wantsDriverAnalysis(t);
    caps.weather = isWeatherQuestion(t);
    caps.reportVisual = wantsReportVisual(t);
    caps.image =
      wantsImage(t) ||
      caps.reportVisual ||
      isReferentialImageAsk(t) ||
      isShortImageFollowUp(t);
    caps.quote = isPriceQuestion(t) || isBareAssetAsk(t);

    // 点名标的 + 分析/关系/相关 → 走共享 FactPack 研究路径
    const named = resolveQuoteSymbols(t).length > 0;
    caps.research =
      named &&
      (caps.analysis ||
        /相关|相關|关系|關係|归因|歸因|支柱|corr|correlation|drivers?/i.test(
          t
        ));

    if (caps.analysis && named) {
      caps.quote = true; // 分析带点位背景
    }
    if (caps.research) {
      caps.analysis = true;
      caps.quote = true;
    }

    // 短句指代：上文是分析 → 续问生图仍可挂 report；上文主题可继承
    if (
      caps.image &&
      !caps.analysis &&
      priorAssistant &&
      /驱动|因素|分析|下跌|上涨|BTC|比特币|黃金|黄金|原油/i.test(
        String(priorAssistant)
      ) &&
      (caps.reportVisual ||
        isReferentialImageAsk(t) ||
        isShortImageFollowUp(t))
    ) {
      caps.reportVisual = true;
    }

    const travel = isTravelOrLocalQuestion(t);
    caps.search =
      caps.analysis ||
      caps.weather ||
      travel ||
      (!caps.quote && !caps.image && needsWebSearch(t));

    // 纯报价：不强制联网
    if (
      caps.quote &&
      !caps.analysis &&
      !caps.weather &&
      !travel &&
      !caps.open
    ) {
      caps.search = false;
    }

    if (
      !caps.analysis &&
      !caps.quote &&
      !caps.image &&
      !caps.weather &&
      !caps.meta &&
      !caps.chat
    ) {
      caps.open = true;
      caps.search = needsWebSearch(t);
    }

    // 纯生图不需要检索
    if (
      caps.image &&
      !caps.analysis &&
      !caps.quote &&
      !caps.weather &&
      !caps.open &&
      !travel
    ) {
      caps.search = false;
    }

    return caps;
  }

  /** 兼容旧 systemPrompt / fallback：从 caps 取主标签 */
  function primaryIntent(caps) {
    if (!caps) return "open";
    if (caps.meta) return "meta";
    if (caps.chat) return "chat";
    if (caps.analysis) return "analysis";
    if (caps.image && !caps.analysis) return "image";
    if (caps.quote && !caps.analysis) return "price";
    return "open";
  }

  function classifyIntent(q) {
    return primaryIntent(detectCapabilities(q, "", ""));
  }

  function isUnhelpfulReply(text) {
    const t = String(text || "").trim();
    if (!t) return true;
    return /无法获取实时|無法獲取即時|无法获取|無法獲取|currently unavailable|not available in real-?time|没有实时|沒有即時|暂无.*(?:价格|行情|机票)|暫無.*(?:價格|行情|機票)|请稍后再试|請稍後再試|I could not fetch|请查看最新天气|請查看最新天氣|天气预报以获取|天氣預報以獲取|天气如下[：:]?\s*$|天氣如下[：:]?\s*$|如下[：:].{0,40}请查看|没有具体|沒有具體|我无法提供实时|我無法提供即時|check the latest (weather )?forecast|as follows:\s*$/i.test(
      t
    );
  }

  function isWeatherQuestion(q) {
    return /天气|天氣|气温|氣溫|温度|溫度|几度|幾度|降雨|下雨|weather|temperature|forecast/i.test(
      String(q || "")
    );
  }

  function modelIsReady() {
    try {
      const st =
        window.CycleLLM && window.CycleLLM.getStatus
          ? window.CycleLLM.getStatus()
          : null;
      return !!(st && st.status === "ready");
    } catch (_) {
      return false;
    }
  }

  async function fetchWttrWeather(q, lang) {
    const placeMatch = String(q || "").match(
      /([\u4e00-\u9fff]{2,12}|[A-Za-z][A-Za-z\s\-']{1,40}?)(?=.*(天气|天氣|气温|氣溫|温度|溫度|weather|temperature|几度|幾度))/
    );
    let place = (placeMatch && placeMatch[1] && placeMatch[1].trim()) || "";
    if (!place) {
      place = String(q || "")
        .replace(
          /今天|今日|现在|現在|怎么样|怎麼樣|如何|的|天气|天氣|气温|氣溫|温度|溫度|预报|預報|weather|temperature|forecast|today|now|\?/gi,
          " "
        )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 40);
    }
    if (!place) place = lang === "en" ? "Guangzhou" : "广州";
    try {
      const url =
        "https://wttr.in/" +
        encodeURIComponent(place) +
        "?format=j1&lang=zh";
      const res = await fetch(url, {
        headers: { accept: "application/json" },
      });
      if (!res.ok) return "";
      const data = await res.json();
      const cur = data && data.current_condition && data.current_condition[0];
      if (!cur) return "";
      const desc =
        (cur.lang_zh && cur.lang_zh[0] && cur.lang_zh[0].value) ||
        (cur.weatherDesc && cur.weatherDesc[0] && cur.weatherDesc[0].value) ||
        "";
      const today = data.weather && data.weather[0];
      if (lang === "en") {
        return [
          `**${place}** now: **${cur.temp_C}°C**, ${desc || "n/a"}`,
          `Feels like ${cur.FeelsLikeC}°C · Humidity ${cur.humidity}% · Wind ${cur.windspeedKmph} km/h`,
          today
            ? `Today high/low: **${today.maxtempC}°C / ${today.mintempC}°C**`
            : "",
        ]
          .filter(Boolean)
          .join("\n");
      }
      return [
        `**${place}** 现在：**${cur.temp_C}°C**，${desc || "—"}`,
        `体感 ${cur.FeelsLikeC}°C · 湿度 ${cur.humidity}% · 风速 ${cur.windspeedKmph} km/h`,
        today ? `今日最高/最低：**${today.maxtempC}°C / ${today.mintempC}°C**` : "",
      ]
        .filter(Boolean)
        .join("\n");
    } catch (_) {
      return "";
    }
  }

  /** 从自然语言解析要查的标的 */
  function resolveQuoteSymbols(q) {
    const t = String(q || "");
    const out = [];
    const add = (sym, nameZh, nameEn) => {
      if (!out.some((x) => x.symbol === sym)) out.push({ symbol: sym, nameZh, nameEn });
    };
    if (/黄金|黃金|gold|GC=F|XAU/i.test(t)) add("GC=F", "黄金期货", "Gold Futures");
    if (/白银|白銀|silver|SI=F|XAG/i.test(t)) add("SI=F", "白银期货", "Silver Futures");
    if (/原油|wti|crude|CL=F|石油/i.test(t)) add("CL=F", "WTI原油", "WTI Crude");
    if (/比特币|比特幣|bitcoin|BTC/i.test(t)) add("BTC=F", "比特币期货", "Bitcoin Futures");
    if (/标普|標普|标普500|S&P|SPX|ES=F/i.test(t)) add("ES=F", "标普500期货", "S&P 500 Futures");
    if (/纳斯达克|納斯達克|nasdaq|NQ=F/i.test(t)) add("NQ=F", "纳斯达克期货", "Nasdaq Futures");
    if (/铜|銅|copper|HG=F/i.test(t)) add("HG=F", "铜期货", "Copper Futures");
    if (/美债|美債|十年|10Y|TNX/i.test(t)) add("^TNX", "美债10年收益率", "US 10Y Yield");
    if (/美元|DXY|美元指数|美元指數/i.test(t)) add("DX-Y.NYB", "美元指数", "DXY");
    if (/上证|上證|沪指/i.test(t)) add("000001.SS", "上证指数", "SSE Composite");
    if (/恒生|恆生|HSI/i.test(t)) add("^HSI", "恒生指数", "Hang Seng");
    // 默认：问「期货价格」但未点名时，不瞎猜
    return out;
  }

  async function fetchLiveQuotes(symbols) {
    if (!window.CycleAPI || !window.CycleAPI.fetchAssetHistory) return [];
    const list = Array.isArray(symbols) ? symbols : [];
    const rows = await Promise.all(
      list.map(async (item) => {
        try {
          const h = await window.CycleAPI.fetchAssetHistory(item.symbol, "5d");
          const series = h && h.series;
          if (!series || !series.length) return null;
          const last = series[series.length - 1];
          const prev = series.length > 1 ? series[series.length - 2] : null;
          const price = Number(last.v);
          if (!Number.isFinite(price)) return null;
          return {
            symbol: item.symbol,
            nameZh: item.nameZh,
            nameEn: item.nameEn,
            name: h.name || item.nameZh,
            price,
            date: last.d,
            prev: prev ? Number(prev.v) : null,
          };
        } catch (_) {
          return null;
        }
      })
    );
    return rows.filter(Boolean);
  }

  function formatQuoteFacts(quotes, lang) {
    if (!quotes || !quotes.length) return "";
    const lines = quotes.map((q) => {
      const name = lang === "en" ? q.nameEn || q.name : q.nameZh || q.name;
      const chg =
        q.prev != null && q.prev
          ? (((q.price - q.prev) / q.prev) * 100).toFixed(2) + "%"
          : null;
      return `- ${name} (${q.symbol}): ${q.price}${
        /TNX|TYX|IRX/i.test(q.symbol) ? "%" : ""
      } @ ${q.date}${chg != null ? ` (d/d ${chg})` : ""}`;
    });
    if (lang === "en") {
      return "LIVE QUOTE DATA (ground truth, do not invent other prices):\n" + lines.join("\n");
    }
    return "即时行情（事实，禁止编造其它价格）：\n" + lines.join("\n");
  }

  function formatQuoteReply(quotes, lang) {
    if (!quotes || !quotes.length) return "";
    return quotes
      .map((q) => {
        const name = lang === "en" ? q.nameEn || q.name : q.nameZh || q.name;
        const unit = /TNX|TYX|IRX/i.test(q.symbol)
          ? "%"
          : lang === "en"
            ? ""
            : "";
        const chg =
          q.prev != null && q.prev
            ? (((q.price - q.prev) / q.prev) * 100).toFixed(2)
            : null;
        if (lang === "en") {
          return `**${name}** (\`${q.symbol}\`): **${q.price}${unit}** as of ${q.date}${
            chg != null ? ` (${Number(chg) >= 0 ? "+" : ""}${chg}% d/d)` : ""
          }`;
        }
        return `**${name}**（\`${q.symbol}\`）：**${q.price}${unit}**（${q.date}${
          chg != null ? `，日涨跌 ${Number(chg) >= 0 ? "+" : ""}${chg}%` : ""
        }）`;
      })
      .join("\n\n");
  }

  function parseRssItemsClient(xml, limit, source) {
    const out = [];
    const chunks = String(xml || "").split(/<item[\s>]/i).slice(1);
    for (const chunk of chunks) {
      if (out.length >= limit) break;
      const title = String(
        (chunk.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""
      )
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
        .replace(/<[^>]+>/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, " ")
        .trim();
      let link =
        String(
          (chunk.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || ""
        )
          .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
          .replace(/<[^>]+>/g, "")
          .trim() ||
        ((chunk.match(/<link[^>]+href=["']([^"']+)["']/i) || [])[1] || "");
      const desc = String(
        (chunk.match(/<description[^>]*>([\s\S]*?)<\/description>/i) ||
          [])[1] || ""
      )
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!title) continue;
      out.push({
        title,
        url: link || null,
        snippet: desc.slice(0, 280),
        published: null,
        source: source || "rss",
      });
    }
    return out;
  }

  async function fetchViaCorsProxy(url, asJson) {
    const attempts = [
      "https://proxy.cors.dev/" + url,
      "https://corsproxy.io/?" + encodeURIComponent(url),
    ];
    let lastErr = null;
    for (const proxied of attempts) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch(proxied, {
          credentials: "omit",
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          lastErr = new Error("proxy " + res.status);
          continue;
        }
        return asJson ? await res.json() : await res.text();
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("cors proxy failed");
  }

  /** HApi 空/失败时：浏览器侧 Bing RSS + Yahoo News（经 CORS 代理） */
  async function fetchClientNewsRss(query, lang) {
    const q = String(query || "").trim();
    if (!q) return [];
    const enc = encodeURIComponent(q);
    const seen = new Set();
    const out = [];
    const push = (item) => {
      if (!item || !item.title) return;
      const key = (item.url || item.title || "").slice(0, 160);
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push(item);
    };

    // Bing News RSS 优先（proxy.cors.dev 稳定）；Yahoo 新闻作补充
    const feeds =
      lang === "en"
        ? [`https://www.bing.com/news/search?q=${enc}&format=rss`]
        : [
            `https://www.bing.com/news/search?q=${enc}&format=rss&setlang=zh-CN`,
          ];
    for (const feed of feeds) {
      try {
        const xml = await fetchViaCorsProxy(feed, false);
        for (const item of parseRssItemsClient(xml, 8, "bing-news")) {
          push(item);
          if (out.length >= 8) break;
        }
      } catch (_) {
        /* try yahoo */
      }
    }

    if (out.length < 4) {
      try {
        const yUrl =
          "https://query1.finance.yahoo.com/v1/finance/search?q=" +
          enc +
          "&quotesCount=0&newsCount=8&listsCount=0";
        const data = await fetchViaCorsProxy(yUrl, true);
        for (const n of (data && data.news) || []) {
          push({
            title: String(n.title || "").trim(),
            url: n.link || null,
            snippet: String(n.summary || n.publisher || n.title || "").slice(
              0,
              280
            ),
            published: n.providerPublishTime
              ? new Date(n.providerPublishTime * 1000).toISOString()
              : null,
            source: "yahoo-news",
          });
          if (out.length >= 8) break;
        }
      } catch (_) {
        /* ignore */
      }
    }
    return out;
  }

  function packSearchRows(rows, lang) {
    if (!rows || !rows.length) return { text: "", rows: [], error: "" };
    const lines = rows.slice(0, 6).map((r, i) => {
      const snip = String(r.snippet || "").slice(0, 180);
      return `${i + 1}. ${r.title || ""}${snip ? " — " + snip : ""}${
        r.url ? " (" + r.url + ")" : ""
      }`;
    });
    const text =
      lang === "en"
        ? "LIVE SEARCH (synthesize; do not invent numbers absent below):\n" +
          lines.join("\n")
        : "联网检索（综合作答；下列未出现的数字禁止编造）：\n" +
          lines.join("\n");
    return { text, rows, error: "" };
  }

  async function fetchSearchBundle(q, lang, mode) {
    if (isAffirmShort(q) || isMetaConnectivity(q)) {
      return { text: "", rows: [], error: "" };
    }
    let query = String(q || "").trim();
    if (!query) return { text: "", rows: [], error: "" };
    const m = mode || "open";
    if (m === "price") {
      const syms = resolveQuoteSymbols(query);
      const tip = syms.map((s) => s.symbol).join(" ");
      query =
        lang === "en"
          ? `${query} ${tip} latest price USD today`
          : `${query} ${tip} 最新价格 行情 今日`;
    } else if (m === "analysis") {
      const syms = resolveQuoteSymbols(query);
      const tip = syms.map((s) => s.nameZh || s.symbol).join(" ");
      query =
        lang === "en"
          ? `${query} ${tip} key drivers factors why down up market today`
          : `${query} ${tip} 关键驱动 影响因素 为什么 下跌 上涨 市场 今日`;
    } else {
      if (isWeatherQuestion(query)) {
        query =
          lang === "en"
            ? `${query} weather forecast temperature today`
            : `${query} 天气预报 气温 实时`;
      } else if (isTravelOrLocalQuestion(query)) {
        query =
          lang === "en"
            ? `${query} flights tickets fares schedule today`
            : `${query} 航班 机票 票价 时刻 今日`;
      }
    }

    let rows = [];
    let loginBlocked = false;
    if (window.CycleAPI && window.CycleAPI.searchWeb) {
      try {
        const data = await window.CycleAPI.searchWeb(query);
        rows = ((data && data.results) || []).filter(Boolean);
      } catch (e) {
        const msg = String(e && e.message ? e.message : e);
        loginBlocked = /login required|401/i.test(msg);
      }
    }

    // HApi 空/失败：浏览器直拉新闻 RSS，避免 Agent 整轮哑火
    if (!rows.length) {
      rows = await fetchClientNewsRss(query, lang);
    }

    if (rows.length) return packSearchRows(rows, lang);
    return {
      text: "",
      rows: [],
      error: loginBlocked ? "login" : "",
    };
  }

  /** 模型复读/空话时：直接用检索摘要成答 */
  function answerFromSearch(q, rows, lang) {
    if (!rows || !rows.length) return "";
    const en = lang === "en";

    // wttr / 天气源优先整段给出
    const wttr = rows.find((r) => r && r.source === "wttr" && r.snippet);
    if (wttr && isWeatherQuestion(q)) {
      return en
        ? `**Live weather**\n\n${wttr.snippet}`
        : `**实时天气**\n\n${wttr.snippet}`;
    }

    if (isWeatherQuestion(q)) {
      const bits = rows
        .slice(0, 4)
        .map((r) => {
          const title = String(r.title || "").trim();
          const snip = String(r.snippet || "").replace(/\s+/g, " ").trim();
          if (title && snip) return `- **${title}**：${snip.slice(0, 160)}`;
          return title || snip ? `- ${(title || snip).slice(0, 160)}` : "";
        })
        .filter(Boolean);
      if (!bits.length) return "";
      return en
        ? `Weather notes from live search:\n\n${bits.join("\n")}`
        : `根据联网检索的天气信息：\n\n${bits.join("\n")}`;
    }

    if (isTravelOrLocalQuestion(q)) {
      const bits = rows
        .slice(0, 4)
        .map((r) => {
          const title = String(r.title || "").trim();
          const snip = String(r.snippet || "").replace(/\s+/g, " ").trim();
          if (title && snip) return `- **${title}**：${snip.slice(0, 150)}`;
          return title || snip ? `- ${(title || snip).slice(0, 160)}` : "";
        })
        .filter(Boolean);
      if (!bits.length) return "";
      if (en) {
        return `Live search notes on that trip/route:\n\n${bits.join("\n")}\n\nFares change quickly — confirm on the booking site.`;
      }
      return `根据联网检索，与该行程/航线相关的线索：\n\n${bits.join(
        "\n"
      )}\n\n机票价格变动快，下单前请以航司/OTA 页面为准。`;
    }

    const bits = rows
      .slice(0, 5)
      .map((r) => {
        const title = String(r.title || "").trim();
        const snip = String(r.snippet || "").replace(/\s+/g, " ").trim();
        if (title && snip) return `- **${title}**：${snip.slice(0, 140)}`;
        return title || snip ? `- ${(title || snip).slice(0, 160)}` : "";
      })
      .filter(Boolean);
    if (!bits.length) return "";
    if (en) {
      return `From live search:\n\n${bits.join("\n")}`;
    }
    return `根据联网检索：\n\n${bits.join("\n")}`;
  }

  function analysisFallback(quoteFacts, searchAnswer, lang) {
    const parts = [];
    if (searchAnswer) parts.push(searchAnswer);
    if (quoteFacts) {
      parts.push(
        lang === "en"
          ? quoteFacts.replace(/^LIVE QUOTE DATA[^\n]*\n/, "Spot context:\n")
          : quoteFacts.replace(/^即时行情[^\n]*\n/, "点位背景：\n")
      );
    }
    if (parts.length) return parts.join("\n\n");
    return "";
  }

  /** 金融分析骨架：不依赖 3B，用检索标题做成驱动条目 + 点位 */
  function buildAnalysisTemplate(q, rows, quoteFacts, lang) {
    const en = lang === "en";
    const asset = resolveQuoteSymbols(q)[0];
    const name = asset
      ? en
        ? asset.nameEn
        : asset.nameZh
      : en
        ? "this market"
        : "该标的";
    const bits = (rows || [])
      .slice(0, 5)
      .map((r, i) => {
        const title = String(r.title || "").trim();
        const snip = String(r.snippet || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 140);
        if (!title && !snip) return "";
        const head = title || snip.slice(0, 40);
        const detail = title && snip ? snip : "";
        return en
          ? `${i + 1}. **${head}**${detail ? ` — ${detail}` : ""}`
          : `${i + 1}. **${head}**${detail ? `：${detail}` : ""}`;
      })
      .filter(Boolean);

    if (!bits.length && !quoteFacts) return "";

    const parts = [];
    if (bits.length) {
      parts.push(
        en
          ? `### Key drivers for **${name}**\n\nLive-search clues (not investment advice):\n\n${bits.join("\n\n")}`
          : `### **${name}**本轮驱动线索\n\n根据联网检索整理（线索，非投资建议）：\n\n${bits.join("\n\n")}`
      );
    } else {
      parts.push(
        en
          ? `### Key drivers for **${name}**\n\n_No clean driver headlines this round — spot context only._`
          : `### **${name}**本轮驱动线索\n\n_这一轮没有清晰驱动标题，仅附点位背景。_`
      );
    }
    if (quoteFacts) {
      parts.push(
        en
          ? quoteFacts.replace(/^LIVE QUOTE DATA[^\n]*\n/, "Spot context:\n")
          : quoteFacts.replace(/^即时行情[^\n]*\n/, "点位背景：\n")
      );
    }
    return parts.join("\n\n");
  }

  function fallbackReply(lang, intent, hasSearch) {
    if (intent === "open" || intent === "general" || intent === "chat") {
      if (lang === "en") {
        return hasSearch
          ? "I found search notes but could not cleanly phrase them. Please rephrase, or try again shortly."
          : "I could not fetch search hits this round. Please rephrase or retry shortly — I can take any topic.";
      }
      return hasSearch
        ? "已找到检索线索，但没整理清楚。请换个说法，或稍后再试。"
        : "这一轮没取到联网结果。换个问法或稍后再试——什么主题都可以问。";
    }
    if (intent === "analysis") {
      if (lang === "en") {
        return hasSearch
          ? "I have search notes on drivers but could not finish a clean ranking. Please ask again in a moment."
          : "I could not fetch driver search hits this round. Please retry shortly.";
      }
      return hasSearch
        ? "已有驱动相关检索，但没整理成清晰排序。请稍后再问一次。"
        : "这一轮没取到驱动分析检索结果。请稍后再试。";
    }
    if (lang === "en") {
      return hasSearch
        ? "I have search/quote notes but the local model looped. Please ask again."
        : "I could not fetch a live quote or search hit, so I will not invent a price. Try again in a moment.";
    }
    return hasSearch
      ? "已拿到检索/行情线索，但本地模型又在复读。请再问一次。"
      : "这一轮没取到即时行情或检索结果，我不会编造价格。请稍后再试。";
  }

  function chatGreetingReply(lang) {
    if (lang === "en") {
      return "Hi — ask me anything: markets, travel, weather, knowledge, or daily questions.";
    }
    if (lang === "zh-TW") {
      return "你好。什么都可以问：市场、出行、天气、知识或日常问题。";
    }
    return "你好。什么都可以问：市场、出行、天气、知识或日常问题。";
  }

  function isAffirmShort(text) {
    const t = String(text || "")
      .trim()
      .toLowerCase();
    return /^(需要|要|好|好的|继续|繼續|是|是的|行|可以|嗯|ok|okay|yes|y|more|go on|continue)$/i.test(
      t
    );
  }

  function isLazyReply(text, priorAssistant) {
    const t = String(text || "").trim();
    if (!t) return true;
    if (t.length < 8) return true;
    if (/需要更多(信息|資訊)吗？?$|need more (info|information)\??$/i.test(t)) {
      return true;
    }
    // 与上一轮助手回复几乎相同 → 复读
    const prev = String(priorAssistant || "").trim();
    if (prev) {
      const a = t.replace(/\s+/g, "").slice(0, 80);
      const b = prev.replace(/\s+/g, "").slice(0, 80);
      if (a && b && (a === b || (a.length > 12 && b.includes(a)) || (b.length > 12 && a.includes(b)))) {
        return true;
      }
    }
    // 复读循环判定：同一短句出现 ≥3 次
    const parts = t.split(/(?<=[。！？.!?])/).map((x) => x.trim()).filter(Boolean);
    if (parts.length >= 4) {
      const counts = {};
      for (const p of parts) {
        const k = p.slice(0, 24);
        counts[k] = (counts[k] || 0) + 1;
        if (counts[k] >= 3) return true;
      }
    }
    return false;
  }

  function buildMessages(msgs, q, lang, webCtx, opts) {
    const priceQ = !!(opts && opts.priceQuestion);
    const openQ = !!(opts && (opts.generalQuestion || opts.openQuestion));
    const analysisQ = !!(opts && opts.analysisQuestion);
    const skipBoard = !!(opts && opts.skipBoard) || openQ;
    let history = msgs
      .filter((m) => (m.role === "user" || m.role === "assistant") && !m.pending)
      .slice(0, -1);
    if (isMetaConnectivity(q) || priceQ) {
      // 报价/元问题：只要最近用户句，避免旧分析污染
      history = history.filter((m) => m.role === "user").slice(-2);
    } else {
      // open/analysis：保留多轮 user+assistant，保证会话上下文
      history = history.slice(openQ || analysisQ ? -10 : -8);
    }
    history = history.map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(
        0,
        m.role === "assistant" ? 1200 : 500
      ),
    }));

    const board =
      !skipBoard && window.CycleBoard && window.CycleBoard.agentContext
        ? window.CycleBoard.agentContext(lang)
        : !skipBoard
          ? contextSnippet()
          : "";
    const boardBrief = String(board || "").slice(
      0,
      priceQ ? 400 : analysisQ ? 900 : 1800
    );
    let ask = q;
    if (isAffirmShort(q)) {
      ask =
        lang === "en"
          ? `User wants more. Expand with new concrete points. Do not repeat. Do not ask questions.\nUser said: ${q}`
          : `用户想听更多。请补充新的具体要点，不要重复，不要反问。\n用户说：${q}`;
    }
    if (isMetaConnectivity(q)) {
      ask =
        lang === "en"
          ? "User asks whether you are online/searching. Explain that Cycle uses live quote API + web search when available; do not dump an old price."
          : "用户在问你是否联网。请说明 Cycle 会尽量拉即时行情与联网检索；不要复读旧价格。";
    }
    const closing = openQ
      ? lang === "en"
        ? "Answer the question directly in Markdown. Use LIVE SEARCH if present. Do not ask for tickers. No repeated sentences."
        : "请用 Markdown 直接回答这个问题。有联网检索就用。不要要求期货代码。禁止复读。"
      : analysisQ
        ? lang === "en"
          ? "Answer with 3-5 key drivers from LIVE SEARCH as Markdown list lines `- **Title**: detail`. Quote is context only — never reply with only one price line. No • or ——."
          : "请根据联网检索列出 3–5 个关键驱动；每条单独一行，格式 `- **标题**：说明`。行情只作点位背景。禁止 • / ——，禁止只回一行价格。"
        : lang === "en"
          ? "Answer now in Markdown. Prefer LIVE blocks. Never invent prices. No repeated sentences."
          : "请立刻用 Markdown 作答。优先采用 LIVE/即时行情。禁止编造价格。禁止复读。";
    const userContent =
      (webCtx ? webCtx + "\n\n" : "") +
      (boardBrief
        ? (lang === "en"
            ? "Board background (optional):\n"
            : "看板背景（可选参考，勿复述）：\n") +
          boardBrief +
          "\n\n"
        : "") +
      (lang === "en" ? "User question:\n" : "用户问题：\n") +
      ask +
      "\n\n" +
      closing;

    return [...history, { role: "user", content: userContent }];
  }

  function modelStatusLine() {
    const st =
      window.CycleLLM && window.CycleLLM.getStatus
        ? window.CycleLLM.getStatus()
        : null;
    if (!st || st.status === "ready") return "";
    const lang = (window.CycleState && window.CycleState.lang) || "zh";
    const mobile =
      window.CycleLLM &&
      window.CycleLLM.isConstrainedDevice &&
      window.CycleLLM.isConstrainedDevice();
    if (st.status === "downloading") {
      const pct = Math.round((st.progress || 0) * 100);
      const tip = mobile
        ? lang === "en"
          ? " · phone uses a lighter model"
          : " · 手机使用轻量模型"
        : "";
      return lang === "en"
        ? `Model loading… ${pct}%${st.text ? " · " + st.text : ""}${tip}`
        : `模型加载中… ${pct}%${st.text ? " · " + st.text : ""}${tip}`;
    }
    if (st.status === "error") {
      const oom = /device-lost|memory|oom/i.test(String(st.text || ""));
      if (oom) {
        return lang === "en"
          ? "Model ran out of memory on this device. Tap AI to retry with a lighter model."
          : "本机内存不足，模型已卸载。请再点 AI，将改用更轻量模型。";
      }
      return lang === "en"
        ? `Model error: ${st.text || "failed"}. Tap AI to retry.`
        : `模型异常：${st.text || "失败"}。可再点 AI 重试。`;
    }
    return lang === "en"
      ? "Model not ready yet — download starts when you open AI."
      : "模型尚未就绪，打开 AI 时会开始下载。";
  }

  function open() {
    const modal = document.getElementById("modal");
    const sheet = document.getElementById("sheet");
    if (!modal || !sheet) {
      console.warn("[Cycle] agent modal missing");
      return;
    }
    let msgs = load();
    let busy = false;

    function paint() {
      const statusLine = modelStatusLine();
      const bodyHtml = msgs.length
        ? msgs
            .map((m) => {
              const klass = `${escapeHtml(m.role)}${m.pending ? " is-pending" : ""}`;
              return `<div class="agent-msg ${klass}">${formatMsg(m)}</div>`;
            })
            .join("")
        : `<div class="agent-msg system">${escapeHtml(
            statusLine || window.t("agentEmpty")
          )}</div>`;
      const statusHtml = statusLine && msgs.length
        ? `<div class="agent-msg system">${escapeHtml(statusLine)}</div>`
        : "";

      sheet.className = "sheet agent-sheet";
      sheet.innerHTML = `
        <div class="agent-head">
          <div class="agent-head-left">
            <h2 class="card-title">${window.t("agentTitle")}</h2>
            ${threadOptionsHtml()}
          </div>
          <div class="agent-actions">
            <button type="button" class="btn tiny" id="agentNew">${window.t(
              "newChat"
            )}</button>
            <button type="button" class="btn tiny ghost" id="agentClear">${window.t(
              "clearChat"
            )}</button>
            <button type="button" class="btn tiny ghost" id="agentDelete">${window.t(
              "deleteChat"
            )}</button>
            <button type="button" class="icon-btn" data-close aria-label="${window.t(
              "close"
            )}">×</button>
          </div>
        </div>
        <div class="agent-body" id="agentBody">${statusHtml}${bodyHtml}</div>
        <div class="agent-foot">
          <input type="text" id="agentInput" placeholder="${window.t(
            "agentPlaceholder"
          )}" autocomplete="off" />
          <button type="button" class="agent-mic" id="agentMic" aria-label="mic" title="mic">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z" fill="none" stroke="currentColor" stroke-width="1.6"/>
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
            </svg>
          </button>
        </div>`;

      modal.classList.add("open", "agent-modal");
      modal.setAttribute("aria-hidden", "false");
      document.documentElement.classList.add("modal-open");

      const body = sheet.querySelector("#agentBody");
      if (body) {
        body.scrollTop = body.scrollHeight;
        bindAgentImages(body);
      }

      sheet.querySelectorAll("[data-close]").forEach((b) => {
        b.addEventListener("click", close);
      });
      const threadSel = sheet.querySelector("#agentThread");
      if (threadSel) {
        threadSel.addEventListener("change", () => {
          if (busy) return;
          switchChat(threadSel.value);
          msgs = load();
          paint();
        });
      }
      const newBtn = sheet.querySelector("#agentNew");
      if (newBtn) {
        newBtn.addEventListener("click", () => {
          if (busy) return;
          newChat();
          msgs = load();
          paint();
        });
      }
      const clearBtn = sheet.querySelector("#agentClear");
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          if (busy) return;
          clear();
          msgs = [];
          paint();
        });
      }
      const delBtn = sheet.querySelector("#agentDelete");
      if (delBtn) {
        delBtn.addEventListener("click", () => {
          if (busy) return;
          deleteChat();
          msgs = load();
          paint();
        });
      }

      const input = sheet.querySelector("#agentInput");
      const mic = sheet.querySelector("#agentMic");
      if (!input || !mic) return;

      async function send(text) {
        const q = String(text || "").trim();
        if (!q || busy) return;
        busy = true;
        const priorAssistant = [...msgs]
          .reverse()
          .find((m) => m.role === "assistant" && !m.pending && m.content);
        const setPending = (stage) => {
          msgs[msgs.length - 1] = {
            role: "assistant",
            pending: stage,
            content: pendingLabel(stage, window.CycleState.lang),
            at: Date.now(),
          };
          save(msgs);
          paint();
        };
        msgs.push({ role: "user", content: q, at: Date.now() });
        save(msgs);
        paint();
        msgs.push({ role: "assistant", pending: "thinking", content: "", at: Date.now() });
        save(msgs);
        paint();

        const lang = window.CycleState.lang;
        const priorUser = [...msgs]
          .reverse()
          .find((m) => m.role === "user" && m.content && m.content !== q);
        const caps = detectCapabilities(
          q,
          priorUser && priorUser.content,
          priorAssistant && priorAssistant.content
        );
        const intent = primaryIntent(caps);
        let reply = "";
        try {
          const digestImageCooldown = async () => {
            while (lastImageAt) {
              const waitMs = imageCooldownMs - (Date.now() - lastImageAt);
              if (waitMs <= 400) break;
              const sec = Math.ceil(waitMs / 1000);
              msgs[msgs.length - 1] = {
                role: "assistant",
                pending: "image-wait",
                waitSec: sec,
                content: pendingLabel("image-wait", lang, sec),
                at: Date.now(),
              };
              save(msgs);
              paint();
              await sleep(Math.min(1000, waitMs));
            }
          };

          if (caps.meta) {
            const online =
              !!(window.CycleAPI && window.CycleAPI.searchWeb) &&
              !!(window.CycleAPI && window.CycleAPI.fetchAssetHistory);
            reply =
              lang === "en"
                ? online
                  ? "Yes — ask anything. Live quotes for prices, web search for other topics, and I can generate images when you ask."
                  : "Quote/search APIs are not available in this session."
                : online
                  ? "可以，什么都能问。报价走即时行情；其它走联网检索；要图可以说「生成一张…」，我会直接出图。"
                  : "当前会话里行情/检索接口不可用。";
          } else if (caps.chat) {
            reply = chatGreetingReply(lang);
          } else {
            let quoteFacts = "";
            let quoteReply = "";
            let searchBundle = { text: "", rows: [], error: "" };
            let searchAnswer = "";
            let researchText = "";

            const syms = resolveQuoteSymbols(q);
            const wantQuote = (caps.quote || caps.analysis) && syms.length;
            const wantSearch =
              (caps.search || caps.analysis || caps.weather || caps.open) &&
              !caps.research;
            const searchMode = caps.analysis
              ? "analysis"
              : caps.quote && !caps.analysis
                ? "price"
                : "open";

            // 并行：行情 +（研究 FactPack | 检索）
            setPending(
              caps.research
                ? "quote"
                : wantQuote
                  ? "quote"
                  : wantSearch
                    ? "search"
                    : "thinking"
            );
            const jobs = [];
            if (wantQuote && !caps.research) {
              jobs.push(
                fetchLiveQuotes(syms).then((quotes) => {
                  quoteFacts = formatQuoteFacts(quotes, lang);
                  if (caps.quote && !caps.analysis) {
                    quoteReply = formatQuoteReply(quotes, lang);
                  }
                })
              );
            }
            if (
              caps.research &&
              window.CycleResearch &&
              window.CycleResearch.researchAnswer
            ) {
              jobs.push(
                window.CycleResearch.researchAnswer(q, lang, syms)
                  .then((t) => {
                    researchText = t || "";
                  })
                  .catch(() => {
                    researchText = "";
                  })
              );
            }
            if (wantSearch) {
              jobs.push(
                fetchSearchBundle(q, lang, searchMode).then((bundle) => {
                  searchBundle = bundle || searchBundle;
                  searchAnswer = answerFromSearch(
                    q,
                    searchBundle.rows,
                    lang
                  );
                })
              );
            }
            if (jobs.length) await Promise.all(jobs);

            if (caps.weather && !searchAnswer) {
              setPending("search");
              searchAnswer = await fetchWttrWeather(q, lang);
            }

            // 模板骨架：研究路径优先（与关系页同一套量化）
            let template = "";
            if (caps.research && researchText) {
              template = researchText;
            } else if (caps.analysis) {
              template =
                buildAnalysisTemplate(
                  q,
                  searchBundle.rows,
                  quoteFacts,
                  lang
                ) ||
                analysisFallback(quoteFacts, searchAnswer, lang) ||
                "";
            } else if (caps.weather) {
              template = searchAnswer || "";
            } else if (caps.quote && !caps.analysis && quoteReply) {
              template = quoteReply;
            } else if (searchAnswer) {
              template = searchAnswer;
            }

            if (searchBundle.error === "login" && !template && wantSearch) {
              reply =
                lang === "en"
                  ? "Session expired — please sign in again, then retry."
                  : "登录已失效，请重新登录后再问。";
            } else if (caps.research && researchText) {
              // explainFactPack 已含三栏结构 / 模板回退，不再二次让 3B 自由发挥
              reply = researchText;
            } else if (caps.weather) {
              reply =
                template ||
                fallbackReply(lang, "open", false);
            } else if (caps.quote && !caps.analysis && quoteReply) {
              reply = quoteReply;
            } else if (
              // 有事实上下文时可选 3B 润色；失败回退模板
              template &&
              (caps.analysis || caps.open) &&
              (searchBundle.text || quoteFacts) &&
              window.CycleLLM &&
              window.CycleLLM.chat &&
              modelIsReady()
            ) {
              const webCtxParts = [];
              if (quoteFacts) webCtxParts.push(quoteFacts);
              if (searchBundle.text) webCtxParts.push(searchBundle.text);
              if (template && caps.analysis) {
                webCtxParts.push(
                  lang === "en"
                    ? "ANALYSIS DRAFT (polish, keep drivers, do not drop facts):\n" +
                      template
                    : "分析草稿（润色时保留驱动条目，禁止丢掉事实）：\n" +
                      template
                );
              }
              const mergedCtx = webCtxParts.join("\n\n");
              const priorText = priorAssistant ? priorAssistant.content : "";
              setPending("thinking");
              const live = await window.CycleLLM.chat(
                systemPrompt(lang, intent),
                buildMessages(msgs, q, lang, mergedCtx, {
                  priceQuestion: false,
                  openQuestion: caps.open && !caps.analysis,
                  generalQuestion: caps.open && !caps.analysis,
                  analysisQuestion: caps.analysis,
                  skipBoard: true,
                }),
                null,
                {
                  temperature: caps.analysis ? 0.25 : 0.35,
                  max_tokens: caps.analysis ? 420 : 360,
                  frequency_penalty: 0.7,
                  presence_penalty: 0.45,
                }
              );
              const polished =
                (live && live.ok && live.text && live.text.trim()) || "";
              const bad =
                !polished ||
                isLazyReply(polished, priorText) ||
                isUnhelpfulReply(polished) ||
                (caps.analysis &&
                  quoteReply &&
                  polished.replace(/\s+/g, "") ===
                    quoteReply.replace(/\s+/g, ""));
              reply = bad ? template : polished;
            } else if (template) {
              reply = template;
            } else if (caps.image && !caps.analysis) {
              reply = ""; // 纯生图下面补
            } else {
              reply = fallbackReply(
                lang,
                intent,
                !!(searchBundle.text || searchAnswer || quoteFacts)
              );
            }

            // 分析必须露出检索/点位，禁止空失败文案盖住模板
            if (
              caps.analysis &&
              template &&
              (!reply ||
                /没能整理出清晰驱动|could not finish a clean driver/i.test(
                  reply
                ))
            ) {
              reply = template;
            }

            // 生图：有分析正文 → 报告图；否则普通生图
            if (
              (caps.image || caps.reportVisual) &&
              window.CycleAPI &&
              window.CycleAPI.generateImage
            ) {
              await digestImageCooldown();
              setPending("image");
              if (caps.analysis && reply) {
                const prompt = buildReportImagePrompt(q, reply, lang);
                const result = await window.CycleAPI.generateImage(prompt);
                if (result && result.url) {
                  lastImageAt = Date.now();
                  imageCooldownMs = Number(result.cooldownMs) || 8000;
                  reply =
                    reply +
                    "\n\n---\n\n" +
                    buildImageReply(
                      reportImageLabel(q, reply, lang),
                      result.url,
                      lang,
                      result.provider
                    );
                }
              } else {
                const extracted = extractImagePrompt(
                  q,
                  priorUser && priorUser.content,
                  priorAssistant && priorAssistant.content
                );
                if (
                  !extracted.label &&
                  !(extracted.promptParts && extracted.promptParts.topic)
                ) {
                  if (!reply) {
                    reply =
                      lang === "en"
                        ? "Tell me what to draw, or ask after an analysis — e.g. “generate an image to express this”."
                        : "请告诉我要画什么，或在分析后说「生成一张图来表达」。";
                  }
                } else {
                  const prompt = enhanceImagePrompt(extracted, lang);
                  const result = await window.CycleAPI.generateImage(prompt);
                  if (!result || !result.url) {
                    if (!reply) {
                      reply =
                        lang === "en"
                          ? "Image generation failed this round. Please try again shortly."
                          : "这一轮生图失败，请稍后再试。";
                    }
                  } else {
                    lastImageAt = Date.now();
                    imageCooldownMs = Number(result.cooldownMs) || 8000;
                    const imgBlock = buildImageReply(
                      extracted.label,
                      result.url,
                      lang,
                      result.provider
                    );
                    reply = reply ? reply + "\n\n---\n\n" + imgBlock : imgBlock;
                  }
                }
              }
            } else if (
              (caps.image || caps.reportVisual) &&
              !reply
            ) {
              reply =
                lang === "en"
                  ? "Image generation is unavailable in this session."
                  : "当前会话无法生成图片。";
            }
          }

          reply = scrubFakeImages(reply);
        } catch (e) {
          reply = String(e && e.message ? e.message : e);
        }

        msgs[msgs.length - 1] = {
          role: "assistant",
          content: reply,
          at: Date.now(),
        };
        save(msgs);
        busy = false;
        paint();
        const inp = document.getElementById("agentInput");
        if (inp) inp.focus();
      }

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const v = input.value;
          input.value = "";
          send(v);
        }
      });

      let recognition = null;
      mic.addEventListener("click", () => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
          input.placeholder =
            window.CycleState.lang === "en"
              ? "Speech not supported — type instead"
              : "当前浏览器不支持语音，请键盘输入";
          input.focus();
          return;
        }
        if (recognition) {
          try {
            recognition.stop();
          } catch (_) {}
          recognition = null;
          mic.classList.remove("listening");
          return;
        }
        recognition = new SR();
        recognition.lang =
          window.CycleState.lang === "en"
            ? "en-US"
            : window.CycleState.lang === "zh-TW"
              ? "zh-TW"
              : "zh-CN";
        recognition.interimResults = false;
        recognition.onresult = (ev) => {
          const text =
            ev.results[0] && ev.results[0][0] && ev.results[0][0].transcript;
          if (text) send(text);
        };
        recognition.onend = () => {
          mic.classList.remove("listening");
          recognition = null;
        };
        recognition.onerror = () => {
          mic.classList.remove("listening");
          recognition = null;
        };
        mic.classList.add("listening");
        recognition.start();
      });

      input.focus();
    }

    if (statusUnsub) {
      try {
        statusUnsub();
      } catch (_) {}
      statusUnsub = null;
    }
    if (
      window.CycleLLM &&
      window.CycleLLM.onState &&
      window.CycleLLM.getStatus &&
      window.CycleLLM.getStatus().status !== "ready"
    ) {
      statusUnsub = window.CycleLLM.onState(() => {
        if (!document.documentElement.classList.contains("modal-open")) return;
        if (!sheet.classList.contains("agent-sheet")) return;
        const stLine = modelStatusLine();
        const sys = sheet.querySelector(".agent-msg.system");
        if (sys && stLine) sys.textContent = stLine;
        else if (!stLine && sys && !msgs.length) {
          sys.textContent = window.t("agentEmpty");
        }
      });
    }

    paint();
  }

  function close() {
    closeImageViewer();
    if (statusUnsub) {
      try {
        statusUnsub();
      } catch (_) {}
      statusUnsub = null;
    }
    const modal = document.getElementById("modal");
    const sheet = document.getElementById("sheet");
    if (!modal || !sheet) return;
    const ae = document.activeElement;
    if (ae && modal.contains(ae) && typeof ae.blur === "function") ae.blur();
    modal.classList.remove("open", "agent-modal");
    modal.setAttribute("aria-hidden", "true");
    document.documentElement.classList.remove("modal-open");
    sheet.className = "sheet";
    sheet.innerHTML = "";
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const view = document.getElementById("agentImageView");
    if (view && view.classList.contains("open")) {
      e.stopPropagation();
      closeImageViewer();
    }
  });

  return { open, close, clear, newChat, deleteChat, load };
})();
