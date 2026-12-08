window.CyclePages = window.CyclePages || {};

window.CyclePages.relations = (function () {
  const PIN_KEY = "cycle-relations-pins";
  /**
   * 叙事四柱的可量化代理：
   * earnings 盈利/产业 · valuation 利率流动性估值 · flows 资金与结构 · other 情绪地缘其余
   */
  const PROXY_DEFS = [
    { id: "tnx", symbol: "^TNX", nameZh: "美债10年收益率", nameEn: "US 10Y Yield", kind: "rates", pillar: "valuation", role: "primary" },
    { id: "zb", symbol: "ZB=F", nameZh: "美债期货", nameEn: "US Bond Futures", kind: "rates", pillar: "valuation", role: "support" },
    { id: "dxy", symbol: "DX-Y.NYB", nameZh: "美元指数", nameEn: "DXY", kind: "fx", pillar: "flows", role: "primary" },
    { id: "vix", symbol: "^VIX", nameZh: "VIX波动率", nameEn: "VIX", kind: "sentiment", pillar: "other", role: "primary" },
    { id: "cl", symbol: "CL=F", nameZh: "WTI原油", nameEn: "WTI Crude", kind: "geo", pillar: "other", role: "support" },
    { id: "gc", symbol: "GC=F", nameZh: "黄金期货", nameEn: "Gold", kind: "geo", pillar: "other", role: "support" },
    { id: "hg", symbol: "HG=F", nameZh: "铜期货", nameEn: "Copper", kind: "fundamentals", pillar: "earnings", role: "support" },
  ];

  const PROXY_DEFS_CN = [
    { id: "hg", symbol: "HG=F", nameZh: "铜期货", nameEn: "Copper", kind: "fundamentals", pillar: "earnings", role: "support" },
    { id: "tnx", symbol: "^TNX", nameZh: "美债10年收益率", nameEn: "US 10Y Yield", kind: "rates", pillar: "valuation", role: "primary" },
    { id: "dxy", symbol: "DX-Y.NYB", nameZh: "美元指数", nameEn: "DXY", kind: "fx", pillar: "flows", role: "primary" },
    { id: "vix", symbol: "^VIX", nameZh: "VIX波动率", nameEn: "VIX", kind: "sentiment", pillar: "other", role: "primary" },
    { id: "cl", symbol: "CL=F", nameZh: "WTI原油", nameEn: "WTI Crude", kind: "geo", pillar: "other", role: "support" },
    { id: "gc", symbol: "GC=F", nameZh: "黄金期货", nameEn: "Gold", kind: "geo", pillar: "other", role: "support" },
  ];

  const PILLAR_ORDER = ["earnings", "valuation", "flows", "other"];

  /** 标签色（徽章） */
  const KIND_COLORS = {
    sentiment: { solid: "#c2410c", soft: "rgba(194,65,12,0.12)" },
    geo: { solid: "#a16207", soft: "rgba(161,98,7,0.12)" },
    fx: { solid: "#1d4ed8", soft: "rgba(29,78,216,0.12)" },
    rates: { solid: "#7e22ce", soft: "rgba(126,34,206,0.12)" },
    fundamentals: { solid: "#047857", soft: "rgba(4,120,87,0.12)" },
    economy: { solid: "#0f766e", soft: "rgba(15,118,110,0.12)" },
  };

  /** 影响时段色带：高反差，按驱动序号分配（避免相近色叠在一起难辨） */
  const BAND_PALETTE = [
    { fill: "rgba(220,38,38,0.32)", border: "#b91c1c", solid: "#dc2626" },
    { fill: "rgba(37,99,235,0.32)", border: "#1d4ed8", solid: "#2563eb" },
    { fill: "rgba(234,179,8,0.34)", border: "#a16207", solid: "#ca8a04" },
    { fill: "rgba(16,185,129,0.32)", border: "#047857", solid: "#10b981" },
    { fill: "rgba(168,85,247,0.32)", border: "#7e22ce", solid: "#a855f7" },
  ];

  function bandTone(i) {
    return BAND_PALETTE[i % BAND_PALETTE.length];
  }

  function kindTone(kind) {
    return KIND_COLORS[kind] || KIND_COLORS.economy;
  }

  function kindTagHtml(kind) {
    const k = kindLabel(kind);
    if (!k) return "";
    return `<span class="rel-tag" data-kind="${escapeHtml(kind || "")}">${escapeHtml(k)}</span>`;
  }

  const REL_SERIES_COLORS = ["#dc2626", "#ca8a04", "#059669", "#7c3aed", "#ea580c"];

  function relSeriesColor(i) {
    return REL_SERIES_COLORS[i % REL_SERIES_COLORS.length];
  }

  function isCnAsset(asset) {
    return (
      (asset &&
        (/(\.SS|\.SZ|\.SH)$/i.test(asset.symbol) ||
          /上证|沪深|恒生|A股|中国/i.test(
            String(asset.nameZh || asset.name || "")
          ))) ||
      (window.CycleState && window.CycleState.country === "CN")
    );
  }

  function isUsEquityAsset(asset) {
    const s = `${asset && asset.symbol} ${asset && asset.nameZh} ${asset && asset.nameEn}`;
    return /NQ=F|ES=F|YM=F|纳斯达克|标普|道琼|Nasdaq|S&P|Dow/i.test(s);
  }

  function isGoldLikeAsset(asset) {
    const s = `${asset && asset.symbol} ${asset && asset.nameZh} ${asset && asset.nameEn}`;
    return /GC=F|SI=F|黄金|白银|Gold|Silver/i.test(s);
  }

  function isCryptoAsset(asset) {
    const s = `${asset && asset.symbol} ${asset && asset.nameZh} ${asset && asset.nameEn}`;
    return /BTC=F|ETH|比特币|Bitcoin/i.test(s);
  }

  function factorUniverse(asset) {
    return isCnAsset(asset) ? PROXY_DEFS_CN : PROXY_DEFS;
  }

  function pillarMeta(asset, pillarId) {
    const lang = window.CycleState.lang;
    const en = lang === "en";
    const usEq = isUsEquityAsset(asset);
    const cn = isCnAsset(asset);
    const gold = isGoldLikeAsset(asset);
    const crypto = isCryptoAsset(asset);
    if (pillarId === "earnings") {
      if (usEq) {
        return {
          id: "earnings",
          kind: "fundamentals",
          name: en
            ? "Tech earnings & industry expansion"
            : "科技盈利与产业扩张",
        };
      }
      if (gold) {
        return {
          id: "earnings",
          kind: "fundamentals",
          name: en
            ? "Monetary premium & physical demand"
            : "货币溢价与实物需求",
        };
      }
      if (crypto) {
        return {
          id: "earnings",
          kind: "fundamentals",
          name: en ? "Adoption & network demand" : "采用率与网络需求扩张",
        };
      }
      if (cn) {
        return {
          id: "earnings",
          kind: "fundamentals",
          name: en ? "Earnings & fundamentals" : "盈利与基本面扩张",
        };
      }
      return {
        id: "earnings",
        kind: "fundamentals",
        name: en ? "Fundamentals & industry expansion" : "基本面与产业扩张",
      };
    }
    if (pillarId === "valuation") {
      if (gold) {
        return {
          id: "valuation",
          kind: "rates",
          name: en
            ? "Real rates & liquidity"
            : "实际利率与流动性",
        };
      }
      return {
        id: "valuation",
        kind: "rates",
        name: en
          ? "Valuation: rates & liquidity"
          : "估值抬升：利率与流动性",
      };
    }
    if (pillarId === "flows") {
      if (usEq) {
        return {
          id: "flows",
          kind: "fx",
          name: en
            ? "US capital absorption & winner-take-most"
            : "美股吸金与赢家通吃",
        };
      }
      if (gold) {
        return {
          id: "flows",
          kind: "fx",
          name: en ? "USD & reserve allocation" : "美元与储备资产配置",
        };
      }
      return {
        id: "flows",
        kind: "fx",
        name: en ? "Capital flows & FX" : "资金流向与汇率结构",
      };
    }
    if (gold) {
      return {
        id: "other",
        kind: "sentiment",
        name: en
          ? "Safe-haven, geopolitics & other"
          : "避险、地缘与其余",
      };
    }
    return {
      id: "other",
      kind: "sentiment",
      name: en
        ? "Sentiment, geopolitics & other"
        : "情绪、地缘与其余",
    };
  }

  /**
   * 子关系：具体叙事（大科技盈利、美联储降息等），不暴露代理代码名
   * ctx: score/resid/support/from/period/assetMove + 各代理同期涨跌
   */
  function pillarChildStories(asset, pillarId, ctx) {
    const en = window.CycleState.lang === "en";
    const usEq = isUsEquityAsset(asset);
    const cn = isCnAsset(asset);
    const gold = isGoldLikeAsset(asset);
    const score = ctx.score || 0;
    const from = ctx.from;
    const period = ctx.period || "1y";
    const longWin = period === "10y" || period === "30y";
    const ratesMove = ctx.ratesMove || 0; // 收益率涨=紧缩压力
    const zbMove = ctx.zbMove || 0; // 债牛=宽松
    const dxyMove = ctx.dxyMove || 0;
    const vixMove = ctx.vixMove || 0;
    const clMove = ctx.clMove || 0;
    const gcMove = ctx.gcMove || 0;
    const resid = ctx.residScore != null ? ctx.residScore : score;
    const support = ctx.supportScore || 0;
    const lateEarn = ctx.halfLateEarn || 0;
    const earlyEarn = ctx.halfEarlyEarn || 0;
    const easing =
      ratesMove < -0.03 || zbMove > 0.04 || (score > 0 && ratesMove <= 0);
    const tightening = ratesMove > 0.03 || (zbMove < -0.04 && ratesMove > 0);
    const parts = [];

    if (pillarId === "earnings") {
      if (gold) {
        parts.push({
          label: en
            ? "Central-bank / reserve gold buying"
            : "全球央行购金与储备需求",
          score: resid * 0.4,
          from,
        });
        parts.push({
          label: en
            ? "Jewelry & bar/coin physical demand"
            : "金饰与金条金币实物需求",
          score: resid * 0.35,
          from,
        });
        parts.push({
          label: en
            ? "Monetary hedge vs fiat credibility"
            : "对冲法币信用的货币溢价",
          score: resid * 0.25,
          from,
        });
      } else if (usEq) {
        parts.push({
          label: en
            ? "Big-tech earnings: cloud/software scale-up"
            : "大科技盈利扩张（云与软件变现）",
          score: resid * (longWin ? 0.45 : 0.55),
          from,
        });
        parts.push({
          label: en
            ? longWin
              ? "Semis & AI capex/monetization wave"
              : "AI/semis earnings re-acceleration"
            : longWin
              ? "半导体与 AI 资本开支/盈利兑现"
              : "大科技 AI/算力盈利加速",
          score: resid * (longWin ? 0.35 : 0.45),
          from,
        });
        if (longWin || Math.abs(lateEarn) > Math.abs(earlyEarn) * 1.15) {
          parts.push({
            label: en
              ? "Internet-to-mobile platform cash-flow compounding"
              : "互联网到移动平台的自由现金流复利",
            score: resid * 0.2,
            from,
          });
        }
      } else if (cn) {
        parts.push({
          label: en
            ? "Listed earnings & sector expansion"
            : "上市公司盈利与行业景气扩张",
          score: resid * 0.7,
          from,
        });
        parts.push({
          label: en ? "Policy-supported growth sectors" : "政策支持下的成长板块盈利",
          score: resid * 0.3,
          from,
        });
      } else {
        parts.push({
          label: en ? "Core earnings expansion" : "核心盈利扩张",
          score: resid * 0.7,
          from,
        });
        parts.push({
          label: en ? "Industry mix upgrade" : "产业结构升级带来的盈利弹性",
          score: resid * 0.3,
          from,
        });
      }
      if (Math.abs(support) > 1e-10) {
        parts.push({
          label: en
            ? "Global demand / industrial cycle tailwind"
            : "全球需求与工业周期顺风",
          score: support,
          from,
        });
      }
    } else if (pillarId === "valuation") {
      if (gold) {
        if (easing || ratesMove <= 0) {
          parts.push({
            label: en
              ? "Falling real rates raise gold’s opportunity appeal"
              : "实际利率下行提升持有黄金的吸引力",
            score: score * 0.6,
            from,
          });
          parts.push({
            label: en
              ? "Easy liquidity supports non-yielding stores of value"
              : "宽松流动性支撑无息保值资产",
            score: score * 0.4,
            from,
          });
        } else {
          parts.push({
            label: en
              ? "Rising real rates compete with gold"
              : "实际利率上行抬高持有黄金的机会成本",
            score: score * 0.6,
            from,
          });
          parts.push({
            label: en
              ? "Tighter liquidity weighs on speculative gold demand"
              : "流动性收紧压制黄金投机需求",
            score: score * 0.4,
            from,
          });
        }
      } else if (easing) {
        parts.push({
          label: en
            ? "Fed easing / lower discount rates lift multiples"
            : "美联储降息与贴现率下行抬估值",
          score: score * 0.55,
          from,
        });
        parts.push({
          label: en
            ? "QE/abundant liquidity supports duration assets"
            : "量化宽松/充裕流动性支撑长久期资产",
          score: score * 0.45,
          from,
        });
      } else if (tightening) {
        parts.push({
          label: en
            ? "Fed hiking raises discount rates, compresses multiples"
            : "美联储加息抬升贴现率、压缩估值",
          score: score * 0.6,
          from,
        });
        parts.push({
          label: en
            ? "Liquidity withdrawal pressures growth multiples"
            : "流动性回收压制成长股估值",
          score: score * 0.4,
          from,
        });
      } else {
        parts.push({
          label: en
            ? "Rates/liquidity regime reshapes equity multiples"
            : "利率与流动性环境重估股债估值",
          score: score * 0.6,
          from,
        });
        parts.push({
          label: en
            ? "Risk-free rate path vs growth duration"
            : "无风险利率路径与成长久期博弈",
          score: score * 0.4,
          from,
        });
      }
    } else if (pillarId === "flows") {
      if (gold) {
        parts.push({
          label:
            dxyMove > 0.02
              ? en
                ? "Strong USD usually pressures dollar gold"
                : "美元走强通常压制以美元计价的黄金"
              : en
                ? "Softer USD supports dollar gold prices"
                : "美元走弱支撑以美元计价的黄金",
          score: score * 0.55,
          from,
        });
        parts.push({
          label: en
            ? "Official-sector & ETF allocation shifts"
            : "官方部门与黄金 ETF 配置迁徙",
          score: score * 0.45,
          from,
        });
      } else if (usEq) {
        if (dxyMove >= 0) {
          parts.push({
            label: en
              ? "Global capital still concentrates in US megacaps"
              : "全球资金持续集中流入美股龙头",
            score: score * 0.55,
            from,
          });
        } else {
          parts.push({
            label: en
              ? "Softer USD helps risk appetite into US equities"
              : "美元走弱助力风险偏好回流美股",
            score: score * 0.55,
            from,
          });
        }
        parts.push({
          label: en
            ? "Passive/indexation amplifies winner-take-most"
            : "被动指数化放大赢家通吃",
          score: score * 0.45,
          from,
        });
      } else if (cn) {
        parts.push({
          label:
            dxyMove > 0.02
              ? en
                ? "Strong USD drains EM/CN risk capital"
                : "美元走强抽离中资风险资本"
              : en
                ? "FX/relief supports inbound risk capital"
                : "汇率缓和支撑风险资本回流",
          score: score * 0.55,
          from,
        });
        parts.push({
          label: en ? "Northbound / allocation rotation" : "北向与配置资金切換",
          score: score * 0.45,
          from,
        });
      } else {
        parts.push({
          label: en ? "Cross-border allocation shifts" : "跨境资产配置迁徙",
          score: score * 0.55,
          from,
        });
        parts.push({
          label: en ? "FX channel amplifies flows" : "汇率渠道放大资金进出",
          score: score * 0.45,
          from,
        });
      }
    } else if (gold) {
      parts.push({
        label: en
          ? "Geopolitical safe-haven bid"
          : "地缘冲突下的避险买盘",
        score: score * 0.55,
        from,
      });
      parts.push({
        label: en
          ? "Crisis/volatility spikes lift gold hedge demand"
          : "危机与波动冲高抬升黄金对冲需求",
        score: score * 0.45,
        from,
      });
    } else {
      if (vixMove < -0.05 || score > 0) {
        parts.push({
          label: en
            ? "Post-shock risk-appetite repair"
            : "危机后风险偏好修复",
          score: score * 0.5,
          from,
        });
      } else {
        parts.push({
          label: en
            ? "Risk-off / volatility spikes cut risk assets"
            : "避险升温与波动冲高压制风险资产",
          score: score * 0.5,
          from,
        });
      }
      if (clMove > 0.08 || gcMove > 0.08) {
        parts.push({
          label: en
            ? "Geo/energy shock premium disturbs equities"
            : "地缘与能源冲击溢价扰动股市",
          score: score * 0.3,
          from,
        });
        parts.push({
          label: en
            ? "Fiscal/policy residual around stress episodes"
            : "压力期财政与政策残余影响",
          score: score * 0.2,
          from,
        });
      } else {
        parts.push({
          label: en
            ? "Geo/commodity & policy residual swings"
            : "地缘商品与政策残余波段",
          score: score * 0.5,
          from,
        });
      }
    }
    return parts.filter((p) => Number.isFinite(p.score) && Math.abs(p.score) > 1e-12);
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

  /**
   * 展示用主连代号（ESmain…）；拉数仍用 Yahoo `ES=F`。
   * 国内习惯写 ESmain，Yahoo 连续合约是 ES=F，二者不是两套资产。
   */
  const SYMBOL_DISPLAY = {
    "ES=F": "ESmain",
    "NQ=F": "NQmain",
    "YM=F": "YMmain",
    "RTY=F": "RTYmain",
    "GC=F": "GCmain",
    "SI=F": "SImain",
    "HG=F": "HGmain",
    "CL=F": "CLmain",
    "BTC=F": "BTCmain",
    "ZB=F": "ZBmain",
    "ZN=F": "ZNmain",
  };
  const SYMBOL_RESOLVE = Object.fromEntries(
    Object.entries(SYMBOL_DISPLAY).map(([yahoo, alias]) => [
      alias.toLowerCase(),
      yahoo,
    ])
  );

  function displaySymbol(sym, lang) {
    const s = String(sym || "");
    if (!s) return "";
    if (lang === "en") return s;
    return SYMBOL_DISPLAY[s] || s;
  }

  function resolveSymbolAlias(q) {
    const t = String(q || "").trim();
    if (!t) return t;
    const hit = SYMBOL_RESOLVE[t.toLowerCase()];
    return hit || t;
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

  /** 所选周期内首尾涨跌幅（该段累计变动） */
  function periodReturn(series) {
    if (!series || series.length < 2) return 0;
    const a = series[0].v;
    const b = series[series.length - 1].v;
    if (a == null || b == null || !Number.isFinite(a) || !a) return 0;
    return (b - a) / a;
  }

  /** 周期切两半的累计涨跌，用于「贡献趋向」 */
  function halfPeriodReturns(series) {
    if (!series || series.length < 4) return { early: 0, late: 0 };
    const mid = Math.floor(series.length / 2);
    const a0 = series[0].v;
    const a1 = series[mid].v;
    const b0 = series[mid].v;
    const b1 = series[series.length - 1].v;
    return {
      early:
        a0 != null && a1 != null && Number.isFinite(a0) && a0
          ? (a1 - a0) / a0
          : 0,
      late:
        b0 != null && b1 != null && Number.isFinite(b0) && b0
          ? (b1 - b0) / b0
          : 0,
    };
  }

  function contributionTrend(earlyScore, lateScore) {
    const e = Math.abs(earlyScore || 0);
    const l = Math.abs(lateScore || 0);
    const base = Math.max(e, l, 1e-6);
    if (l - e > base * 0.18 + 1e-4) return 1;
    if (e - l > base * 0.18 + 1e-4) return -1;
    return 0;
  }

  function sampleStd(arr) {
    if (!arr || arr.length < 2) return 0;
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    const m = s / arr.length;
    let v = 0;
    for (let i = 0; i < arr.length; i++) {
      const d = arr[i] - m;
      v += d * d;
    }
    return Math.sqrt(v / (arr.length - 1));
  }

  /**
   * 该周期内对标的累计收益的助力/拖累：β × 因子同期累计涨跌
   * β ≈ corr × σ_asset / σ_factor（同窗口日收益）
   * score>0 助力上涨(▲)，score<0 拖累下行(▼)
   */
  function periodContribution(corr, xa, xb, factorPeriodMove) {
    if (corr == null || !Number.isFinite(corr) || !Number.isFinite(factorPeriodMove)) {
      return { score: 0, push: 0, beta: 0 };
    }
    const sa = sampleStd(xa);
    const sf = sampleStd(xb);
    const beta = sf > 1e-12 ? corr * (sa / sf) : corr;
    const score = beta * factorPeriodMove;
    let push = 0;
    if (Math.abs(factorPeriodMove) >= 0.002 && Math.abs(score) >= 1e-8) {
      push = score > 0 ? 1 : -1;
    }
    return { score, push, beta };
  }

  function factorPushState(f) {
    if (f && f.push != null) return f.push;
    return f && f.corr >= 0 ? 1 : -1;
  }

  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => row.slice().concat([b[i]]));
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
      }
      if (Math.abs(M[pivot][col]) < 1e-12) return null;
      if (pivot !== col) {
        const tmp = M[col];
        M[col] = M[pivot];
        M[pivot] = tmp;
      }
      const div = M[col][col];
      for (let c = col; c <= n; c++) M[col][c] /= div;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = M[r][col];
        for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
      }
    }
    return M.map((row) => row[n]);
  }

  /** 多元回归 y ~ a + Xβ，返回 { alpha, betas }；失败则 null */
  function olsWithIntercept(y, xCols) {
    const n = y.length;
    const k = xCols.length;
    if (!n || !k || xCols.some((x) => x.length !== n) || n < k + 8) return null;
    const dim = k + 1;
    const A = Array.from({ length: dim }, () => Array(dim).fill(0));
    const b = Array(dim).fill(0);
    for (let i = 0; i < n; i++) {
      const row = [1];
      for (let j = 0; j < k; j++) row.push(xCols[j][i]);
      for (let r = 0; r < dim; r++) {
        b[r] += row[r] * y[i];
        for (let c = 0; c < dim; c++) A[r][c] += row[r] * row[c];
      }
    }
    // ridge
    for (let i = 0; i < dim; i++) A[i][i] += 1e-6;
    const sol = solveLinearSystem(A, b);
    if (!sol) return null;
    return { alpha: sol[0], betas: sol.slice(1) };
  }

  function alignMany(seriesList) {
    if (!seriesList.length) return { dates: [], cols: [] };
    const maps = seriesList.map((s) => new Map(s.map((p) => [p.d, p.v])));
    const dates = seriesList[0].map((p) => p.d).filter((d) => maps.every((m) => m.has(d)));
    const cols = maps.map((m) => dates.map((d) => m.get(d)));
    return { dates, cols };
  }

  /** 把正数权重收成整数百分比，总和 100 */
  function allocatePcts(weights) {
    const list = (weights || []).map((w) => Math.max(0, Number(w) || 0));
    const sum = list.reduce((s, w) => s + w, 0);
    if (!list.length) return [];
    if (sum <= 0) {
      const even = Math.floor(100 / list.length);
      const pcts = list.map(() => Math.max(1, even));
      let diff = 100 - pcts.reduce((s, n) => s + n, 0);
      let i = 0;
      while (diff !== 0 && pcts.length) {
        if (diff > 0) {
          pcts[i % pcts.length] += 1;
          diff -= 1;
        } else if (pcts[i % pcts.length] > 1) {
          pcts[i % pcts.length] -= 1;
          diff += 1;
        }
        i += 1;
        if (i > pcts.length * 30) break;
      }
      return pcts;
    }
    let pcts = list.map((w) => Math.max(1, Math.round((w / sum) * 100)));
    let diff = 100 - pcts.reduce((s, n) => s + n, 0);
    let pi = 0;
    while (diff !== 0 && pcts.length) {
      const idx = pi % pcts.length;
      if (diff > 0) {
        pcts[idx] += 1;
        diff -= 1;
      } else if (pcts[idx] > 1) {
        pcts[idx] -= 1;
        diff += 1;
      }
      pi += 1;
      if (pi > pcts.length * 20) break;
    }
    return pcts;
  }

  function alignByDate(a, b) {
    const map = new Map(b.map((p) => [p.d, p.v]));
    const xa = [];
    const xb = [];
    const dates = [];
    a.forEach((p) => {
      if (map.has(p.d)) {
        xa.push(p.v);
        xb.push(map.get(p.d));
        dates.push(p.d);
      }
    });
    return { xa, xb, dates };
  }

  function fmtDotDate(d) {
    const s = String(d || "");
    const m = s.match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})?/);
    if (!m) return s.slice(0, 10).replace(/-/g, ".") || "—";
    return m[3] ? `${m[1]}.${m[2]}.${m[3]}` : `${m[1]}.${m[2]}.01`;
  }

  function dateToSeriesIdx(series, date) {
    if (!series || !series.length || !date) return 0;
    const target = String(date).slice(0, 10);
    let best = 0;
    for (let i = 0; i < series.length; i++) {
      const d = String(series[i].d || "").slice(0, 10);
      if (d <= target) best = i;
      if (d >= target) return i;
    }
    return best;
  }

  function avgAbs(arr) {
    if (!arr || !arr.length) return 0;
    return arr.reduce((s, x) => s + Math.abs(x), 0) / arr.length;
  }

  function rollingCorrSeries(assetRet, factorRet, win) {
    const { xa, xb, dates } = alignByDate(assetRet, factorRet);
    const out = [];
    if (xa.length < win + 2) return out;
    for (let i = win; i < xa.length; i++) {
      const c = pearson(xa.slice(i - win, i), xb.slice(i - win, i));
      if (c == null) continue;
      out.push({
        d: dates[i],
        corr: c,
        abs: Math.abs(c),
        alignIdx: i,
      });
    }
    return out;
  }

  function influenceFromRoll(roll) {
    if (!roll || !roll.length) {
      return { from: null, to: null, trend: 0, fromIdxAlign: 0, toIdxAlign: 0 };
    }
    const absVals = roll.map((r) => r.abs);
    const thr = Math.max(0.18, absVals.reduce((s, v) => s + v, 0) / absVals.length * 0.75);
    let start = 0;
    for (let i = 0; i < roll.length; i++) {
      if (roll[i].abs >= thr) {
        start = i;
        break;
      }
      if (i === roll.length - 1) start = Math.max(0, roll.length - Math.min(20, roll.length));
    }
    // 从末尾回看：找最近一段持续高于阈值的起点
    let runStart = roll.length - 1;
    for (let i = roll.length - 1; i >= 0; i--) {
      if (roll[i].abs < thr * 0.85) {
        runStart = Math.min(roll.length - 1, i + 1);
        break;
      }
      if (i === 0) runStart = 0;
    }
    start = Math.min(start, runStart);
    const slice = roll.slice(start);
    const mid = Math.max(2, Math.floor(slice.length / 2));
    const early = avgAbs(slice.slice(0, mid).map((r) => r.corr));
    const late = avgAbs(slice.slice(mid).map((r) => r.corr));
    let trend = 0;
    if (late - early > 0.04) trend = 1;
    else if (early - late > 0.04) trend = -1;
    return {
      from: slice[0] ? slice[0].d : roll[0].d,
      to: null, // 至今
      trend,
      fromIdxAlign: slice[0] ? slice[0].alignIdx : roll[0].alignIdx,
      toIdxAlign: roll[roll.length - 1].alignIdx,
    };
  }

  function childLabel(kind, corr, segCorr, assetDelta, factorDelta) {
    const lang = window.CycleState.lang;
    const en = lang === "en";
    const upF = factorDelta > 0;
    const upA = assetDelta > 0;
    if (kind === "rates") {
      if (upF)
        return en ? "Fed/path leaning tighter" : "美联储利率路径偏向加息";
      return en ? "Easing/path leaning lower" : "利率路径偏向降息/宽松";
    }
    if (kind === "sentiment") {
      if (upF) return en ? "Risk-off / fear rising" : "风险偏好收缩（恐慌升温）";
      return en ? "Risk appetite recovering" : "风险偏好修复（波动回落）";
    }
    if (kind === "geo") {
      if (upF) return en ? "Geo/commodity supply shock" : "地缘/商品供给冲击";
      return en ? "Geo premium fading" : "地缘溢价回落";
    }
    if (kind === "fx") {
      if (upF) return en ? "USD strength / FX drain" : "美元走强/汇率抽水";
      return en ? "USD soft / FX relief" : "美元走弱/汇率放松";
    }
    if (kind === "fundamentals") {
      if (upA && upF) return en ? "Growth/earnings transmission" : "增长与盈利传导";
      if (upA) return en ? "AI/earnings re-rating path" : "AI变现/盈利重估路径";
      return en ? "Fundamentals digesting" : "基本面消化期";
    }
    if (kind === "economy") {
      if (upF) return en ? "Policy/data running hot" : "政策与数据偏热";
      return en ? "Growth soft patch" : "增长与政策偏冷";
    }
    return en
      ? segCorr >= 0
        ? "Positive co-move window"
        : "Inverse co-move window"
      : segCorr >= 0
        ? "同向联动窗口"
        : "反向联动窗口";
  }

  function buildChildren(factor, assetRet, factorRet, roll, parentPct) {
    const { dates } = alignByDate(assetRet, factorRet);
    if (!roll.length || !dates.length) {
      return [
        {
          label: childLabel(factor.kind, factor.corr, factor.corr, 0, 0),
          pct: parentPct,
          from: factor.from,
          to: null,
          fromIdx: factor.fromIdx,
          toIdx: factor.toIdx,
        },
      ];
    }
    const thr = Math.max(0.2, avgAbs(roll.map((r) => r.corr)) * 0.7);
    const segs = [];
    let cur = null;
    roll.forEach((r) => {
      if (r.abs >= thr) {
        if (!cur) cur = { start: r, end: r, sum: r.abs, n: 1, corrSum: r.corr };
        else {
          cur.end = r;
          cur.sum += r.abs;
          cur.corrSum += r.corr;
          cur.n += 1;
        }
      } else if (cur) {
        segs.push(cur);
        cur = null;
      }
    });
    if (cur) segs.push(cur);
    const use = (segs.length ? segs : [{ start: roll[0], end: roll[roll.length - 1], sum: avgAbs(roll.map((r) => r.corr)) * roll.length, n: roll.length, corrSum: roll.reduce((s, r) => s + r.corr, 0) }])
      .sort((a, b) => b.sum - a.sum)
      .slice(0, 4);
    const sumW = use.reduce((s, g) => s + g.sum, 0) || 1;
    const raw = use.map((g) => {
      const a0 = Math.max(0, g.start.alignIdx - 1);
      const a1 = g.end.alignIdx;
      const assetDelta =
        a1 > a0 && assetRet[a0] && assetRet[a1]
          ? assetRet[a1].v - assetRet[a0].v
          : 0;
      const factorDelta =
        a1 > a0 && factorRet[a0] && factorRet[a1]
          ? factorRet[a1].v - factorRet[a0].v
          : 0;
      const avgC = g.corrSum / Math.max(1, g.n);
      return {
        label: childLabel(factor.kind, factor.corr, avgC, assetDelta, factorDelta),
        w: g.sum / sumW,
        from: g.start.d,
        to: g.end.d === roll[roll.length - 1].d ? null : g.end.d,
        fromAlign: g.start.alignIdx,
        toAlign: g.end.alignIdx,
      };
    });
    // 百分比整数且加总 = parentPct
    let pcts = raw.map((r) => Math.max(1, Math.round(r.w * parentPct)));
    let diff = parentPct - pcts.reduce((s, n) => s + n, 0);
    let i = 0;
    while (diff !== 0 && pcts.length) {
      const idx = i % pcts.length;
      if (diff > 0) {
        pcts[idx] += 1;
        diff -= 1;
      } else if (pcts[idx] > 1) {
        pcts[idx] -= 1;
        diff += 1;
      } else {
        i += 1;
        if (i > pcts.length * 8) break;
        continue;
      }
      i += 1;
    }
    return raw.map((r, idx) => ({
      label: r.label,
      pct: pcts[idx],
      from: r.from,
      to: r.to,
      fromAlign: r.fromAlign,
      toAlign: r.toAlign,
    }));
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

  function pickProxies(asset) {
    return factorUniverse(asset).filter((f) => f.symbol !== asset.symbol);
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
            ? "You are a macro desk. Explain drivers as earnings/industry, valuation/rates/liquidity, capital flows/structure, and residual sentiment/geo. 2-4 short sentences. Correlation≠causation. No trade calls."
            : "你是宏观研究助手。用「盈利/产业、估值与流动性、资金与结构、情绪地缘与其余」四类叙事解释驱动，2–4 句。必须强调相关≠因果。禁止喊买卖。";
        const user =
          (lang === "en"
            ? `Asset ${name}, window ${period}. Pillars: ${corrLine}\nSearch:\n${searchBits || "(none)"}\nWrite a brief integrated driver read.`
            : `资产 ${name}，窗口 ${period}。四柱归因：${corrLine}\n检索：\n${searchBits || "（无）"}\n请按盈利/估值流动性/资金结构/其余来写，勿只复述代理指标名称。`);
        const live = await window.CycleLLM.chat(system, user, null, {
          max_tokens: 180,
        });
        if (live && live.ok && live.text) return live.text.trim();
      } catch (_) {}
    }
    if (top && top.length) {
      const lead = top[0];
      const kindHint = kindLabel(lead.kind) || (lang === "en" ? "macro" : "宏观");
      return lang === "en"
        ? `Largest driver in this window: ${lead.name} (${lead.pct || Math.round((lead.weight || 0) * 100)}%, ${kindHint}). Enable AI model for a fuller narrative. Correlation ≠ causation.`
        : `该周期最大驱动：${lead.name}（${lead.pct || Math.round((lead.weight || 0) * 100)}%，偏${kindHint}）。开启模型可补全叙事。相关≠因果。`;
    }
    return null;
  }

  async function mapPool(items, limit, worker) {
    const list = Array.isArray(items) ? items : [];
    const out = new Array(list.length);
    let cursor = 0;
    async function run() {
      while (cursor < list.length) {
        const idx = cursor++;
        out[idx] = await worker(list[idx], idx);
      }
    }
    const n = Math.max(1, Math.min(limit || 2, list.length || 1));
    await Promise.all(Array.from({ length: n }, () => run()));
    return out;
  }

  async function analyzeAsset(asset, opts) {
    const period = asset.period || "1y";
    const main = await history(asset.symbol, period);
    if (!main || !main.series || main.series.length < 10) {
      return { asset, series: [], factors: [], markers: [], bands: [], note: null };
    }
    const assetRet = returns(main.series);
    const assetMove = periodReturn(main.series);
    const win = Math.min(60, Math.max(20, Math.floor(assetRet.length / 5)));

    const proxies = [];
    for (const f of pickProxies(asset)) {
      try {
        const h = await history(f.symbol, period);
        if (!h || !h.series || h.series.length < 10) continue;
        const fr = returns(h.series);
        const { xa, xb } = alignByDate(assetRet, fr);
        const corr = pearson(xa, xb);
        if (corr == null) continue;
        const roll = rollingCorrSeries(assetRet, fr, win);
        const meta = influenceFromRoll(roll);
        const factorMove = periodReturn(h.series);
        const contrib = periodContribution(corr, xa, xb, factorMove);
        proxies.push({
          id: f.id,
          symbol: f.symbol,
          kind: f.kind,
          pillar: f.pillar,
          role: f.role || "support",
          name: factorName(f),
          corr,
          factorMove,
          beta: contrib.beta,
          score: contrib.score,
          series: h.series,
          ret: fr,
          roll,
          from: meta.from,
          to: meta.to,
          trend: meta.trend,
          fromAlign: meta.fromIdxAlign,
          toAlign: meta.toIdxAlign,
        });
      } catch (_) {}
    }

    const byPillar = {};
    PILLAR_ORDER.forEach((id) => {
      byPillar[id] = proxies.filter((p) => p.pillar === id);
    });

    function pickPrimary(list, preferIds) {
      if (!list || !list.length) return null;
      if (preferIds && preferIds.length) {
        for (const id of preferIds) {
          const hit = list.find((p) => p.id === id);
          if (hit) return hit;
        }
      }
      const prim = list.find((p) => p.role === "primary");
      if (prim) return prim;
      return list.slice().sort((a, b) => Math.abs(b.corr) - Math.abs(a.corr))[0];
    }

    const primaryVal = pickPrimary(byPillar.valuation, ["zb", "tnx"]);
    const primaryFlow = pickPrimary(byPillar.flows, ["dxy"]);
    const primaryOther = pickPrimary(byPillar.other, ["vix"]);
    const earnSupport = pickPrimary(byPillar.earnings, ["hg"]);

    // 回归：标的收益 ~ 利率 + 美元 + 波动；残差归「盈利/产业」叙事柱
    const regProxies = [primaryVal, primaryFlow, primaryOther].filter(Boolean);
    let scores = {
      earnings: 0,
      valuation: 0,
      flows: 0,
      other: 0,
    };
    let betas = {};
    if (regProxies.length) {
      const retSeries = [assetRet].concat(regProxies.map((p) => p.ret));
      const aligned = alignMany(retSeries);
      if (aligned.dates.length >= 30) {
        const y = aligned.cols[0];
        const xs = aligned.cols.slice(1);
        const fit = olsWithIntercept(y, xs);
        if (fit) {
          regProxies.forEach((p, i) => {
            betas[p.id] = fit.betas[i];
            const c = fit.betas[i] * (p.factorMove || 0);
            if (p.pillar === "valuation") scores.valuation += c;
            else if (p.pillar === "flows") scores.flows += c;
            else if (p.pillar === "other") scores.other += c;
          });
        }
      }
    }
    // 回归失败时回退单因子贡献
    if (!Object.keys(betas).length) {
      if (primaryVal) scores.valuation = primaryVal.score || 0;
      if (primaryFlow) scores.flows = primaryFlow.score || 0;
      if (primaryOther) scores.other = primaryOther.score || 0;
    }
    // 其余代理并入 other 柱（原油/黄金等）
    byPillar.other.forEach((p) => {
      if (primaryOther && p.id === primaryOther.id) return;
      scores.other += (p.score || 0) * 0.35;
    });
    // 盈利/内生柱 = 标的累计涨跌 − 已解释部分；铜作为基本面辅助并入
    const explained = scores.valuation + scores.flows + scores.other;
    scores.earnings = assetMove - explained;
    if (earnSupport) scores.earnings += (earnSupport.score || 0) * 0.25;

    // 避免残差吞掉一切（如黄金 30 年出现 97%/1%/1%/1%）
    const rawMass =
      Math.abs(scores.earnings) +
      Math.abs(scores.valuation) +
      Math.abs(scores.flows) +
      Math.abs(scores.other);
    if (rawMass > 1e-8) {
      const priors = isUsEquityAsset(asset)
        ? { earnings: 0.45, valuation: 0.3, flows: 0.15, other: 0.1 }
        : isGoldLikeAsset(asset)
          ? { earnings: 0.28, valuation: 0.32, flows: 0.22, other: 0.18 }
          : { earnings: 0.35, valuation: 0.25, flows: 0.2, other: 0.2 };
      PILLAR_ORDER.forEach((pid) => {
        const model = Math.abs(scores[pid] || 0);
        const prior = priors[pid] * rawMass;
        const blended = 0.72 * model + 0.28 * prior;
        const sign = (scores[pid] || 0) >= 0 ? 1 : -1;
        scores[pid] = sign * blended;
      });
    }

    // 各柱贡献趋向：周期前半 vs 后半的 |贡献|，不再沿用代理相关强度
    const assetHalves = halfPeriodReturns(main.series);
    function proxyHalfScore(proxy) {
      if (!proxy) return { early: 0, late: 0 };
      const h = halfPeriodReturns(proxy.series);
      const b =
        betas[proxy.id] != null
          ? betas[proxy.id]
          : proxy.beta != null
            ? proxy.beta
            : 0;
      return { early: b * h.early, late: b * h.late };
    }
    const valH = proxyHalfScore(primaryVal);
    const flowH = proxyHalfScore(primaryFlow);
    const otherH = proxyHalfScore(primaryOther);
    let otherEarlyExtra = 0;
    let otherLateExtra = 0;
    byPillar.other.forEach((p) => {
      if (primaryOther && p.id === primaryOther.id) return;
      const h = halfPeriodReturns(p.series);
      const b = p.beta != null ? p.beta : 0;
      otherEarlyExtra += b * h.early * 0.35;
      otherLateExtra += b * h.late * 0.35;
    });
    const halfScores = {
      valuation: valH,
      flows: flowH,
      other: {
        early: otherH.early + otherEarlyExtra,
        late: otherH.late + otherLateExtra,
      },
      earnings: {
        early:
          assetHalves.early -
          (valH.early + flowH.early + otherH.early + otherEarlyExtra) +
          (earnSupport
            ? (earnSupport.beta || 0) *
              halfPeriodReturns(earnSupport.series).early *
              0.25
            : 0),
        late:
          assetHalves.late -
          (valH.late + flowH.late + otherH.late + otherLateExtra) +
          (earnSupport
            ? (earnSupport.beta || 0) *
              halfPeriodReturns(earnSupport.series).late *
              0.25
            : 0),
      },
    };

    const top = PILLAR_ORDER.map((pid) => {
      const meta = pillarMeta(asset, pid);
      const members = byPillar[pid] || [];
      const primary =
        pid === "valuation"
          ? primaryVal
          : pid === "flows"
            ? primaryFlow
            : pid === "other"
              ? primaryOther
              : earnSupport || primaryVal || members[0] || null;
      const score = scores[pid] || 0;
      const push = Math.abs(score) < 1e-8 ? 0 : score > 0 ? 1 : -1;
      const corr = primary && primary.corr != null ? primary.corr : 0;
      const from = main.series[0] && main.series[0].d;
      const hs = halfScores[pid] || { early: 0, late: 0 };
      const trend = contributionTrend(hs.early, hs.late);
      const resid = assetMove - explained;
      const supportScore = earnSupport ? (earnSupport.score || 0) * 0.25 : 0;
      const findMove = (id) => {
        const p = proxies.find((x) => x.id === id);
        return p ? p.factorMove || 0 : 0;
      };
      const childParts = pillarChildStories(asset, pid, {
        score,
        residScore: resid,
        supportScore,
        from,
        period,
        assetMove,
        ratesMove: findMove("tnx"),
        zbMove: findMove("zb"),
        dxyMove: findMove("dxy"),
        vixMove: findMove("vix"),
        clMove: findMove("cl"),
        gcMove: findMove("gc"),
        halfEarlyEarn: (halfScores.earnings && halfScores.earnings.early) || 0,
        halfLateEarn: (halfScores.earnings && halfScores.earnings.late) || 0,
      });
      if (!childParts.length) {
        childParts.push({
          label: meta.name,
          score,
          from,
          to: null,
        });
      }
      // 影响时段：优先用代理滚动相关窗口；否则用周期后半，避免四条色带铺满整图
      let bandFrom = from;
      if (primary && primary.from) bandFrom = primary.from;
      else if (main.series.length > 4) {
        const mid = main.series[Math.floor(main.series.length / 2)];
        if (mid && mid.d) bandFrom = mid.d;
      }
      return {
        id: pid,
        symbol: asset.symbol,
        kind: meta.kind,
        pillar: pid,
        name: meta.name,
        corr,
        factorMove: assetMove,
        beta: primary && betas[primary.id] != null ? betas[primary.id] : primary && primary.beta,
        score,
        push,
        series: null,
        ret: primary ? primary.ret : assetRet,
        roll: primary ? primary.roll : [],
        from: bandFrom,
        to: null,
        trend,
        _childParts: childParts,
      };
    }).filter((f) => Number.isFinite(f.score));

    const scoreMass = top.reduce((s, f) => s + Math.abs(f.score || 0), 0);
    const useContrib = scoreMass > 1e-6;
    top.sort((a, b) => {
      if (useContrib) {
        const ds = Math.abs(b.score || 0) - Math.abs(a.score || 0);
        if (ds) return ds;
      }
      return Math.abs(b.corr) - Math.abs(a.corr);
    });
    const pcts = allocatePcts(
      top.map((f) => (useContrib ? Math.abs(f.score || 0) : Math.abs(f.corr || 0) || 1))
    );

    top.forEach((f, i) => {
      f.weight = pcts[i] / 100;
      f.pct = pcts[i];
      f.fromIdx = f.from ? dateToSeriesIdx(main.series, f.from) : 0;
      f.to = null;
      f.toNow = true;
      f.toIdx = main.series.length - 1;
      const childPcts = allocatePcts(
        (f._childParts || []).map((c) => Math.abs(c.score || 0) || 0.0001)
      );
      const rawKids = (f._childParts || []).map((c, j) => ({
        label: c.label,
        pct: childPcts[j] || 0,
        from: c.from || f.from,
        to: null,
        score: c.score,
      }));
      const kidSum = rawKids.reduce((s, c) => s + c.pct, 0) || 1;
      f.children = rawKids.map((c) => {
        const pct = Math.max(1, Math.round((c.pct / kidSum) * f.pct));
        return {
          label: c.label,
          pct,
          from: c.from,
          to: null,
          fromIdx: c.from ? dateToSeriesIdx(main.series, c.from) : f.fromIdx,
          toNow: true,
          toIdx: main.series.length - 1,
        };
      });
      let childSum = f.children.reduce((s, c) => s + c.pct, 0);
      if (childSum !== f.pct && f.children.length) {
        f.children[0].pct += f.pct - childSum;
      }
      delete f._childParts;
    });

    const bands = top.map((f, i) => {
      const tone = bandTone(i);
      f.bandIndex = i;
      return {
        id: f.id,
        fromIdx: f.fromIdx,
        toIdx: f.toIdx,
        toNow: !!f.toNow,
        color: tone.fill,
        border: tone.border,
        solid: tone.solid,
        label: f.name,
        kind: f.kind,
        bandIndex: i,
      };
    });

    let note = null;
    if (opts && opts.withNote) {
      try {
        note = await Promise.race([
          qualitativeNote(asset, top, period),
          new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
        ]);
      } catch (_) {
        note = null;
      }
    }

    return {
      asset,
      series: main.series,
      factors: top,
      factorSeries: [],
      markers: [],
      bands,
      note,
      name: main.name || assetName(asset),
    };
  }

  function kindLabel(kind) {
    const lang = window.CycleState.lang;
    const map =
      lang === "en"
        ? {
            rates: "Rates",
            economy: "Economy",
            sentiment: "Sentiment",
            geo: "Geopolitics",
            fx: "FX",
            fundamentals: "Fundamentals",
          }
        : {
            rates: "利率",
            economy: "经济环境",
            sentiment: "情绪",
            geo: "地缘政治",
            fx: "汇率",
            fundamentals: "基本面",
          };
    return map[kind] || kind || "";
  }

  function trendLabel(trend) {
    const lang = window.CycleState.lang;
    if (trend > 0) {
      return lang === "en" ? "contribution rising" : "贡献趋向增加";
    }
    if (trend < 0) {
      return lang === "en" ? "contribution easing" : "贡献趋向降低";
    }
    return lang === "en" ? "contribution steady" : "贡献趋向平稳";
  }

  function spanLabel(from, to) {
    const lang = window.CycleState.lang;
    const a = from ? fmtDotDate(from) : "—";
    const b = to ? fmtDotDate(to) : lang === "en" ? "now" : "至今";
    return lang === "en" ? `${a} – ${b}` : `${a} - ${b}`;
  }

  function factorChips(factors, opts) {
    if (!factors || !factors.length) {
      return `<div class="rel-factors muted tiny">${window.t("missing")}</div>`;
    }
    const compact = !!(opts && opts.compact);
    return `<ul class="rel-factors${compact ? " is-compact" : ""}">${factors
      .map((f) => {
        const push = factorPushState(f);
        const dirClass = push > 0 ? "pos" : push < 0 ? "neg" : "flat";
        const arrow = push > 0 ? "▲" : push < 0 ? "▼" : "◆";
        const dirLabel =
          push > 0
            ? window.t("relationsPos")
            : push < 0
              ? window.t("relationsNeg")
              : window.t("relationsFlat");
        const trend = f.trend || 0;
        const trendArrow = trend > 0 ? "↗" : trend < 0 ? "↘" : "→";
        const pct = f.pct != null ? f.pct : Math.round((f.weight || 0) * 100);
        if (compact) {
          return `<li class="${dirClass}">
            <span class="rel-arrow" title="${escapeHtml(dirLabel)}" aria-label="${escapeHtml(
              dirLabel
            )}">${arrow}</span>
            <span class="rel-fname">${escapeHtml(f.name)} ${kindTagHtml(f.kind)}</span>
            <span class="rel-pct">${pct}%</span>
          </li>`;
        }
        return `<li class="${dirClass}">
          <span class="rel-arrow" title="${escapeHtml(dirLabel)}" aria-label="${escapeHtml(
            dirLabel
          )}">${arrow}</span>
          <div class="rel-fmain">
            <div class="rel-fname">${escapeHtml(f.name)} ${kindTagHtml(f.kind)} <strong>${pct}%</strong></div>
            <div class="rel-fmeta"><span class="rel-trend" data-trend="${trend}">${trendArrow} ${escapeHtml(trendLabel(trend))}</span>
            <span class="rel-span">${escapeHtml(window.t("relationsSpan"))}${escapeHtml(spanLabel(f.from, f.to))}</span></div>
          </div>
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
      color: "#2563eb",
    });
  }

  async function openDetail(analysis, onPeriodChange) {
    const asset = analysis.asset;
    let period = asset.period || "1y";
    let current = analysis;
    let chartCtl = null;
    let periodBusy = false;
    let periodCtl = null;
    let expandedId = null;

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

    function bandLegendHtml(bands) {
      if (!bands || !bands.length) return "";
      return `<div class="rel-band-legend">${bands
        .map((b, i) => {
          const tone = bandTone(b.bandIndex != null ? b.bandIndex : i);
          return `<span class="rel-band-item"><i style="border-color:${escapeHtml(
            tone.solid
          )}"></i>${escapeHtml(b.label || kindLabel(b.kind))}</span>`;
        })
        .join("")}</div>`;
    }

    function activeBands() {
      const factors = current.factors || [];
      // 默认不叠四条满屏虚线框；仅展开某一驱动时画该柱色带
      if (!expandedId) return [];
      const f = factors.find((x) => x.id === expandedId);
      if (!f) return [];
      const parentTone = bandTone(
        f.bandIndex != null ? f.bandIndex : factors.indexOf(f)
      );
      return [
        {
          fromIdx: f.fromIdx,
          toIdx: f.toIdx,
          toNow: f.toNow !== false,
          fill: false,
          border: parentTone.solid,
          solid: parentTone.solid,
          dash: [7, 4],
          lineWidth: 2,
          label: f.name,
        },
      ];
    }

    function driversHtml() {
      const factors = current.factors || [];
      if (!factors.length) {
        return `<div class="muted tiny">${window.t("missing")}</div>`;
      }
      return `<div class="rel-drivers">${factors
        .map((f) => {
          const open = expandedId === f.id;
          const push = factorPushState(f);
          const kids = open
            ? (f.children || [])
                .map((c, i) => {
                  const tone = bandTone(i);
                  return `<li>
              <span class="rel-kid-swatch" style="background:${escapeHtml(
                tone.solid
              )}" aria-hidden="true"></span>
              <span class="rel-kid-idx">${i + 1}.</span>
              <span class="rel-kid-lab">${escapeHtml(c.label)}</span>
              <span class="rel-kid-pct">${c.pct}%</span>
            </li>`;
                })
                .join("")
            : "";
          const pushArrow = push > 0 ? "▲" : push < 0 ? "▼" : "◆";
          const pushClass = push > 0 ? "is-pos" : push < 0 ? "is-neg" : "is-flat";
          const pushLabel =
            push > 0
              ? window.t("relationsPos")
              : push < 0
                ? window.t("relationsNeg")
                : window.t("relationsFlat");
          return `<article class="rel-driver${open ? " is-open" : ""} ${pushClass}" data-driver="${escapeHtml(f.id)}">
            <button type="button" class="rel-driver-toggle" data-toggle="${escapeHtml(
              f.id
            )}" aria-expanded="${open ? "true" : "false"}">
              <span class="rel-driver-top">
                <span class="rel-arrow" title="${escapeHtml(pushLabel)}" aria-label="${escapeHtml(
                  pushLabel
                )}">${pushArrow}</span>
                <span class="rel-driver-name">${escapeHtml(f.name)}</span>
                <span class="rel-pct">${f.pct}%</span>
                <span class="rel-chev" aria-hidden="true">${open ? "▾" : "▸"}</span>
              </span>
              <span class="rel-driver-sub">
                <span class="rel-trend" data-trend="${f.trend || 0}">${
                  (f.trend || 0) > 0 ? "↗" : (f.trend || 0) < 0 ? "↘" : "→"
                } ${escapeHtml(trendLabel(f.trend || 0))}</span>
              </span>
            </button>
            ${
              open
                ? `<ol class="rel-kids">${kids}</ol>`
                : `<ol class="rel-kids is-collapsed" hidden></ol>`
            }
          </article>`;
        })
        .join("")}</div>`;
    }

    async function applyPeriod(next) {
      if (!next || next === period || periodBusy) return;
      periodBusy = true;
      expandedId = null;
      if (periodCtl && periodCtl.setDisabled) periodCtl.setDisabled(true);
      period = next;
      asset.period = period;
      if (window.CycleUI && window.CycleUI.setModalLoading) {
        window.CycleUI.setModalLoading(true, window.t("relationsLoading"));
      }
      try {
        current = await analyzeAsset(asset, { withNote: true });
        if (typeof onPeriodChange === "function") onPeriodChange(asset, current);
        paintModal();
      } catch (_) {
        periodBusy = false;
        if (periodCtl && periodCtl.setDisabled) periodCtl.setDisabled(false);
        if (window.CycleUI && window.CycleUI.setModalLoading) {
          window.CycleUI.setModalLoading(false);
        }
        const hint = document.querySelector(".rel-expand-hint");
        if (hint) hint.textContent = window.t("loadError");
      }
    }

    function paintChart() {
      const seriesList = [
        {
          label: assetName(asset),
          color: "#2563eb",
          points: current.series,
        },
      ];
      const canvas = document.getElementById("relDetailChart");
      if (!canvas) return;
      if (chartCtl && chartCtl.destroy) chartCtl.destroy();
      chartCtl = window.CycleCharts.multiLineChart(canvas, seriesList, {
        normalize: false,
        markers: [],
        bands: activeBands(),
        xTicks: 6,
        legend: false,
        interactive: true,
        padT: 28,
      });
    }

    function wireDriverToggles() {
      const box = document.getElementById("relDetailFactors");
      if (!box) return;
      box.querySelectorAll("[data-toggle]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const id = btn.getAttribute("data-toggle");
          expandedId = expandedId === id ? null : id;
          refreshDriversAndChart();
        });
      });
    }

    function refreshDriversAndChart() {
      const box = document.getElementById("relDetailFactors");
      if (box) {
        box.innerHTML = `
          <h3 class="card-label">${window.t("relationsFactors")}</h3>
          <p class="tiny muted rel-expand-hint">${window.t("relationsExpandHint")}</p>
          ${driversHtml()}`;
        wireDriverToggles();
      }
      paintChart();
    }

    function paintModal() {
      const seriesList = [
        {
          label: assetName(asset),
          color: "#2563eb",
          points: current.series,
        },
      ];
      const noteHtml = current.note
        ? `<div class="rel-ai-note"><div class="card-label">${escapeHtml(
            window.t("relationsAiLabel")
          )}</div><p>${escapeHtml(current.note)}</p></div>`
        : "";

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
        <canvas class="chart rel-detail-chart" id="relDetailChart" height="320"></canvas>
        ${noteHtml}
        <div class="rel-detail-factors" id="relDetailFactors">
          <h3 class="card-label">${window.t("relationsFactors")}</h3>
          <p class="tiny muted rel-expand-hint">${window.t("relationsExpandHint")}</p>
          ${driversHtml()}
        </div>
      `);

      const sheet = document.getElementById("sheet");
      if (sheet) sheet.classList.add("rel-sheet");

      const periodEl = document.getElementById("relPeriodSelect");
      if (periodEl && window.CycleSelect) {
        periodCtl = window.CycleSelect.mount(
          periodEl,
          periodOptions(),
          period,
          (v) => applyPeriod(v)
        );
        if (periodBusy && periodCtl.setDisabled) periodCtl.setDisabled(true);
      }

      wireDriverToggles();

      requestAnimationFrame(() => {
        paintChart();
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

  function clearHistoryCache() {
    cache.clear();
  }

  async function render(root, opts) {
    const seq = ++renderSeq;
    const soft = opts && opts.soft;
    const force = opts && opts.force;
    void soft;
    if (force) clearHistoryCache();
    let pins = [];

    const skelCard = () => `<article class="rel-card skel-card" aria-hidden="true">
        <div class="rel-card-head">
          <div class="skel-line w60 big"></div>
          <div class="skel-line w40"></div>
        </div>
        <div class="skel-block rel-skel-chart"></div>
        <div class="rel-card-factors">
          <div class="skel-line w80"></div>
          <div class="skel-line w60"></div>
          <div class="skel-line w80"></div>
          <div class="skel-line w40"></div>
          <div class="skel-line w60"></div>
        </div>
      </article>`;
    // 与默认钉选数量一致，宽屏双列铺满
    const skelCount = Math.max(6, DEFAULTS.length);
    root.innerHTML = `
      <section class="panel rel-panel page-loading" aria-busy="true">
        <div class="rel-sticky pane-sticky">
          <div class="pane-sticky-bar">
            <h2 class="pane-sticky-title">${window.t("navRelations")}</h2>
            <div class="rel-search">
              <input type="search" id="relSearch" class="rel-search-input" placeholder="${escapeHtml(
                window.t("relationsSearchHint")
              )}" autocomplete="off" />
              <div class="rel-search-results" id="relResults" hidden></div>
            </div>
          </div>
        </div>
        <div class="rel-grid" id="relGrid">
          ${Array.from({ length: skelCount }, skelCard).join("")}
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
              <div class="rel-symbol" title="${escapeHtml(a.symbol)}">${escapeHtml(
                displaySymbol(a.symbol, window.CycleState.lang)
              )}</div>
            </div>
            <canvas class="rel-mini-chart" height="72"></canvas>
            <div class="rel-card-factors muted tiny">${window.t("relationsLoading")}</div>
          </article>`
        )
        .join("");

      const analyses = {};
      // 先预热公共因子，避免多卡并行重复打爆 HApi
      try {
        const period = "1y";
        const shared = factorUniverse(pins[0] || null);
        await mapPool(shared, 3, async (f) => {
          try {
            await history(f.symbol, period);
          } catch (_) {}
        });
      } catch (_) {}
      await mapPool(pins, 2, async (a) => {
        try {
          analyses[a.symbol] = await analyzeAsset(a, { withNote: false });
        } catch (e) {
          analyses[a.symbol] = {
            asset: a,
            series: [],
            factors: [],
            note: String(e && e.message ? e.message : e),
          };
        }
      });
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
        if (box) box.innerHTML = factorChips(analysis.factors, { compact: false });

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
      const qRaw = searchInput.value.trim();
      const q = resolveSymbolAlias(qRaw);
      if (searchTimer) clearTimeout(searchTimer);
      if (!qRaw) {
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
                <strong title="${escapeHtml(r.symbol)}">${escapeHtml(
                  displaySymbol(r.symbol, window.CycleState.lang)
                )}</strong>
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

  return { render, clearHistoryCache };
})();
