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

  function sortPillars(pack) {
    return ((pack && pack.pillars) || []).slice().sort((a, b) => {
      const ds = Math.abs(b.score || 0) - Math.abs(a.score || 0);
      if (ds) return ds;
      return (b.pct || 0) - (a.pct || 0);
    });
  }

  function looksLikeDeclineQuestion(q, pack) {
    if (/下跌|回撤|走弱|大跌|why.*(down|fall|drop)|decline|selloff/i.test(String(q || ""))) {
      return true;
    }
    if (/上涨|走强|rally|why.*(up|rise)/i.test(String(q || ""))) return false;
    return (pack && pack.periodReturn) < 0;
  }

  /**
   * 问答式报告：解释涨跌驱动，禁止整页复述关系页权重表。
   */
  function formatFactPackReport(pack, lang, question) {
    if (!pack) return "";
    const en = lang === "en";
    const retPct = ((pack.periodReturn || 0) * 100).toFixed(2);
    const pillars = sortPillars(pack);
    const drags = pillars.filter((p) => p.push < 0);
    const supports = pillars.filter((p) => p.push > 0);
    const declineQ = looksLikeDeclineQuestion(question, pack);
    const topDrag = drags[0];
    const topSupport = supports[0];
    const topOverall = pillars[0];

    const factBullets = [];
    factBullets.push(
      en
        ? `In the **${pack.period}** window, **${pack.name}** (\`${pack.symbol}\`) returned **${retPct}%**.`
        : `在 **${pack.period}** 窗口内，**${pack.name}**（\`${pack.symbol}\`）区间收益 **${retPct}%**。`
    );
    if (topDrag) {
      factBullets.push(
        en
          ? `Largest drag pillar: **${topDrag.name}** (${topDrag.pct}% weight; corr ${topDrag.corr != null ? topDrag.corr.toFixed(2) : "n/a"}).`
          : `最大拖累支柱：**${topDrag.name}**（权重 ${topDrag.pct}%；相关 ${topDrag.corr != null ? topDrag.corr.toFixed(2) : "—"}）。`
      );
    }
    if (topSupport) {
      factBullets.push(
        en
          ? `Largest support pillar: **${topSupport.name}** (${topSupport.pct}% weight; corr ${topSupport.corr != null ? topSupport.corr.toFixed(2) : "n/a"}).`
          : `最大助力支柱：**${topSupport.name}**（权重 ${topSupport.pct}%；相关 ${topSupport.corr != null ? topSupport.corr.toFixed(2) : "—"}）。`
      );
    }
    factBullets.push(
      en
        ? `Quant method: Pearson + rolling corr + OLS/ridge pillar scores (same core as Relations). Correlation ≠ causation.`
        : `量化方法：Pearson + 滚动相关 + OLS/ridge 支柱贡献（与关系页同一套核心）。相关 ≠ 因果。`
    );

    const infer = [];
    if (declineQ) {
      if (topDrag) {
        const kid =
          (topDrag.children && topDrag.children[0] && topDrag.children[0].label) ||
          "";
        infer.push(
          en
            ? `For the recent weakness question: attribution points first to **${topDrag.name}** as the main drag (${topDrag.pct}% of the explained mix)${kid ? `, with rule-tags such as “${kid}”` : ""}. Treat tags as labels, not proven causes.`
            : `针对「这轮下跌/走弱」：归因上首先指向 **${topDrag.name}** 作为主要拖累（约占解释权重 ${topDrag.pct}%）${kid ? `，规则标签含「${kid}」` : ""}。标签不是已证实因果。`
        );
      }
      if (topSupport && topSupport.pct >= 15) {
        infer.push(
          en
            ? `Even in a soft tape, **${topSupport.name}** still shows supportive weight (${topSupport.pct}%) — so the move is a tug-of-war, not a single-factor collapse.`
            : `即便在偏弱阶段，**${topSupport.name}** 仍有 ${topSupport.pct}% 的助力权重——更像多空拉锯，而非单一因素崩塌。`
        );
      }
      if (drags.length > 1) {
        infer.push(
          en
            ? `Secondary drag: **${drags[1].name}** (${drags[1].pct}%). Read it as co-moving pressure in the same window, not a separate forecast.`
            : `次要拖累：**${drags[1].name}**（${drags[1].pct}%）。应理解为同窗口共变压力，而不是额外预测。`
        );
      }
    } else {
      infer.push(
        en
          ? `In this window the largest attributed pillar is **${(topOverall && topOverall.name) || "n/a"}** (${(topOverall && topOverall.pct) || 0}%).`
          : `该窗口归因最大的支柱是 **${(topOverall && topOverall.name) || "—"}**（${(topOverall && topOverall.pct) || 0}%）。`
      );
      if (topDrag) {
        infer.push(
          en
            ? `Offsetting drag remains **${topDrag.name}** (${topDrag.pct}%).`
            : `对冲性拖累仍在 **${topDrag.name}**（${topDrag.pct}%）。`
        );
      }
    }
    if (!infer.length) {
      infer.push(
        en
          ? `Pillar mix is mixed; use the verified facts above rather than a single-story narrative.`
          : `支柱结构较分散，宜依据上方事实阅读，避免单故事叙事。`
      );
    }

    const hypo = en
      ? [
          `- Geopolitics / event shocks can dominate short windows and will not be fully captured by corr/OLS on price proxies.`,
          `- A high weight on “earnings/industry” does **not** prove fundamentals caused the move — residual pillars absorb unexplained return.`,
          `- If Fed path or USD regime flips, the ranking of drag vs support pillars can change quickly.`,
        ].join("\n")
      : [
          `- 地缘/事件冲击可能主导短窗口，价格代理上的相关与 OLS 无法完整刻画。`,
          `- 「盈利/产业」权重高 **不等于** 基本面导致涨跌——残差柱会吸收未解释收益。`,
          `- 若美联储路径或美元体制切换，拖累/助力排序可能迅速重排。`,
        ].join("\n");

    if (en) {
      return [
        `### ${pack.name}: driver read`,
        "",
        "### Verified data facts",
        factBullets.map((x) => `- ${x}`).join("\n"),
        "",
        "### Data-supported reading",
        infer.map((x) => `- ${x}`).join("\n"),
        "",
        "### Unverified hypotheses",
        hypo,
      ].join("\n");
    }
    return [
      `### ${pack.name}：驱动解读`,
      "",
      "### 已验证的数据事实",
      factBullets.map((x) => `- ${x}`).join("\n"),
      "",
      "### 数据支持的推论",
      infer.map((x) => `- ${x}`).join("\n"),
      "",
      "### 尚未验证的假设",
      hypo,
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

  /** 模型是否在复读关系页权重表（子标签/支柱清单） */
  function isFactPackRegurgitation(text, pack) {
    const t = String(text || "");
    if (!t) return true;
    const kids = ((pack && pack.pillars) || [])
      .flatMap((p) => (p.children || []).map((c) => c.label))
      .filter(Boolean);
    let kidHits = 0;
    kids.forEach((label) => {
      if (label && t.includes(label)) kidHits += 1;
    });
    const weightLines = (t.match(/权重\s*\d+%|weight[s]?\s*\d+%/gi) || [])
      .length;
    const subTagHits = (t.match(/子标签|rule tag|Sub-label/gi) || []).length;
    if (kidHits >= 3 && weightLines >= 3) return true;
    if (subTagHits >= 2 && weightLines >= 2) return true;
    // 几乎整段在列支柱百分比、没有完整句子解读
    if (weightLines >= 4 && !/[。！？.!?].{12,}/.test(t.replace(/[#*\-]/g, ""))) {
      return true;
    }
    return false;
  }

  /**
   * 结构化解释：回答用户问题；数字以 FactPack 为准；禁止复述关系页清单。
   */
  async function explainFactPack(pack, lang, question) {
    if (!pack) return "";
    const template = formatFactPackReport(pack, lang, question);
    if (!modelReady()) return template;

    const en = lang === "en";
    const slim = {
      symbol: pack.symbol,
      name: pack.name,
      period: pack.period,
      periodReturnPct: Number(((pack.periodReturn || 0) * 100).toFixed(2)),
      pillars: sortPillars(pack).map((p) => ({
        name: p.name,
        pct: p.pct,
        corr: p.corr,
        push: p.push,
        topChild:
          p.children && p.children[0] ? p.children[0].label : null,
      })),
    };

    const system = en
      ? [
          "You are Cycle's macro research assistant.",
          "Answer the USER QUESTION directly using FACT PACK numbers only.",
          "Do NOT dump a Relations-page style inventory of every pillar/child weight.",
          "Write Markdown with ### headings for: Verified data facts; Data-supported reading; Unverified hypotheses.",
          "Facts: at most 4 short bullets. Reading: 3-5 prose bullets that explain the move (drag vs support).",
          "Hypotheses: 2-3 careful caveats. Correlation ≠ causation. No trade calls. No price targets.",
        ].join(" ")
      : [
          "你是 Cycle 宏观研究助理。",
          "直接回答用户问题，数字只能来自 FACT PACK。",
          "禁止把关系页那套「每个支柱/子标签+权重」整表复述一遍。",
          "用 Markdown，三级标题 ### 写三节：已验证的数据事实；数据支持的推论；尚未验证的假设。",
          "事实节最多 4 条短要点。推论节 3–5 条完整句子，解释涨跌（拖累 vs 助力）。",
          "假设节 2–3 条谨慎限定。相关≠因果。禁止喊买卖、禁止点位预测。",
        ].join("");

    const user = en
      ? `FACT PACK (compact):\n${JSON.stringify(slim)}\n\nUSER QUESTION: ${question || "(overview)"}\n\nWrite the three-section answer.`
      : `FACT PACK（精简）：\n${JSON.stringify(slim)}\n\n用户问题：${question || "（总览）"}\n\n请写三节回答。`;

    try {
      const live = await Promise.race([
        window.CycleLLM.chat(system, user, null, {
          temperature: 0.3,
          max_tokens: 480,
          frequency_penalty: 0.55,
        }),
        new Promise((resolve) =>
          setTimeout(() => resolve({ ok: false }), 12000)
        ),
      ]);
      const text = live && live.ok && live.text && live.text.trim();
      if (!text) return template;
      if (
        /无法获取|暂无数据|请开启|enable AI|我无法|cannot provide/i.test(text)
      ) {
        return template;
      }
      if (isFactPackRegurgitation(text, pack)) return template;
      if (
        !/已验证|Verified|数据支持|Data-supported|尚未验证|Unverified|假设|hypothes/i.test(
          text
        )
      ) {
        const parts = template.split(
          en ? "### Data-supported reading" : "### 数据支持的推论"
        );
        return [
          parts[0] || template,
          en ? "### Data-supported reading" : "### 数据支持的推论",
          "",
          text,
          "",
          en
            ? "### Unverified hypotheses\n- Treat causal claims in the model prose as hypotheses."
            : "### 尚未验证的假设\n- 模型叙述中的因果判断一律视为假设。",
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
