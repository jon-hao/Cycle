/**
 * 实时数据层。
 * 优先 JSONP（无 CORS）；否则 fetch。失败一律 null / 缺失，禁止静态假数据。
 */
window.CycleAPI = (function () {
  // 第三方数据源只存在 Lambda Env；浏览器只打 HApi。

  let jsonpSeq = 0;

  /** JSONP：用 script 标签绕过 CORS（需服务端支持 callback/prefix） */
  function getJSONP(url, opts) {
    const param = (opts && opts.param) || "callback";
    const timeout = (opts && opts.timeout) || 12000;
    return new Promise((resolve) => {
      const name = "cycleJsonp_" + ++jsonpSeq + "_" + Date.now();
      let settled = false;
      const script = document.createElement("script");
      const finish = (data) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          delete window[name];
        } catch (_) {
          window[name] = undefined;
        }
        if (script.parentNode) script.parentNode.removeChild(script);
        resolve(data);
      };
      window[name] = (data) => finish(data);
      const sep = url.indexOf("?") >= 0 ? "&" : "?";
      script.src = url + sep + param + "=" + encodeURIComponent(name);
      script.onerror = () => finish(null);
      const timer = setTimeout(() => finish(null), timeout);
      document.head.appendChild(script);
    });
  }

  async function getJSON(url, opts) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), (opts && opts.timeout) || 12000);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: (opts && opts.headers) || {},
      });
      clearTimeout(t);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      clearTimeout(t);
      return null;
    }
  }

  function toPoints(obs) {
    if (!Array.isArray(obs)) return null;
    const pts = obs
      .filter((o) => o && o.value != null && o.value !== "." && !Number.isNaN(Number(o.value)))
      .map((o) => ({ d: String(o.date).slice(0, 7), v: Number(o.value) }));
    return pts.length ? pts : null;
  }

  async function macroRadarSeries(id, limit) {
    const d = await getJSON(
      `${MR}/series/${encodeURIComponent(id)}?limit=${limit || 48}`
    );
    if (!d || !d.data) return null;
    return toPoints(d.data.observations);
  }

  async function macroRadarCompute(expr, limit) {
    const d = await getJSON(`${MR}/compute?expr=${encodeURIComponent(expr)}`);
    if (!d || !d.data) return null;
    const obs = d.data.observations || d.data;
    const pts = toPoints(obs);
    if (!pts) return null;
    return pts.slice(-(limit || 48));
  }

  /** World Bank 年通胀：官方 JSONP（format=jsonP&prefix=…），不依赖 CORS */
  async function wbInflation(code) {
    const url =
      `${WB}/country/${encodeURIComponent(code)}/indicator/FP.CPI.TOTL.ZG` +
      `?format=jsonp&per_page=60`;
    const d = await getJSONP(url, { param: "prefix", timeout: 15000 });
    if (!Array.isArray(d) || !Array.isArray(d[1])) return null;
    const pts = d[1]
      .filter((r) => r && r.value != null && !Number.isNaN(Number(r.value)))
      .map((r) => ({ d: String(r.date), v: Number(r.value) }))
      .sort((a, b) => Number(a.d) - Number(b.d));
    return pts.length ? pts : null;
  }

  function last(pts) {
    return pts && pts.length ? pts[pts.length - 1].v : null;
  }

  /** chinadata.live：无鉴权 + CORS *，中国官方统计镜像 */
  async function chinaDataSeries(slug, opts) {
    const o = opts || {};
    const d = await getJSON(`${CD}/data/${encodeURIComponent(slug)}`, {
      timeout: 18000,
    });
    if (!d || !d.success || !d.data || !Array.isArray(d.data.data)) return null;
    let pts = d.data.data
      .map((r) => {
        if (!r || r.value == null || r.value === "") return null;
        const v = Number(r.value);
        if (Number.isNaN(v)) return null;
        return { d: String(r.date), v };
      })
      .filter(Boolean);
    if (!pts.length) return null;
    if (o.indexToYoY) {
      pts = pts.map((p) => ({ d: p.d, v: p.v - 100 }));
    }
    pts.sort((a, b) => String(a.d).localeCompare(String(b.d)));
    if (o.limit) pts = pts.slice(-o.limit);
    return pts.length ? pts : null;
  }

  /** 累计同比：同月上年水平 → YoY%（固投/新开工等 YTD 序列） */
  function yoyFromSameMonth(pts) {
    if (!pts || pts.length < 13) return null;
    const map = new Map();
    pts.forEach((p) => {
      const d = String(p.d).slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(d)) map.set(d, p.v);
    });
    const out = [];
    map.forEach((v, d) => {
      const y = Number(d.slice(0, 4));
      const m = d.slice(5, 7);
      const prev = map.get(`${y - 1}-${m}`);
      if (prev == null || prev === 0) return;
      out.push({ d, v: ((v - prev) / Math.abs(prev)) * 100 });
    });
    out.sort((a, b) => String(a.d).localeCompare(String(b.d)));
    return out.length ? out : null;
  }

  /** 东财 LPR（1 年期），CORS *；列表按日期倒序，同月取最新一次 */
  async function fetchChinaLPR(limit) {
    const n = limit || 500;
    const url =
      `${EM}?reportName=RPTA_WEB_RATE&columns=ALL` +
      `&sortColumns=TRADE_DATE&sortTypes=-1&pageNumber=1&pageSize=${n}` +
      `&token=894050c76af8597a853f5b408b759f5d&source=WEB&client=WEB`;
    const d = await getJSON(url, { timeout: 18000 });
    const rows = d && d.result && d.result.data;
    if (!Array.isArray(rows) || !rows.length) return null;
    const seen = new Map();
    rows.forEach((r) => {
      const v = Number(r.LPR1Y);
      if (Number.isNaN(v) || r.TRADE_DATE == null) return;
      const mk = String(r.TRADE_DATE).slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(mk) || seen.has(mk)) return;
      seen.set(mk, v);
    });
    const pts = [...seen.entries()]
      .map(([d, v]) => ({ d, v }))
      .sort((a, b) => String(a.d).localeCompare(String(b.d)));
    return pts.length ? pts : null;
  }

  /** 美国宏观：利率/物价 + 增长/信用（MacroRadar 公开 CORS） */
  async function fetchUS() {
    const [
      rate,
      cpi,
      ppi,
      coreCpi,
      unrate,
      payrolls,
      indpro,
      retail,
      yieldCurve,
      m2,
      gdp,
      housing,
      credit,
      claims,
      nextFomc,
    ] = await Promise.all([
      // ~100 年月度 / 对应频次，供 50y·100y 实时体制回看（源数据不足则自然截断）
      macroRadarSeries("FEDFUNDS", 1200),
      macroRadarCompute("CPIAUCSL.yoy", 1200),
      macroRadarCompute("PPIACO.yoy", 1200),
      macroRadarCompute("CPILFESL.yoy", 1200),
      macroRadarSeries("UNRATE", 1200),
      macroRadarCompute("PAYEMS.yoy", 1200),
      macroRadarCompute("INDPRO.yoy", 1200),
      macroRadarCompute("RSAFS.yoy", 1200),
      macroRadarSeries("T10Y2Y", 10000),
      macroRadarCompute("M2SL.yoy", 1200),
      macroRadarCompute("GDPC1.yoy", 400),
      macroRadarCompute("HOUST.yoy", 1200),
      macroRadarCompute("TOTALSL.yoy", 1200),
      macroRadarSeries("ICSA", 5200),
      getJSON(`${FC}/next?series=fomc`),
    ]);
    const inflation = cpi; // 用 CPI 同比代表通胀
    return {
      country: "US",
      rateHistory: rate,
      policyRate: last(rate),
      cpiHistory: cpi,
      cpiYoY: last(cpi),
      ppiHistory: ppi,
      ppiYoY: last(ppi),
      coreCpiHistory: coreCpi,
      coreCpiYoY: last(coreCpi),
      inflationHistory: inflation,
      inflation: last(inflation),
      unrateHistory: unrate,
      unrate: last(unrate),
      payrollsYoYHistory: payrolls,
      payrollsYoY: last(payrolls),
      indproYoYHistory: indpro,
      indproYoY: last(indpro),
      retailYoYHistory: retail,
      retailYoY: last(retail),
      yieldCurveHistory: yieldCurve,
      yieldCurve: last(yieldCurve),
      m2YoYHistory: m2,
      m2YoY: last(m2),
      gdpYoYHistory: gdp,
      gdpYoY: last(gdp),
      housingYoYHistory: housing,
      housingYoY: last(housing),
      creditYoYHistory: credit,
      creditYoY: last(credit),
      claimsHistory: claims,
      claims: last(claims),
      nextMeeting:
        nextFomc && nextFomc.next
          ? {
              date: nextFomc.next.date || (nextFomc.next.time_utc || "").slice(0, 10),
              title: {
                zh: "美联储议息会议（FOMC）",
                en: "FOMC Rate Decision",
              },
            }
          : null,
      dotPlot: null,
      source: "MacroRadar / FinanceCalendar",
    };
  }

  /** 中国宏观：chinadata 月度增长/物价 + 东财 LPR（均 CORS *） */
  async function fetchCN() {
    const [
      rate,
      cpiIdx,
      ppi,
      unrate,
      indpro,
      retail,
      m2,
      gdpIdx,
      housingLvl,
      credit,
      pmi,
    ] = await Promise.all([
      fetchChinaLPR(500),
      chinaDataSeries("china-cpi-index-yoy", { indexToYoY: true, limit: 1200 }),
      chinaDataSeries("china-ppi", { limit: 1200 }),
      chinaDataSeries("china-unemployment", { limit: 1200 }),
      chinaDataSeries("china-industrial-output", { limit: 1200 }),
      chinaDataSeries("china-retail-sales-yoy", { limit: 1200 }),
      chinaDataSeries("china-m2-money-supply-yoy", { limit: 1200 }),
      chinaDataSeries("china-gdp-index", { indexToYoY: true, limit: 400 }),
      chinaDataSeries("china-housing-starts", { limit: 1200 }),
      chinaDataSeries("china-rmb-loans-balance-yoy", { limit: 1200 }),
      chinaDataSeries("china-pmi", { limit: 1200 }),
    ]);
    const cpi = cpiIdx;
    const inflation = cpi;
    const housing = yoyFromSameMonth(housingLvl);
    const gdp = gdpIdx;
    return {
      country: "CN",
      rateHistory: rate,
      policyRate: last(rate),
      cpiHistory: cpi,
      cpiYoY: last(cpi),
      ppiHistory: ppi,
      ppiYoY: last(ppi),
      coreCpiHistory: null,
      coreCpiYoY: null,
      inflationHistory: inflation,
      inflation: last(inflation),
      unrateHistory: unrate,
      unrate: last(unrate),
      payrollsYoYHistory: null,
      payrollsYoY: null,
      indproYoYHistory: indpro,
      indproYoY: last(indpro),
      retailYoYHistory: retail,
      retailYoY: last(retail),
      yieldCurveHistory: null,
      yieldCurve: null,
      m2YoYHistory: m2,
      m2YoY: last(m2),
      gdpYoYHistory: gdp,
      gdpYoY: last(gdp),
      housingYoYHistory: housing,
      housingYoY: last(housing),
      creditYoYHistory: credit,
      creditYoY: last(credit),
      claimsHistory: null,
      claims: null,
      pmiHistory: pmi,
      pmi: last(pmi),
      nextMeeting: null,
      dotPlot: null,
      source: "ChinaData / Eastmoney LPR",
    };
  }

  /** 全球：美+中通胀平均 + 美国利率参考 */
  async function fetchGlobal() {
    const [us, cnInfl, usInfl] = await Promise.all([
      fetchUS(),
      wbInflation("CHN"),
      wbInflation("USA"),
    ]);
    let inflationHistory = null;
    let inflation = null;
    if (usInfl && cnInfl) {
      const map = {};
      usInfl.forEach((p) => {
        map[p.d] = { us: p.v };
      });
      cnInfl.forEach((p) => {
        map[p.d] = Object.assign(map[p.d] || {}, { cn: p.v });
      });
      inflationHistory = Object.keys(map)
        .sort()
        .filter((y) => map[y].us != null && map[y].cn != null)
        .map((y) => ({ d: y, v: (map[y].us + map[y].cn) / 2 }));
      inflation = last(inflationHistory);
    }
    return {
      country: "GLOBAL",
      rateHistory: us.rateHistory,
      policyRate: us.policyRate,
      cpiHistory: us.cpiHistory,
      cpiYoY: us.cpiYoY,
      ppiHistory: us.ppiHistory,
      ppiYoY: us.ppiYoY,
      inflationHistory,
      inflation,
      nextMeeting: us.nextMeeting,
      dotPlot: null,
      source: "MacroRadar + World Bank",
    };
  }

  function requireHapi() {
    if (!cycleApiBase()) throw new Error("HApi apiBase required (sources live in Lambda Env)");
  }

  async function fetchMacro(country) {
    requireHapi();
    const code = country === "CN" ? "CN" : "US";
    const d = await hapi("macro", { country: code }, { timeout: 55000 });
    if (d && d.country) return d;
    throw new Error("macro empty");
  }

  async function fetchFearGreed(country) {
    requireHapi();
    const code = country === "CN" ? "CN" : "US";
    const d = await hapi("feargreed", { country: code }, { timeout: 20000 });
    if (d && d.value != null) {
      return {
        value: d.value,
        labelKey: d.labelKey,
        label: d.labelText || window.t(d.labelKey || "fgFear"),
        history: d.history,
        asOf: d.asOf || null,
        kind: d.kind || null,
      };
    }
    return null;
  }

  /** 规则国家判断（与 HApi news.guessNewsCountry 对齐） */
  function guessNewsCountry(text) {
    const t = String(text || "");
    let cn = 0;
    let us = 0;
    const add = (re, w, side) => {
      if (re.test(t)) {
        if (side === "cn") cn += w;
        else us += w;
      }
    };
    add(/人民银行|中国人民银行|\bPBOC\b/i, 4, "cn");
    add(/国常会|国务院|商务部|工信部|发改委|证监会|上交所|深交所|沪深|A股/, 3, "cn");
    add(/人民币|\bLPR\b|中国经济|中国股市|内地楼市|尊界/, 2, "cn");
    add(/北京|上海|深圳|中国(?!台湾)/, 1, "cn");
    add(/美联储|Federal Reserve|\bFOMC\b|非农|\bNFP\b|华尔街|纳斯达克|标普|道琼斯|美元指数/, 3, "us");
    add(/特朗普|\bTrump\b|耶伦|\bYellen\b|沃什|鲍威尔|\bPowell\b|哈玛克/, 3, "us");
    add(/\bFed\b|美国(?:总统|经济|股市|CPI|PPI|零售)|U\.?S\.?(?:\s|$)|United States/i, 2, "us");
    add(/美元(?!指数)/, 1, "us");
    if (/印尼|也门|伊朗|乌克兰|俄罗斯|欧央行|\bECB\b|日经|韩股|KOSPI|特斯拉|MSCI|全球财经早餐/i.test(t)) {
      if (cn < 3) cn = Math.max(0, cn - 1);
      if (us < 3) us = Math.max(0, us - 1);
    }
    if (cn === 0 && us === 0) {
      return { country: "GLOBAL", confidence: 0, countrySource: "rules" };
    }
    if (cn > us) {
      return {
        country: "CN",
        confidence: Math.min(1, 0.45 + (cn - us) * 0.15),
        countrySource: "rules",
      };
    }
    if (us > cn) {
      return {
        country: "US",
        confidence: Math.min(1, 0.45 + (us - cn) * 0.15),
        countrySource: "rules",
      };
    }
    return { country: "GLOBAL", confidence: 0.25, countrySource: "rules" };
  }

  function guessCountry(text) {
    return guessNewsCountry(text).country;
  }

  function refineNewsCountries(items) {
    // 列表路径只用规则，避免 WebLLM 分类把首屏拖死
    const list = Array.isArray(items) ? items.slice() : [];
    list.forEach((n) => {
      if (n.countryGuess && n.countryConfidence != null) return;
      const geo = guessNewsCountry(
        (n.title || "") + " " + (n.summary || n.content || "")
      );
      n.countryGuess = geo.country;
      n.countryConfidence = geo.confidence;
      n.countrySource = geo.countrySource;
    });
    return list;
  }

  function filterNewsByCountry(items, country) {
    const all = (items || []).slice().sort((a, b) => (a.rank || 0) - (b.rank || 0));
    if (country !== "US" && country !== "CN") return all;
    const matched = all.filter((n) => n.countryGuess === country);
    // 国家过滤为空时回退全量，避免页面一直「暂无新闻」
    return matched.length ? matched : all;
  }

  function stripHtml(s) {
    return String(s || "").replace(/<[^>]+>/g, "").trim();
  }

  function newsFeedsFor(country) {
    const feeds = [JIN10_RSS];
    if (country === "CN") {
      feeds.push(
        "about:blank" +
          encodeURIComponent("中国经济 OR 央行 OR LPR OR 人民币 OR 美联储 when:3d") +
          "&hl=zh-CN&gl=CN&ceid=CN:zh-Hans"
      );
      feeds.push(
        "about:blank" +
          encodeURIComponent("PBOC OR China CPI OR yuan when:3d") +
          "&hl=en-US&gl=US&ceid=US:en"
      );
    } else if (country === "US") {
      feeds.push(
        "about:blank" +
          encodeURIComponent(
            "Federal Reserve OR FOMC OR US inflation OR nonfarm OR Treasury when:3d"
          ) +
          "&hl=en-US&gl=US&ceid=US:en"
      );
      feeds.push(
        "about:blank" +
          encodeURIComponent("forex market OR dollar OR Fed speakers when:3d") +
          "&hl=en-US&gl=US&ceid=US:en"
      );
    } else {
      feeds.push(
        "about:blank" +
          encodeURIComponent(
            "central bank OR inflation OR forex OR Federal Reserve OR ECB when:3d"
          ) +
          "&hl=en-US&gl=US&ceid=US:en"
      );
      feeds.push(
        "about:blank" +
          encodeURIComponent("全球经济 OR 央行 OR 通胀 when:3d") +
          "&hl=zh-CN&gl=US&ceid=US:zh-Hans"
      );
    }
    return feeds;
  }

  async function fetchRssViaJson(feedUrl) {
    const url = RSS2JSON + encodeURIComponent(feedUrl);
    // 先 CORS fetch，失败再用 JSONP callback
    let d = await getJSON(url);
    if (!d) d = await getJSONP(url, { param: "callback" });
    if (!d || d.status !== "ok" || !Array.isArray(d.items)) return [];
    return d.items.map((it, i) => {
      const title = it.title || "";
      const summary = stripHtml(it.description || it.content || "");
      const time = it.pubDate
        ? new Date(it.pubDate).toISOString()
        : new Date().toISOString();
      let image = null;
      if (it.thumbnail) image = it.thumbnail;
      else if (it.enclosure && it.enclosure.link && /image/i.test(it.enclosure.type || "image"))
        image = it.enclosure.link;
      else if (Array.isArray(it.enclosure) && it.enclosure[0] && it.enclosure[0].link)
        image = it.enclosure[0].link;
      else {
        const m = String(it.description || it.content || "").match(
          /<img[^>]+src=["']([^"']+)["']/i
        );
        if (m) image = m[1];
      }
      return {
        id: it.guid || it.link || title + i,
        title,
        summary,
        time,
        link: it.link || it.url || null,
        image,
        important: true,
        countryGuess: guessCountry(title + " " + summary),
      };
    });
  }

  const TOKEN_KEY = "cycle-token";
  const EMAIL_KEY = "cycle-email";

  function cycleApiBase() {
    const cfg = window.CycleConfig || {};
    return String(cfg.apiBase || cfg.newsProxy || "").replace(/\/$/, "");
  }

  function cycleApp() {
    const cfg = window.CycleConfig || {};
    return cfg.app || "cycle";
  }

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || "";
    } catch (_) {
      return "";
    }
  }

  function getEmail() {
    try {
      return localStorage.getItem(EMAIL_KEY) || "";
    } catch (_) {
      return "";
    }
  }

  function setSession(token, email) {
    try {
      localStorage.setItem(TOKEN_KEY, token || "");
      if (email) localStorage.setItem(EMAIL_KEY, email);
    } catch (_) {}
  }

  function clearSession() {
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(EMAIL_KEY);
    } catch (_) {}
  }

  /** 统一走 HApi；失败抛错以便前端展示 */
  async function hapi(flow, params, opts) {
    const base = cycleApiBase();
    if (!base) return null;
    const q = Object.assign({ flow, app: cycleApp() }, params || {});
    const token = getToken();
    if (token && q.token == null) q.token = token;
    const qs = Object.keys(q)
      .filter((k) => q[k] != null && q[k] !== "")
      .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(q[k]))
      .join("&");
    const url = base + "?" + qs;
    const timeout = (opts && opts.timeout) || 45000;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    const headers = { accept: "application/json" };
    if (token) headers.authorization = "Bearer " + token;
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers });
      clearTimeout(t);
      let data = null;
      try {
        data = await res.json();
      } catch (_) {
        data = null;
      }
      if (res.status === 401) {
        clearSession();
        const err = new Error((data && data.error) || "login required");
        err.code = 401;
        throw err;
      }
      if (!res.ok) throw new Error((data && data.error) || "HApi HTTP " + res.status);
      if (data && data.error) throw new Error(String(data.error));
      return data;
    } catch (e) {
      clearTimeout(t);
      if (e && e.code === 401) throw e;
      if (e && e.name === "AbortError") throw new Error("HApi timeout");
      throw e;
    }
  }

  async function loginPost(email, password) {
    const base = cycleApiBase();
    if (!base) throw new Error("apiBase missing");
    const res = await fetch(base, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        flow: "hauth",
        app: "cycle",
        action: "login",
        email,
        password,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok || !data.token) {
      throw new Error((data && data.error) || "login failed");
    }
    setSession(data.token, data.email || email);
    return data;
  }

  async function check() {
    const token = getToken();
    if (!token) return null;
    try {
      const res = await fetch(cycleApiBase(), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          authorization: "Bearer " + token,
        },
        body: JSON.stringify({
          flow: "hauth",
          app: "cycle",
          action: "check",
          token,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        clearSession();
        return null;
      }
      if (data && data.ok) return data;
      return null;
    } catch (_) {
      return { ok: true, email: getEmail(), offline: true };
    }
  }

  async function logout() {
    const token = getToken();
    try {
      if (token) {
        await fetch(cycleApiBase(), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + token,
          },
          body: JSON.stringify({
            flow: "hauth",
            app: "cycle",
            action: "logout",
            token,
          }),
        });
      }
    } catch (_) {}
    clearSession();
  }

  async function changePassword(email, currentPassword, newPassword) {
    const res = await fetch(cycleApiBase(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        flow: "hauth",
        app: "cycle",
        action: "password",
        email,
        currentPassword,
        newPassword,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      throw new Error((data && data.error) || "password change failed");
    }
    return data;
  }

  let newsInflight = null;
  let newsMemo = { at: 0, items: null };

  function isDigestNoise(title, content) {
    const t = String(title || "") + " " + String(content || "");
    return /财经早餐|一周展望|本周展望|下周展望|周末复盘|每日复盘|一周复盘/.test(t);
  }

  async function fetchNewsProxy() {
    const now = Date.now();
    // 短记忆：避免进页与后台预热同时打两次，也避免首进卡死
    if (newsMemo.items && now - newsMemo.at < 20_000) {
      return newsMemo.items;
    }
    if (newsInflight) return newsInflight;

    newsInflight = (async () => {
      let lastErr = null;
      for (let i = 0; i < 2; i++) {
        try {
          const d = await hapi("news", {}, { timeout: 22000 });
          if (d && d.error) {
            throw new Error(String(d.error));
          }
          if (d && Array.isArray(d.items) && d.items.length) {
            const items = d.items.filter(
              (n) => !isDigestNoise(n.title, n.summary || n.content)
            );
            if (!items.length) throw new Error("news filtered empty");
            newsMemo = { at: Date.now(), items };
            return items;
          }
          lastErr = new Error("news empty");
        } catch (e) {
          lastErr = e;
        }
        if (i === 0) await new Promise((r) => setTimeout(r, 250));
      }
      if (lastErr) throw lastErr;
      throw new Error("news failed");
    })().finally(() => {
      newsInflight = null;
    });

    return newsInflight;
  }

  async function searchWeb(query) {
    const q = String(query || "").trim();
    if (!q) return null;
    const d = await hapi("search", { q }, { timeout: 18000 });
    if (!d || !Array.isArray(d.results)) return null;
    return d;
  }

  async function fetchImportantNews(country) {
    requireHapi();
    const proxied = await fetchNewsProxy();
    if (!proxied || !proxied.length) throw new Error("news empty");
    const ranked = proxied.slice().sort((a, b) => (a.rank || 0) - (b.rank || 0));
    const tagged = refineNewsCountries(ranked);
    if (!country || country === "ALL" || country === "GLOBAL") {
      return tagged.slice(0, 60);
    }
    return filterNewsByCountry(tagged, country).slice(0, 60);
  }

  /** HApi assets 是否已部署；探测一次后缓存，避免关系页刷一堆 400 */
  let assetsHapiOk = null;
  let assetsHapiProbe = null;

  function probeAssetsHapi() {
    if (assetsHapiOk != null) return Promise.resolve(assetsHapiOk);
    if (assetsHapiProbe) return assetsHapiProbe;
    assetsHapiProbe = hapi("assets", { action: "search", q: "AAPL" }, { timeout: 6000 })
      .then((d) => {
        assetsHapiOk = !!(d && Array.isArray(d.results));
        return assetsHapiOk;
      })
      .catch(() => {
        assetsHapiOk = false;
        return false;
      });
    return assetsHapiProbe;
  }

  async function yahooCorsJson(url) {
    const attempts = [
      "https://proxy.cors.dev/" + url,
      "https://corsproxy.io/?" + encodeURIComponent(url),
    ];
    let lastErr = null;
    for (const proxied of attempts) {
      try {
        const res = await fetch(proxied, { credentials: "omit" });
        if (!res.ok) {
          lastErr = new Error("yahoo proxy " + res.status);
          continue;
        }
        return await res.json();
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("yahoo proxy failed");
  }

  function mapYahooQuote(q) {
    if (!q || !q.symbol) return null;
    return {
      symbol: q.symbol,
      name: q.shortname || q.longname || q.symbol,
      type: q.quoteType || q.typeDisp || "",
      exchange: q.exchDisp || q.exchange || "",
    };
  }

  function parseYahooChart(data, symbol) {
    const result = data && data.chart && data.chart.result && data.chart.result[0];
    if (!result) return null;
    const ts = result.timestamp || [];
    const quote =
      (result.indicators && result.indicators.quote && result.indicators.quote[0]) ||
      {};
    const closes = quote.close || [];
    const adj =
      (result.indicators &&
        result.indicators.adjclose &&
        result.indicators.adjclose[0] &&
        result.indicators.adjclose[0].adjclose) ||
      [];
    const meta = result.meta || {};
    const series = [];
    for (let i = 0; i < ts.length; i++) {
      const raw = closes[i] != null ? closes[i] : adj[i];
      if (raw == null || Number.isNaN(Number(raw))) continue;
      const d = new Date(ts[i] * 1000);
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, "0");
      const day = String(d.getUTCDate()).padStart(2, "0");
      series.push({ d: `${y}-${m}-${day}`, v: Number(raw) });
    }
    return {
      flow: "assets",
      action: "history",
      symbol,
      name: meta.shortName || meta.longName || symbol,
      currency: meta.currency || null,
      series,
    };
  }

  function yahooRangeParams(range) {
    const r = String(range || "1y").toLowerCase();
    const now = Math.floor(Date.now() / 1000);
    if (r === "10y" || r === "10") return { range: "10y", interval: "1wk" };
    if (r === "50y" || r === "50") {
      return {
        period1: now - Math.floor(50 * 365.25 * 24 * 3600),
        period2: now,
        interval: "1mo",
      };
    }
    if (r === "100y" || r === "100" || r === "max") {
      return {
        period1: now - Math.floor(100 * 365.25 * 24 * 3600),
        period2: now,
        interval: "1mo",
      };
    }
    if (r === "30y" || r === "30") {
      return {
        period1: now - Math.floor(30 * 365.25 * 24 * 3600),
        period2: now,
        interval: "1wk",
      };
    }
    return { range: "1y", interval: "1d" };
  }

  const CN_ASSET_ALIASES = [
    ["白银", "silver"],
    ["黄金", "gold"],
    ["比特币", "bitcoin"],
    ["以太", "ethereum"],
    ["原油", "crude oil"],
    ["纳斯达克", "nasdaq"],
    ["纳指", "nasdaq"],
    ["标普", "s&p 500"],
    ["道琼斯", "dow jones"],
    ["道指", "dow jones"],
    ["恒生", "hang seng"],
    ["恒指", "hang seng"],
    ["上证", "shanghai"],
    ["美债", "treasury"],
    ["美元", "dollar"],
    ["铜", "copper"],
  ];

  function expandAssetQueries(raw) {
    const q = String(raw || "").trim();
    if (!q) return [];
    const out = [];
    const push = (s) => {
      const t = String(s || "").trim();
      if (t && !out.includes(t)) out.push(t);
    };
    push(q);
    if (/[\u4e00-\u9fff]/.test(q)) {
      CN_ASSET_ALIASES.forEach(([zh, en]) => {
        if (q.includes(zh)) push(en);
      });
    }
    return out.slice(0, 4);
  }

  async function searchAssets(query) {
    const q = String(query || "").trim();
    if (!q) return [];
    if (await probeAssetsHapi()) {
      try {
        const d = await hapi("assets", { action: "search", q }, { timeout: 20000 });
        if (d && Array.isArray(d.results)) return d.results;
      } catch (_) {}
    }
    const seen = new Set();
    const results = [];
    for (const term of expandAssetQueries(q)) {
      if (/[\u4e00-\u9fff]/.test(term) && term === q && expandAssetQueries(q).length > 1) {
        continue; // Yahoo 拒中文，跳过原文
      }
      try {
        const url =
          "https://query1.finance.yahoo.com/v1/finance/search?q=" +
          encodeURIComponent(term) +
          "&quotesCount=16&newsCount=0&listsCount=0";
        const data = await yahooCorsJson(url);
        (data.quotes || []).map(mapYahooQuote).filter(Boolean).forEach((item) => {
          if (!item || seen.has(item.symbol)) return;
          seen.add(item.symbol);
          results.push(item);
        });
      } catch (_) {}
      if (results.length >= 16) break;
    }
    return results.slice(0, 16);
  }

  async function getRelationPins() {
    const d = await hapi(
      "cprefs",
      { action: "get", key: "relations" },
      { timeout: 20000 }
    );
    return d && Array.isArray(d.pins) ? d.pins : [];
  }

  async function setRelationPins(pins) {
    const d = await hapi(
      "cprefs",
      { action: "set", key: "relations", pins: pins || [] },
      { timeout: 20000 }
    );
    return d && Array.isArray(d.pins) ? d.pins : pins || [];
  }

  /** A 股指数 → 东财 secid（Yahoo 对中国指数经常空返回） */
  function eastmoneySecidForSymbol(symbol) {
    const s = String(symbol || "").trim().toUpperCase();
    if (!s) return null;
    if (s === "000300.SS" || s === "000300.SH" || s === "399300.SZ" || s === "000300")
      return { secid: "1.000300", name: "沪深300" };
    if (s === "000001.SS" || s === "000001.SH" || s === "000001")
      return { secid: "1.000001", name: "上证指数" };
    if (s === "399001.SZ" || s === "399001")
      return { secid: "0.399001", name: "深证成指" };
    if (s === "399006.SZ" || s === "399006")
      return { secid: "0.399006", name: "创业板指" };
    const m = s.match(/^(\d{6})\.(SS|SH|SZ)$/);
    if (m) {
      const code = m[1];
      const mkt = m[2] === "SZ" ? "0" : "1";
      return { secid: mkt + "." + code, name: code };
    }
    return null;
  }

  function parseEastmoneyKlines(data, symbol, name) {
    const rows =
      (data && data.data && Array.isArray(data.data.klines) && data.data.klines) ||
      [];
    const series = [];
    rows.forEach((row) => {
      const parts = String(row || "").split(",");
      if (parts.length < 3) return;
      const d = parts[0];
      const close = Number(parts[2]);
      if (!d || Number.isNaN(close)) return;
      series.push({ d, v: close });
    });
    if (!series.length) return null;
    return {
      flow: "assets",
      action: "history",
      symbol,
      name: (data && data.data && data.data.name) || name || symbol,
      currency: "CNY",
      source: "eastmoney",
      series,
    };
  }

  /** 东财月K：JSONP 绕过 CORS，专供 A 股指数 */
  async function fetchEastmoneyIndexHistory(symbol, range) {
    const meta = eastmoneySecidForSymbol(symbol);
    if (!meta) return null;
    const r = String(range || "10y").toLowerCase();
    const now = new Date();
    let beg = "20050101";
    if (r === "10y" || r === "10") {
      beg = String(now.getFullYear() - 10) + "0101";
    } else if (r === "50y" || r === "50") {
      beg = "19900101";
    } else if (r === "100y" || r === "100" || r === "max") {
      beg = "19900101";
    } else if (r === "1y" || r === "1") {
      beg = String(now.getFullYear() - 1) + "0101";
    }
    const end =
      now.getFullYear() +
      String(now.getMonth() + 1).padStart(2, "0") +
      String(now.getDate()).padStart(2, "0");
    const url =
      "https://push2his.eastmoney.com/api/qt/stock/kline/get" +
      "?secid=" +
      encodeURIComponent(meta.secid) +
      "&ut=fa5fd1943c7b386f172d6893dbfba10b" +
      "&fields1=f1,f2,f3,f4,f5,f6" +
      "&fields2=f51,f52,f53,f54,f55,f56,f57" +
      "&klt=103&fqt=1" +
      "&beg=" +
      beg +
      "&end=" +
      end +
      "&lmt=1000000";
    try {
      const data = await getJSONP(url, { param: "cb", timeout: 20000 });
      const parsed = parseEastmoneyKlines(data, symbol, meta.name);
      if (parsed && parsed.series.length) return parsed;
    } catch (_) {}
    // JSONP 失败再试 CORS 代理
    try {
      const data = await yahooCorsJson(url);
      const parsed = parseEastmoneyKlines(data, symbol, meta.name);
      if (parsed && parsed.series.length) return parsed;
    } catch (_) {}
    return null;
  }

  async function fetchAssetHistory(symbol, range) {
    const sym = String(symbol || "").trim();
    if (!sym) return null;
    const r = String(range || "1y").toLowerCase();

    // A 股指数优先东财（Yahoo 对中国指数经常空返回）
    if (eastmoneySecidForSymbol(sym)) {
      const em = await fetchEastmoneyIndexHistory(sym, range);
      if (em && em.series && em.series.length) return em;
    }

    // 50y/100y 需 period1；旧版 HApi 会误落到 1y，故长跨度优先走 Yahoo
    const longRange =
      r === "50y" || r === "50" || r === "100y" || r === "100" || r === "max";
    if (!longRange && (await probeAssetsHapi())) {
      try {
        const d = await hapi(
          "assets",
          { action: "history", symbol: sym, range: range || "1y" },
          { timeout: 55000 }
        );
        if (d && Array.isArray(d.series) && d.series.length) return d;
      } catch (_) {}
    }
    const yr = yahooRangeParams(range);
    let url =
      "https://query1.finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(sym) +
      "?interval=" +
      encodeURIComponent(yr.interval);
    if (yr.period1 != null) {
      url += "&period1=" + yr.period1 + "&period2=" + yr.period2;
    } else {
      url += "&range=" + encodeURIComponent(yr.range);
    }
    try {
      const data = await yahooCorsJson(url);
      const parsed = parseYahooChart(data, sym);
      if (parsed && parsed.series && parsed.series.length) return parsed;
    } catch (_) {}
    return null;
  }

  function mapCalendarEvent(e, source) {
    const impact = String(e.impact || e.importance || "").toLowerCase();
    const high =
      impact === "high" ||
      impact === "3" ||
      impact.includes("high");
    if (!high && e.impact !== "Holiday" && e.tag !== "witching") return null;

    const currency = e.currency || e.country || "";
    let country = "GLOBAL";
    if (currency === "USD" || /US|United States|America/i.test(e.name || e.title || ""))
      country = "US";
    if (currency === "CNY" || currency === "CNH" || /China|中国/i.test(e.name || e.title || ""))
      country = "CN";
    if (e.impact === "Holiday") {
      country =
        currency === "USD" ? "US" : currency === "CNY" || currency === "CNH" ? "CN" : "GLOBAL";
    }

    const titleRaw = e.title || e.name || "";
    const isHol = e.impact === "Holiday" || e.tag === "holiday";
    return {
      id: e.url || e.id || titleRaw + (e.date || e.time_utc || ""),
      country,
      datetime: e.time_utc || e.date || e.datetime,
      title: titleRaw,
      holidayName: isHol ? titleRaw : null,
      market: isHol ? country : null,
      forecast: e.forecast || e.consensus || "—",
      actual: e.actual == null || e.actual === "" ? null : e.actual,
      previous: e.previous || e.prior || "—",
      importance: high ? 3 : 1,
      tag: isHol ? "holiday" : e.tag || null,
      source,
    };
  }

  async function fetchCalendar(fromISO, toISO, country) {
    requireHapi();
    const from = fromISO.slice(0, 10);
    const to = toISO.slice(0, 10);
    if (!country || country === "ALL" || country === "GLOBAL") {
      const [us, cn] = await Promise.all([
        hapi("calendar", { from, to, country: "US" }, { timeout: 55000 }),
        hapi("calendar", { from, to, country: "CN" }, { timeout: 55000 }),
      ]);
      const merge = [];
      const seen = new Set();
      [...((us && us.events) || []), ...((cn && cn.events) || [])].forEach((e) => {
        if (!e) return;
        const key = String(e.id || e.title || "") + "|" + String(e.datetime || "");
        if (seen.has(key)) return;
        seen.add(key);
        merge.push(e);
      });
      merge.sort((a, b) => new Date(a.datetime) - new Date(b.datetime));
      return merge;
    }
    const code = country === "CN" ? "CN" : "US";
    const d = await hapi(
      "calendar",
      { from, to, country: code },
      { timeout: 55000 }
    );
    if (d && Array.isArray(d.events)) return d.events;
    throw new Error("calendar empty");
  }

  /** 四巫日：3/6/9/12 月第三个周五 */
  function witchingDates(year) {
    const out = [];
    [2, 5, 8, 11].forEach((month) => {
      let count = 0;
      for (let day = 1; day <= 31; day++) {
        const d = new Date(Date.UTC(year, month, day));
        if (d.getUTCMonth() !== month) break;
        if (d.getUTCDay() === 5) {
          count += 1;
          if (count === 3) {
            out.push(d.toISOString().slice(0, 10));
            break;
          }
        }
      }
    });
    return out;
  }

  function clearNewsMemo() {
    newsMemo = { at: 0, items: null };
  }

  /**
   * Pollinations Classic 直链（免密钥；免费档约 45s/IP 一张）。
   */
  function generateImageUrl(prompt, opts) {
    const raw = String(prompt || "").trim().slice(0, 320);
    if (!raw) return "";
    const o = opts || {};
    const w = Math.min(768, Math.max(256, Number(o.width) || 768));
    const h = Math.min(768, Math.max(256, Number(o.height) || 768));
    const seed =
      o.seed != null && Number.isFinite(Number(o.seed))
        ? Math.floor(Number(o.seed))
        : Math.floor(Math.random() * 1e9);
    const path = encodeURIComponent(raw);
    return (
      "https://image.pollinations.ai/prompt/" +
      path +
      `?width=${w}&height=${h}&seed=${seed}&safe=true`
    );
  }

  /**
   * 文生图：优先 GrexLabs（免密钥 POST，质量更好），失败回退 Pollinations。
   * 返回 { url, provider, cooldownMs }。
   */
  async function generateImage(prompt, opts) {
    const raw = String(prompt || "").trim().slice(0, 400);
    if (!raw) return null;
    const o = opts || {};
    const size = o.size || "1024x1024";

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 55000);
      const res = await fetch("https://www.grexlabs.in/api/v1/images/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: raw,
          n: 1,
          size,
          response_format: "url",
        }),
        signal: ctrl.signal,
        credentials: "omit",
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const row = data && data.data && data.data[0];
        const url = row && row.url;
        if (url && /^https?:\/\//i.test(url)) {
          return {
            url,
            provider: data.provider || "grexlabs",
            cooldownMs: 8000,
          };
        }
      }
    } catch (_) {}

    const url = generateImageUrl(raw, o);
    if (!url) return null;
    return { url, provider: "pollinations", cooldownMs: 46000 };
  }

  return {
    fetchMacro,
    fetchFearGreed,
    fetchImportantNews,
    clearNewsMemo,
    searchWeb,
    generateImageUrl,
    generateImage,
    searchAssets,
    fetchAssetHistory,
    getRelationPins,
    setRelationPins,
    fetchCalendar,
    witchingDates,
    getToken,
    getEmail,
    setSession,
    clearSession,
    login: loginPost,
    check,
    logout,
    changePassword,
  };
})();
