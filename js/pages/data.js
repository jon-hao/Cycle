window.CyclePages = window.CyclePages || {};

window.CyclePages.data = (function () {
  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function fmt(v, digits) {
    if (v == null || Number.isNaN(Number(v))) return window.t("missing");
    return Number(v).toFixed(digits == null ? 2 : digits);
  }

  function fmtDate(d) {
    if (!d) return "—";
    if (window.CycleTZ) return window.CycleTZ.formatYMD(d);
    return String(d).slice(0, 10).replace(/-/g, ".");
  }

  function fgTrend(history) {
    if (!history || history.length < 5) return 0;
    const cur = history[history.length - 1].v;
    const prev = history[Math.max(0, history.length - 8)].v;
    const d = cur - prev;
    if (d > 2) return 1;
    if (d < -2) return -1;
    return 0;
  }

  function seriesDeltas(history) {
    if (!history || history.length < 2) return { mom: null, yoy: null };
    const cur = history[history.length - 1].v;
    const mom = cur - history[history.length - 2].v;
    let yoy = null;
    if (history.length >= 13) yoy = cur - history[history.length - 13].v;
    else if (/^\d{4}$/.test(String(history[0].d)) && history.length >= 2) {
      yoy = mom;
    }
    return { mom, yoy };
  }

  function deltaHtml(deltas) {
    const parts = [];
    function chip(label, v) {
      if (v == null || Number.isNaN(Number(v))) return "";
      const n = Number(v);
      const up = n > 0;
      const flat = Math.abs(n) < 0.0005;
      const cls = flat ? "chg-flat" : up ? "chg-up" : "chg-down";
      const arrow = flat ? "→" : up ? "↑" : "↓";
      return `<span class="chg ${cls}">${label}<span class="chg-arrow">${arrow}</span>${Math.abs(n).toFixed(2)}%</span>`;
    }
    const y = chip(window.t("yoyShort"), deltas.yoy);
    const m = chip(window.t("momShort"), deltas.mom);
    if (y) parts.push(y);
    if (m) parts.push(m);
    return parts.length ? `<div class="chg-row">${parts.join("")}</div>` : "";
  }

  function bankLabel(code) {
    if (code === "US") return window.t("bankUS");
    if (code === "CN") return window.t("bankCN");
    return window.t("bankGLOBAL");
  }

  function rateLabel(code) {
    if (code === "US") return window.t("rateUS");
    if (code === "CN") return window.t("rateCN");
    return window.t("rateGLOBAL");
  }

  function countryLabel(code) {
    return window.t("country" + code);
  }

  function nextMeetHtml(next) {
    if (!next || !next.date) return "";
    const lang = window.CycleState.lang;
    const title =
      (next.title && (next.title[lang] || next.title.zh || next.title.en)) ||
      window.t("nextMeeting");
    return `<div class="next-meet card-content">
      <span class="card-label">${window.t("nextMeeting")}</span>
      <span class="card-date">${fmtDate(next.date)}</span>
      <span class="card-content">${title}</span>
      <button type="button" class="btn tiny sub-inline" id="subMeet">${window.t("subscribe")}</button>
    </div>`;
  }

  function icsMeeting(next) {
    if (!next || !next.date) return;
    const start = new Date(next.date + "T14:00:00");
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const stampLocal = window.CycleTZ.icsLocalStamp;
    const stampUtc = window.CycleTZ.icsUtcStamp;
    const lang = window.CycleState.lang;
    const title =
      (next.title && (next.title[lang] || next.title.zh || next.title.en)) ||
      window.t("nextMeeting");
    const body = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Cycle//EN",
      "BEGIN:VEVENT",
      "UID:fomc-" + next.date + "@cycle",
      "DTSTAMP:" + stampUtc(new Date()),
      "DTSTART:" + stampLocal(start),
      "DTEND:" + stampLocal(end),
      "SUMMARY:" + title,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([body], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cycle-meeting.ics";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const WAVE_SPANS = [
    { value: "10y", years: 10, grain: "year", labelKey: "span10y" },
    { value: "50y", years: 50, grain: "year", labelKey: "span50y" },
    { value: "100y", years: 100, grain: "year", labelKey: "span100y" },
  ];

  function waveSpanOptions() {
    return WAVE_SPANS.map((s) => ({
      value: s.value,
      label: window.t(s.labelKey),
    }));
  }

  function parseSeriesDate(d) {
    const s = String(d || "");
    const ym = s.match(/^(\d{4})[-.](\d{2})/);
    if (ym) return { y: Number(ym[1]), mo: Number(ym[2]) };
    const yOnly = s.match(/^(\d{4})$/);
    if (yOnly) return { y: Number(yOnly[1]), mo: 6 };
    return null;
  }

  function toYearPoints(series) {
    const byY = new Map();
    (series || []).forEach((p) => {
      const pd = parseSeriesDate(p.d);
      if (!pd || p.v == null) return;
      const arr = byY.get(pd.y) || [];
      arr.push(Number(p.v));
      byY.set(pd.y, arr);
    });
    return [...byY.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([y, vs]) => ({
        d: String(y),
        v: vs.reduce((a, b) => a + b, 0) / vs.length,
      }));
  }

  function applyWaveSpan(series, spanKey) {
    if (!series || !series.length) return series || [];
    const conf =
      WAVE_SPANS.find((s) => s.value === spanKey) ||
      WAVE_SPANS.find((s) => s.value === "10y");
    const yearly = toYearPoints(series);
    const last = parseSeriesDate(yearly[yearly.length - 1].d);
    if (!last) return yearly.slice();
    const startY = last.y - conf.years + 1;
    return yearly.filter((p) => {
      const pd = parseSeriesDate(p.d);
      return pd && pd.y >= startY;
    });
  }

  /** 全部跨度只用实时体制（有多长历史就画多长，不补长波示意） */
  function waveChartSeries(k, macro, fg, spanKey) {
    const realtime =
      window.CycleKondratiev.seriesForMode("realtime", k, macro, fg) || [];
    return applyWaveSpan(realtime, spanKey);
  }

  function waveEquityMeta(country) {
    if (country === "CN") {
      return {
        symbol: "000300.SS",
        label: window.t("waveEquityCN"),
        color: "#6b7280",
      };
    }
    return {
      symbol: "^GSPC",
      label: window.t("waveEquityUS"),
      color: "#6b7280",
    };
  }

  function spanToAssetRange(spanKey) {
    if (spanKey === "50y") return "50y";
    if (spanKey === "100y") return "100y";
    return "10y";
  }

  function waveTrendDir(series, k) {
    if (series && series.length >= 2) {
      const n = Math.min(5, series.length);
      const a = Number(series[series.length - n].v);
      const b = Number(series[series.length - 1].v);
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        const d = b - a;
        if (d > 0.08) return 1;
        if (d < -0.08) return -1;
      }
    }
    const slope = k && k.slope != null ? Number(k.slope) : 0;
    if (slope > 0.15) return 1;
    if (slope < -0.15) return -1;
    return 0;
  }

  function waveTrendHtml(dir) {
    const upOn = dir > 0 ? " is-on" : "";
    const downOn = dir < 0 ? " is-on" : "";
    const flatOn = dir === 0 ? " is-on" : "";
    const label =
      dir > 0
        ? window.t("waveTrendUp")
        : dir < 0
          ? window.t("waveTrendDown")
          : window.t("waveTrendFlat");
    return `<div class="wave-trend" aria-label="${escapeHtml(label)}">
      <span class="wave-trend-arrow wave-trend-up${upOn}" aria-hidden="true">↑</span>
      <span class="wave-trend-lab">${escapeHtml(label)}</span>
      <span class="wave-trend-arrow wave-trend-down${downOn}" aria-hidden="true">↓</span>
      <span class="wave-trend-flat${flatOn}" aria-hidden="true">→</span>
    </div>`;
  }

  function openWaveModal(k, aiPayload, macro, fg) {
    let spanKey = "10y";
    const phaseColor =
      (window.CyclePhaseColor && window.CyclePhaseColor[k.phaseKey]) ||
      "#0f6e56";
    const explain =
      (window.CycleKondratiev.explainRegime &&
        window.CycleKondratiev.explainRegime(k)) ||
      {};
    const gScore = explain.growthScore;
    const iScore = explain.inflationScore;
    const scoreRow =
      gScore != null && iScore != null
        ? `<div class="wave-score-row">
            <span><em>${window.t("waveScoreGrowth")}</em> ${fmt(gScore, 2)}</span>
            <span><em>${window.t("waveScoreInflation")}</em> ${fmt(iScore, 2)}</span>
          </div>`
        : "";
    const driversHtml =
      explain.drivers && explain.drivers.length
        ? `<div class="wave-drivers-block">
            <div class="wave-drivers-lab">${window.t("waveDrivers")}</div>
            <ul class="wave-drivers">${explain.drivers
              .map((d) => `<li>${escapeHtml(d)}</li>`)
              .join("")}</ul>
          </div>`
        : "";
    const wavePayload = Object.assign({}, aiPayload || {}, {
      summary: explain.summary || "",
      drivers: (explain.drivers || []).join("；"),
      chartNote: explain.chartNote || "",
      method: explain.method || "",
      profile: (k.scores && k.scores.profile) || "",
      level: k.level,
      slope: k.slope,
      progress:
        k.progress != null ? Math.round(Number(k.progress) * 100) : null,
    });

    window.CycleUI.openModal(`
      <div class="sheet-head"><h2 class="card-title">${window.t("kondratiev")}</h2><button type="button" class="icon-btn" data-close>×</button></div>
      <div class="k-span-row">
        <span class="k-span-lab">${window.t("kSpan")}</span>
        <div class="sq-select k-span-select" id="kSpanSelect" data-value="${spanKey}"></div>
      </div>
      <div class="wave-chart-wrap">
        <div class="wave-y-legend" aria-hidden="true">
          <span>${window.t("waveYHigh")}</span>
          <span>${window.t("waveYMid")}</span>
          <span>${window.t("waveYLow")}</span>
        </div>
        <canvas class="chart" id="waveChart" height="220"></canvas>
        <div id="waveTrendSlot"></div>
      </div>
      <div class="wave-phase-legend" aria-hidden="true">
        <span class="wave-phase-legend-lab">${window.t("wavePhaseColors")}</span>
        <span><i style="background:${window.CyclePhaseColor.spring}"></i>${window.t("springShort")}</span>
        <span><i style="background:${window.CyclePhaseColor.summer}"></i>${window.t("summerShort")}</span>
        <span><i style="background:${window.CyclePhaseColor.autumn}"></i>${window.t("autumnShort")}</span>
        <span><i style="background:${window.CyclePhaseColor.winter}"></i>${window.t("winterShort")}</span>
      </div>
      <div class="wave-overlay-legend" id="waveOverlayLegend" hidden>
        <span><i class="wave-leg-solid" style="background:${phaseColor}"></i>${window.t("waveRegimeLine")}</span>
        <span><i class="wave-leg-dash"></i><span id="waveEquityLab"></span></span>
      </div>
      <p class="term-note card-content" id="waveEquityNote" hidden>${window.t("waveEquityNote")}</p>
      <div class="wave-explain">
        <div class="wave-now">
          <span class="wave-now-dot" style="background:${phaseColor}"></span>
          <div class="wave-now-text">
            <div class="wave-now-title">${window.t("kNowPhase")} · ${escapeHtml(explain.phase || "")}
              <span class="wave-now-next">${window.t("kHeading")} → ${escapeHtml(explain.next || "")}</span>
            </div>
            <p class="wave-now-desc">${escapeHtml(explain.summary || "")}</p>
            ${
              explain.portfolio
                ? `<p class="wave-now-port">${window.t("kPortfolio")}：${escapeHtml(explain.portfolio)}</p>`
                : ""
            }
            ${scoreRow}
          </div>
        </div>
        ${driversHtml}
        ${
          explain.chartNote
            ? `<p class="term-note card-content">${escapeHtml(explain.chartNote)}</p>`
            : ""
        }
        ${
          explain.axisNote
            ? `<p class="term-note card-content">${escapeHtml(explain.axisNote)}</p>`
            : ""
        }
        ${
          explain.method
            ? `<p class="term-note card-content">${escapeHtml(explain.method)}</p>`
            : ""
        }
      </div>
      <div id="waveAiHost" class="ai-fold"></div>
    `);
    requestAnimationFrame(() => {
      let chartCtl = null;
      const canvas = document.getElementById("waveChart");
      const trendSlot = document.getElementById("waveTrendSlot");
      const chartColor = phaseColor;
      const country =
        (k && k.country) ||
        (window.CycleState && window.CycleState.country) ||
        "US";
      const equityMeta = waveEquityMeta(country);
      const equityCache = Object.create(null);
      let equityLoadToken = 0;
      const xUnit =
        window.CycleState.lang === "en"
          ? "Time"
          : window.CycleState.lang === "zh-TW"
            ? "時間"
            : "时间";

      function setEquityLegend(visible) {
        const leg = document.getElementById("waveOverlayLegend");
        const note = document.getElementById("waveEquityNote");
        const lab = document.getElementById("waveEquityLab");
        if (lab) lab.textContent = equityMeta.label;
        if (leg) leg.hidden = !visible;
        if (note) note.hidden = !visible;
      }

      function paint(span, equitySeries) {
        const series = waveChartSeries(k, macro, fg, span);
        const blinkAt =
          series && series.length
            ? String(series[series.length - 1].d)
            : String(Math.round(k.year));
        const hasEquity = !!(equitySeries && equitySeries.length);
        if (chartCtl && chartCtl.destroy) chartCtl.destroy();
        chartCtl = window.CycleCharts.lineChart(canvas, series, {
          color: chartColor,
          blinkAt,
          xUnit,
          yUnit: "",
          xTicks: 7,
          padL: 40,
          padR: 12,
          overlay: hasEquity
            ? {
                points: equitySeries,
                color: equityMeta.color,
                label: equityMeta.label,
                mode: "detrend",
              }
            : null,
        });
        setEquityLegend(hasEquity);
        if (trendSlot) {
          trendSlot.innerHTML = waveTrendHtml(waveTrendDir(series, k));
        }
      }

      async function paintWithEquity(span) {
        paint(span, equityCache[span] || null);
        const range = spanToAssetRange(span);
        if (equityCache[span]) return;
        if (
          !window.CycleAPI ||
          typeof window.CycleAPI.fetchAssetHistory !== "function"
        ) {
          return;
        }
        const token = ++equityLoadToken;
        try {
          const hist = await window.CycleAPI.fetchAssetHistory(
            equityMeta.symbol,
            range
          );
          if (token !== equityLoadToken) return;
          const series =
            hist && Array.isArray(hist.series) ? hist.series : null;
          if (series && series.length) {
            equityCache[span] = series;
            if (spanKey === span) paint(span, series);
          }
        } catch (_) {}
      }

      paintWithEquity(spanKey);
      const spanEl = document.getElementById("kSpanSelect");
      if (spanEl) {
        window.CycleSelect.mount(spanEl, waveSpanOptions(), spanKey, (v) => {
          spanKey = v;
          paintWithEquity(v);
        });
      }
      if (window.CycleAIUI && window.CycleAIUI.mount) {
        window.CycleAIUI.mount(
          document.getElementById("waveAiHost"),
          "wave",
          wavePayload
        );
      }
    });
  }

  function hintHtml(key) {
    const text = window.t(key);
    if (!text || text === key) return "";
    return `<p class="term-note card-content">${text}</p>`;
  }

  function openSeriesModal(title, series, extraHtml, aiPayload, chartOpts) {
    if (!series || !series.length) {
      window.CycleUI.openModal(`
        <div class="sheet-head"><h2 class="card-title">${title}</h2><button type="button" class="icon-btn" data-close>×</button></div>
        <p class="empty">${window.t("missing")}</p>
      `);
      return;
    }
    window.CycleUI.openModal(`
      <div class="sheet-head"><h2 class="card-title">${title}</h2><button type="button" class="icon-btn" data-close>×</button></div>
      ${extraHtml || ""}
      <canvas class="chart" id="metricChart" height="220"></canvas>
    `);
    requestAnimationFrame(() => {
      window.CycleCharts.lineChart(
        document.getElementById("metricChart"),
        series,
        Object.assign(
          {
            yUnit: "%",
            xUnit: window.CycleState.lang === "en" ? "Time" : "时间",
            xTicks: 5,
          },
          chartOpts || {}
        )
      );
      const sm = document.getElementById("subMeet");
      if (sm && aiPayload && aiPayload._next) {
        sm.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          icsMeeting(aiPayload._next);
        });
      }
    });
  }

  function openFearModal(fg, fgVal, trend, aiPayload) {
    if (!fg || !fg.history) {
      window.CycleUI.openModal(`
        <div class="sheet-head"><h2 class="card-title">${window.t("fearGreed")}</h2><button type="button" class="icon-btn" data-close>×</button></div>
        <p class="empty">${window.t("missing")}</p>
      `);
      return;
    }
    const fgTitle =
      (fg && fg.kind === "cnSentiment") || window.CycleState.country === "CN"
        ? window.t("fearGreedCN")
        : window.t("fearGreed");
    const fgHint =
      (fg && fg.kind === "cnSentiment") || window.CycleState.country === "CN"
        ? hintHtml("fearGreedCNHint")
        : hintHtml("fearGreedHint");
    window.CycleUI.openModal(`
      <div class="sheet-head"><h2 class="card-title">${fgTitle}</h2><button type="button" class="icon-btn" data-close>×</button></div>
      ${fgHint}
      <div class="fg-chart-wrap">
        <div class="fg-stage-bar" aria-hidden="true" title="0–25 / 25–50 / 50–75 / 75–100">
          <span class="s-eg"></span><span class="s-g"></span><span class="s-f"></span><span class="s-ef"></span>
        </div>
        <canvas class="chart" id="metricChart" height="220"></canvas>
      </div>
    `);
    requestAnimationFrame(() => {
      window.CycleCharts.lineChart(document.getElementById("metricChart"), fg.history, {
        yUnit: "",
        xUnit: window.CycleState.lang === "en" ? "Time" : "时间",
        xTicks: 6,
        color: "#3d8bfd",
        padL: 40,
      });
      void aiPayload;
    });
  }

  function metricCard(id, titleHtml, valueText, subHtml) {
    if (valueText === window.t("missing")) return "";
    return `<div class="metric-card" data-metric="${id}" role="button" tabindex="0">
      <div class="metric-top"><span class="card-title">${titleHtml}</span><span class="metric-open card-date">${window.t("openChart")}</span></div>
      <div class="metric-value card-value">${valueText}</div>
      ${subHtml ? `<div class="metric-sub">${subHtml}</div>` : ""}
    </div>`;
  }

  function focusPayload(base, focus) {
    return Object.assign({}, base, { focus: focus || null });
  }

  function countryOptions() {
    return [
      { value: "US", label: window.t("countryUS"), flag: "🇺🇸" },
      { value: "CN", label: window.t("countryCN"), flag: "🇨🇳" },
    ];
  }

  function bodySkeleton(code) {
    const skelMetric = () =>
      `<div class="metric-card skel-card"><div class="skel-line w60"></div><div class="skel-line w40 big"></div><div class="skel-line w80"></div></div>`;
    const primaryCount = code === "US" ? 5 : 4;
    const extraCount = code === "CN" ? 8 : code === "US" ? 10 : 0;
    return `
      <div class="hero-row">
        <section class="panel k-panel skel-card">
          <div class="panel-head">
            <h2 class="card-title">${window.t("kondratiev")}</h2>
          </div>
          <div class="skel-block skel-chart" aria-hidden="true"></div>
        </section>
        <section class="metric-card fg-card skel-card">
          <div class="metric-top"><span class="card-title">${
            code === "CN" ? window.t("fearGreedCN") : window.t("fearGreed")
          }</span><span class="metric-open card-date">${window.t("openChart")}</span></div>
          <div class="fg-gauge-wrap"><div class="skel-block skel-gauge" aria-hidden="true"></div></div>
        </section>
      </div>
      <section class="metrics metrics-grid">
        ${Array.from({ length: primaryCount }, skelMetric).join("")}
      </section>
      ${
        extraCount
          ? `<h3 class="section-label card-label">${window.t(
              code === "CN" ? "cnExtras" : "usExtras"
            )}</h3>
      <section class="metrics metrics-grid">
        ${Array.from({ length: extraCount }, skelMetric).join("")}
      </section>`
          : ""
      }`;
  }

  let mem = null;
  let countryCtl = null;

  function ensureShell(root) {
    let bar = root.querySelector("#dataCountryBar");
    let body = root.querySelector("#dataBody");
    if (bar && body) {
      const label = bar.querySelector(".card-label");
      if (label) label.textContent = window.t("country");
      if (countryCtl && countryCtl.refresh) {
        countryCtl.refresh(countryOptions(), window.CycleState.country);
      }
      return { bar, body };
    }
    root.innerHTML = `
      <div class="data-country-bar" id="dataCountryBar">
        <span class="card-label">${window.t("country")}</span>
        <div class="sq-select" id="dataCountrySelect" data-value="${window.CycleState.country}"></div>
      </div>
      <div id="dataBody"></div>`;
    bar = root.querySelector("#dataCountryBar");
    body = root.querySelector("#dataBody");
    const countryEl = root.querySelector("#dataCountrySelect");
    countryCtl = window.CycleSelect.mount(
      countryEl,
      countryOptions(),
      window.CycleState.country,
      (v) => {
        if (v === window.CycleState.country) return;
        window.CycleState.country = v;
        localStorage.setItem("cycle-country", v);
        mem = null;
        render(root, { force: true });
      }
    );
    return { bar, body };
  }

  async function render(root, opts) {
    const soft = opts && opts.soft;
    const force = opts && opts.force;
    const { body } = ensureShell(root);
    const code = window.CycleState.country;
    if (countryCtl && countryCtl.setValue) countryCtl.setValue(code);

    let macro;
    let fg;
    const canSoft = soft && !force && mem && mem.code === code && mem.macro;
    if (!canSoft) {
      body.innerHTML = bodySkeleton(code);
    }
    if (canSoft) {
      macro = mem.macro;
      fg = mem.fg;
    } else {
      try {
        [macro, fg] = await Promise.all([
          window.CycleAPI.fetchMacro(code),
          window.CycleAPI.fetchFearGreed(code),
        ]);
        mem = { code, macro, fg };
      } catch (e) {
        mem = null;
        body.innerHTML = `<div class="empty">${window.t("loadError")}<br/><span class="tiny">${escapeHtml(
          String(e && e.message ? e.message : e)
        )}</span></div>`;
        return;
      }
    }
    if (!macro && !fg) {
      body.innerHTML = `<div class="empty">${window.t("loadError")}</div>`;
      return;
    }

    const k = window.CycleKondratiev.resolveModel("realtime", code, macro, fg);

    const next = macro && macro.nextMeeting;
    const rateD = seriesDeltas(macro && macro.rateHistory);
    const inflD = seriesDeltas(macro && macro.inflationHistory);
    const cpiD = seriesDeltas(macro && macro.cpiHistory);
    const ppiD = seriesDeltas(macro && macro.ppiHistory);

    const fgVal = fg ? Math.round(fg.value) : null;
    const trend = fg ? fgTrend(fg.history) : 0;
    body.innerHTML = `
      <div class="hero-row">
        <section class="panel k-panel" id="kPanel">
          <div class="panel-head">
            <h2 class="card-title">${window.t("kondratiev")}</h2>
          </div>
          <button type="button" class="k-hit" id="openWave" aria-label="${window.t("kondratiev")}">
            <svg id="kQuad" class="k-quad"></svg>
          </button>
        </section>

        ${
          fg
            ? `<section class="metric-card fg-card" data-metric="fear" role="button" tabindex="0">
          <div class="metric-top"><span class="card-title">${
            code === "CN" || (fg && fg.kind === "cnSentiment")
              ? window.t("fearGreedCN")
              : window.t("fearGreed")
          }</span>
            <span class="metric-open card-date">${window.t("openChart")}</span></div>
          <div class="fg-gauge-wrap"><svg id="fgGauge" class="fg-gauge"></svg></div>
        </section>`
            : ""
        }
      </div>

      <section class="metrics metrics-grid">
        ${metricCard(
          "rate",
          `${bankLabel(code)} · ${rateLabel(code)}`,
          macro && macro.policyRate != null
            ? fmt(macro.policyRate) + "%"
            : window.t("missing"),
          deltaHtml(rateD)
        )}
        ${metricCard(
          "inflation",
          window.t("inflation"),
          macro && macro.inflation != null ? fmt(macro.inflation, 1) + "%" : window.t("missing"),
          deltaHtml(inflD)
        )}
        ${metricCard(
          "cpi",
          window.t("cpi"),
          macro && macro.cpiYoY != null ? fmt(macro.cpiYoY, 1) + "%" : window.t("missing"),
          deltaHtml(cpiD)
        )}
        ${metricCard(
          "ppi",
          window.t("ppi"),
          macro && macro.ppiYoY != null ? fmt(macro.ppiYoY, 1) + "%" : window.t("missing"),
          deltaHtml(ppiD)
        )}
        ${
          code === "US"
            ? metricCard(
                "coreCpi",
                window.t("coreCpi"),
                macro && macro.coreCpiYoY != null
                  ? fmt(macro.coreCpiYoY, 1) + "%"
                  : window.t("missing"),
                deltaHtml(seriesDeltas(macro && macro.coreCpiHistory))
              )
            : ""
        }
      </section>
      ${
        code === "US" || code === "CN"
          ? `<h3 class="section-label card-label">${window.t(
              code === "CN" ? "cnExtras" : "usExtras"
            )}</h3>
      <section class="metrics metrics-grid">
        ${metricCard(
          "unrate",
          window.t("unrate"),
          macro && macro.unrate != null ? fmt(macro.unrate, 1) + "%" : window.t("missing"),
          deltaHtml(seriesDeltas(macro && macro.unrateHistory))
        )}
        ${
          code === "US"
            ? metricCard(
                "payrolls",
                window.t("payrolls"),
                macro && macro.payrollsYoY != null
                  ? fmt(macro.payrollsYoY, 1) + "%"
                  : window.t("missing"),
                deltaHtml(seriesDeltas(macro && macro.payrollsYoYHistory))
              )
            : metricCard(
                "pmi",
                window.t("pmi"),
                macro && macro.pmi != null ? fmt(macro.pmi, 1) : window.t("missing"),
                deltaHtml(seriesDeltas(macro && macro.pmiHistory))
              )
        }
        ${metricCard(
          "indpro",
          window.t("indpro"),
          macro && macro.indproYoY != null
            ? fmt(macro.indproYoY, 1) + "%"
            : window.t("missing"),
          deltaHtml(seriesDeltas(macro && macro.indproYoYHistory))
        )}
        ${metricCard(
          "retail",
          window.t("retail"),
          macro && macro.retailYoY != null
            ? fmt(macro.retailYoY, 1) + "%"
            : window.t("missing"),
          deltaHtml(seriesDeltas(macro && macro.retailYoYHistory))
        )}
        ${metricCard(
          "gdp",
          window.t("gdp"),
          macro && macro.gdpYoY != null ? fmt(macro.gdpYoY, 1) + "%" : window.t("missing"),
          deltaHtml(seriesDeltas(macro && macro.gdpYoYHistory))
        )}
        ${
          code === "US"
            ? metricCard(
                "yieldCurve",
                window.t("yieldCurve"),
                macro && macro.yieldCurve != null
                  ? fmt(macro.yieldCurve, 2) + "%"
                  : window.t("missing"),
                deltaHtml(seriesDeltas(macro && macro.yieldCurveHistory))
              )
            : ""
        }
        ${metricCard(
          "m2",
          window.t("m2"),
          macro && macro.m2YoY != null ? fmt(macro.m2YoY, 1) + "%" : window.t("missing"),
          deltaHtml(seriesDeltas(macro && macro.m2YoYHistory))
        )}
        ${metricCard(
          "credit",
          window.t(code === "CN" ? "creditCN" : "credit"),
          macro && macro.creditYoY != null
            ? fmt(macro.creditYoY, 1) + "%"
            : window.t("missing"),
          deltaHtml(seriesDeltas(macro && macro.creditYoYHistory))
        )}
        ${metricCard(
          "housing",
          window.t(code === "CN" ? "housingCN" : "housing"),
          macro && macro.housingYoY != null
            ? fmt(macro.housingYoY, 1) + "%"
            : window.t("missing"),
          deltaHtml(seriesDeltas(macro && macro.housingYoYHistory))
        )}
        ${
          code === "US"
            ? metricCard(
                "claims",
                window.t("claims"),
                macro && macro.claims != null
                  ? Math.round(macro.claims).toLocaleString()
                  : window.t("missing"),
                deltaHtml(seriesDeltas(macro && macro.claimsHistory))
              )
            : ""
        }
      </section>`
          : ""
      }
    `;

    window.CycleCharts.kondratievQuadrant(root.querySelector("#kQuad"), k);
    if (fg) {
      window.CycleCharts.fearGreedGauge(root.querySelector("#fgGauge"), fgVal, trend);
    }

    const nextPhaseKey = k.nextPhaseKey || k.phaseKey;
    const aiPayload = {
      countryLabel: countryLabel(code),
      waveId: k.wave.id,
      phase: window.CycleKondratiev.phaseLabel(k.phaseKey),
      heading: window.CycleKondratiev.phaseLabel(nextPhaseKey),
      portfolio: window.t(k.phaseKey + "Portfolio"),
      theme:
        k.theme ||
        window.CycleKondratiev.themeText(k.wave, code, window.CycleState.lang),
      phaseDesc: window.t(k.phaseKey + "Desc"),
      rate: macro && macro.policyRate,
      inflation: macro && macro.inflation,
      cpi: macro && macro.cpiYoY,
      coreCpi: macro && macro.coreCpiYoY,
      ppi: macro && macro.ppiYoY,
      unrate: macro && macro.unrate,
      payrolls: macro && macro.payrollsYoY,
      indpro: macro && macro.indproYoY,
      retail: macro && macro.retailYoY,
      gdp: macro && macro.gdpYoY,
      yieldCurve: macro && macro.yieldCurve,
      m2: macro && macro.m2YoY,
      fearGreed: fg && fg.value,
      kMode: "realtime",
      growthScore: k.scores && k.scores.growthScore,
      inflationScore: k.scores && k.scores.inflationScore,
      _next: next,
    };

    root.querySelector("#openWave").addEventListener("click", () => {
      openWaveModal(k, aiPayload, macro, fg);
    });

    const seriesMap = {
      rate: {
        title: `${bankLabel(code)} · ${rateLabel(code)}`,
        series: macro && macro.rateHistory,
        extra: hintHtml("rateHint") + (nextMeetHtml(next) || ""),
      },
      inflation: {
        title: window.t("inflation"),
        series: macro && macro.inflationHistory,
        extra: hintHtml("inflationHint"),
      },
      cpi: {
        title: window.t("cpi"),
        series: macro && macro.cpiHistory,
        extra: hintHtml("cpiHint"),
      },
      ppi: {
        title: window.t("ppi"),
        series: macro && macro.ppiHistory,
        extra: hintHtml("ppiHint"),
      },
      coreCpi: {
        title: window.t("coreCpi"),
        series: macro && macro.coreCpiHistory,
        extra: hintHtml("coreCpiHint"),
        opts: { yUnit: "%" },
      },
      unrate: {
        title: window.t("unrate"),
        series: macro && macro.unrateHistory,
        extra: hintHtml("unrateHint"),
        opts: { yUnit: "%" },
      },
      payrolls: {
        title: window.t("payrolls"),
        series: macro && macro.payrollsYoYHistory,
        extra: hintHtml("payrollsHint"),
        opts: { yUnit: "%" },
      },
      indpro: {
        title: window.t("indpro"),
        series: macro && macro.indproYoYHistory,
        extra: hintHtml("indproHint"),
        opts: { yUnit: "%" },
      },
      retail: {
        title: window.t("retail"),
        series: macro && macro.retailYoYHistory,
        extra: hintHtml("retailHint"),
        opts: { yUnit: "%" },
      },
      gdp: {
        title: window.t("gdp"),
        series: macro && macro.gdpYoYHistory,
        extra: hintHtml("gdpHint"),
        opts: { yUnit: "%" },
      },
      yieldCurve: {
        title: window.t("yieldCurve"),
        series: macro && macro.yieldCurveHistory,
        extra: hintHtml("yieldCurveHint"),
        opts: { yUnit: "%" },
      },
      m2: {
        title: window.t("m2"),
        series: macro && macro.m2YoYHistory,
        extra: hintHtml("m2Hint"),
        opts: { yUnit: "%" },
      },
      credit: {
        title: window.t(code === "CN" ? "creditCN" : "credit"),
        series: macro && macro.creditYoYHistory,
        extra: hintHtml(code === "CN" ? "creditCNHint" : "creditHint"),
        opts: { yUnit: "%" },
      },
      housing: {
        title: window.t(code === "CN" ? "housingCN" : "housing"),
        series: macro && macro.housingYoYHistory,
        extra: hintHtml(code === "CN" ? "housingCNHint" : "housingHint"),
        opts: { yUnit: "%" },
      },
      claims: {
        title: window.t("claims"),
        series: macro && macro.claimsHistory,
        extra: hintHtml("claimsHint"),
        opts: { yUnit: "" },
      },
      pmi: {
        title: window.t("pmi"),
        series: macro && macro.pmiHistory,
        extra: hintHtml("pmiHint"),
        opts: { yUnit: "" },
      },
    };

    function openMetric(id) {
      if (id === "fear") {
        openFearModal(
          fg,
          fgVal,
          trend,
          focusPayload(aiPayload, {
            metric: "fearGreed",
            title:
              (fg && fg.kind === "cnSentiment") || code === "CN"
                ? window.t("fearGreedCN")
                : window.t("fearGreed"),
            value: fgVal,
            delta: trend,
          })
        );
        return;
      }
      const conf = seriesMap[id];
      if (!conf) return;
      const series = conf.series || [];
      const last = series.length ? series[series.length - 1] : null;
      const prev = series.length > 1 ? series[series.length - 2] : null;
      const lastV = last && last.v != null ? last.v : null;
      const delta =
        lastV != null && prev && prev.v != null
          ? Number(lastV) - Number(prev.v)
          : null;
      openSeriesModal(
        conf.title,
        conf.series,
        conf.extra,
        focusPayload(aiPayload, {
          metric: id,
          title: conf.title,
          value: lastV,
          delta: delta == null ? null : Number(delta.toFixed(3)),
        }),
        conf.opts
      );
    }

    root.querySelectorAll(".metric-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("#subMeet") || e.target.closest(".sub-inline")) return;
        openMetric(card.dataset.metric);
      });
    });
  }

  return { render };
})();
