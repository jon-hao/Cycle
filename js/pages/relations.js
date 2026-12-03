window.CyclePages = window.CyclePages || {};

window.CyclePages.relations = (function () {
  const PIN_KEY = "cycle-relations-pins";
  /** 可量化代理：政策/情绪/利率/风险偏好/商品；地缘政治靠检索叙事补全 */
  const FACTOR_DEFS = [
    { id: "tnx", symbol: "^TNX", nameZh: "美债10年收益率", nameEn: "US 10Y Yield", kind: "rates" },
    { id: "tyx", symbol: "^TYX", nameZh: "美债30年收益率", nameEn: "US 30Y Yield", kind: "rates" },
    { id: "irx", symbol: "^IRX", nameZh: "美债3月收益率", nameEn: "US 3M Yield", kind: "policy" },
    { id: "dxy", symbol: "DX-Y.NYB", nameZh: "美元指数", nameEn: "DXY", kind: "fx" },
    { id: "cl", symbol: "CL=F", nameZh: "WTI原油", nameEn: "WTI Crude", kind: "geo" },
    { id: "vix", symbol: "^VIX", nameZh: "VIX波动率", nameEn: "VIX", kind: "sentiment" },
    { id: "gc", symbol: "GC=F", nameZh: "黄金期货", nameEn: "Gold", kind: "geo" },
    { id: "hg", symbol: "HG=F", nameZh: "铜期货", nameEn: "Copper", kind: "growth" },
    { id: "zb", symbol: "ZB=F", nameZh: "美债期货", nameEn: "US Bond Futures", kind: "rates" },
  ];

  const FACTOR_DEFS_CN = [
    { id: "sse", symbol: "000001.SS", nameZh: "上证指数", nameEn: "SSE Composite", kind: "equity" },
    { id: "hsi", symbol: "^HSI", nameZh: "恒生指数", nameEn: "Hang Seng", kind: "equity" },
    { id: "tnx", symbol: "^TNX", nameZh: "美债10年收益率", nameEn: "US 10Y Yield", kind: "rates" },
    { id: "dxy", symbol: "DX-Y.NYB", nameZh: "美元指数", nameEn: "DXY", kind: "fx" },
    { id: "cl", symbol: "CL=F", nameZh: "WTI原油", nameEn: "WTI Crude", kind: "geo" },
    { id: "vix", symbol: "^VIX", nameZh: "VIX波动率", nameEn: "VIX", kind: "sentiment" },
    { id: "gc", symbol: "GC=F", nameZh: "黄金期货", nameEn: "Gold", kind: "geo" },
    { id: "hg", symbol: "HG=F", nameZh: "铜期货", nameEn: "Copper", kind: "growth" },
  ];

  function factorUniverse(asset) {
    const isCn =
      (asset &&
        (/(\.SS|\.SZ|\.SH)$/i.test(asset.symbol) ||
          /上证|沪深|恒生|A股|中国/i.test(
            String(asset.nameZh || asset.name || "")
          ))) ||
      (window.CycleState && window.CycleState.country === "CN");
    return isCn ? FACTOR_DEFS_CN : FACTOR_DEFS;
  }

  const DEFAULTS = [
    { id: "es", symbol: "ES=F", nameZh: "标普500期货主连", nameEn: "S&P 500 Futures", period: "1y" },
    { id: "nq", symbol: "NQ=F", nameZh: "纳斯达克期货主连", nameEn: "Nasdaq Futures", period: "1y" },
    { id: "ym", symbol: "YM=F", nameZh: "道琼斯期货主连", nameEn: "Dow Futures", period: "1y" },
    { id: "gc", symbol: "GC=F", nameZh: "黄金期货主连", nameEn: "Gold Futures", period: "1y" },
    { id: "si", symbol: "SI=F", nameZh: "白银期货主连", nameEn: "Silver Futures", period: "1y" },
    { id: "btc", symbol: "BTC=F", nameZh: "比特币期货主连", nameEn: "Bitcoin Futures", period: "1y" },
    { id: "tyx", symbol: "^TYX", nameZh: "美国30年期国债收益率", nameEn: "US 30Y Yield", period: "1y" },
    { id: "sse", symbol: "000001.SS", nameZh: "上证指数", nameEn: "SSE Composite", period: "1y" },
    // Yahoo 无恒指期货连续合约，改用恒生指数 ^HSI
    { id: "hi", symbol: "^HSI", nameZh: "恒生指数", nameEn: "Hang Seng Index", period: "1y" },
  ];

  const cache = new Map();
  let renderSeq = 0;
  let searchTimer = null;

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function assetName(a) {
    const lang = window.CycleState.lang;
    if (lang === "en") return a.nameEn || a.name || a.symbol;
    return a.nameZh || a.name || a.symbol;
  }

  function factorName(f) {
    const lang = window.CycleState.lang;
    return lang === "en" ? f.nameEn : f.nameZh;
  }

  function normalizePin(a) {
    const base = Object.assign({ period: "1y" }, a, {
      period: (a && a.period) || "1y",
    });
    // 旧版错误代码迁移
    if (base.symbol === "HSI=F" || base.symbol === "HI=F") {
      base.symbol = "^HSI";
      base.id = "hi";
      base.nameZh = "恒生指数";
      base.nameEn = "Hang Seng Index";
      base.name = base.nameZh;
    }
    return base;
  }

  async function loadPins() {
    try {
      const remote = await window.CycleAPI.getRelationPins();
      if (Array.isArray(remote) && remote.length) {
        return remote.map(normalizePin);
      }
    } catch (_) {}
    // 首次：迁移本机缓存，否则写入默认列表到账号
    let local = null;
    try {
      const raw = localStorage.getItem(PIN_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length) local = arr.map(normalizePin);
      }
    } catch (_) {}
    const seed = local || DEFAULTS.map((a) => Object.assign({}, a));
    try {
      await window.CycleAPI.setRelationPins(seed);
      localStorage.removeItem(PIN_KEY);
    } catch (_) {}
    return seed;
  }

  let saveTimer = null;
  function savePins(list) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      window.CycleAPI.setRelationPins(list).catch(() => {});
    }, 280);
  }

  function returns(series) {
    const out = [];
    for (let i = 1; i < series.length; i++) {
      const a = series[i - 1].v;
      const b = series[i].v;
      if (a == null || b == null || !a) continue;
      out.push({ d: series[i].d, v: (b - a) / a });
    }
    return out;
  }

  function alignByDate(a, b) {
    const map = new Map(b.map((p) => [p.d, p.v]));
    const xa = [];
    const xb = [];
    a.forEach((p) => {
      if (map.has(p.d)) {
        xa.push(p.v);
        xb.push(map.get(p.d));
      }
    });
    return { xa, xb };
  }

  function pearson(xa, xb) {
    const n = Math.min(xa.length, xb.length);
    if (n < 8) return null;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += xa[i];
      sy += xb[i];
    }
    const mx = sx / n;
    const my = sy / n;
    let num = 0;
    let dx = 0;
    let dy = 0;
    for (let i = 0; i < n; i++) {
      const vx = xa[i] - mx;
      const vy = xb[i] - my;
      num += vx * vy;
      dx += vx * vx;
      dy += vy * vy;
    }
    if (dx < 1e-12 || dy < 1e-12) return null;
    return num / Math.sqrt(dx * dy);
  }

  function rollingCorrFlipMarkers(assetRet, factorRet, win) {
    const { xa, xb } = alignByDate(assetRet, factorRet);
    const markers = [];
    if (xa.length < win + 5) return markers;
    let prev = null;
    for (let i = win; i < xa.length; i++) {
      const c = pearson(xa.slice(i - win, i), xb.slice(i - win, i));
      if (c == null) continue;
      if (prev != null && Math.sign(prev) !== Math.sign(c) && Math.abs(c - prev) > 0.35) {
        markers.push({ idx: Math.round((i / xa.length) * Math.max(1, assetRet.length - 1)), label: "驱动切换" });
        if (markers.length >= 4) break;
      }
      prev = c;
    }
    return markers;
  }

  async function history(symbol, range) {
    const key = symbol + "|" + range;
    if (cache.has(key)) return cache.get(key);
    const d = await window.CycleAPI.fetchAssetHistory(symbol, range);
    if (d && d.series) cache.set(key, d);
    return d;
  }

  function pickFactors(asset) {
    return factorUniverse(asset)
      .filter((f) => f.symbol !== asset.symbol)
      .slice(0, 7);
  }

  async function qualitativeNote(asset, top, period) {
    const lang = window.CycleState.lang;
    const name = assetName(asset);
    const corrLine = (top || [])
      .map(
        (f) =>
          `${f.name}: corr=${f.corr.toFixed(2)}, kind=${f.kind || "stat"}`
      )
      .join("; ");
    let searchBits = "";
    if (window.CycleAPI && window.CycleAPI.searchWeb) {
      try {
        const q =
          lang === "en"
            ? `${name} drivers geopolitics policy rates sentiment`
            : `${name} 驱动 地缘政治 政策 美债 情绪`;
        const data = await window.CycleAPI.searchWeb(q);
        const rows = (data && data.results) || [];
        searchBits = rows
          .slice(0, 4)
          .map((r) => `- ${r.title || ""}: ${String(r.snippet || "").slice(0, 100)}`)
          .join("\n");
      } catch (_) {}
    }
    if (
      window.CycleLLM &&
      window.CycleLLM.chat &&
      window.CycleLLM.getStatus &&
      window.CycleLLM.getStatus().status === "ready"
    ) {
      try {
        const system =
          lang === "en"
            ? "You are a macro desk. Combine statistical correlations with geopolitics/policy/sentiment from search notes. 2-4 short Chinese or English sentences matching user language. Say correlation≠causation. No trade calls."
            : "你是宏观研究助手。把统计相关性与检索里的地缘政治/国家政策/情绪/利率线索合成 2–4 句综合关系判断。必须强调相关≠因果。禁止喊买卖。";
        const user =
          (lang === "en"
            ? `Asset ${name}, window ${period}. Stats: ${corrLine}\nSearch:\n${searchBits || "(none)"}\nWrite a brief integrated driver read.`
            : `资产 ${name}，窗口 ${period}。统计：${corrLine}\n检索：\n${searchBits || "（无）"}\n请写综合驱动关系（利率/政策/情绪/地缘），勿只复述相关系数。`);
        const live = await window.CycleLLM.chat(system, user, null, {
          max_tokens: 180,
        });
        if (live && live.ok && live.text) return live.text.trim();
      } catch (_) {}
    }
    if (top && top.length) {
      const lead = top[0];
      const kindHint =
        lead.kind === "rates" || lead.kind === "policy"
          ? lang === "en"
            ? "rates/policy"
            : "利率/政策"
          : lead.kind === "sentiment"
            ? lang === "en"
              ? "risk sentiment"
              : "风险情绪"
            : lead.kind === "geo"
              ? lang === "en"
                ? "geo/commodity"
                : "地缘/商品"
              : lang === "en"
                ? "macro proxy"
                : "宏观代理";
      return lang === "en"
        ? `Strongest measurable link: ${lead.name} (${lead.corr >= 0 ? "+" : ""}${(lead.corr * 100).toFixed(0)}%, ${kindHint}). Geopolitics/policy need live search — enable AI model for fuller narrative. Correlation ≠ causation.`
        : `可量化关联最强：${lead.name}（${lead.corr >= 0 ? "+" : ""}${(lead.corr * 100).toFixed(0)}%，偏${kindHint}）。地缘/政策叙事需联网+模型补全。相关≠因果。`;
    }
    return null;
  }

  async function analyzeAsset(asset) {
    const period = asset.period || "1y";
    const main = await history(asset.symbol, period);
    if (!main || !main.series || main.series.length < 10) {
      return { asset, series: [], factors: [], markers: [], note: null };
    }
    const assetRet = returns(main.series);
    const factors = [];
    const factorSeries = [];
    for (const f of pickFactors(asset)) {
      try {
        const h = await history(f.symbol, period);
        if (!h || !h.series || h.series.length < 10) continue;
        const fr = returns(h.series);
        const { xa, xb } = alignByDate(assetRet, fr);
        const corr = pearson(xa, xb);
        if (corr == null) continue;
        factors.push({
          id: f.id,
          symbol: f.symbol,
          kind: f.kind,
          name: factorName(f),
          corr,
          series: h.series,
        });
        factorSeries.push({ id: f.id, name: factorName(f), series: h.series, corr });
      } catch (_) {}
    }
    factors.sort((a, b) => Math.abs(b.corr) - Math.abs(a.corr));
    const top = factors.slice(0, 4);
    const absSum = top.reduce((s, f) => s + Math.abs(f.corr), 0) || 1;
    top.forEach((f) => {
      f.weight = Math.abs(f.corr) / absSum;
    });

    let markers = [];
    if (top[0]) {
      const fr = returns(top[0].series);
      markers = rollingCorrFlipMarkers(assetRet, fr, Math.min(60, Math.floor(assetRet.length / 4)));
    }

    const note = await qualitativeNote(asset, top, period);

    return {
      asset,
      series: main.series,
      factors: top,
      factorSeries,
      markers,
      note,
      name: main.name || assetName(asset),
    };
  }

  function kindLabel(kind) {
    const lang = window.CycleState.lang;
    const map =
      lang === "en"
        ? {
            rates: "rates",
            policy: "policy",
            sentiment: "sentiment",
            geo: "geo",
            fx: "FX",
            growth: "growth",
            equity: "equity",
          }
        : {
            rates: "利率",
            policy: "政策",
            sentiment: "情绪",
            geo: "地缘",
            fx: "汇率",
            growth: "增长",
            equity: "股市",
          };
    return map[kind] || "";
  }

  function factorChips(factors) {
    if (!factors || !factors.length) {
      return `<div class="rel-factors muted tiny">${window.t("missing")}</div>`;
    }
    return `<ul class="rel-factors">${factors
      .map((f) => {
        const up = f.corr >= 0;
        const k = kindLabel(f.kind);
        return `<li class="${up ? "pos" : "neg"}">
          <span class="rel-arrow" aria-hidden="true">${up ? "▲" : "▼"}</span>
          <span class="rel-fname">${escapeHtml(f.name)}${
          k ? `<span class="rel-kind"> · ${escapeHtml(k)}</span>` : ""
        }</span>
          <span class="rel-pct">${(f.weight * 100).toFixed(0)}%</span>
        </li>`;
      })
      .join("")}</ul>`;
  }

  function paintMiniChart(canvas, series) {
    if (!canvas || !series || !series.length) return;
    window.CycleCharts.lineChart(canvas, series, {
      padL: 8,
      padR: 6,
      padT: 8,
      padB: 8,
      xTicks: 2,
      yUnit: "",
      color: "#0f6e56",
    });
  }

  async function openDetail(analysis, onPeriodChange) {
    const asset = analysis.asset;
    let period = asset.period || "1y";
    let current = analysis;
    let chartCtl = null;
    let periodBusy = false;
    let periodCtl = null;

    function periodOptions() {
      return [
        { value: "1y", label: window.t("relationsPeriod1y") },
        { value: "10y", label: window.t("relationsPeriod10y") },
        { value: "30y", label: window.t("relationsPeriod30y") },
      ];
    }

    function legendHtml(seriesList) {
      return `<div class="rel-chart-legend" aria-hidden="true">${seriesList
        .map(
          (s) =>
            `<span class="rel-leg-item"><i style="background:${escapeHtml(
              s.color
            )}"></i>${escapeHtml(s.label)}</span>`
        )
        .join("")}</div>`;
    }

    async function applyPeriod(next) {
      if (!next || next === period || periodBusy) return;
      periodBusy = true;
      if (periodCtl && periodCtl.setDisabled) periodCtl.setDisabled(true);
      period = next;
      asset.period = period;
      const sheet = document.getElementById("sheet");
      if (sheet) {
        const note = sheet.querySelector(".rel-ai-note");
        if (note) note.textContent = window.t("relationsLoading");
      }
      try {
        current = await analyzeAsset(asset);
        if (typeof onPeriodChange === "function") onPeriodChange(asset, current);
        paintModal();
      } catch (_) {
        periodBusy = false;
        if (periodCtl && periodCtl.setDisabled) periodCtl.setDisabled(false);
        const note = document.querySelector(".rel-ai-note");
        if (note) note.textContent = window.t("loadError");
      }
    }

    function paintModal() {
      const seriesList = [
        {
          label: assetName(asset),
          color: "#0f6e56",
          points: current.series,
        },
      ].concat(
        (current.factors || []).slice(0, 3).map((f, i) => ({
          label: f.name,
          color: ["#3d8bfd", "#e4572e", "#b08900"][i],
          points: f.series,
        }))
      );

      window.CycleUI.openModal(`
        <div class="sheet-head">
          <h2 class="card-title">${escapeHtml(assetName(asset))}</h2>
          <button type="button" class="icon-btn" data-close>×</button>
        </div>
        <div class="rel-period-row">
          <span class="card-label">${window.t("kSpan")}</span>
          <div class="sq-select rel-period-select" id="relPeriodSelect" data-value="${period}"></div>
        </div>
        ${legendHtml(seriesList)}
        <canvas class="chart rel-detail-chart" id="relDetailChart" height="260"></canvas>
        <div class="rel-detail-factors">
          <h3 class="card-label">${window.t("relationsFactors")}</h3>
          ${factorChips(current.factors)}
        </div>
        <p class="rel-ai-note card-content">${escapeHtml(current.note || "")}</p>
        <p class="tiny muted">${window.t("relationsAiNote")}</p>
      `);

      const periodEl = document.getElementById("relPeriodSelect");
      if (periodEl && window.CycleSelect) {
        periodCtl = window.CycleSelect.mount(periodEl, periodOptions(), period, (v) => {
          applyPeriod(v);
        });
        if (periodBusy && periodCtl.setDisabled) periodCtl.setDisabled(true);
      }

      requestAnimationFrame(() => {
        const canvas = document.getElementById("relDetailChart");
        if (chartCtl && chartCtl.destroy) chartCtl.destroy();
        chartCtl = window.CycleCharts.multiLineChart(canvas, seriesList, {
          normalize: true,
          markers: current.markers || [],
          xTicks: 6,
          legend: false,
          interactive: true,
          padT: 28,
        });
        periodBusy = false;
        if (periodCtl && periodCtl.setDisabled) periodCtl.setDisabled(false);
      });
    }

    paintModal();
  }

  function pinAsset(list, item) {
    if (list.some((a) => a.symbol === item.symbol)) return list;
    // 新固定放最上面
    const next = [
      {
        id: item.symbol,
        symbol: item.symbol,
        nameZh: item.name,
        nameEn: item.name,
        name: item.name,
        period: "1y",
      },
    ].concat(list);
    savePins(next);
    return next;
  }

  function wireCardDrag(grid, getPins, setPins) {
    let dragEl = null;
    let placeholder = null;
    let originParent = null;
    let originNext = null;
    let offsetX = 0;
    let offsetY = 0;
    let pointerId = null;

    function clearDragStyles(card) {
      if (!card) return;
      card.classList.remove("is-dragging");
      card.style.position = "";
      card.style.left = "";
      card.style.top = "";
      card.style.width = "";
      card.style.height = "";
      card.style.zIndex = "";
      card.style.transform = "";
      card.style.margin = "";
    }

    function movePlaceholder(clientX, clientY) {
      if (!placeholder) return;
      // 双列网格不能只看 Y：同排左右换位要靠命中卡片 + 中心滞后带，避免一拖起就跳位。
      const others = [...grid.querySelectorAll(".rel-card")].filter(
        (c) => c !== dragEl && c !== placeholder
      );
      let over = null;
      for (const c of others) {
        const r = c.getBoundingClientRect();
        if (
          clientX >= r.left &&
          clientX <= r.right &&
          clientY >= r.top &&
          clientY <= r.bottom
        ) {
          over = c;
          break;
        }
      }
      if (!over) return;

      const r = over.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const bandX = Math.max(12, r.width * 0.2);
      const bandY = Math.max(12, r.height * 0.2);

      let side = null;
      if (clientX < cx - bandX) side = "before";
      else if (clientX > cx + bandX) side = "after";
      else if (clientY < cy - bandY) side = "before";
      else if (clientY > cy + bandY) side = "after";
      else return;

      if (side === "before") {
        if (placeholder.nextElementSibling !== over) {
          grid.insertBefore(placeholder, over);
        }
      } else if (over.nextElementSibling !== placeholder) {
        if (over.nextElementSibling) {
          grid.insertBefore(placeholder, over.nextElementSibling);
        } else {
          grid.appendChild(placeholder);
        }
      }
    }

    function commitOrder() {
      if (!placeholder || !dragEl) return;
      grid.insertBefore(dragEl, placeholder);
      placeholder.remove();
      placeholder = null;
      clearDragStyles(dragEl);
      const nextOrder = [...grid.querySelectorAll(".rel-card")].map((c) =>
        decodeURIComponent(c.dataset.symbol)
      );
      const pins = getPins();
      const map = Object.fromEntries(pins.map((p) => [p.symbol, p]));
      const reordered = nextOrder.map((s) => map[s]).filter(Boolean);
      if (reordered.length === pins.length) {
        setPins(reordered);
        savePins(reordered);
      }
      dragEl = null;
    }

    function cancelDrag() {
      if (!dragEl) return;
      if (placeholder) {
        if (originNext) originParent.insertBefore(dragEl, originNext);
        else originParent.appendChild(dragEl);
        placeholder.remove();
        placeholder = null;
      }
      clearDragStyles(dragEl);
      dragEl = null;
      originParent = null;
      originNext = null;
    }

    grid.querySelectorAll("[data-drag]").forEach((handle) => {
      handle.addEventListener(
        "touchstart",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
        },
        { passive: false }
      );
      handle.addEventListener("pointerdown", (e) => {
        const card = handle.closest(".rel-card");
        if (!card || dragEl) return;
        e.preventDefault();
        e.stopPropagation();
        if (window.getSelection) {
          const sel = window.getSelection();
          if (sel && sel.removeAllRanges) sel.removeAllRanges();
        }
        const rect = card.getBoundingClientRect();
        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;
        pointerId = e.pointerId;
        dragEl = card;
        originParent = card.parentElement;
        originNext = card.nextElementSibling;

        placeholder = card.cloneNode(true);
        placeholder.classList.add("is-drag-placeholder");
        placeholder.removeAttribute("data-symbol");
        placeholder.style.height = rect.height + "px";
        grid.insertBefore(placeholder, card);

        card.classList.add("is-dragging");
        card.style.position = "fixed";
        card.style.left = rect.left + "px";
        card.style.top = rect.top + "px";
        card.style.width = rect.width + "px";
        card.style.height = rect.height + "px";
        card.style.zIndex = "80";
        card.style.margin = "0";
        card.style.transform = "scale(1.03)";
        document.body.appendChild(card);

        try {
          handle.setPointerCapture(e.pointerId);
        } catch (_) {}
      });
      handle.addEventListener("pointermove", (e) => {
        if (!dragEl || pointerId !== e.pointerId) return;
        e.preventDefault();
        dragEl.style.left = e.clientX - offsetX + "px";
        dragEl.style.top = e.clientY - offsetY + "px";
        movePlaceholder(e.clientX, e.clientY);
      });
      function endDrag(e) {
        if (!dragEl || (e && pointerId != null && e.pointerId !== pointerId)) return;
        try {
          if (e && handle.hasPointerCapture && handle.hasPointerCapture(e.pointerId)) {
            handle.releasePointerCapture(e.pointerId);
          }
        } catch (_) {}
        commitOrder();
        pointerId = null;
      }
      handle.addEventListener("pointerup", endDrag);
      handle.addEventListener("pointercancel", () => {
        cancelDrag();
        pointerId = null;
      });
    });
  }

  async function render(root, opts) {
    const seq = ++renderSeq;
    const soft = opts && opts.soft;
    void soft;
    let pins = [];

    root.innerHTML = `
      <section class="panel rel-panel page-loading" aria-busy="true">
        <div class="panel-head">
          <h2 class="card-title">${window.t("navRelations")}</h2>
        </div>
        <div class="rel-search">
          <input type="search" id="relSearch" class="rel-search-input" placeholder="${escapeHtml(
            window.t("relationsSearchHint")
          )}" autocomplete="off" />
          <div class="rel-search-results" id="relResults" hidden></div>
        </div>
        <div class="rel-grid" id="relGrid">
          <div class="skel-block skel-list"></div>
        </div>
      </section>`;

    const grid = root.querySelector("#relGrid");
    const resultsEl = root.querySelector("#relResults");
    const searchInput = root.querySelector("#relSearch");

    try {
      pins = await loadPins();
    } catch (_) {
      pins = DEFAULTS.map((a) => Object.assign({}, a));
    }
    if (seq !== renderSeq) return;

    async function paintCards() {
      grid.innerHTML = pins
        .map(
          (a) => `<article class="rel-card" data-symbol="${encodeURIComponent(a.symbol)}">
            <div class="rel-card-tools">
              <button type="button" class="icon-btn icon-only rel-remove" data-remove title="${escapeHtml(
                window.t("relationsRemove")
              )}" aria-label="${escapeHtml(window.t("relationsRemove"))}">×</button>
              <button type="button" class="icon-btn icon-only rel-drag" data-drag title="${escapeHtml(
                window.t("relationsDrag")
              )}" aria-label="${escapeHtml(window.t("relationsDrag"))}">
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <circle cx="9" cy="7" r="1.4" fill="currentColor"/>
                  <circle cx="15" cy="7" r="1.4" fill="currentColor"/>
                  <circle cx="9" cy="12" r="1.4" fill="currentColor"/>
                  <circle cx="15" cy="12" r="1.4" fill="currentColor"/>
                  <circle cx="9" cy="17" r="1.4" fill="currentColor"/>
                  <circle cx="15" cy="17" r="1.4" fill="currentColor"/>
                </svg>
              </button>
            </div>
            <div class="rel-card-head">
              <h3 class="card-title">${escapeHtml(assetName(a))}</h3>
              <div class="rel-symbol">${escapeHtml(a.symbol)}</div>
            </div>
            <canvas class="rel-mini-chart" height="72"></canvas>
            <div class="rel-card-factors muted tiny">${window.t("relationsLoading")}</div>
          </article>`
        )
        .join("");

      const analyses = {};
      await Promise.all(
        pins.map(async (a) => {
          try {
            analyses[a.symbol] = await analyzeAsset(a);
          } catch (e) {
            analyses[a.symbol] = { asset: a, series: [], factors: [], note: String(e.message || e) };
          }
        })
      );
      if (seq !== renderSeq) return;
      const panel = root.querySelector(".rel-panel");
      if (panel) {
        panel.classList.remove("page-loading");
        panel.removeAttribute("aria-busy");
      }

      grid.querySelectorAll(".rel-card").forEach((card) => {
        const symbol = decodeURIComponent(card.dataset.symbol);
        const analysis = analyses[symbol];
        if (!analysis) return;
        const canvas = card.querySelector(".rel-mini-chart");
        paintMiniChart(canvas, analysis.series);
        const box = card.querySelector(".rel-card-factors");
        if (box) box.innerHTML = factorChips(analysis.factors);

        const removeBtn = card.querySelector("[data-remove]");
        if (removeBtn) {
          removeBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            pins = pins.filter((p) => p.symbol !== symbol);
            savePins(pins);
            paintCards();
          });
        }

        card.addEventListener("click", (e) => {
          if (e.target.closest("[data-drag], [data-remove]")) return;
          openDetail(analysis, (asset, nextAnalysis) => {
            const idx = pins.findIndex((p) => p.symbol === asset.symbol);
            if (idx >= 0) {
              pins[idx].period = asset.period;
              savePins(pins);
            }
            analyses[asset.symbol] = nextAnalysis;
            const c = grid.querySelector(`[data-symbol="${encodeURIComponent(asset.symbol)}"]`);
            if (c) {
              paintMiniChart(c.querySelector(".rel-mini-chart"), nextAnalysis.series);
              const fb = c.querySelector(".rel-card-factors");
              if (fb) fb.innerHTML = factorChips(nextAnalysis.factors);
            }
          });
        });
      });

      wireCardDrag(
        grid,
        () => pins,
        (next) => {
          pins = next;
        }
      );
    }

    searchInput.addEventListener("input", () => {
      const q = searchInput.value.trim();
      if (searchTimer) clearTimeout(searchTimer);
      if (!q) {
        resultsEl.hidden = true;
        resultsEl.innerHTML = "";
        return;
      }
      searchTimer = setTimeout(async () => {
        try {
          const list = await window.CycleAPI.searchAssets(q);
          if (seq !== renderSeq) return;
          if (!list.length) {
            resultsEl.hidden = false;
            resultsEl.innerHTML = `<div class="muted tiny">${window.t("relationsEmpty")}</div>`;
            return;
          }
          resultsEl.hidden = false;
          resultsEl.innerHTML = list
            .map(
              (r) => `<button type="button" class="rel-search-item" data-symbol="${escapeHtml(
                r.symbol
              )}" data-name="${escapeHtml(r.name)}">
                <strong>${escapeHtml(r.symbol)}</strong>
                <span>${escapeHtml(r.name)}</span>
                <span class="rel-pin-lab">${window.t("relationsPin")}</span>
              </button>`
            )
            .join("");
          resultsEl.querySelectorAll(".rel-search-item").forEach((btn) => {
            btn.addEventListener("click", async () => {
              pins = pinAsset(pins, {
                symbol: btn.dataset.symbol,
                name: btn.dataset.name,
              });
              resultsEl.hidden = true;
              searchInput.value = "";
              await paintCards();
            });
          });
        } catch (e) {
          resultsEl.hidden = false;
          resultsEl.innerHTML = `<div class="empty tiny">${escapeHtml(String(e.message || e))}</div>`;
        }
      }, 320);
    });

    await paintCards();
  }

  return { render };
})();
