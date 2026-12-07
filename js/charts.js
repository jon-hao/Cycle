window.CycleCharts = (function () {
  function themeColor(name, fallback) {
    return (
      getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
      fallback
    );
  }

  function formatTickLabel(raw) {
    const s = String(raw);
    if (/^\d{4}$/.test(s)) return s;
    if (/^\d{4}[-.]\d{2}/.test(s)) return s.slice(0, 7).replace("-", ".");
    if (s.length > 7) return s.slice(0, 7).replace("-", ".");
    return s.replace("-", ".");
  }

  /** 均匀选取横轴刻度下标，首尾必含，中间留白 */
  function pickXTicks(n, target) {
    if (n <= 1) return [0];
    const want = Math.max(2, Math.min(target || 5, n));
    if (n <= want) return Array.from({ length: n }, (_, i) => i);
    const idxs = [];
    for (let k = 0; k < want; k++) {
      idxs.push(Math.round((k * (n - 1)) / (want - 1)));
    }
    return [...new Set(idxs)];
  }

  function yearKeyOf(d) {
    const s = String(d || "");
    const m = s.match(/^(\d{4})/);
    return m ? m[1] : s.slice(0, 4);
  }

  /**
   * 把叠加序列按主序列年份对齐（年内取最后点）。
   * 默认不向前填充：避免只有一两年数据时铺成贴顶水平线。
   */
  function alignOverlayToMain(mainPoints, overlayPoints, forwardFill) {
    if (!mainPoints || !mainPoints.length) return [];
    if (!overlayPoints || !overlayPoints.length) {
      return mainPoints.map(() => null);
    }
    const byY = new Map();
    overlayPoints.forEach((p) => {
      if (p == null || p.v == null || Number.isNaN(Number(p.v))) return;
      byY.set(yearKeyOf(p.d), Number(p.v));
    });
    let last = null;
    let started = false;
    return mainPoints.map((p) => {
      const k = yearKeyOf(p.d);
      if (byY.has(k)) {
        last = byY.get(k);
        started = true;
        return last;
      }
      if (forwardFill && started && last != null) return last;
      return null;
    });
  }

  /** 拟合对数线性趋势 logP = a + b·i；返回 {a,b} 或 null */
  function fitLogTrend(aligned) {
    const xs = [];
    const ys = [];
    (aligned || []).forEach((v, i) => {
      const n = Number(v);
      if (v == null || Number.isNaN(n) || n <= 0) return;
      xs.push(i);
      ys.push(Math.log(n));
    });
    if (ys.length < 3) return null;
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumXY = 0;
    for (let k = 0; k < ys.length; k++) {
      sumX += xs[k];
      sumY += ys[k];
      sumXX += xs[k] * xs[k];
      sumXY += xs[k] * ys[k];
    }
    const n = ys.length;
    const den = n * sumXX - sumX * sumX || 1;
    const b = (n * sumXY - sumX * sumY) / den;
    const a = (sumY - b * sumX) / n;
    return { a, b };
  }

  /** 对数线性去趋势残差 */
  function detrendLogAligned(aligned) {
    const fit = fitLogTrend(aligned);
    if (!fit) return (aligned || []).slice();
    return (aligned || []).map((v, i) => {
      const num = Number(v);
      if (v == null || Number.isNaN(num) || num <= 0) return null;
      return Math.log(num) - (fit.a + fit.b * i);
    });
  }

  /** 长期上涨斜坡（还原到价格空间） */
  function logTrendPriceAligned(aligned) {
    const fit = fitLogTrend(aligned);
    if (!fit) return (aligned || []).map(() => null);
    return (aligned || []).map((v, i) => {
      const num = Number(v);
      if (v == null || Number.isNaN(num) || num <= 0) return null;
      return Math.exp(fit.a + fit.b * i);
    });
  }

  function lineChart(canvas, points, opts) {
    const o = Object.assign(
      {
        color: themeColor("--accent-2", "#3d8bfd"),
        padL: 48,
        padR: 16,
        padT: 28,
        padB: 36,
        blinkAt: null,
        xUnit: "",
        yUnit: "",
        xTicks: 5,
        overlay: null,
      },
      opts || {}
    );
    if (o.pad != null) {
      o.padL = o.padL || o.pad;
      o.padR = o.padR || o.pad / 2;
      o.padT = o.padT || o.pad;
      o.padB = o.padB || o.pad;
    }
    if (!points || !points.length) return { destroy() {} };

    let blinkIdx = points.length - 1;
    if (o.blinkAt != null) {
      const want = String(o.blinkAt);
      const found = points.findIndex((p) => String(p.d) === want);
      if (found >= 0) blinkIdx = found;
    }

    const state = { idx: blinkIdx, points, o, t0: performance.now() };
    const ctx = canvas.getContext("2d");
    let raf = 0;

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 320;
      const h = canvas.clientHeight || 220;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const vals = points.map((p) => p.v);
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const span = max - min || 1;
      const padL = o.padL;
      const padR = o.padR;
      const padT = o.padT;
      const padB = o.padB;
      const iw = w - padL - padR;
      const ih = h - padT - padB;
      const ink = themeColor("--ink", "#111");
      const muted = themeColor("--muted", "#888");
      const line = themeColor("--line", "#ccc");
      const yAt = (v) => padT + ih - ((v - min) / span) * ih;
      const crossesZero = min < 0 && max > 0;
      const ov = o.overlay;
      const ovRawAligned =
        ov && ov.points && ov.points.length
          ? alignOverlayToMain(points, ov.points, false)
          : null;
      const ovMode = (ov && ov.mode) || "minmax";
      // 趋势线基于「有报价的年份」拟合，再对齐回主轴
      let ovTrendAligned = null;
      if (ovRawAligned && (ovMode === "priceTrend" || ovMode === "detrend")) {
        const sampled = ovRawAligned.filter((v) => v != null && Number(v) > 0);
        if (sampled.length >= 3) {
          ovTrendAligned = logTrendPriceAligned(ovRawAligned);
        }
      }
      const ovAligned =
        ovRawAligned && ovMode === "detrend"
          ? detrendLogAligned(ovRawAligned)
          : ovRawAligned;
      const ovScaleSrc =
        ovMode === "priceTrend" && ovTrendAligned
          ? []
              .concat(ovAligned || [])
              .concat(ovTrendAligned || [])
              .filter((v) => v != null && !Number.isNaN(v))
          : ovAligned
            ? ovAligned.filter((v) => v != null && !Number.isNaN(v))
            : [];
      const ovVals = ovScaleSrc;
      const ovMin = ovVals.length ? Math.min(...ovVals) : 0;
      const ovMax = ovVals.length ? Math.max(...ovVals) : 1;
      // 价格几乎不变时，把线放到图高 70% 处，避免贴顶看不见
      const ovFlat = !(ovMax - ovMin > Math.max(1e-9, Math.abs(ovMax) * 1e-9));
      const yOv = (v) => {
        if (ovFlat) return padT + ih * 0.3;
        return padT + ih - ((v - ovMin) / (ovMax - ovMin)) * ih;
      };

      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = padT + (ih * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      }

      // 数据线穿越 0 时才高亮基准线；全程在 0 以上/以下则不加
      if (crossesZero) {
        const y0 = yAt(0);
        ctx.beginPath();
        ctx.moveTo(padL, y0);
        ctx.lineTo(w - padR, y0);
        ctx.strokeStyle = ink;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1;
        ctx.fillStyle = ink;
        ctx.font = "11px 'Microsoft YaHei', sans-serif";
        ctx.textAlign = "right";
        ctx.fillText("0", padL - 6, y0 + 4);
      }

      const xy = points.map((p, i) => ({
        x: padL + (iw * i) / Math.max(1, points.length - 1),
        y: yAt(p.v),
        p,
      }));

      ctx.beginPath();
      xy.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
      ctx.strokeStyle = o.color;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.lineTo(xy[xy.length - 1].x, padT + ih);
      ctx.lineTo(xy[0].x, padT + ih);
      ctx.closePath();
      if (o.color.startsWith("#")) {
        ctx.fillStyle = o.color + "24";
      } else {
        ctx.fillStyle = o.color.replace(")", ",0.14)").replace("rgb", "rgba");
      }
      ctx.fill();

      // 权益叠加：独立纵轴；priceTrend 时另画长期上涨斜坡
      function strokeAligned(arr, style) {
        if (!arr) return;
        const ok = arr.filter((v) => v != null && !Number.isNaN(v));
        if (ok.length < 2) return;
        ctx.beginPath();
        let started = false;
        arr.forEach((v, i) => {
          if (v == null || Number.isNaN(v)) {
            started = false;
            return;
          }
          const x = padL + (iw * i) / Math.max(1, points.length - 1);
          const y = yOv(v);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        });
        ctx.strokeStyle = style.color;
        ctx.lineWidth = style.width;
        ctx.setLineDash(style.dash || []);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (ovAligned && ovVals.length >= 2) {
        strokeAligned(ovAligned, {
          color: (ov && ov.color) || "#111827",
          width: 2,
          dash: [6, 4],
        });
      } else if (ovAligned && ovVals.length === 1) {
        // 只有一个点也标出来，避免「有读数无线」
        const idx = ovAligned.findIndex((v) => v != null);
        if (idx >= 0) {
          const x = padL + (iw * idx) / Math.max(1, points.length - 1);
          ctx.beginPath();
          ctx.arc(x, yOv(ovAligned[idx]), 3.5, 0, Math.PI * 2);
          ctx.fillStyle = (ov && ov.color) || "#111827";
          ctx.fill();
        }
      }
      if (
        ovMode === "priceTrend" &&
        ovTrendAligned &&
        ovTrendAligned.filter((v) => v != null).length >= 2
      ) {
        strokeAligned(ovTrendAligned, {
          color: (ov && ov.trendColor) || "#ea580c",
          width: 1.6,
          dash: [2, 3],
        });
      }

      if (o.blinkAt != null && xy[blinkIdx]) {
        const pulse =
          0.35 + 0.65 * (0.5 + 0.5 * Math.sin((performance.now() - state.t0) / 280));
        const b = xy[blinkIdx];
        ctx.beginPath();
        ctx.arc(b.x, b.y, 10 + pulse * 6, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(228, 87, 46, ${pulse * 0.45})`;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = themeColor("--accent", "#e4572e");
        ctx.fill();
      }

      const i = Math.max(0, Math.min(points.length - 1, state.idx));
      const cur = xy[i];
      ctx.beginPath();
      ctx.moveTo(cur.x, padT);
      ctx.lineTo(cur.x, padT + ih);
      ctx.strokeStyle = muted;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = o.color;
      ctx.fill();
      if (ovAligned && ovAligned[i] != null) {
        ctx.beginPath();
        ctx.arc(cur.x, yOv(ovAligned[i]), 4, 0, Math.PI * 2);
        ctx.fillStyle = (ov && ov.color) || "#6b7280";
        ctx.fill();
      }

      // 顶部读数
      ctx.fillStyle = ink;
      ctx.font = "12px 'Microsoft YaHei', sans-serif";
      ctx.textAlign = "left";
      const yUnit = o.yUnit || "";
      let readout = `${formatTickLabel(cur.p.d)}  ·  ${cur.p.v.toFixed(2)}${yUnit}`;
      if (ovAligned && ovAligned[i] != null) {
        const lab = (ov && ov.label) || "";
        if (ovMode === "detrend") {
          const resid = Number(ovAligned[i]);
          const sign = resid > 0 ? "+" : "";
          const raw =
            ovRawAligned && ovRawAligned[i] != null
              ? ` · ${Math.round(Number(ovRawAligned[i]))}`
              : "";
          readout += `  ·  ${lab ? lab + " " : ""}${sign}${resid.toFixed(2)}${raw}`;
        } else {
          const px =
            ovMode === "priceTrend" && ovRawAligned && ovRawAligned[i] != null
              ? ovRawAligned[i]
              : ovAligned[i];
          readout += `  ·  ${lab ? lab + " " : ""}${Math.round(Number(px))}`;
        }
      }
      ctx.fillText(readout, padL, 16);

      // Y 轴刻度 + 单位
      ctx.fillStyle = muted;
      ctx.font = "11px 'Microsoft YaHei', sans-serif";
      ctx.textAlign = "right";
      for (let g = 0; g <= 4; g++) {
        const val = max - (span * g) / 4;
        const y = padT + (ih * g) / 4;
        ctx.fillText(val.toFixed(1) + yUnit, padL - 6, y + 4);
      }
      if (o.yUnit) {
        ctx.textAlign = "left";
        ctx.fillText(o.yUnit, 4, padT - 8);
      }

      // X 轴刻度 + 单位
      const ticks = pickXTicks(points.length, o.xTicks);
      ctx.textAlign = "center";
      ctx.fillStyle = muted;
      ticks.forEach((ti) => {
        const pt = xy[ti];
        if (!pt) return;
        ctx.beginPath();
        ctx.moveTo(pt.x, padT + ih);
        ctx.lineTo(pt.x, padT + ih + 4);
        ctx.strokeStyle = line;
        ctx.stroke();
        ctx.fillText(formatTickLabel(pt.p.d), pt.x, padT + ih + 16);
      });
      if (o.xUnit) {
        ctx.textAlign = "right";
        ctx.fillText(o.xUnit, w - padR, h - 6);
      }
    }

    function posToIndex(clientX) {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const padL = o.padL;
      const padR = o.padR;
      const iw = w - padL - padR;
      const x = clientX - rect.left;
      const t = (x - padL) / Math.max(1, iw);
      return Math.round(Math.max(0, Math.min(1, t)) * (points.length - 1));
    }

    function onMove(e) {
      const x = e.touches ? e.touches[0].clientX : e.clientX;
      state.idx = posToIndex(x);
      draw();
      if (e.cancelable) e.preventDefault();
    }

    canvas.style.touchAction = "none";
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("touchmove", onMove, { passive: false });
    canvas.addEventListener("touchstart", onMove, { passive: false });

    function loop() {
      draw();
      if (o.blinkAt != null) raf = requestAnimationFrame(loop);
    }
    loop();
    window.addEventListener("resize", draw);

    return {
      destroy() {
        cancelAnimationFrame(raf);
        canvas.removeEventListener("mousemove", onMove);
        canvas.removeEventListener("touchmove", onMove);
        canvas.removeEventListener("touchstart", onMove);
        window.removeEventListener("resize", draw);
      },
    };
  }

  function kondratievQuadrant(svg, model) {
    const ns = "http://www.w3.org/2000/svg";
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const w = 380;
    const h = 380;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const cx = w / 2;
    const cy = h / 2;
    const r = 124;

    function el(name, attrs, text) {
      const n = document.createElementNS(ns, name);
      Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
      if (text != null) n.textContent = text;
      svg.appendChild(n);
      return n;
    }

    el("defs", {});
    const defs = svg.querySelector("defs");
    const grad = document.createElementNS(ns, "radialGradient");
    grad.setAttribute("id", "kGlow");
    grad.innerHTML =
      '<stop offset="0%" stop-color="var(--brand)" stop-opacity="0.25"/><stop offset="100%" stop-color="var(--brand)" stop-opacity="0"/>';
    defs.appendChild(grad);

    el("circle", { cx, cy, r: r + 18, fill: "url(#kGlow)" });
    el("circle", {
      cx,
      cy,
      r,
      fill: "var(--card)",
      stroke: "var(--line)",
      "stroke-width": "1.5",
    });

    // quadrants soft fills
    const quads = [
      { d: `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx + r} ${cy} Z`, f: "rgba(61,206,160,0.08)" },
      { d: `M ${cx} ${cy} L ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx} ${cy - r} Z`, f: "rgba(61,139,253,0.08)" },
      { d: `M ${cx} ${cy} L ${cx} ${cy + r} A ${r} ${r} 0 0 1 ${cx - r} ${cy} Z`, f: "rgba(255,122,89,0.08)" },
      { d: `M ${cx} ${cy} L ${cx + r} ${cy} A ${r} ${r} 0 0 1 ${cx} ${cy + r} Z`, f: "rgba(155,120,255,0.08)" },
    ];
    quads.forEach((q) => el("path", { d: q.d, fill: q.f }));

    el("line", { x1: cx - r, y1: cy, x2: cx + r, y2: cy, stroke: "var(--line)" });
    el("line", { x1: cx, y1: cy - r, x2: cx, y2: cy + r, stroke: "var(--line)" });

    // 坐标轴四向：右扩张 / 左收缩 / 上升温 / 下降温（示意，非独立计量轴）
    const axisPad = 18;
    const axisStyle = {
      "font-size": "11",
      "font-weight": "600",
      fill: "var(--muted)",
      "font-family": "Microsoft YaHei, sans-serif",
      "dominant-baseline": "middle",
    };
    el("text", Object.assign({}, axisStyle, {
      x: cx + r + axisPad,
      y: cy,
      "text-anchor": "start",
    }), window.t("axisExpand"));
    el("text", Object.assign({}, axisStyle, {
      x: cx - r - axisPad,
      y: cy,
      "text-anchor": "end",
    }), window.t("axisContract"));
    el("text", Object.assign({}, axisStyle, {
      x: cx,
      y: cy - r - axisPad,
      "text-anchor": "middle",
    }), window.t("axisWarm"));
    el("text", Object.assign({}, axisStyle, {
      x: cx,
      y: cy + r + axisPad,
      "text-anchor": "middle",
    }), window.t("axisCool"));

    // 象限文案贴边，避免与落点重叠：右上复苏 → 左上繁荣 → 左下滞胀 → 右下萧条
    const labelR = r * 0.72;
    const phaseLabels = [
      { key: "spring", x: cx + labelR * 0.72, y: cy - labelR * 0.72, color: "#1f8a5b" },
      { key: "summer", x: cx - labelR * 0.72, y: cy - labelR * 0.72, color: "#1a5fbf" },
      { key: "autumn", x: cx - labelR * 0.72, y: cy + labelR * 0.72, color: "#c0392b" },
      { key: "winter", x: cx + labelR * 0.72, y: cy + labelR * 0.72, color: "#6b4fd8" },
    ];
    phaseLabels.forEach((L) => {
      const text =
        (window.CycleKondratiev && window.CycleKondratiev.phaseLabel
          ? window.CycleKondratiev.phaseLabel(L.key)
          : window.t(L.key + "Short")) || window.t(L.key);
      el(
        "text",
        {
          x: L.x,
          y: L.y,
          "text-anchor": "middle",
          "dominant-baseline": "middle",
          "font-size": "14",
          "font-weight": "700",
          fill: L.color,
          "font-family": "Microsoft YaHei, sans-serif",
        },
        text
      );
    });

    // model.x/y：+x 右、+y 上（与标签一致）
    const px = cx + model.x * r * 0.88;
    const py = cy - model.y * r * 0.88;
    el("circle", { cx: px, cy: py, r: 16, class: "pulse-ring", fill: "var(--accent)", opacity: "0.35" });
    el("circle", { cx: px, cy: py, r: 7, fill: "var(--accent)" });
    el("circle", { cx: px, cy: py, r: 3, fill: "#fff" });

    // direction arrow
    const ang = Math.atan2(-model.dy, model.dx);
    const len = 28;
    const ax = px + Math.cos(ang) * 14;
    const ay = py + Math.sin(ang) * 14;
    const bx = ax + Math.cos(ang) * len;
    const by = ay + Math.sin(ang) * len;
    el("line", {
      x1: ax,
      y1: ay,
      x2: bx,
      y2: by,
      stroke: "var(--accent)",
      "stroke-width": "3",
      "stroke-linecap": "round",
    });
    const left = ang + Math.PI * 0.8;
    const right = ang - Math.PI * 0.8;
    el("path", {
      d: `M ${bx} ${by} L ${bx + Math.cos(left) * 10} ${by + Math.sin(left) * 10} L ${bx + Math.cos(right) * 10} ${by + Math.sin(right) * 10} Z`,
      fill: "var(--accent)",
    });
  }

  /**
   * 恐惧贪婪上半圆仪表：4 段（极度恐慌 / 恐慌 / 贪婪 / 极度贪婪）
   * 角度：180°(左) → 0°(右)，经顶部；trend -1/0/+1
   */
  function fearGreedGauge(svg, value, trend) {
    const ns = "http://www.w3.org/2000/svg";
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const w = 340;
    const h = 210;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const cx = w / 2;
    const cy = 148;
    const r = 108;
    const strokeW = 20;

    function el(name, attrs, text) {
      const n = document.createElementNS(ns, name);
      Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
      if (text != null) n.textContent = text;
      svg.appendChild(n);
      return n;
    }

    // 数学角：0° 右、90° 上、180° 左；SVG y 向下故用 cy - sin
    function pt(deg, rr) {
      const rad = (deg * Math.PI) / 180;
      return [cx + rr * Math.cos(rad), cy - rr * Math.sin(rad)];
    }

    function arc(degFrom, degTo, rr) {
      const [x0, y0] = pt(degFrom, rr);
      const [x1, y1] = pt(degTo, rr);
      // 从左到右沿上半圆：deg 递减，sweep=1
      return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rr} ${rr} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
    }

    function degOf(v) {
      return 180 - (Math.max(0, Math.min(100, v)) / 100) * 180;
    }

    // 红 / 黄 / 绿 / 深绿
    const STAGE_COLORS = {
      fgExtremeFear: "#c0392b",
      fgFear: "#e6b422",
      fgGreed: "#27ae60",
      fgExtremeGreed: "#1e8449",
    };
    const segments = [
      { from: 180, to: 135, color: STAGE_COLORS.fgExtremeFear, key: "fgExtremeFear" },
      { from: 135, to: 90, color: STAGE_COLORS.fgFear, key: "fgFear" },
      { from: 90, to: 45, color: STAGE_COLORS.fgGreed, key: "fgGreed" },
      { from: 45, to: 0, color: STAGE_COLORS.fgExtremeGreed, key: "fgExtremeGreed" },
    ];

    function stageKeyOf(val) {
      if (val < 25) return "fgExtremeFear";
      if (val < 50) return "fgFear";
      if (val < 75) return "fgGreed";
      return "fgExtremeGreed";
    }

    segments.forEach((s) => {
      el("path", {
        d: arc(s.from, s.to, r),
        fill: "none",
        stroke: s.color,
        "stroke-width": String(strokeW),
        "stroke-linecap": "butt",
      });
    });

    // 标签放在弧内侧，避免重叠
    [
      { deg: 157, key: "fgExtremeFear" },
      { deg: 112, key: "fgFear" },
      { deg: 68, key: "fgGreed" },
      { deg: 23, key: "fgExtremeGreed" },
    ].forEach((L) => {
      const [x, y] = pt(L.deg, r - 34);
      el(
        "text",
        {
          x: x.toFixed(1),
          y: y.toFixed(1),
          "text-anchor": "middle",
          "dominant-baseline": "middle",
          "font-size": "10",
          fill: "var(--muted)",
          "font-family": "Microsoft YaHei, sans-serif",
        },
        window.t(L.key)
      );
    });

    const v = value == null ? 50 : Number(value);
    const needleDeg = degOf(v);
    const [nx, ny] = pt(needleDeg, r - 26);
    el("line", {
      x1: cx,
      y1: cy,
      x2: nx.toFixed(1),
      y2: ny.toFixed(1),
      stroke: "var(--ink)",
      "stroke-width": "3",
      "stroke-linecap": "round",
    });
    el("circle", { cx, cy, r: 7, fill: "var(--ink)" });
    el("circle", { cx: nx.toFixed(1), cy: ny.toFixed(1), r: 5, fill: "var(--accent)" });

    const numColor = STAGE_COLORS[stageKeyOf(v)];
    el(
      "text",
      {
        x: cx,
        y: cy - 36,
        "text-anchor": "middle",
        "font-size": "30",
        "font-weight": "700",
        fill: numColor,
        "font-family": "Microsoft YaHei, sans-serif",
      },
      String(Math.round(v))
    );

    const tr = trend || 0;
    const trendY = cy + 28;
    if (tr !== 0) {
      const dir = tr > 0 ? 1 : -1;
      const tipX = cx + dir * 52;
      const baseX = cx + dir * 14;
      const col = dir > 0 ? "#27ae60" : "#c0392b";
      el("line", {
        x1: baseX,
        y1: trendY,
        x2: tipX,
        y2: trendY,
        stroke: col,
        "stroke-width": "3",
        "stroke-linecap": "round",
      });
      el("path", {
        d: `M ${tipX} ${trendY} L ${tipX - dir * 10} ${trendY - 6} L ${tipX - dir * 10} ${trendY + 6} Z`,
        fill: col,
      });
      el(
        "text",
        {
          x: cx,
          y: trendY + 22,
          "text-anchor": "middle",
          "font-size": "12",
          fill: "var(--muted)",
          "font-family": "Microsoft YaHei, sans-serif",
        },
        dir > 0 ? window.t("fgTrendGreed") : window.t("fgTrendFear")
      );
    } else {
      el(
        "text",
        {
          x: cx,
          y: trendY + 16,
          "text-anchor": "middle",
          "font-size": "12",
          fill: "var(--muted)",
          "font-family": "Microsoft YaHei, sans-serif",
        },
        window.t("fgTrendFlat")
      );
    }
  }

  /** 多序列折线；legend=false 时由外部 HTML 画图例；支持触控/鼠标 scrub */
  function multiLineChart(canvas, seriesList, opts) {
    const o = Object.assign(
      {
        padL: 44,
        padR: 14,
        padT: 22,
        padB: 36,
        xTicks: 5,
        normalize: true,
        markers: [],
        bands: [],
        legend: false,
        interactive: true,
      },
      opts || {}
    );
    const list = (seriesList || []).filter((s) => s && s.points && s.points.length);
    if (!list.length) return { destroy() {} };

    function normalize(points) {
      if (!o.normalize || !points.length) return points.slice();
      const base = points[0].v;
      if (!base) return points.map((p) => ({ d: p.d, v: p.v }));
      return points.map((p) => ({ d: p.d, v: (p.v / base) * 100 }));
    }

    const prepared = list.map((s, i) => ({
      label: s.label || s.id || String(i),
      color:
        s.color ||
        ["#0f6e56", "#3d8bfd", "#e4572e", "#b08900", "#7c5cbf", "#2a9d8f"][i % 6],
      points: normalize(s.points),
    }));

    const mainLen = Math.max(...prepared.map((s) => s.points.length));
    const ctx = canvas.getContext("2d");
    let raf = 0;
    let destroyed = false;
    const state = { idx: Math.max(0, mainLen - 1) };

    function draw() {
      if (destroyed) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 320;
      const h = canvas.clientHeight || 220;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const allVals = prepared.flatMap((s) => s.points.map((p) => p.v));
      const min = Math.min(...allVals);
      const max = Math.max(...allVals);
      const span = max - min || 1;
      const padL = o.padL;
      const padR = o.padR;
      const padT = o.padT;
      const padB = o.padB;
      const iw = w - padL - padR;
      const ih = h - padT - padB;
      const ink = themeColor("--ink", "#111");
      const muted = themeColor("--muted", "#888");
      const line = themeColor("--line", "#ccc");
      const yAt = (v) => padT + ih - ((v - min) / span) * ih;

      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = padT + (ih * i) / 4;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(w - padR, y);
        ctx.stroke();
      }

      const n = mainLen;
      const xAtIdx = (idx) =>
        padL + (iw * Math.max(0, Math.min(n - 1, idx))) / Math.max(1, n - 1);

      (o.bands || []).forEach((b) => {
        if (!b || (b.fromIdx == null && !b.toNow)) return;
        const fromIdx = b.fromIdx == null ? 0 : b.fromIdx;
        // 「至今」顶到当前图最右（与最长序列终点对齐）
        const toIdx = b.toNow ? n - 1 : b.toIdx;
        if (toIdx == null) return;
        const x0 = xAtIdx(Math.min(fromIdx, toIdx));
        const x1 = xAtIdx(Math.max(fromIdx, toIdx));
        if (x1 - x0 < 1) return;
        const y0 = padT + 0.5;
        const bw = Math.max(1, x1 - x0);
        const bh = Math.max(1, ih - 1);
        if (b.fill !== false && b.color) {
          ctx.fillStyle = b.color;
          ctx.fillRect(x0, padT, x1 - x0, ih);
        }
        const stroke = b.border || b.solid || themeColor("--accent", "#e4572e");
        ctx.strokeStyle = stroke;
        ctx.lineWidth = b.lineWidth || 1.6;
        ctx.setLineDash(
          Array.isArray(b.dash) ? b.dash : b.dashed === false ? [] : [6, 4]
        );
        ctx.strokeRect(x0 + 0.5, y0, Math.max(1, bw - 1), bh);
        ctx.setLineDash([]);
      });

      prepared.forEach((s) => {
        const pts = s.points;
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = padL + (iw * i) / Math.max(1, pts.length - 1);
          const y = yAt(p.v);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      });

      (o.markers || []).forEach((m) => {
        if (!m || m.idx == null) return;
        const x = padL + (iw * m.idx) / Math.max(1, n - 1);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + ih);
        ctx.strokeStyle = themeColor("--accent", "#e4572e");
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
        if (m.label) {
          ctx.fillStyle = themeColor("--accent", "#e4572e");
          ctx.font = "10px 'Microsoft YaHei', sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(String(m.label).slice(0, 12), x, padT + 10);
        }
      });

      ctx.fillStyle = muted;
      ctx.font = "11px 'Microsoft YaHei', sans-serif";
      ctx.textAlign = "right";
      for (let g = 0; g <= 4; g++) {
        const val = max - (span * g) / 4;
        const y = padT + (ih * g) / 4;
        ctx.fillText(val.toFixed(o.normalize ? 0 : 1), padL - 6, y + 4);
      }

      const main = prepared[0];
      if (main && main.points.length) {
        const ticks = pickXTicks(main.points.length, o.xTicks);
        ctx.textAlign = "center";
        ticks.forEach((ti) => {
          const p = main.points[ti];
          if (!p) return;
          const x = padL + (iw * ti) / Math.max(1, main.points.length - 1);
          ctx.fillText(formatTickLabel(p.d), x, padT + ih + 16);
        });
      }

      if (o.legend) {
        let lx = padL;
        let ly = 14;
        ctx.font = "11px 'Microsoft YaHei', sans-serif";
        ctx.textAlign = "left";
        prepared.forEach((s) => {
          const lab = String(s.label).slice(0, 10);
          const need = ctx.measureText(lab).width + 28;
          if (lx + need > w - padR && lx > padL) {
            lx = padL;
            ly += 14;
          }
          ctx.fillStyle = s.color;
          ctx.fillRect(lx, ly - 7, 10, 3);
          ctx.fillStyle = ink;
          ctx.fillText(lab, lx + 14, ly);
          lx += need;
        });
      }

      if (o.interactive && main && main.points.length) {
        const i = Math.max(0, Math.min(main.points.length - 1, state.idx));
        const x = padL + (iw * i) / Math.max(1, main.points.length - 1);
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + ih);
        ctx.strokeStyle = muted;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        prepared.forEach((s) => {
          const pi = Math.min(i, s.points.length - 1);
          const pt = s.points[pi];
          if (!pt) return;
          const y = yAt(pt.v);
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, Math.PI * 2);
          ctx.fillStyle = s.color;
          ctx.fill();
        });
        const readouts = prepared
          .map((s) => {
            const pi = Math.min(i, s.points.length - 1);
            const pt = s.points[pi];
            return pt ? `${Number(pt.v).toFixed(1)}` : "—";
          })
          .join(" · ");
        ctx.fillStyle = ink;
        ctx.font = "12px 'Microsoft YaHei', sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(
          `${formatTickLabel(main.points[i].d)}  ·  ${readouts}`,
          padL,
          14
        );
      }
    }

    function posToIndex(clientX) {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const padL = o.padL;
      const padR = o.padR;
      const iw = w - padL - padR;
      const x = clientX - rect.left;
      const t = (x - padL) / Math.max(1, iw);
      const len = prepared[0] ? prepared[0].points.length : 1;
      return Math.round(Math.max(0, Math.min(1, t)) * (len - 1));
    }

    function onMove(e) {
      if (!o.interactive) return;
      const x = e.touches ? e.touches[0].clientX : e.clientX;
      state.idx = posToIndex(x);
      draw();
      if (e.cancelable) e.preventDefault();
    }

    if (o.interactive) {
      canvas.style.touchAction = "none";
      canvas.addEventListener("mousemove", onMove);
      canvas.addEventListener("touchmove", onMove, { passive: false });
      canvas.addEventListener("touchstart", onMove, { passive: false });
    }

    draw();

    return {
      destroy() {
        destroyed = true;
        if (raf) cancelAnimationFrame(raf);
        canvas.removeEventListener("mousemove", onMove);
        canvas.removeEventListener("touchmove", onMove);
        canvas.removeEventListener("touchstart", onMove);
      },
      redraw: draw,
    };
  }

  return { lineChart, multiLineChart, kondratievQuadrant, fearGreedGauge };
})();
