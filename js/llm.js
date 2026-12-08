/**
 * 浏览器端大模型（WebLLM + Qwen）
 * 权重缓存在浏览器 Cache/IndexedDB；仅 epoch 升级或用户手动清除时删缓存。
 * localStorage 只记：cache-epoch、autoload 开关。
 *
 * 手机 / 低内存：默认 1.5B（禁止 3B）。iOS Safari 标签页约 1.5–1.9GB，
 * 3B 下完再装入 GPU 会 OOM 杀页，刷新后像「又从头下载」。
 */
window.CycleLLM = (function () {
  const MODEL_DESKTOP = "Qwen2.5-3B-Instruct-q4f16_1-MLC";
  const MODEL_MOBILE = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
  const MODEL_TINY = [
    "Qwen3-0.6B-q4f16_1-MLC",
    "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  ];
  // 手机策略变更：不强制清桌面 3B 缓存，只换候选列表
  const CACHE_EPOCH = "cycle-llm-v4-mobile-1p5b";
  const EPOCH_KEY = "cycle-llm-cache-epoch";
  const AUTOLOAD_KEY = "cycle-llm-autoload";

  let engine = null;
  let loading = null;
  let listeners = new Set();
  let purgeOnce = null;
  let memState = {
    status: "idle",
    progress: 0,
    text: "",
    model: MODEL_DESKTOP,
  };

  function isConstrainedDevice() {
    try {
      const ua = navigator.userAgent || "";
      if (/iPhone|iPod|Android.+Mobile|Mobile.+Android|Windows Phone/i.test(ua)) {
        return true;
      }
      // iPadOS 桌面 UA
      if (
        navigator.platform === "MacIntel" &&
        typeof navigator.maxTouchPoints === "number" &&
        navigator.maxTouchPoints > 1
      ) {
        return true;
      }
      const dm = navigator.deviceMemory;
      if (typeof dm === "number" && dm > 0 && dm <= 4) return true;
    } catch (_) {}
    return false;
  }

  function preferredModel() {
    return isConstrainedDevice() ? MODEL_MOBILE : MODEL_DESKTOP;
  }

  function modelCandidates() {
    const preferred = preferredModel();
    if (isConstrainedDevice()) {
      // 手机绝不尝试 3B，避免装入 GPU 时杀页
      return [MODEL_MOBILE, ...MODEL_TINY.filter((m) => m !== MODEL_MOBILE)];
    }
    return [
      MODEL_DESKTOP,
      MODEL_MOBILE,
      ...MODEL_TINY.filter((m) => m !== MODEL_MOBILE),
    ].filter((m, i, arr) => arr.indexOf(m) === i);
  }

  function chatOptsForDevice() {
    if (isConstrainedDevice()) {
      return { context_window_size: 2048 };
    }
    return { context_window_size: 4096 };
  }

  function settings() {
    return {
      model: preferredModel(),
      epoch: CACHE_EPOCH,
      constrained: isConstrainedDevice(),
    };
  }

  function autoloadEnabled() {
    try {
      const v = localStorage.getItem(AUTOLOAD_KEY);
      // 默认开启静默加载；仅显式 "0" 关闭
      return v !== "0";
    } catch (_) {
      return true;
    }
  }

  function setAutoload(on) {
    try {
      localStorage.setItem(AUTOLOAD_KEY, on ? "1" : "0");
    } catch (_) {}
  }

  async function purgeLegacyCaches(webllm) {
    if (purgeOnce) return purgeOnce;
    purgeOnce = (async () => {
      let prev = "";
      try {
        prev = localStorage.getItem(EPOCH_KEY) || "";
      } catch (_) {}
      if (prev === CACHE_EPOCH) return;
      // 手机：清掉 3B 权重缓存，避免占满配额或被误装入 GPU 杀页
      if (
        isConstrainedDevice() &&
        webllm &&
        typeof webllm.deleteModelAllInfoInCache === "function"
      ) {
        writeState({
          status: "downloading",
          progress: 0,
          text: "clearing-old-model",
        });
        try {
          await webllm.deleteModelAllInfoInCache(MODEL_DESKTOP);
        } catch (_) {}
      }
      try {
        localStorage.setItem(EPOCH_KEY, CACHE_EPOCH);
      } catch (_) {}
    })();
    return purgeOnce;
  }

  /** 手动清除本地模型缓存（升级或用户触发） */
  async function clearCachedModels() {
    engine = null;
    loading = null;
    try {
      localStorage.removeItem(EPOCH_KEY);
    } catch (_) {}
    purgeOnce = null;
    writeState({ status: "idle", progress: 0, text: "cleared" });
    try {
      const webllm = await import("https://esm.run/@mlc-ai/web-llm@0.2.79");
      const all = [MODEL_DESKTOP, MODEL_MOBILE].concat(MODEL_TINY);
      for (const id of all) {
        try {
          if (typeof webllm.deleteModelAllInfoInCache === "function") {
            await webllm.deleteModelAllInfoInCache(id);
          }
        } catch (_) {}
      }
      if (typeof caches !== "undefined" && caches.keys) {
        const keys = await caches.keys();
        await Promise.all(
          keys.map((k) =>
            /webllm|mlc-ai|qwen|llama/i.test(k) ? caches.delete(k) : null
          )
        );
      }
    } catch (_) {}
    return true;
  }

  function readState() {
    return Object.assign({}, memState);
  }

  function writeState(partial) {
    memState = Object.assign({}, memState, partial, { updatedAt: Date.now() });
    const next = readState();
    listeners.forEach((fn) => {
      try {
        fn(next);
      } catch (_) {}
    });
    return next;
  }

  function onState(fn) {
    listeners.add(fn);
    fn(readState());
    return () => listeners.delete(fn);
  }

  function hasWebGPU() {
    return typeof navigator !== "undefined" && !!navigator.gpu;
  }

  function getStatus() {
    return readState();
  }

  function isOomError(err) {
    const s = String(
      (err && err.message) || err || ""
    ).toLowerCase();
    return (
      /device.?lost|out of memory|oom|insufficient memory|failed to allocate|webgpu/i.test(
        s
      )
    );
  }

  function markEngineDead(reason) {
    engine = null;
    writeState({
      status: "error",
      progress: 0,
      text: reason || "device-lost",
    });
  }

  async function ensureEngine(onProgress) {
    if (engine) {
      writeState({
        status: "ready",
        progress: 1,
        text: "ready",
        model: memState.model || preferredModel(),
      });
      return engine;
    }
    if (loading) return loading;
    if (!hasWebGPU()) {
      writeState({
        status: "error",
        progress: 0,
        text: "no-webgpu",
      });
      return null;
    }

    loading = (async () => {
      writeState({
        status: "downloading",
        progress: 0,
        text: "starting",
        model: preferredModel(),
      });
      try {
        const webllm = await import("https://esm.run/@mlc-ai/web-llm@0.2.79");
        await purgeLegacyCaches(webllm);
        const list = modelCandidates();
        const opts = chatOptsForDevice();
        let lastErr = null;
        for (let i = 0; i < list.length; i++) {
          const modelId = list[i];
          try {
            writeState({
              status: "downloading",
              model: modelId,
              progress: 0,
              text: modelId,
            });
            if (onProgress) onProgress(0, modelId);
            engine = await webllm.CreateMLCEngine(
              modelId,
              {
                initProgressCallback: (p) => {
                  const progress =
                    typeof p.progress === "number" ? p.progress : 0;
                  const text = p.text || modelId;
                  writeState({
                    status: "downloading",
                    model: modelId,
                    progress,
                    text,
                  });
                  if (onProgress) onProgress(progress, text);
                },
              },
              opts
            );
            writeState({
              status: "ready",
              model: modelId,
              progress: 1,
              text: "ready",
            });
            return engine;
          } catch (e) {
            lastErr = e;
            engine = null;
            // 手机 OOM：不要继续试更大/同级模型反复杀页；只再试更小的
            if (isConstrainedDevice() && isOomError(e)) {
              continue;
            }
            if (isOomError(e) && i < list.length - 1) {
              continue;
            }
          }
        }
        writeState({
          status: "error",
          progress: 0,
          text: String(
            lastErr && lastErr.message ? lastErr.message : lastErr || "engine"
          ),
        });
        return null;
      } catch (e) {
        writeState({
          status: "error",
          progress: 0,
          text: String(e && e.message ? e.message : e),
        });
        return null;
      } finally {
        loading = null;
      }
    })();

    return loading;
  }

  /** 用户点击 / 程序触发下载；WebLLM 会从浏览器缓存断点续传 */
  function startDownload() {
    setAutoload(true);
    if (engine) {
      writeState({ status: "ready", progress: 1, text: "ready" });
      return Promise.resolve(engine);
    }
    if (loading) return loading;
    return ensureEngine();
  }

  /**
   * 进页静默加载：默认开启。
   * 已下载的模型留在浏览器里；刷新会走缓存秒开或断点续下。
   */
  function autoload() {
    if (!autoloadEnabled()) return Promise.resolve(null);
    if (!hasWebGPU()) {
      writeState({ status: "error", progress: 0, text: "no-webgpu" });
      return Promise.resolve(null);
    }
    return startDownload();
  }

  /** 兼容旧调用：等同静默加载 */
  function resumeIfNeeded() {
    return autoload();
  }

  function isZh(lang) {
    return lang === "zh" || lang === "zh-TW" || lang === "zh-Hans" || lang === "zh-Hant";
  }

  function mdHint(lang) {
    return isZh(lang)
      ? "用 Markdown 排版（标题、**加粗**、列表等）；不要输出思考过程；禁止重复同一句话或同一段落。"
      : "Format with Markdown (headings, **bold**, lists). No chain-of-thought. Never repeat the same sentence or paragraph.";
  }

  function colloquialSystem(lang, kind) {
    const net = isZh(lang)
      ? "必须优先结合「联网检索」中的最新信息做判断；看板数据只作背景。禁止复述输入原文/数字清单当分析。"
      : "Prioritize live web-search notes; treat board numbers as background only. Do not recite the input.";
    if (kind === "news") {
      return isZh(lang)
        ? `你是宏观市场分析员。${net}根据新闻与检索判断可能受影响的行业或板块，说明为什么。用 Markdown 分三段：### 市场含义 / ### 可能受益 / ### 可能承压。写完即停。不要喊买卖。${mdHint(lang)}`
        : `You are a macro desk analyst. ${net} Infer affected industries/sectors and why. Markdown sections: ### Implication / ### May benefit / ### May struggle. Stop when done. No trade calls. ${mdHint(lang)}`;
    }
    if (kind === "wave") {
      return isZh(lang)
        ? `你是宏观周期分析员。${net}依据页面实时体制模型（阶段、growth/inflation 分数、驱动因子）解释经济周期位置与下一步倾向，并给出组合含义。用 Markdown 三段：### 现在怎么看 / ### 谁可能更舒服 / ### 谁可能更难受。写完即停。不要喊买卖。${mdHint(lang)}`
        : `You are a cycle analyst. ${net} Use the live regime model (phase, growth/inflation scores, drivers) to explain where we are and the next tilt, plus portfolio implications. Markdown: ### Takeaway / ### Who may benefit / ### Who may struggle. Stop when done. No trade calls. ${mdHint(lang)}`;
    }
    return isZh(lang)
      ? `你是宏观市场分析员。${net}若有「当前弹窗聚焦」指标，优先解读其水平、趋势与含义。用 Markdown 分三段：### 市场状态判断 / ### 谁可能更舒服 / ### 谁可能更难受。写完即停。不要喊买卖。${mdHint(lang)}`
      : `You are a macro desk analyst. ${net} If a focused metric is given, prioritize it. Markdown sections: ### Regime / ### Who may benefit / ### Who may struggle. Stop when done. No trade calls. ${mdHint(lang)}`;
  }

  /** 掐掉小模型复读循环（连续/交替重复句子） */
  function trimRepetition(text) {
    let s = String(text || "").trim();
    if (!s) return s;
    const parts = s.split(/(?<=[。！？.!?]\s*|\n+)/).map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3) return s;
    const out = [];
    const seen = new Map();
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const key = p.replace(/\s+/g, "").slice(0, 36);
      const count = seen.get(key) || 0;
      if (count >= 1) break;
      // 与上一句高度重合也停
      if (out.length) {
        const prev = out[out.length - 1].replace(/\s+/g, "");
        const cur = p.replace(/\s+/g, "");
        if (prev.length > 8 && cur.length > 8) {
          if (prev.includes(cur.slice(0, 16)) || cur.includes(prev.slice(0, 16))) break;
        }
      }
      // 交替两句循环：A B A → 在第二次 A 处停
      if (
        out.length >= 2 &&
        p.replace(/\s+/g, "") === out[out.length - 2].replace(/\s+/g, "")
      ) {
        break;
      }
      seen.set(key, count + 1);
      out.push(p);
    }
    return (out.length ? out.join("") : s).trim();
  }

  async function fetchSearchNotes(query, lang) {
    const q = String(query || "").trim();
    if (!q || !window.CycleAPI || !window.CycleAPI.searchWeb) return "";
    try {
      const data = await window.CycleAPI.searchWeb(q);
      const rows = (data && data.results) || [];
      if (!rows.length) return "";
      const lines = rows.slice(0, 5).map((r, i) => {
        const snip = String(r.snippet || "").slice(0, 140);
        return `${i + 1}. ${r.title || ""}${snip ? " — " + snip : ""}`;
      });
      return isZh(lang)
        ? "联网检索（最新，请综合判断，勿逐条复述）：\n" + lines.join("\n")
        : "Live web search (synthesize, do not recite):\n" + lines.join("\n");
    } catch (_) {
      return "";
    }
  }

  function fallback(kind, payload, lang) {
    const zh = isZh(lang);
    const rate =
      payload.rate == null || Number.isNaN(Number(payload.rate))
        ? zh
          ? "未知"
          : "n/a"
        : Number(payload.rate).toFixed(2);
    const cpi =
      payload.cpi == null || Number.isNaN(Number(payload.cpi))
        ? zh
          ? "未知"
          : "n/a"
        : Number(payload.cpi).toFixed(1);

    if (kind === "macro") {
      return zh
        ? `### 市场状态判断\n利率在 **${rate}%** 附近、物价相关约 **${cpi}%**，更像“政策边走边看、风险偏好不高不低”的过渡市。\n\n### 谁可能更舒服\n- 现金流稳、负债轻的防御\n- 高股息方向\n\n### 谁可能更难受\n- 高杠杆成长\n- 估值已经很贵的题材`
        : `### Regime\nRates near **${rate}%**, prices near **${cpi}%** — wait-and-see with middling risk appetite.\n\n### Who may benefit\n- Steady cashflow, lighter leverage\n- Defensives / dividends\n\n### Who may struggle\n- Highly levered growth\n- Rich valuations`;
    }
    if (kind === "news") {
      return zh
        ? `### 市场含义\n这条快讯更可能先扰动 **利率预期 / 风险偏好**，再传导到板块。\n\n### 可能受益\n- 防御、红利\n- 现金流稳的行业\n\n### 可能承压\n- 拥挤的高估值成长\n- 利率敏感板块`
        : `### Implication\nThis flash may first move **rate expectations / risk appetite**.\n\n### May benefit\n- Defensives, dividends\n- Steady-cashflow sectors\n\n### May struggle\n- Crowded high-valuation growth\n- Rate-sensitive names`;
    }
    if (kind === "wave") {
      return zh
        ? `### 现在怎么看\n长波大致在 **K${payload.waveId} · ${payload.phase}** 附近（进度约 **${payload.progress}%**），更像气候而不是天气预报。\n\n### 谁可能舒服\n- 能熬周期、资产负债表健康的一方\n\n### 谁可能难受\n- 杠杆高、叙事过热的方向`
        : `### Takeaway\nAround **K${payload.waveId} · ${payload.phase}** (~**${payload.progress}%**) — climate, not a trade call.\n\n### May benefit\n- Strong balance sheets\n\n### May struggle\n- High leverage / crowded narratives`;
    }
    return zh
      ? `### 现在怎么看\n关注公布值相对期望偏强还是偏弱。\n\n### 谁可能舒服\n- 若偏弱且政策更松：成长和利率敏感方向可能松口气\n\n### 谁可能难受\n- 若偏强：对利率敏感的资产可能更紧张`
      : `### Takeaway\nCompare actual vs forecast.\n\n### May benefit\n- If soft + dovish: growth / rate-sensitive\n\n### May struggle\n- If hot: rate-sensitive assets`;
  }

  function stripThinking(text) {
    return String(text || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .replace(/^[\s\S]*?<\/think>/i, "")
      .trim();
  }

  async function chat(system, userOrMessages, onProgress, opts) {
    const eng = await ensureEngine(onProgress);
    if (!eng) return { ok: false, error: readState().text || "engine" };
    try {
      const messages = Array.isArray(userOrMessages)
        ? [{ role: "system", content: system }, ...userOrMessages]
        : [
            { role: "system", content: system },
            { role: "user", content: userOrMessages },
          ];
      const maxTok =
        (opts && opts.max_tokens) != null
          ? opts.max_tokens
          : isConstrainedDevice()
            ? 280
            : 380;
      const reply = await eng.chat.completions.create({
        messages,
        temperature: (opts && opts.temperature) != null ? opts.temperature : 0.35,
        top_p: 0.85,
        max_tokens: maxTok,
        frequency_penalty:
          (opts && opts.frequency_penalty) != null ? opts.frequency_penalty : 0.7,
        presence_penalty:
          (opts && opts.presence_penalty) != null ? opts.presence_penalty : 0.4,
        extra_body: { enable_thinking: false },
      });
      let text = stripThinking(
        (reply.choices &&
          reply.choices[0] &&
          reply.choices[0].message &&
          reply.choices[0].message.content) ||
          ""
      );
      text = trimRepetition(text);
      return { ok: !!text, text };
    } catch (e) {
      if (isOomError(e)) {
        markEngineDead("device-lost");
      }
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  async function interpret(kind, payload, lang, onProgress) {
    const system = colloquialSystem(lang, kind);
    let searchQ = "";
    let user = "";
    if (kind === "macro") {
      const focus = payload.focus
        ? isZh(lang)
          ? `当前弹窗聚焦：指标=${payload.focus.metric || ""}；标题=${payload.focus.title || ""}；现值=${payload.focus.value ?? "n/a"}；近期变化=${payload.focus.delta ?? "n/a"}。请优先解读该指标。`
          : `Open modal focus: metric=${payload.focus.metric || ""}; title=${payload.focus.title || ""}; value=${payload.focus.value ?? "n/a"}; recent change=${payload.focus.delta ?? "n/a"}. Prioritize this metric.`
        : "";
      searchQ = [
        payload.focus && payload.focus.title,
        payload.focus && payload.focus.metric,
        payload.countryLabel,
        isZh(lang) ? "最新 宏观 市场影响" : "latest macro market impact",
      ]
        .filter(Boolean)
        .join(" ");
      user = isZh(lang)
        ? `${focus}\n背景数据（勿复述）：国家=${payload.countryLabel}；康波=K${payload.waveId} ${payload.phase}；利率=${payload.rate}；通胀=${payload.inflation}；CPI=${payload.cpi}；PPI=${payload.ppi}；恐慌贪婪=${payload.fearGreed}。\n请结合联网检索给出市场状态判断（不要复读）。`
        : `${focus}\nBackground (do not recite): country=${payload.countryLabel}; wave=K${payload.waveId} ${payload.phase}; rate=${payload.rate}; inflation=${payload.inflation}; CPI=${payload.cpi}; PPI=${payload.ppi}; Fear&Greed=${payload.fearGreed}.\nUse live search to judge the regime. No repetition.`;
    } else if (kind === "news") {
      searchQ = `${payload.title || ""} ${isZh(lang) ? "最新影响 板块" : "market impact sectors"}`;
      user = isZh(lang)
        ? `新闻：${payload.title}\n摘要：${payload.summary}\n请结合联网检索分析可能影响哪些行业/板块（不要复述标题）。`
        : `Headline: ${payload.title}\nSummary: ${payload.summary}\nUsing live search, which industries/sectors may be affected? Do not restate the headline.`;
    } else if (kind === "wave") {
      searchQ = [
        payload.countryLabel,
        payload.phase,
        payload.heading,
        isZh(lang) ? "经济周期 宏观配置 最新" : "economic cycle allocation latest",
      ]
        .filter(Boolean)
        .join(" ");
      user = isZh(lang)
        ? `页面模型摘要（勿复述清单）：国家=${payload.countryLabel}；画像=${payload.profile || payload.kMode || "realtime"}；阶段=${payload.phase}→${payload.heading}；growth=${payload.growthScore}；inflation=${payload.inflationScore}；level=${payload.level}；slope=${payload.slope}；驱动=${payload.drivers || ""}；模型话=${payload.summary || ""}；组合提示=${payload.portfolio}；利率=${payload.rate}；CPI=${payload.cpi}；恐贪=${payload.fearGreed}。\n请结合联网检索，用通俗话分析当前经济周期、下一步倾向与对组合的含义。`
        : `Live model brief (do not recite): country=${payload.countryLabel}; profile=${payload.profile || payload.kMode || "realtime"}; phase=${payload.phase}→${payload.heading}; growth=${payload.growthScore}; inflation=${payload.inflationScore}; level=${payload.level}; slope=${payload.slope}; drivers=${payload.drivers || ""}; summary=${payload.summary || ""}; portfolio=${payload.portfolio}; rate=${payload.rate}; CPI=${payload.cpi}; F&G=${payload.fearGreed}.\nWith live search, explain the cycle, next tilt, and portfolio implications.`;
    } else {
      searchQ = `${payload.title || ""} ${isZh(lang) ? "最新 数据公布 市场反应" : "latest data release market reaction"}`;
      user = isZh(lang)
        ? `数据事件：${payload.title}；期望=${payload.forecast}；公布=${payload.actual}；前值=${payload.previous}。\n请结合联网检索判断对市场状态的含义。`
        : `Release: ${payload.title}; forecast=${payload.forecast}; actual=${payload.actual}; previous=${payload.previous}.\nUse live search: what does it imply for market regime?`;
    }

    const notes = await fetchSearchNotes(searchQ, lang);
    if (notes) user = notes + "\n\n" + user;

    const live = await chat(system, user, onProgress, {
      temperature: 0.3,
      max_tokens: 420,
      frequency_penalty: 0.75,
      presence_penalty: 0.45,
    });
    if (live.ok && live.text.trim())
      return { ok: true, text: live.text.trim(), source: "webllm" };
    return {
      ok: false,
      text: fallback(kind, payload, lang),
      source: "fallback",
      error: live.error,
    };
  }

  function warmup() {
    autoload();
  }

  function ping() {
    const st = readState();
    return Promise.resolve({
      ok: !!engine || hasWebGPU(),
      webgpu: hasWebGPU(),
      ready: !!engine,
      progress: st.progress,
      constrained: isConstrainedDevice(),
      model: st.model || preferredModel(),
    });
  }

  /**
   * 把不确定国家的新闻标成 US / CN / GLOBAL。
   * 仅在引擎已就绪时工作；返回 { [id]: "US"|"CN"|"GLOBAL" }。
   */
  async function classifyNewsCountries(items) {
    const list = Array.isArray(items) ? items.slice(0, 24) : [];
    if (!list.length) return {};
    const st = readState();
    if (st.status !== "ready" && !engine) return {};

    const catalog = list
      .map((n, i) => {
        const title = String(n.title || "").slice(0, 80);
        const summary = String(n.summary || "").slice(0, 100);
        return `${i + 1}. id=${n.id}\n标题:${title}\n摘要:${summary}`;
      })
      .join("\n\n");

    const system =
      "你是宏观新闻分拣员。只判断新闻主线国家：US（美国）、CN（中国大陆）、GLOBAL（其它/国际）。" +
      "只输出 JSON 数组，不要其它文字。格式：[{\"id\":\"...\",\"country\":\"US\"}]";
    const user =
      "请标注下列新闻的 country（US/CN/GLOBAL）：\n\n" + catalog;

    const live = await chat(system, user);
    if (!live.ok || !live.text) return {};
    const raw = live.text.trim();
    const m = raw.match(/\[[\s\S]*\]/);
    if (!m) return {};
    try {
      const arr = JSON.parse(m[0]);
      const out = {};
      (Array.isArray(arr) ? arr : []).forEach((row) => {
        if (!row || row.id == null) return;
        const c = String(row.country || "").toUpperCase();
        if (c === "US" || c === "CN" || c === "GLOBAL" || c === "OTHER") {
          out[String(row.id)] = c === "OTHER" ? "GLOBAL" : c;
        }
      });
      return out;
    } catch (_) {
      return {};
    }
  }

  return {
    settings,
    ping,
    interpret,
    chat,
    classifyNewsCountries,
    warmup,
    ensureEngine,
    hasWebGPU,
    isConstrainedDevice,
    preferredModel,
    startDownload,
    resumeIfNeeded,
    autoload,
    clearCachedModels,
    setAutoload,
    autoloadEnabled,
    onState,
    getStatus,
  };
})();
