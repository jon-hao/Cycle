/** Cycle Agent 对话弹窗（仅内存，不写 localStorage） */
window.CycleAgent = (function () {
  let memMsgs = [];
  let statusUnsub = null;

  function load() {
    return memMsgs.slice();
  }

  function save(msgs) {
    memMsgs = (msgs || []).slice(-80);
  }

  function clear() {
    memMsgs = [];
  }

  function escapeHtml(s) {
    return window.CycleMD
      ? window.CycleMD.escapeHtml(s)
      : String(s || "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
  }

  function pendingLabel(stage, lang) {
    const en = lang === "en";
    const tw = lang === "zh-TW";
    if (stage === "search") {
      return en ? "Searching network" : tw ? "聯網檢索中" : "联网检索中";
    }
    if (stage === "quote") {
      return en ? "Fetching live quotes" : tw ? "拉取即時行情中" : "拉取即时行情中";
    }
    return en ? "Thinking" : tw ? "思考中" : "思考中";
  }

  function formatMsg(m) {
    if (m && m.pending) {
      const lang = (window.CycleState && window.CycleState.lang) || "zh";
      return `<span class="agent-pending" data-stage="${escapeHtml(m.pending)}"><span class="agent-pending-dot" aria-hidden="true"></span><span class="agent-pending-text">${escapeHtml(pendingLabel(m.pending, lang))}</span><span class="agent-pending-ellipsis" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
    }
    if (m.role === "assistant" && window.CycleMD) {
      return window.CycleMD.render(m.content);
    }
    return escapeHtml(m.content);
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
    const general = intent === "general";
    const analysis = intent === "analysis";
    if (lang === "en") {
      if (general) {
        return [
          "You are Cycle Agent, a helpful assistant.",
          "LIVE SEARCH is ground truth for weather, travel/flights, places, and daily facts.",
          "Answer directly from LIVE SEARCH (routes, fares, times if present). Never say you only do futures. Do not ask for tickers like GC=F.",
          "Short Markdown only — never HTML/CSS. No trade calls. No confirmation questions.",
        ].join(" ");
      }
      if (analysis) {
        return [
          "You are Cycle Agent, a macro desk assistant.",
          "User wants drivers/factors, not a raw quote dump.",
          "Use LIVE QUOTE only as context level; lead with 3-5 key drivers from LIVE SEARCH (rates, USD, risk, flows, regulation, geopolitics as relevant).",
          "Never invent prices. Short Markdown. No trade calls. No confirmation questions.",
        ].join(" ");
      }
      return [
        "You are Cycle Agent, a macro desk assistant.",
        "LIVE QUOTE / LIVE SEARCH blocks are ground truth. Never invent prices, levels, or dates.",
        "If live data is missing, say you could not fetch it — do not guess (e.g. never invent gold at 1820).",
        "Do not repeat a previous wrong answer. Prefer new facts from LIVE blocks.",
        "Answer with short Markdown only — never HTML/CSS tags. GFM tables: one row per line. No trade calls. No confirmation questions.",
      ].join(" ");
    }
    if (lang === "zh-TW") {
      if (general) {
        return [
          "你是 Cycle Agent，通用助手。",
          "「聯網檢索」是天氣、機票/行程、地理等事實來源。",
          "請直接根據檢索回答（航線、票價、時刻若有就寫出）。不要說自己只做期貨，不要要求 GC=F。",
          "只用簡短 Markdown，禁止 HTML/CSS。不要喊買賣，不要反問。",
        ].join("");
      }
      if (analysis) {
        return [
          "你是 Cycle Agent，宏觀助手。",
          "用戶要的是驅動/因素，不是只報一個價格。",
          "即時行情只作點位背景；重點用聯網檢索列出 3–5 個關鍵驅動（利率、美元、風險偏好、資金、監管、地緣等）。",
          "禁止編造價格。簡短 Markdown。不要喊買賣，不要反問。",
        ].join("");
      }
      return [
        "你是 Cycle Agent，宏觀助手。",
        "「即時行情 / 聯網檢索」區塊是事實來源；禁止編造價格、點位、日期。",
        "若沒有即時數據，要明確說沒取到，絕不可瞎猜（例如把黃金說成 1820）。",
        "禁止重複上一輪錯誤答案。優先用 LIVE 區塊的新事實。",
        "只用簡短 Markdown 作答，禁止輸出 HTML/CSS 標籤；表格每行單獨換行。不要喊買賣，不要反問。",
      ].join("");
    }
    if (general) {
      return [
        "你是 Cycle Agent，通用助手。",
        "「联网检索」是天气、机票/行程、地理等事实来源。",
        "请直接根据检索回答（航线、票价、时刻若有就写出）。不要说自己只做期货，不要要求 GC=F。",
        "只用简短 Markdown，禁止 HTML/CSS。不要喊买卖，不要反问。",
      ].join("");
    }
    if (analysis) {
      return [
        "你是 Cycle Agent，宏观助手。",
        "用户要的是驱动/因素，不是只报一个价格。",
        "即时行情只作点位背景；重点用联网检索列出 3–5 个关键驱动（利率、美元、风险偏好、资金、监管、地缘等）。",
        "禁止编造价格。简短 Markdown。不要喊买卖，不要反问。",
      ].join("");
    }
    return [
      "你是 Cycle Agent，宏观助手。",
      "「即时行情 / 联网检索」区块是事实来源；禁止编造价格、点位、日期。",
      "若没有即时数据，要明确说没取到，绝不可瞎猜（例如把黄金说成 1820）。",
      "禁止重复上一轮错误答案。优先用 LIVE 区块的新事实。",
      "只用简短 Markdown 作答，禁止输出 HTML/CSS 标签；表格必须每行单独换行。不要喊买卖，不要反问。",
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

  function isGeneralFactQuestion(q) {
    const t = String(q || "");
    if (isPriceQuestion(t) && !isTravelOrLocalQuestion(t)) return false;
    if (wantsDriverAnalysis(t)) return false;
    return (
      isTravelOrLocalQuestion(t) ||
      /天气|天氣|气温|氣溫|温度|溫度|下雨|几度|幾度|weather|temperature|人口|首都|海拔|时差|時差|几点|幾點|距离|距離|怎么走|怎麼走|是什么|是什麼|meaning|wikipedia|百科|翻译|翻譯|几点开|營業/i.test(
        t
      )
    );
  }

  /**
   * 意图优先级（根因修复）：
   * analysis > general > price(符号/报价词) > macro
   * 绝不能「提到比特币」就强制行情直出，否则驱动题会被短路。
   */
  function classifyIntent(q) {
    if (isMetaConnectivity(q)) return "meta";
    if (wantsDriverAnalysis(q)) return "analysis";
    if (isGeneralFactQuestion(q)) return "general";
    if (isPriceQuestion(q) || resolveQuoteSymbols(q).length) return "price";
    return "macro";
  }

  function isUnhelpfulReply(text) {
    const t = String(text || "").trim();
    if (!t) return true;
    return /无法获取实时|無法獲取即時|无法获取|無法獲取|currently unavailable|not available in real-?time|没有实时|沒有即時|暂无.*(?:价格|行情|机票)|暫無.*(?:價格|行情|機票)|请稍后再试|請稍後再試|I could not fetch/i.test(
      t
    );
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

  async function fetchSearchBundle(q, lang, intent) {
    if (!window.CycleAPI || !window.CycleAPI.searchWeb) {
      return { text: "", rows: [] };
    }
    if (isAffirmShort(q) || isMetaConnectivity(q)) {
      return { text: "", rows: [] };
    }
    let query = needsWebSearch(q) ? String(q || "").trim() : "";
    if (!query) return { text: "", rows: [] };
    if (intent === "price") {
      const syms = resolveQuoteSymbols(query);
      const tip = syms.map((s) => s.symbol).join(" ");
      query =
        lang === "en"
          ? `${query} ${tip} latest price USD today`
          : `${query} ${tip} 最新价格 行情 今日`;
    } else if (intent === "analysis") {
      const syms = resolveQuoteSymbols(query);
      const tip = syms.map((s) => s.nameZh || s.symbol).join(" ");
      query =
        lang === "en"
          ? `${query} ${tip} key drivers factors why down up market today`
          : `${query} ${tip} 关键驱动 影响因素 为什么 下跌 上涨 市场 今日`;
    } else if (intent === "general") {
      query = isTravelOrLocalQuestion(query)
        ? lang === "en"
          ? `${query} flights tickets fares schedule today`
          : `${query} 航班 机票 票价 时刻 今日`
        : lang === "en"
          ? `${query} today latest`
          : `${query} 今天 最新`;
    }
    try {
      const data = await window.CycleAPI.searchWeb(query);
      const rows = ((data && data.results) || []).filter(Boolean);
      if (!rows.length) return { text: "", rows: [] };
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
      return { text, rows };
    } catch (_) {
      return { text: "", rows: [] };
    }
  }

  /** 模型复读/空话时：直接用检索摘要成答 */
  function answerFromSearch(q, rows, lang) {
    if (!rows || !rows.length) return "";
    const blob = rows
      .map((r) => `${r.title || ""} ${r.snippet || ""}`)
      .join(" \n ");
    const en = lang === "en";

    if (/天气|天氣|气温|氣溫|温度|溫度|几度|幾度|weather|temperature/i.test(q)) {
      const temps = [];
      const re = /(-?\d{1,2}(?:\.\d)?)\s*(?:℃|℉|°\s*[CFcf]|度)/g;
      let m;
      while ((m = re.exec(blob)) && temps.length < 4) {
        temps.push(m[0].replace(/\s+/g, ""));
      }
      const place =
        (String(q).match(
          /([\u4e00-\u9fff]{2,8}|[A-Za-z][A-Za-z\s]{2,24})(?=.*(天气|天氣|气温|氣溫|温度|溫度|weather|temperature|几度|幾度))/
        ) || [])[1] || "";
      if (temps.length) {
        const uniq = [...new Set(temps)].slice(0, 3).join(" / ");
        if (en) {
          return `Live search for${place ? " " + place.trim() : ""} weather mentions **${uniq}**. Sources may differ by hour/station — treat as approximate.`;
        }
        return `根据联网检索，${place ? place.trim() : "当地"}天气相关结果里出现气温约 **${uniq}**（来源/时次可能不同，仅供参考）。`;
      }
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
      .slice(0, 4)
      .map((r) => {
        const title = String(r.title || "").trim();
        const snip = String(r.snippet || "").replace(/\s+/g, " ").trim();
        if (title && snip) return `**${title}**：${snip.slice(0, 140)}`;
        return title || snip.slice(0, 160);
      })
      .filter(Boolean);
    if (!bits.length) return "";
    if (en) {
      return `From live search:\n\n- ${bits.join("\n- ")}`;
    }
    return `根据联网检索：\n\n- ${bits.join("\n- ")}`;
  }

  function fallbackReply(lang, intent, hasSearch) {
    if (intent === "general") {
      if (lang === "en") {
        return hasSearch
          ? "I found search notes but could not cleanly phrase them. Please rephrase the question, or try again in a moment."
          : "I could not fetch a live search hit for that question. Please try again shortly.";
      }
      if (lang === "zh-TW") {
        return hasSearch
          ? "已找到檢索線索，但未能整理成清晰回答。請換個說法，或稍後再試。"
          : "這一輪沒取到可用的聯網結果。請稍後再試，或換個問法。";
      }
      return hasSearch
        ? "已找到检索线索，但没能整理成清楚回答。请换个说法，或稍后再试。"
        : "这一轮没取到可用的联网结果。请稍后再试，或换个问法。";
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
        ? "I have search/quote notes but the local model looped. Ask again with a clearer ticker or macro question."
        : "I could not fetch a live quote or search hit, so I will not invent a price. Try again in a moment.";
    }
    if (lang === "zh-TW") {
      return hasSearch
        ? "已拿到檢索/行情線索，但本地模型又在複讀。請換個更清楚的品種或宏觀問題再問。"
        : "這一輪沒取到即時行情或檢索結果，我不會編造價格。請稍後再試。";
    }
    return hasSearch
      ? "已拿到检索/行情线索，但本地模型又在复读。请换个更清楚的品种或宏观问题再问。"
      : "这一轮没取到即时行情或检索结果，我不会编造价格。请稍后再试。";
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
    const generalQ = !!(opts && opts.generalQuestion);
    const analysisQ = !!(opts && opts.analysisQuestion);
    const skipBoard = !!(opts && opts.skipBoard) || generalQ;
    let history = msgs
      .filter((m) => m.role === "user" || m.role === "assistant")
      .slice(0, -1);
    if (priceQ || generalQ || analysisQ || isMetaConnectivity(q)) {
      history = history.filter((m) => m.role === "user").slice(-2);
    } else {
      history = history.slice(-6);
    }
    history = history.map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || "").slice(0, 400),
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
    const closing = generalQ
      ? lang === "en"
        ? "Answer now in Markdown from LIVE SEARCH. Do not ask for tickers. No repeated sentences."
        : "请立刻用 Markdown、根据联网检索直接回答。不要要求期货代码。禁止复读。"
      : analysisQ
        ? lang === "en"
          ? "Answer with 3-5 key drivers from LIVE SEARCH. Quote is context only — never reply with only one price line."
          : "请根据联网检索列出 3–5 个关键驱动。行情只作点位背景，禁止只回一行价格。"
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
    if (st.status === "downloading") {
      const pct = Math.round((st.progress || 0) * 100);
      return lang === "en"
        ? `Model downloading… ${pct}%${st.text ? " · " + st.text : ""}`
        : `模型下载中… ${pct}%${st.text ? " · " + st.text : ""}`;
    }
    if (st.status === "error") {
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
          <h2 class="card-title">${window.t("agentTitle")}</h2>
          <div class="agent-actions">
            <button type="button" class="btn tiny" id="agentClear">${window.t(
              "clearChat"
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
      if (body) body.scrollTop = body.scrollHeight;

      sheet.querySelectorAll("[data-close]").forEach((b) => {
        b.addEventListener("click", close);
      });
      const clearBtn = sheet.querySelector("#agentClear");
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          clear();
          msgs = [];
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
        const intent = classifyIntent(q);
        let reply = "";
        try {
          // 行情：仅「报价意图」可直出；analysis 只把行情当背景事实
          let quoteFacts = "";
          let quoteReply = "";
          const syms = resolveQuoteSymbols(q);
          if ((intent === "price" || intent === "analysis") && syms.length) {
            setPending("quote");
            const quotes = await fetchLiveQuotes(syms);
            quoteFacts = formatQuoteFacts(quotes, lang);
            if (intent === "price") {
              quoteReply = formatQuoteReply(quotes, lang);
            }
          }

          if (intent === "meta") {
            const online =
              !!(window.CycleAPI && window.CycleAPI.searchWeb) &&
              !!(window.CycleAPI && window.CycleAPI.fetchAssetHistory);
            reply =
              lang === "en"
                ? online
                  ? "Yes — live quotes for price questions, web search for travel/weather, and search+quote context for driver analysis."
                  : "Quote/search APIs are not available in this session."
                : online
                  ? "可以。报价题走即时行情；机票/天气走联网检索；「影响因素」类会检索驱动，行情只作点位背景。"
                  : "当前会话里行情/检索接口不可用。";
          } else if (intent === "price" && quoteReply) {
            // 只有纯报价题才允许行情短路
            reply = quoteReply;
          } else if (window.CycleLLM && window.CycleLLM.chat) {
            const webCtxParts = [];
            if (quoteFacts) webCtxParts.push(quoteFacts);
            setPending("search");
            const searchBundle = await fetchSearchBundle(q, lang, intent);
            if (searchBundle.text) webCtxParts.push(searchBundle.text);
            const mergedCtx = webCtxParts.join("\n\n");
            const searchAnswer = answerFromSearch(q, searchBundle.rows, lang);
            const priceQ = intent === "price";
            const generalQ = intent === "general";
            const analysisQ = intent === "analysis";
            const priorText = priorAssistant ? priorAssistant.content : "";

            setPending("thinking");
            const live = await window.CycleLLM.chat(
              systemPrompt(lang, intent),
              buildMessages(msgs, q, lang, mergedCtx, {
                priceQuestion: priceQ,
                generalQuestion: generalQ,
                analysisQuestion: analysisQ,
                skipBoard: priceQ || generalQ,
              }),
              null,
              {
                temperature: priceQ ? 0.15 : generalQ ? 0.2 : analysisQ ? 0.3 : 0.35,
                max_tokens: analysisQ ? 380 : generalQ ? 280 : 320,
                frequency_penalty: 0.85,
                presence_penalty: 0.55,
              }
            );
            reply = (live && live.ok && live.text && live.text.trim()) || "";

            const bad =
              !reply ||
              isLazyReply(reply, priorText) ||
              isUnhelpfulReply(reply) ||
              (analysisQ && quoteReply && reply.replace(/\s+/g, "") === quoteReply.replace(/\s+/g, ""));

            if (bad) {
              if (mergedCtx && !generalQ) {
                const retry = await window.CycleLLM.chat(
                  systemPrompt(lang, intent),
                  [
                    {
                      role: "user",
                      content:
                        mergedCtx +
                        "\n\n" +
                        (lang === "en"
                          ? analysisQ
                            ? `Question: ${q}\nList 3-5 drivers from LIVE SEARCH. Quote is context only — do not answer with a single price line.`
                            : `Question: ${q}\nUse ONLY the LIVE blocks above. Answer directly. No tickers unless asked. No repetition.`
                          : analysisQ
                            ? `问题：${q}\n根据联网检索列出 3–5 个关键驱动。行情只是点位背景，禁止只回一行价格。`
                            : `问题：${q}\n只根据上面的 LIVE/检索作答，直接回答。除非用户在问行情，否则不要提期货代码。禁止复读。`),
                    },
                  ],
                  null,
                  {
                    temperature: 0.1,
                    max_tokens: analysisQ ? 320 : 220,
                    frequency_penalty: 1.0,
                    presence_penalty: 0.7,
                  }
                );
                if (
                  retry &&
                  retry.ok &&
                  retry.text &&
                  !isLazyReply(retry.text, priorText) &&
                  !isUnhelpfulReply(retry.text)
                ) {
                  reply = retry.text.trim();
                }
              }
              if (
                !reply ||
                isLazyReply(reply, priorText) ||
                isUnhelpfulReply(reply)
              ) {
                reply =
                  searchAnswer ||
                  (analysisQ && quoteFacts
                    ? (lang === "en"
                        ? `${quoteFacts.replace(/^LIVE QUOTE DATA[^\n]*\n/, "Spot context:\n")}\n\nI could not finish a clean driver ranking from search this round.`
                        : `${quoteFacts.replace(/^即时行情[^\n]*\n/, "点位背景：\n")}\n\n这一轮检索没能整理出清晰驱动排序，请稍后再问。`)
                    : null) ||
                  fallbackReply(lang, intent, !!mergedCtx);
              }
            }
          } else {
            setPending("search");
            const searchBundle = await fetchSearchBundle(q, lang, intent);
            reply =
              answerFromSearch(q, searchBundle.rows, lang) ||
              (intent === "price" && quoteReply) ||
              (lang === "en" ? "Agent unavailable." : "Agent 暂不可用。");
          }

          // 纯报价题：模型复读时回退行情原文
          if (
            intent === "price" &&
            quoteReply &&
            priorAssistant &&
            isLazyReply(reply, priorAssistant.content)
          ) {
            reply = quoteReply;
          }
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

  return { open, close, clear, load };
})();
