/**
 * CycleResearch — 宏观研究共享核心（程序算 → FactPack → Qwen 解释）
 * 量化引擎由关系页在加载时 registerQuantRunner 注册；Agent / 关系页共用 FactPack。
 */
window.CycleResearch = (function () {
  const CACHE_TTL_MS = 3 * 60 * 1000;
  const factCache = new Map();
  let quantRunner = null;

  function registerQuantRunner(fn) {
    if (typeof fn === "function") quantRunner = fn;
  }

  function cacheKey(asset, period) {
    const sym = String((asset && asset.symbol) || "").toUpperCase();
    return sym + "|" + String(period || "1y");
  }

  function clearFactCache() {
    factCache.clear();
  }

  function assetDisplayName(asset, lang) {
    if (!asset) return "";
    if (lang === "en") return asset.nameEn || asset.name || asset.symbol;
    return asset.nameZh || asset.name || asset.symbol;
  }

  /**
   * 从关系页量化结果构建 ResearchFactPack（纯事实，禁止模型改数）
   */
  function buildFactPack(analysis, period) {
    const asset = (analysis && analysis.asset) || {};
    const lang =
      (window.CycleState && window.CycleState.lang) || "zh-CN";
    const factors = (analysis && analysis.factors) || [];
    const series = (analysis && analysis.series) || [];
    let periodReturn = 0;
    if (series.length >= 2) {
      const a = series[0].v;
      const b = series[series.length - 1].v;
      if (a && Number.isFinite(a) && Number.isFinite(b)) periodReturn = (b - a) / a;
    }

    const pillars = factors.map((f) => ({
      id: f.id,
      name: f.name,
      pct: f.pct,
      corr: f.corr != null ? Number(f.corr) : null,
      score: f.score != null ? Number(f.score) : null,
      push: f.push,
      trend: f.trend,
      children: (f.children || []).map((c) => ({
        label: c.label,
        pct: c.pct,
      })),
    }));

    const verifiedFacts = [];
    const name = assetDisplayName(asset, lang);
    verifiedFacts.push(
      lang === "en"
        ? `Asset: ${name} (${asset.symbol}), window ${period}. Period return: ${(periodReturn * 100).toFixed(2)}%.`
        : `标的：${name}（${asset.symbol}），窗口 ${period}。区间收益：${(periodReturn * 100).toFixed(2)}%。`
    );
    pillars.forEach((p) => {
      const dir =
        p.push > 0
          ? lang === "en"
            ? "supportive"
            : "偏助力"
          : p.push < 0
            ? lang === "en"
              ? "drag"
              : "偏拖累"
            : lang === "en"
              ? "neutral"
              : "近中性";
      verifiedFacts.push(
        lang === "en"
          ? `Pillar ${p.name}: ${p.pct}% weight; corr=${p.corr != null ? p.corr.toFixed(2) : "n/a"}; ${dir}.`
          : `支柱「${p.name}」：权重 ${p.pct}%；相关 ${p.corr != null ? p.corr.toFixed(2) : "—"}；${dir}。`
      );
      (p.children || []).slice(0, 3).forEach((c) => {
        verifiedFacts.push(
          lang === "en"
            ? `  · Sub-label ${c.label}: ${c.pct}% of pillar (rule tag, not causal proof).`
            : `  · 子标签「${c.label}」：占该柱 ${c.pct}%（规则标签，非因果证明）。`
        );
      });
    });
    verifiedFacts.push(
      lang === "en"
        ? "Method: Pearson corr, rolling-corr windows, OLS+ridge multi-factor scores with prior blend. Correlation ≠ causation."
        : "方法：Pearson 相关、滚动相关窗、OLS+ridge 多因子贡献 + 先验混合。相关 ≠ 因果。"
    );

    return {
      version: 1,
      symbol: asset.symbol,
      name,
      period: period || "1y",
      periodReturn,
      pillars,
      verifiedFacts,
      methodNotes: [
        "Pearson",
        "rollingCorr",
        "OLS+ridge",
        "priorBlend",
        "correlation≠causation",
      ],
      _ui: analysis,
      at: Date.now(),
    };
  }

  /** 无模型时的三栏模板报告 */
  function formatFactPackReport(pack, lang) {
    if (!pack) return "";
    const en = lang === "en";
    const facts = (pack.verifiedFacts || []).map((x) => `- ${x}`).join("\n");
    const pillarLines = (pack.pillars || [])
      .map((p) => {
        const kids = (p.children || [])
          .slice(0, 3)
          .map((c) => `  - ${c.label} (${c.pct}%)`)
          .join("\n");
        return en
          ? `- **${p.name}**: ${p.pct}%` + (kids ? `\n${kids}` : "")
          : `- **${p.name}**：${p.pct}%` + (kids ? `\n${kids}` : "");
      })
      .join("\n");

    if (en) {
      return [
        `### Macro research note — ${pack.name} (${pack.symbol})`,
        `Window: **${pack.period}** · Period return: **${(pack.periodReturn * 100).toFixed(2)}%**`,
        "",
        "#### Verified data facts",
        facts || "- (none)",
        "",
        "#### Data-supported reading",
        pillarLines || "- (no pillars)",
        "",
        "_Weights come from the shared quant core (same as Relations). Correlation ≠ causation._",
        "",
        "#### Unverified hypotheses",
        "- Enable the on-device model for scenario/hypothesis language; do not treat this section as proven.",
      ].join("\n");
    }
    return [
      `### 宏观研究笔记 — ${pack.name}（${pack.symbol}）`,
      `窗口：**${pack.period}** · 区间收益：**${(pack.periodReturn * 100).toFixed(2)}%**`,
      "",
      "#### 已验证的数据事实",
      facts || "- （无）",
      "",
      "#### 数据支持的推论",
      pillarLines || "- （无支柱）",
      "",
      "_权重来自与关系页相同的量化核心。相关 ≠ 因果。_",
      "",
      "#### 尚未验证的假设",
      "- 开启本地模型后可补充情景/假设表述；本节不可当作已证实结论。",
    ].join("\n");
  }

  function modelReady() {
    try {
      return !!(
        window.CycleLLM &&
        window.CycleLLM.chat &&
        window.CycleLLM.getStatus &&
        window.CycleLLM.getStatus().status === "ready"
      );
    } catch (_) {
      return false;
    }
  }

  /**
   * 结构化解释：强制三栏；数字以 FactPack 为准。
   */
  async function explainFactPack(pack, lang, question) {
    if (!pack) return "";
    const template = formatFactPackReport(pack, lang);
    if (!modelReady()) return template;

    const en = lang === "en";
    const system = en
      ? [
          "You are Cycle's macro research assistant (not a price forecaster).",
          "Use ONLY numbers and pillar weights from the FACT PACK. Never invent corr/%/returns.",
          "Write Markdown with exactly three sections:",
          "1) Verified data facts 2) Data-supported inferences 3) Unverified hypotheses",
          "Correlation ≠ causation. No trade calls. No point price forecasts.",
          "Child labels under pillars are rule tags, not proven causal drivers.",
        ].join(" ")
      : [
          "你是 Cycle 宏观研究助理（不是价格预测师）。",
          "只能使用 FACT PACK 中的数字与支柱权重，禁止编造相关/%/收益。",
          "必须用 Markdown 输出且恰好三节：",
          "1) 已验证的数据事实 2) 数据支持的推论 3) 尚未验证的假设",
          "相关≠因果。禁止喊买卖。禁止给出点位预测。",
          "支柱下的子标签是规则标签，不是已证明的因果驱动。",
        ].join("");

    const factJson = JSON.stringify(
      {
        symbol: pack.symbol,
        name: pack.name,
        period: pack.period,
        periodReturn: pack.periodReturn,
        pillars: pack.pillars,
        verifiedFacts: pack.verifiedFacts,
        methodNotes: pack.methodNotes,
      },
      null,
      0
    );

    const user = en
      ? `FACT PACK:\n${factJson}\n\nUser question: ${question || "(overview)"}\n\nExplain as a research assistant.`
      : `FACT PACK：\n${factJson}\n\n用户问题：${question || "（总览）"}\n\n请以研究助理口吻解释。`;

    try {
      const live = await Promise.race([
        window.CycleLLM.chat(system, user, null, {
          temperature: 0.25,
          max_tokens: 420,
          frequency_penalty: 0.4,
        }),
        new Promise((resolve) =>
          setTimeout(() => resolve({ ok: false }), 12000)
        ),
      ]);
      const text = live && live.ok && live.text && live.text.trim();
      if (!text) return template;
      // 护栏：像空话/无三栏结构 → 回退模板
      if (
        /无法获取|暂无数据|请开启|enable AI|我无法|cannot provide/i.test(text)
      ) {
        return template;
      }
      if (
        !/已验证|Verified|数据支持|Data-supported|尚未验证|Unverified|假设|hypothes/i.test(
          text
        )
      ) {
        // 模型没按三栏写：把模型段落塞进「推论」，仍保留事实栏
        return [
          template.split(en ? "#### Data-supported reading" : "#### 数据支持的推论")[0],
          en ? "#### Data-supported reading\n" : "#### 数据支持的推论\n",
          text,
          "",
          en
            ? "#### Unverified hypotheses\n- Model prose above is interpretive; treat causal claims as hypotheses."
            : "#### 尚未验证的假设\n- 上文模型表述偏解释性；凡因果判断一律视为假设。",
        ].join("\n");
      }
      return text;
    } catch (_) {
      return template;
    }
  }

  async function runQuant(asset, opts) {
    if (!quantRunner) {
      throw new Error(
        "CycleResearch quant runner not registered (relations.js not loaded)"
      );
    }
    return quantRunner(asset, opts || {});
  }

  /**
   * @returns {Promise<object>} FactPack（含 _ui 供关系页复用）
   */
  async function analyzeAssetFacts(asset, opts) {
    const o = opts || {};
    const period = (asset && asset.period) || o.period || "1y";
    const key = cacheKey(asset, period);
    const now = Date.now();
    if (!o.force && factCache.has(key)) {
      const hit = factCache.get(key);
      if (hit && now - hit.at < CACHE_TTL_MS) {
        return hit.pack;
      }
    }

    const analysis = await runQuant(
      Object.assign({}, asset, { period }),
      { withNote: false }
    );
    const pack = buildFactPack(analysis, period);
    factCache.set(key, { pack, at: now });
    return pack;
  }

  /**
   * 关系页入口：返回原 analyzeAsset 形状，note 走 explainFactPack
   */
  async function analyzeForUi(asset, opts) {
    const o = opts || {};
    const pack = await analyzeAssetFacts(asset, o);
    const analysis = pack._ui || {
      asset,
      series: [],
      factors: [],
      markers: [],
      bands: [],
      note: null,
    };
    let note = null;
    if (o.withNote) {
      try {
        const lang =
          (window.CycleState && window.CycleState.lang) || "zh-CN";
        note = await explainFactPack(pack, lang, o.question || "");
      } catch (_) {
        note = formatFactPackReport(
          pack,
          (window.CycleState && window.CycleState.lang) || "zh-CN"
        );
      }
    }
    return Object.assign({}, analysis, { note, factPack: pack });
  }

  /** Agent：解析问句中的标的并出研究报 */
  function assetFromQuestion(q, resolvedSyms) {
    const list = Array.isArray(resolvedSyms) ? resolvedSyms : [];
    if (!list.length) return null;
    const s = list[0];
    return {
      symbol: s.symbol,
      nameZh: s.nameZh,
      nameEn: s.nameEn,
      name: s.nameZh || s.nameEn || s.symbol,
      period: "1y",
    };
  }

  async function researchAnswer(q, lang, resolvedSyms) {
    const asset = assetFromQuestion(q, resolvedSyms);
    if (!asset) return "";
    try {
      const pack = await analyzeAssetFacts(asset, { period: "1y" });
      return await explainFactPack(pack, lang, q);
    } catch (e) {
      return (
        (lang === "en"
          ? "Research quant unavailable: "
          : "研究量化暂不可用：") + String(e && e.message ? e.message : e)
      );
    }
  }

  return {
    registerQuantRunner,
    analyzeAssetFacts,
    analyzeForUi,
    buildFactPack,
    formatFactPackReport,
    explainFactPack,
    researchAnswer,
    clearFactCache,
  };
})();
