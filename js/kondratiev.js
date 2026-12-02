window.CycleKondratiev = (function () {
  const WAVES = [
    {
      id: 1,
      start: 1780,
      end: 1845,
      theme: {
        zh: "蒸汽 / 纺织",
        "zh-TW": "蒸汽 / 紡織",
        en: "Steam / Textiles",
      },
    },
    {
      id: 2,
      start: 1845,
      end: 1895,
      theme: {
        zh: "铁路 / 钢铁",
        "zh-TW": "鐵路 / 鋼鐵",
        en: "Rail / Steel",
      },
    },
    {
      id: 3,
      start: 1895,
      end: 1945,
      theme: {
        zh: "电力 / 化工",
        "zh-TW": "電力 / 化工",
        en: "Electricity / Chemicals",
      },
    },
    {
      id: 4,
      start: 1945,
      end: 1982,
      theme: {
        zh: "汽车 / 石油",
        "zh-TW": "汽車 / 石油",
        en: "Autos / Oil",
      },
    },
    {
      id: 5,
      start: 1982,
      end: 2025,
      theme: {
        zh: "信息科技 / 互联网",
        "zh-TW": "資訊科技 / 網際網路",
        en: "IT / Internet",
      },
      themeCN: {
        zh: "改革开放 / 制造业升级",
        "zh-TW": "改革開放 / 製造業升級",
        en: "Reform & manufacturing ascent",
      },
    },
    {
      id: 6,
      start: 2025,
      end: 2055,
      theme: {
        zh: "人工智能 / 绿色能源",
        "zh-TW": "人工智慧 / 綠色能源",
        en: "AI / Green energy",
      },
      themeCN: {
        zh: "新能源 / 高端制造 / 数字经济",
        "zh-TW": "新能源 / 高端製造 / 數位經濟",
        en: "NEV / Advanced manufacturing / Digital economy",
      },
    },
  ];

  /** 进度 0–1：复苏→繁荣→滞胀→萧条 */
  const PHASES = [
    { key: "spring", start: 0, end: 0.25 },
    { key: "summer", start: 0.25, end: 0.5 },
    { key: "autumn", start: 0.5, end: 0.75 },
    { key: "winter", start: 0.75, end: 1 },
  ];

  /**
   * 数学坐标（+y 向上），与卡片标签一致：
   * 右上复苏 / 左上繁荣 / 左下滞胀 / 右下萧条；顺时针演进。
   */
  const QUAD = {
    spring: { x: 0.7, y: 0.7 },
    summer: { x: -0.7, y: 0.7 },
    autumn: { x: -0.7, y: -0.7 },
    winter: { x: 0.7, y: -0.7 },
  };
  const PHASE_ORDER = ["spring", "summer", "autumn", "winter"];

  /** 相对美国的示意偏移：中国长波切入更晚 → 仍偏 K5 尾声 */
  function countryYearOffset(country) {
    if (country === "CN") return -7.5;
    if (country === "GLOBAL") return -2;
    return 0;
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function toYear(date) {
    if (date instanceof Date) {
      return date.getFullYear() + (date.getMonth() + date.getDate() / 30) / 12;
    }
    return Number(date);
  }

  function themeText(wave, country, lang) {
    const pack =
      country === "CN" && wave.themeCN ? wave.themeCN : wave.theme;
    return pack[lang] || pack.zh || pack.en;
  }

  function findWave(y) {
    let wave = WAVES[WAVES.length - 1];
    for (let i = 0; i < WAVES.length; i++) {
      if (y >= WAVES[i].start && y < WAVES[i].end) {
        wave = WAVES[i];
        break;
      }
    }
    return wave;
  }

  function phaseOf(progress) {
    return (
      PHASES.find((p) => progress >= p.start && progress < p.end) ||
      PHASES[PHASES.length - 1]
    );
  }

  /** 长波示意高度：谷底起步上升（复苏）→ 峰（繁荣末）→ 下行（滞胀/萧条） */
  function levelFromProgress(progress) {
    return -Math.cos(clamp01(progress) * Math.PI * 2);
  }

  function slopeFromProgress(progress) {
    return Math.sin(clamp01(progress) * Math.PI * 2);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function posOnDial(phaseKey, local) {
    const i = PHASE_ORDER.indexOf(phaseKey);
    const cur = QUAD[phaseKey];
    const next = QUAD[PHASE_ORDER[(i + 1) % 4]];
    // 在本象限内略向下一象限挪动，表示顺时针前进
    const t = 0.18 + clamp01(local) * 0.55;
    const x = lerp(cur.x, next.x, t * 0.35);
    const y = lerp(cur.y, next.y, t * 0.35);
    const radius = 0.55 + clamp01(local) * 0.22;
    const len = Math.hypot(x, y) || 1;
    return { x: (x / len) * radius, y: (y / len) * radius };
  }

  function waveAt(date, country) {
    const code =
      country || (window.CycleState && window.CycleState.country) || "US";
    const calendarYear = toYear(date);
    const modelYear = calendarYear + countryYearOffset(code);
    const wave = findWave(modelYear);
    const progress = clamp01(
      (modelYear - wave.start) / Math.max(1, wave.end - wave.start)
    );
    const phase = phaseOf(progress);
    const local =
      (progress - phase.start) / Math.max(0.0001, phase.end - phase.start);

    const pos = posOnDial(phase.key, local);
    const nextProgress = clamp01(progress + 0.03);
    const nextPhase = phaseOf(nextProgress);
    const nextLocal =
      (nextProgress - nextPhase.start) /
      Math.max(0.0001, nextPhase.end - nextPhase.start);
    const nextPos = posOnDial(nextPhase.key, nextLocal);

    return {
      wave,
      progress,
      phaseKey: phase.key,
      nextPhaseKey: nextPhase.key,
      local,
      x: pos.x,
      y: pos.y,
      dx: nextPos.x - pos.x,
      dy: nextPos.y - pos.y,
      year: calendarYear,
      modelYear,
      level: levelFromProgress(progress),
      slope: slopeFromProgress(progress),
      country: code,
      theme: themeText(
        wave,
        code,
        (window.CycleState && window.CycleState.lang) || "zh"
      ),
    };
  }

  /** 与阶段模型一致的长波示意序列（按日历年打点，阶段含国家偏移） */
  function longWaveSeries(centerYear, country) {
    const code =
      country || (window.CycleState && window.CycleState.country) || "US";
    const start = Math.floor(centerYear) - 250;
    const end = Math.floor(centerYear) + 250;
    const pts = [];
    for (let y = start; y <= end; y += 1) {
      const m = waveAt(y + 0.5, code);
      pts.push({ d: String(y), v: m.level });
    }
    return pts;
  }

  function phaseLabel(phaseKey) {
    return window.t(phaseKey + "Short");
  }

  function pillText(model) {
    const k = model || waveAt(new Date());
    return phaseLabel(k.phaseKey);
  }

  function shortHeader(lang, country) {
    const now = waveAt(new Date(), country);
    return {
      text: pillText(now),
      detail: themeText(now.wave, now.country, lang || "zh"),
      model: now,
    };
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function seriesDelta(history, lag) {
    if (!history || history.length < lag + 1) return null;
    const cur = history[history.length - 1].v;
    const prev = history[history.length - 1 - lag].v;
    if (cur == null || prev == null) return null;
    return cur - prev;
  }

  /** 平滑窗口（月）；减少单月噪声导致的象限乱跳 */
  const SCORE_SMOOTH_MONTHS = 4;
  /** 零轴死区：分数落在带内时沿用上一象限 */
  const SCORE_DEADBAND = 0.08;

  function weightedAvg(parts) {
    let sum = 0;
    let wsum = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p || p.v == null || Number.isNaN(Number(p.v)) || !(p.w > 0)) continue;
      sum += clamp(Number(p.v), -1, 1) * p.w;
      wsum += p.w;
    }
    return wsum ? clamp(sum / wsum, -1, 1) : 0;
  }

  /** 同比序列相对近 trendWin 期均值的缺口（近似「相对趋势」） */
  function seriesTrendGap(history, trendWin, scale) {
    if (!history || history.length < 6) return null;
    const vals = [];
    for (let i = 0; i < history.length; i++) {
      const v = history[i] && history[i].v;
      if (v == null || Number.isNaN(Number(v))) continue;
      vals.push(Number(v));
    }
    if (vals.length < 6) return null;
    const cur = vals[vals.length - 1];
    const n = Math.min(trendWin || 36, vals.length);
    const win = vals.slice(-n);
    const trend = win.reduce((a, b) => a + b, 0) / win.length;
    const gap = cur - trend;
    if (!(scale > 0)) return gap;
    return clamp(gap / scale, -1, 1);
  }

  /** 同比拐头：近 lag 期变化，正=升温/扩张动能 */
  function seriesTurn(history, lag, scale) {
    const d = seriesDelta(history, lag || 6);
    if (d == null) return null;
    if (!(scale > 0)) return d;
    return clamp(d / scale, -1, 1);
  }

  /**
   * 美国：贴近投资时钟
   * - 增长：相对趋势缺口（工业/非农/GDP/零售）+ 就业/曲线动能
   * - 通胀：核心与 CPI 的拐头为主，水平相对 2% 为辅
   */
  function macroScoresUS(macro) {
    const m = macro || {};
    const cpi = m.cpiYoY != null ? Number(m.cpiYoY) : null;
    const infl = m.inflation != null ? Number(m.inflation) : cpi;
    const core = m.coreCpiYoY != null ? Number(m.coreCpiYoY) : null;
    const ppi = m.ppiYoY != null ? Number(m.ppiYoY) : null;
    const rate = m.policyRate != null ? Number(m.policyRate) : null;
    const unrate = m.unrate != null ? Number(m.unrate) : null;
    const payrolls = m.payrollsYoY != null ? Number(m.payrollsYoY) : null;
    const indpro = m.indproYoY != null ? Number(m.indproYoY) : null;
    const retail = m.retailYoY != null ? Number(m.retailYoY) : null;
    const curve = m.yieldCurve != null ? Number(m.yieldCurve) : null;
    const gdp = m.gdpYoY != null ? Number(m.gdpYoY) : null;
    const claims = m.claims != null ? Number(m.claims) : null;

    const unrateMom = seriesDelta(m.unrateHistory, 1);
    const claimsMom = seriesDelta(m.claimsHistory, 4);
    const curveMom = seriesDelta(m.yieldCurveHistory, 3);
    const rateMom = seriesDelta(m.rateHistory, 1);

    const indproGap = seriesTrendGap(m.indproYoYHistory, 36, 2.5);
    const payrollsGap = seriesTrendGap(m.payrollsYoYHistory, 36, 1.8);
    const gdpGap = seriesTrendGap(m.gdpYoYHistory, 20, 1.5);
    const retailGap = seriesTrendGap(m.retailYoYHistory, 36, 2.5);

    const coreTurn6 = seriesTurn(m.coreCpiHistory, 6, 0.8);
    const cpiTurn6 = seriesTurn(m.cpiHistory, 6, 1.0);
    const coreTurn12 = seriesTurn(m.coreCpiHistory, 12, 1.2);
    const cpiTurn12 = seriesTurn(m.cpiHistory, 12, 1.5);
    const ppiTurn6 = seriesTurn(m.ppiHistory, 6, 1.5);

    const inflationScore = weightedAvg([
      coreTurn6 != null ? { v: coreTurn6, w: 1.8 } : null,
      cpiTurn6 != null ? { v: cpiTurn6, w: 1.4 } : null,
      coreTurn12 != null ? { v: coreTurn12, w: 1.2 } : null,
      cpiTurn12 != null ? { v: cpiTurn12, w: 0.9 } : null,
      core != null ? { v: (core - 2) / 2.5, w: 0.9 } : null,
      infl != null ? { v: (infl - 2) / 3, w: 0.5 } : null,
      ppiTurn6 != null ? { v: ppiTurn6, w: 0.5 } : null,
      ppi != null && infl != null ? { v: (ppi - infl) / 4, w: 0.3 } : null,
    ]);

    const growthScore = weightedAvg([
      indproGap != null ? { v: indproGap, w: 1.6 } : null,
      payrollsGap != null ? { v: payrollsGap, w: 1.6 } : null,
      gdpGap != null ? { v: gdpGap, w: 1.4 } : null,
      retailGap != null ? { v: retailGap, w: 1.0 } : null,
      unrate != null ? { v: (4.2 - unrate) / 1.2, w: 1.1 } : null,
      unrateMom != null ? { v: -unrateMom / 0.15, w: 1.2 } : null,
      claims != null ? { v: (220000 - claims) / 70000, w: 0.7 } : null,
      claimsMom != null ? { v: -claimsMom / 25000, w: 0.6 } : null,
      curve != null ? { v: curve / 1.0, w: 1.0 } : null,
      curveMom != null ? { v: curveMom / 0.35, w: 0.6 } : null,
      rateMom != null ? { v: -rateMom / 0.35, w: 0.45 } : null,
      rate != null && infl != null
        ? { v: -(rate - infl) / 2.5, w: 0.35 }
        : null,
    ]);

    return {
      growthScore,
      inflationScore,
      profile: "US",
      inputs: {
        cpi: infl,
        core,
        ppi,
        rate,
        unrate,
        payrolls,
        indpro,
        retail,
        curve,
        gdp,
        claims,
        indproGap,
        payrollsGap,
        gdpGap,
        coreTurn6,
        cpiTurn6,
        unrateMom,
        rateMom,
      },
    };
  }

  /**
   * 中国：货币–信用主轴 + 实体景气辅证
   *
   * 理论基础（摘要）：
   * - 传统美林（产出缺口×CPI）在中国正确率偏低（约 28%–40%），因多目标货币政策、
   *   监管/改革冲击、CPI 食品能源绑架等（华泰等回顾；ASSAH 中国可行性研究）。
   * - 「宽/紧货币 × 宽/紧信用」改良时钟与资产轮动更贴中国传导链，公开回测正确率约 73%
   *   （宽货币紧信用→债/衰退；宽货币宽信用→股/复苏；紧货币宽信用→商品/过热；
   *    紧货币紧信用→现金/滞胀）。
   * - 月度实务上常用 PMI 替代滞后 GDP 缺口，并对序列做趋势/拐头处理
   *   （UNIGE TAA；上海证券等 PMI×CPI 检验）。
   *
   * 映射到本盘四象限（保持 growth↑inflation↓=复苏 等语义）：
   *   growthScore  ≈ 信用宽松 + 实体景气
   *   inflationScore≈ −货币宽松 + 物价拐头
   *   ⇒ 宽货币宽信用→复苏；紧货币宽信用→繁荣；紧货币紧信用→滞胀；宽货币紧信用→萧条
   */
  function macroScoresCN(macro) {
    const m = macro || {};
    const cpi = m.cpiYoY != null ? Number(m.cpiYoY) : null;
    const infl = m.inflation != null ? Number(m.inflation) : cpi;
    const ppi = m.ppiYoY != null ? Number(m.ppiYoY) : null;
    const pmi = m.pmi != null ? Number(m.pmi) : null;
    const indpro = m.indproYoY != null ? Number(m.indproYoY) : null;
    const gdp = m.gdpYoY != null ? Number(m.gdpYoY) : null;
    const retail = m.retailYoY != null ? Number(m.retailYoY) : null;
    const credit = m.creditYoY != null ? Number(m.creditYoY) : null;
    const m2 = m.m2YoY != null ? Number(m.m2YoY) : null;
    const rate = m.policyRate != null ? Number(m.policyRate) : null;
    const housing = m.housingYoY != null ? Number(m.housingYoY) : null;

    const rateMom = seriesDelta(m.rateHistory, 1);
    const creditGap = seriesTrendGap(m.creditYoYHistory, 24, 2.5);
    const creditTurn = seriesTurn(m.creditYoYHistory, 6, 2.0);
    const m2Gap = seriesTrendGap(m.m2YoYHistory, 24, 2.5);
    const m2Turn = seriesTurn(m.m2YoYHistory, 6, 2.0);
    const housingGap = seriesTrendGap(m.housingYoYHistory, 24, 8);
    const indproGap = seriesTrendGap(m.indproYoYHistory, 24, 3);
    const gdpGap = seriesTrendGap(m.gdpYoYHistory, 16, 2);
    const retailGap = seriesTrendGap(m.retailYoYHistory, 24, 4);
    const pmiTurn = seriesTurn(m.pmiHistory, 3, 2.0);
    const cpiTurn6 = seriesTurn(m.cpiHistory, 6, 0.7);
    const cpiTurn12 = seriesTurn(m.cpiHistory, 12, 1.0);
    const ppiTurn6 = seriesTurn(m.ppiHistory, 6, 2.0);

    // 宽货币 (+)：降息、M2 高于趋势/拐头向上、实际利率下行
    const moneyEase = weightedAvg([
      rateMom != null ? { v: -rateMom / 0.12, w: 1.6 } : null,
      m2Gap != null ? { v: m2Gap, w: 1.3 } : null,
      m2Turn != null ? { v: m2Turn, w: 1.1 } : null,
      rate != null && infl != null
        ? { v: -(rate - infl) / 2.0, w: 0.9 }
        : null,
    ]);

    // 宽信用 (+)：贷款同比高于趋势/拐头向上；地产开工为需求侧弱信号
    const creditEase = weightedAvg([
      creditGap != null ? { v: creditGap, w: 1.7 } : null,
      creditTurn != null ? { v: creditTurn, w: 1.4 } : null,
      housingGap != null ? { v: housingGap, w: 0.5 } : null,
      credit != null ? { v: (credit - 10) / 6, w: 0.4 } : null,
    ]);

    // 实体景气：PMI 荣枯 + 工业/GDP/零售相对趋势（辅证，非美国权重）
    const realActivity = weightedAvg([
      pmi != null ? { v: (pmi - 50) / 2.5, w: 1.7 } : null,
      pmiTurn != null ? { v: pmiTurn, w: 1.0 } : null,
      indproGap != null ? { v: indproGap, w: 1.1 } : null,
      gdpGap != null ? { v: gdpGap, w: 0.9 } : null,
      retailGap != null ? { v: retailGap, w: 0.8 } : null,
    ]);

    // 物价压力：拐头为主（中国 CPI 食品能源扰动大）；PPI 反映工业通缩/再通胀
    const pricePressure = weightedAvg([
      cpiTurn6 != null ? { v: cpiTurn6, w: 1.3 } : null,
      cpiTurn12 != null ? { v: cpiTurn12, w: 1.0 } : null,
      ppiTurn6 != null ? { v: ppiTurn6, w: 1.1 } : null,
      infl != null ? { v: (infl - 2) / 2.5, w: 0.45 } : null,
      ppi != null ? { v: ppi / 5, w: 0.35 } : null,
    ]);

    const growthScore = weightedAvg([
      { v: creditEase, w: 1.25 },
      { v: realActivity, w: 0.95 },
    ]);

    // −moneyEase：宽货币压低该轴 → 与宽信用组合落入「复苏」象限
    const inflationScore = weightedAvg([
      { v: moneyEase != null ? -moneyEase : null, w: 1.15 },
      { v: pricePressure, w: 0.9 },
    ]);

    return {
      growthScore,
      inflationScore,
      profile: "CN-money-credit",
      inputs: {
        cpi: infl,
        ppi,
        pmi,
        indpro,
        gdp,
        retail,
        credit,
        m2,
        rate,
        housing,
        moneyEase,
        creditEase,
        realActivity,
        pricePressure,
        rateMom,
        creditGap,
        m2Gap,
        cpiTurn6,
        ppiTurn6,
      },
    };
  }

  function macroScores(macro, country) {
    const code =
      country || (window.CycleState && window.CycleState.country) || "US";
    if (code === "CN") return macroScoresCN(macro);
    return macroScoresUS(macro);
  }

  function phaseFromScores(growthScore, inflationScore, prevPhase) {
    const g =
      growthScore > SCORE_DEADBAND
        ? 1
        : growthScore < -SCORE_DEADBAND
          ? -1
          : 0;
    const i =
      inflationScore > SCORE_DEADBAND
        ? 1
        : inflationScore < -SCORE_DEADBAND
          ? -1
          : 0;
    if (g === 0 || i === 0) {
      if (prevPhase) return prevPhase;
      const g0 = growthScore >= 0 ? 1 : -1;
      const i0 = inflationScore >= 0 ? 1 : -1;
      if (g0 > 0 && i0 < 0) return "spring";
      if (g0 > 0 && i0 > 0) return "summer";
      if (g0 < 0 && i0 > 0) return "autumn";
      return "winter";
    }
    if (g > 0 && i < 0) return "spring";
    if (g > 0 && i > 0) return "summer";
    if (g < 0 && i > 0) return "autumn";
    return "winter";
  }

  function progressFromPhaseLocal(phaseKey, local) {
    const phase = PHASES.find((p) => p.key === phaseKey) || PHASES[0];
    return phase.start + clamp01(local) * (phase.end - phase.start);
  }

  function avg(nums) {
    const xs = (nums || []).filter((n) => n != null && !Number.isNaN(Number(n)));
    if (!xs.length) return 0;
    return xs.reduce((a, b) => a + Number(b), 0) / xs.length;
  }

  function modelFromScores(scores, country, prevPhase) {
    const code =
      country || (window.CycleState && window.CycleState.country) || "US";
    const base = waveAt(new Date(), code);
    const growthScore = scores.growthScore;
    const inflationScore = scores.inflationScore;
    const phaseKey = phaseFromScores(growthScore, inflationScore, prevPhase);
    const local = clamp01(
      (Math.abs(growthScore) + Math.abs(inflationScore)) / 2
    );
    const progress = progressFromPhaseLocal(phaseKey, local);
    const pos = posOnDial(phaseKey, local);
    const i = PHASE_ORDER.indexOf(phaseKey);
    const nextKey = PHASE_ORDER[(i + 1) % 4];
    const blend = 0.08 + local * 0.12;
    const nextPos = posOnDial(nextKey, blend);
    const lang = (window.CycleState && window.CycleState.lang) || "zh";
    return {
      wave: base.wave,
      progress,
      phaseKey,
      nextPhaseKey: nextKey,
      local,
      x: pos.x,
      y: pos.y,
      dx: nextPos.x - pos.x,
      dy: nextPos.y - pos.y,
      year: base.year,
      modelYear: base.modelYear,
      level: levelFromProgress(progress),
      slope: slopeFromProgress(progress),
      country: code,
      theme: window.t ? window.t(phaseKey + "Desc") : base.theme,
      mode: "realtime",
      scores: {
        growthScore,
        inflationScore,
        inputs: scores.inputs,
        profile: scores.profile || (code === "CN" ? "CN-money-credit" : "US"),
        smoothMonths: SCORE_SMOOTH_MONTHS,
      },
      lang,
    };
  }

  /** 实时模型：宏观指标 + 多月平滑 + 零轴死区 */
  function waveAtRealtime(macro, _fg, country) {
    const code =
      country || (window.CycleState && window.CycleState.country) || "US";
    const trail = [];
    let prevPhase = null;
    forEachMonthlyScore(macro, code, (scores) => {
      const phase = phaseFromScores(
        scores.growthScore,
        scores.inflationScore,
        prevPhase
      );
      prevPhase = phase;
      trail.push(scores);
    });
    const recent = trail.slice(-SCORE_SMOOTH_MONTHS);
    const last = recent[recent.length - 1];
    const scores = recent.length
      ? {
          growthScore: avg(recent.map((s) => s.growthScore)),
          inflationScore: avg(recent.map((s) => s.inflationScore)),
          inputs: (last && last.inputs) || {},
          profile: last && last.profile,
        }
      : macroScores(macro, code);
    return modelFromScores(scores, code, prevPhase);
  }

  function resolveModel(_mode, country, macro, fg) {
    return waveAtRealtime(macro, fg, country);
  }

  function monthKey(d) {
    const s = String(d || "");
    const q = s.match(/^(\d{4})-Q([1-4])$/i);
    if (q) {
      const mm = { 1: "03", 2: "06", 3: "09", 4: "12" }[q[2]];
      return `${q[1]}-${mm}`;
    }
    if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
    if (/^\d{4}$/.test(s)) return s + "-06";
    return s.slice(0, 7);
  }

  function mergeHistories(macro) {
    const by = new Map();
    function put(list, key) {
      (list || []).forEach((p) => {
        const mk = monthKey(p.d);
        if (!mk) return;
        const row = by.get(mk) || { d: mk };
        row[key] = p.v;
        by.set(mk, row);
      });
    }
    put(macro && macro.cpiHistory, "cpi");
    put(macro && macro.coreCpiHistory, "core");
    put(macro && macro.rateHistory, "rate");
    put(macro && macro.ppiHistory, "ppi");
    put(macro && macro.unrateHistory, "unrate");
    put(macro && macro.payrollsYoYHistory, "payrolls");
    put(macro && macro.indproYoYHistory, "indpro");
    put(macro && macro.retailYoYHistory, "retail");
    put(macro && macro.yieldCurveHistory, "curve");
    put(macro && macro.m2YoYHistory, "m2");
    put(macro && macro.gdpYoYHistory, "gdp");
    put(macro && macro.housingYoYHistory, "housing");
    put(macro && macro.creditYoYHistory, "credit");
    put(macro && macro.claimsHistory, "claims");
    put(macro && macro.pmiHistory, "pmi");
    return [...by.values()].sort((a, b) => String(a.d).localeCompare(String(b.d)));
  }

  function pushRoll(buf, d, v, max) {
    if (v == null || Number.isNaN(Number(v))) return;
    buf.push({ d, v: Number(v) });
    if (buf.length > max) buf.splice(0, buf.length - max);
  }

  function lastVal(buf) {
    return buf.length ? buf[buf.length - 1].v : null;
  }

  /** 按月滚动对齐宏观序列，回调瞬时 macroScores（无恐贪） */
  function forEachMonthlyScore(macro, country, onScore) {
    const code =
      country || (window.CycleState && window.CycleState.country) || "US";
    const rows = mergeHistories(macro);
    if (!rows.length) {
      onScore(macroScores(macro, code), null);
      return;
    }
    const roll = {
      cpi: [],
      core: [],
      rate: [],
      ppi: [],
      unrate: [],
      payrolls: [],
      indpro: [],
      retail: [],
      curve: [],
      m2: [],
      gdp: [],
      housing: [],
      credit: [],
      claims: [],
      pmi: [],
    };
    const MAX = 36;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      pushRoll(roll.cpi, row.d, row.cpi, MAX);
      pushRoll(roll.core, row.d, row.core, MAX);
      pushRoll(roll.rate, row.d, row.rate, MAX);
      pushRoll(roll.ppi, row.d, row.ppi, MAX);
      pushRoll(roll.unrate, row.d, row.unrate, MAX);
      pushRoll(roll.payrolls, row.d, row.payrolls, MAX);
      pushRoll(roll.indpro, row.d, row.indpro, MAX);
      pushRoll(roll.retail, row.d, row.retail, MAX);
      pushRoll(roll.curve, row.d, row.curve, MAX);
      pushRoll(roll.m2, row.d, row.m2, MAX);
      pushRoll(roll.gdp, row.d, row.gdp, MAX);
      pushRoll(roll.housing, row.d, row.housing, MAX);
      pushRoll(roll.credit, row.d, row.credit, MAX);
      pushRoll(roll.claims, row.d, row.claims, MAX);
      pushRoll(roll.pmi, row.d, row.pmi, MAX);

      const snap = {
        cpiYoY: lastVal(roll.cpi),
        inflation: lastVal(roll.cpi),
        coreCpiYoY: lastVal(roll.core),
        policyRate: lastVal(roll.rate),
        ppiYoY: lastVal(roll.ppi),
        unrate: lastVal(roll.unrate),
        payrollsYoY: lastVal(roll.payrolls),
        indproYoY: lastVal(roll.indpro),
        retailYoY: lastVal(roll.retail),
        yieldCurve: lastVal(roll.curve),
        m2YoY: lastVal(roll.m2),
        gdpYoY: lastVal(roll.gdp),
        housingYoY: lastVal(roll.housing),
        creditYoY: lastVal(roll.credit),
        claims: lastVal(roll.claims),
        pmi: lastVal(roll.pmi),
        cpiHistory: roll.cpi.slice(),
        coreCpiHistory: roll.core.slice(),
        rateHistory: roll.rate.slice(),
        ppiHistory: roll.ppi.slice(),
        unrateHistory: roll.unrate.slice(),
        payrollsYoYHistory: roll.payrolls.slice(),
        indproYoYHistory: roll.indpro.slice(),
        retailYoYHistory: roll.retail.slice(),
        yieldCurveHistory: roll.curve.slice(),
        m2YoYHistory: roll.m2.slice(),
        gdpYoYHistory: roll.gdp.slice(),
        housingYoYHistory: roll.housing.slice(),
        creditYoYHistory: roll.credit.slice(),
        claimsHistory: roll.claims.slice(),
        pmiHistory: roll.pmi.slice(),
      };
      onScore(macroScores(snap, code), row.d);
    }
  }

  /**
   * 实时模型曲线：按月对齐；分数做滚动平滑后再映射体制高度
   */
  function realtimeSeries(macro, _fg, country) {
    const code =
      country || (window.CycleState && window.CycleState.country) || "US";
    const pts = [];
    const scoreBuf = [];
    let prevPhase = null;

    forEachMonthlyScore(macro, code, (scores, d) => {
      scoreBuf.push(scores);
      if (scoreBuf.length > SCORE_SMOOTH_MONTHS) scoreBuf.shift();
      const smooth = {
        growthScore: avg(scoreBuf.map((s) => s.growthScore)),
        inflationScore: avg(scoreBuf.map((s) => s.inflationScore)),
        inputs: scores.inputs,
        profile: scores.profile,
      };
      const m = modelFromScores(smooth, code, prevPhase);
      prevPhase = m.phaseKey;
      pts.push({ d: d || String(Math.round(m.year)), v: m.level });
    });

    if (pts.length >= 2) return pts;
    const now = waveAtRealtime(macro, null, code);
    return [{ d: String(Math.round(now.year)), v: now.level }];
  }

  function seriesForMode(_mode, k, macro, fg) {
    return realtimeSeries(macro, fg, k && k.country);
  }

  function fmtScore(v) {
    if (v == null || Number.isNaN(Number(v))) return null;
    const n = Number(v);
    const s = n.toFixed(2);
    return n > 0 ? "+" + s : s;
  }

  function stanceOf(v, pos, neg, flat) {
    if (v == null || Number.isNaN(Number(v))) return null;
    if (v > SCORE_DEADBAND) return pos;
    if (v < -SCORE_DEADBAND) return neg;
    return flat;
  }

  function intensityOf(v, lang) {
    const a = Math.abs(Number(v) || 0);
    if (lang === "en") {
      if (a < SCORE_DEADBAND) return "near zero";
      if (a < 0.25) return "mild";
      if (a < 0.5) return "clear";
      return "strong";
    }
    if (lang === "zh-TW") {
      if (a < SCORE_DEADBAND) return "接近零軸";
      if (a < 0.25) return "偏弱";
      if (a < 0.5) return "較明確";
      return "較強";
    }
    if (a < SCORE_DEADBAND) return "接近零轴";
    if (a < 0.25) return "偏弱";
    if (a < 0.5) return "较明确";
    return "较强";
  }

  /**
   * 根据当前模型分数/输入拼出弹窗说明（随体制变化，非固定文案）
   */
  function explainRegime(k) {
    const lang = (k && k.lang) || (window.CycleState && window.CycleState.lang) || "zh";
    const scores = (k && k.scores) || {};
    const g = scores.growthScore;
    const i = scores.inflationScore;
    const inputs = scores.inputs || {};
    const profile = scores.profile || "";
    const phase = phaseLabel(k && k.phaseKey);
    const next = phaseLabel(k && k.nextPhaseKey);
    const gTxt = fmtScore(g);
    const iTxt = fmtScore(i);
    const level = k && k.level != null ? Number(k.level) : null;
    const slope = k && k.slope != null ? Number(k.slope) : null;
    const isCN = profile.indexOf("CN") === 0 || (k && k.country === "CN");
    const drivers = [];

    if (isCN) {
      const money = stanceOf(
        inputs.moneyEase,
        lang === "en" ? "money easing" : lang === "zh-TW" ? "貨幣偏鬆" : "货币偏松",
        lang === "en" ? "money tightening" : lang === "zh-TW" ? "貨幣偏緊" : "货币偏紧",
        lang === "en" ? "money neutral" : lang === "zh-TW" ? "貨幣中性" : "货币中性"
      );
      const credit = stanceOf(
        inputs.creditEase,
        lang === "en" ? "credit easing" : lang === "zh-TW" ? "信用偏鬆" : "信用偏松",
        lang === "en" ? "credit tightening" : lang === "zh-TW" ? "信用偏緊" : "信用偏紧",
        lang === "en" ? "credit neutral" : lang === "zh-TW" ? "信用中性" : "信用中性"
      );
      const real = stanceOf(
        inputs.realActivity,
        lang === "en" ? "real activity firm" : lang === "zh-TW" ? "實體偏熱" : "实体偏热",
        lang === "en" ? "real activity soft" : lang === "zh-TW" ? "實體偏冷" : "实体偏冷",
        lang === "en" ? "real activity flat" : lang === "zh-TW" ? "實體平淡" : "实体平淡"
      );
      const price = stanceOf(
        inputs.pricePressure,
        lang === "en" ? "prices turning up" : lang === "zh-TW" ? "物價拐頭向上" : "物价拐头向上",
        lang === "en" ? "prices turning down" : lang === "zh-TW" ? "物價拐頭向下" : "物价拐头向下",
        lang === "en" ? "prices steady" : lang === "zh-TW" ? "物價大致持平" : "物价大致持平"
      );
      if (money) drivers.push(`${money}${fmtScore(inputs.moneyEase) ? "（" + fmtScore(inputs.moneyEase) + "）" : ""}`);
      if (credit) drivers.push(`${credit}${fmtScore(inputs.creditEase) ? "（" + fmtScore(inputs.creditEase) + "）" : ""}`);
      if (real) drivers.push(`${real}${fmtScore(inputs.realActivity) ? "（" + fmtScore(inputs.realActivity) + "）" : ""}`);
      if (price) drivers.push(`${price}${fmtScore(inputs.pricePressure) ? "（" + fmtScore(inputs.pricePressure) + "）" : ""}`);
      if (inputs.pmi != null) {
        drivers.push(
          lang === "en"
            ? `PMI ${Number(inputs.pmi).toFixed(1)}`
            : `PMI ${Number(inputs.pmi).toFixed(1)}`
        );
      }
      if (inputs.credit != null) {
        drivers.push(
          lang === "en"
            ? `loan YoY ${Number(inputs.credit).toFixed(1)}%`
            : lang === "zh-TW"
              ? `貸款同比 ${Number(inputs.credit).toFixed(1)}%`
              : `贷款同比 ${Number(inputs.credit).toFixed(1)}%`
        );
      }
      if (inputs.m2 != null) {
        drivers.push(`M2 ${Number(inputs.m2).toFixed(1)}%`);
      }
    } else {
      const growthStance = stanceOf(
        g,
        lang === "en" ? "growth above trend" : lang === "zh-TW" ? "增長高於趨勢" : "增长高于趋势",
        lang === "en" ? "growth below trend" : lang === "zh-TW" ? "增長低於趨勢" : "增长低于趋势",
        lang === "en" ? "growth near trend" : lang === "zh-TW" ? "增長接近趨勢" : "增长接近趋势"
      );
      const inflStance = stanceOf(
        i,
        lang === "en" ? "inflation turning up" : lang === "zh-TW" ? "通膨拐頭向上" : "通胀拐头向上",
        lang === "en" ? "inflation turning down" : lang === "zh-TW" ? "通膨拐頭向下" : "通胀拐头向下",
        lang === "en" ? "inflation steady" : lang === "zh-TW" ? "通膨大致持平" : "通胀大致持平"
      );
      if (growthStance) drivers.push(growthStance);
      if (inflStance) drivers.push(inflStance);
      if (inputs.indproGap != null) {
        drivers.push(
          (lang === "en" ? "IP trend-gap " : lang === "zh-TW" ? "工業趨勢缺口 " : "工业趋势缺口 ") +
            fmtScore(inputs.indproGap)
        );
      }
      if (inputs.payrollsGap != null) {
        drivers.push(
          (lang === "en" ? "payrolls trend-gap " : lang === "zh-TW" ? "非農趨勢缺口 " : "非农趋势缺口 ") +
            fmtScore(inputs.payrollsGap)
        );
      }
      if (inputs.coreTurn6 != null) {
        drivers.push(
          (lang === "en" ? "core CPI turn " : lang === "zh-TW" ? "核心 CPI 拐頭 " : "核心 CPI 拐头 ") +
            fmtScore(inputs.coreTurn6)
        );
      }
      if (inputs.cpiTurn6 != null) {
        drivers.push(
          (lang === "en" ? "CPI turn " : "CPI 拐头 ") + fmtScore(inputs.cpiTurn6)
        );
      }
      if (inputs.unrate != null) {
        drivers.push(
          (lang === "en" ? "unemployment " : lang === "zh-TW" ? "失業率 " : "失业率 ") +
            Number(inputs.unrate).toFixed(1) +
            "%"
        );
      }
      if (inputs.curve != null) {
        drivers.push(
          (lang === "en" ? "10Y-2Y " : "10Y-2Y ") +
            Number(inputs.curve).toFixed(2) +
            "%"
        );
      }
    }

    let summary;
    let chartNote;
    let axisNote;
    let method;
    const gLabel =
      lang === "en"
        ? isCN
          ? "growth/credit"
          : "growth"
        : isCN
          ? lang === "zh-TW"
            ? "增長/信用"
            : "增长/信用"
          : lang === "zh-TW"
            ? "增長"
            : "增长";
    const iLabel =
      lang === "en"
        ? isCN
          ? "inflation/money"
          : "inflation"
        : isCN
          ? lang === "zh-TW"
            ? "通膨/貨幣"
            : "通胀/货币"
          : lang === "zh-TW"
            ? "通膨"
            : "通胀";

    if (lang === "en") {
      summary = `Model places us in ${phase} (${intensityOf(g, lang)} ${gLabel} ${gTxt || "—"}, ${intensityOf(i, lang)} ${iLabel} ${iTxt || "—"}), heading toward ${next}.`;
      const height =
        level == null
          ? "mid"
          : level > 0.35
            ? "high (boomish)"
            : level < -0.35
              ? "low (depressionish)"
              : "near mid";
      const move =
        slope == null
          ? "flat"
          : slope > 0.15
            ? "rising"
            : slope < -0.15
              ? "falling"
              : "roughly flat";
      chartNote = `Latest point regime height ${level != null ? level.toFixed(2) : "—"} (${height}), slope ${move} — consistent with ${phase} → ${next}.`;
      axisNote =
        "Y-axis is stylized regime height (~−1…+1), not GDP or prices. Blink mark = latest month.";
      method = isCN
        ? "China profile: money × credit (+ PMI/prices). Positive growth/credit with negative inflation/money → recovery; both positive → boom."
        : "US profile: growth trend-gaps × inflation turns. Positive growth & negative inflation → recovery; both positive → boom.";
    } else if (lang === "zh-TW") {
      summary = `模型判定當前為「${phase}」：${gLabel} ${gTxt || "—"}（${intensityOf(g, lang)}）、${iLabel} ${iTxt || "—"}（${intensityOf(i, lang)}），傾向滑向「${next}」。`;
      const height =
        level == null
          ? "中位附近"
          : level > 0.35
            ? "偏高（繁榮側）"
            : level < -0.35
              ? "偏低（蕭條側）"
              : "中位附近";
      const move =
        slope == null
          ? "大致持平"
          : slope > 0.15
            ? "上行"
            : slope < -0.15
              ? "下行"
              : "大致持平";
      chartNote = `最新點體制高度 ${level != null ? level.toFixed(2) : "—"}（${height}），斜率${move}，與「${phase} → ${next}」一致。`;
      axisNote =
        "縱軸是體制高度示意（約 −1～+1），不是 GDP/股價。閃點是當前月。";
      method = isCN
        ? "中國檔：貨幣×信用（輔 PMI/物價）。增長/信用正且通膨/貨幣負→復甦；兩者皆正→繁榮。"
        : "美國檔：增長趨勢缺口×通膨拐頭。增長正、通膨負→復甦；兩者皆正→繁榮。";
    } else {
      summary = `模型判定当前为「${phase}」：${gLabel} ${gTxt || "—"}（${intensityOf(g, lang)}）、${iLabel} ${iTxt || "—"}（${intensityOf(i, lang)}），倾向滑向「${next}」。`;
      const height =
        level == null
          ? "中位附近"
          : level > 0.35
            ? "偏高（繁荣侧）"
            : level < -0.35
              ? "偏低（萧条侧）"
              : "中位附近";
      const move =
        slope == null
          ? "大致持平"
          : slope > 0.15
            ? "上行"
            : slope < -0.15
              ? "下行"
              : "大致持平";
      chartNote = `最新点体制高度 ${level != null ? level.toFixed(2) : "—"}（${height}），斜率${move}，与「${phase} → ${next}」一致。`;
      axisNote =
        "纵轴是体制高度示意（约 −1～+1），不是 GDP/股价。闪点是当前月。";
      method = isCN
        ? "中国档：货币×信用（辅 PMI/物价）。增长/信用正且通胀/货币负→复苏；两者皆正→繁荣。"
        : "美国档：增长趋势缺口×通胀拐头。增长正、通胀负→复苏；两者皆正→繁荣。";
    }

    const portfolio =
      window.t && k && k.phaseKey
        ? window.t(k.phaseKey + "Portfolio")
        : "";

    return {
      summary,
      drivers: drivers.slice(0, 6),
      chartNote,
      axisNote,
      method,
      portfolio,
      phase,
      next,
      growthScore: g,
      inflationScore: i,
    };
  }

  return {
    WAVES,
    PHASES,
    waveAt,
    waveAtRealtime,
    resolveModel,
    longWaveSeries,
    realtimeSeries,
    seriesForMode,
    macroScores,
    explainRegime,
    shortHeader,
    themeText,
    phaseLabel,
    pillText,
    levelFromProgress,
  };
})();
