/**
 * Markdown → 安全 HTML（AI 分析 / Agent 回复）
 * 支持：标题、加粗/斜体、行内代码、代码块、列表、引用、链接、图片、分隔线、表格、段落
 * 模型偶发输出的 HTML 表格/列表等会先归一成 Markdown，再安全渲染
 */
window.CycleMD = (function () {
  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /** 仅允许 http(s) 真图链；丢掉 example.com / placeholder 等假地址 */
  function isSafeImageUrl(raw) {
    try {
      const href = String(raw || "").replace(/&amp;/gi, "&").trim();
      const url = new URL(href);
      if (url.protocol !== "https:" && url.protocol !== "http:") return false;
      const host = url.hostname.toLowerCase();
      if (
        host === "example.com" ||
        host === "example.org" ||
        host === "example.net" ||
        host === "localhost" ||
        host === "127.0.0.1" ||
        /\.example\.(com|org|net)$/i.test(host) ||
        /placeholder|fake[-]?img|via\.placeholder/i.test(host + url.pathname)
      ) {
        return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function decodeBasicEntities(s) {
    return String(s || "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/gi, "&");
  }

  function stripTags(s) {
    return decodeBasicEntities(String(s || "").replace(/<[^>]+>/g, "")).trim();
  }

  function richTextToMd(html) {
    let s = String(html || "");
    s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**");
    s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*");
    s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`");
    s = s.replace(/<br\s*\/?>/gi, " ");
    return stripTags(s);
  }

  function cellText(node) {
    if (!node) return "";
    return String(node.textContent || "")
      .replace(/\s+/g, " ")
      .replace(/\|/g, "\\|")
      .trim();
  }

  function rowsToMarkdown(rows) {
    const clean = (rows || []).filter((r) => r.length && r.some((c) => c));
    if (!clean.length) return "";
    const cols = Math.max.apply(
      null,
      clean.map((r) => r.length)
    );
    const norm = (arr) => {
      const next = arr.slice(0, cols);
      while (next.length < cols) next.push("");
      return next;
    };
    const header = norm(clean[0]);
    const body = clean.slice(1).map(norm);
    const sep = header.map(() => "---");
    return [
      "| " + header.join(" | ") + " |",
      "| " + sep.join(" | ") + " |",
      ...body.map((r) => "| " + r.join(" | ") + " |"),
    ].join("\n");
  }

  function tableHtmlToMarkdown(block) {
    if (typeof DOMParser !== "undefined") {
      try {
        const doc = new DOMParser().parseFromString(block, "text/html");
        const table = doc.querySelector("table");
        if (table) {
          const rows = Array.from(table.querySelectorAll("tr"))
            .map((tr) =>
              Array.from(tr.querySelectorAll("th,td")).map((cell) => cellText(cell))
            )
            .filter((r) => r.length);
          const md = rowsToMarkdown(rows);
          if (md) return md;
        }
      } catch (_) {}
    }
    // 无 DOMParser 或解析失败时的正则兜底
    const rows = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)(?:<\/tr>|$)/gi;
    let m;
    while ((m = trRe.exec(block))) {
      const cells = [];
      const cellRe = /<(td|th)\b[^>]*>([\s\S]*?)(?:<\/\1>|$)/gi;
      let c;
      while ((c = cellRe.exec(m[1]))) {
        cells.push(
          stripTags(c[2])
            .replace(/\s+/g, " ")
            .replace(/\|/g, "\\|")
        );
      }
      if (cells.length) rows.push(cells);
    }
    return rowsToMarkdown(rows);
  }

  function listHtmlToMarkdown(block, ordered) {
    if (typeof DOMParser !== "undefined") {
      try {
        const doc = new DOMParser().parseFromString(block, "text/html");
        const list = doc.querySelector(ordered ? "ol" : "ul");
        if (list) {
          const items = Array.from(list.querySelectorAll(":scope > li"));
          const lines = items
            .map((li, idx) => {
              const text = richTextToMd(li.innerHTML || "");
              return text ? (ordered ? `${idx + 1}. ${text}` : `- ${text}`) : "";
            })
            .filter(Boolean);
          if (lines.length) return lines.join("\n");
        }
      } catch (_) {}
    }
    const items = [];
    const liRe = /<li\b[^>]*>([\s\S]*?)(?:<\/li>|$)/gi;
    let m;
    while ((m = liRe.exec(block))) {
      const text = richTextToMd(m[1]);
      if (text) items.push(text);
    }
    return items
      .map((t, idx) => (ordered ? `${idx + 1}. ${t}` : `- ${t}`))
      .join("\n");
  }

  function replaceHtmlBlocks(src, tag, toMarkdown) {
    const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?(?:<\\/${tag}>|$)`, "gi");
    return String(src || "").replace(re, (block) => {
      const out = toMarkdown(block);
      return out ? `\n${out}\n` : "";
    });
  }

  /** 模型常吐的「伪 Markdown」：圆点列表、破折号分隔、中文序号 */
  function normalizeLooseMarkdown(raw) {
    let s = String(raw || "").replace(/\r\n/g, "\n");
    s = s.replace(/^[ \t]*[•●◦▪▸►]\s+/gm, "- ");
    s = s.replace(/^[ \t]*[—–﹣－]{2,}[ \t]*$/gm, "---");
    s = s.replace(/^[ \t]*(\d+)[、．]\s+/gm, "$1. ");
    // 同一段里挤在一起的 "• **标题**" → 换行列表
    s = s.replace(/([^\n])\s+[•●]\s+(?=\*\*)/g, "$1\n- ");
    s = s.replace(/\n{3,}/g, "\n\n");
    return s;
  }

  /** 把模型偶发吐出的 HTML 收成 Markdown，再走安全渲染 */
  function normalizeModelMarkup(raw) {
    let s = String(raw || "").replace(/\r\n/g, "\n");
    if (!/<[a-z][\s\S]*>/i.test(s)) return s;

    s = replaceHtmlBlocks(s, "table", tableHtmlToMarkdown);
    s = replaceHtmlBlocks(s, "ol", (block) => listHtmlToMarkdown(block, true));
    s = replaceHtmlBlocks(s, "ul", (block) => listHtmlToMarkdown(block, false));

    s = s.replace(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, body) => {
      return `\n${"#".repeat(Number(n))} ${stripTags(body)}\n`;
    });
    s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**");
    s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*");
    s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`");
    s = s.replace(/<br\s*\/?>/gi, "\n");
    s = s.replace(/<\/?hr\b[^>]*>/gi, "\n---\n");
    s = s.replace(/<\/(?:p|div|tr|li)>/gi, "\n");
    s = s.replace(/<(?:p|div|tr|li|thead|tbody|tfoot|span|font)\b[^>]*>/gi, "");
    s = s.replace(/<\/?(?:td|th)\b[^>]*>/gi, " | ");
    // 残余标签一律去掉，只留文本
    s = s.replace(/<script\b[\s\S]*?<\/script>/gi, "");
    s = s.replace(/<style\b[\s\S]*?<\/style>/gi, "");
    s = s.replace(/<[^>]+>/g, "");
    s = decodeBasicEntities(s);
    s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
    return s.trim();
  }

  function inline(raw) {
    let s = String(raw || "");
    // 先保护行内代码
    const codes = [];
    s = s.replace(/`([^`\n]+?)`/g, (_, c) => {
      codes.push(c);
      return `\u0000C${codes.length - 1}\u0000`;
    });
    // 图片 ![alt](url) — 必须在普通链接之前
    s = s.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_, alt, u) => {
      if (!isSafeImageUrl(u)) {
        return alt ? `<span class="md-img-missing">${alt}</span>` : "";
      }
      const safe = escapeHtml(u);
      return `<img class="md-img" src="${safe}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer" />`;
    });
    // 链接 [text](url)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, u) => {
      const safe = escapeHtml(u);
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${t}</a>`;
    });
    // **bold** / __bold__
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__(.+?)__/g, "<strong>$1</strong>");
    // *italic* / _italic_
    s = s.replace(/(^|[^*])\*(?!\*)([^*\n]+?)\*(?!\*)/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^_])_(?!_)([^_\n]+?)_(?!_)/g, "$1<em>$2</em>");
    // 还原 code
    s = s.replace(/\u0000C(\d+)\u0000/g, (_, i) => {
      return `<code>${escapeHtml(codes[Number(i)])}</code>`;
    });
    return s;
  }

  function render(raw) {
    const src = normalizeLooseMarkdown(
      normalizeModelMarkup(String(raw || "").replace(/\r\n/g, "\n"))
    ).trim();
    if (!src) return "";

    // 抽出 fenced code，整块不参与其它解析
    const fences = [];
    let text = escapeHtml(src).replace(
      /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g,
      (_, lang, body) => {
        fences.push({ lang: lang || "", body: body.replace(/\n$/, "") });
        return `\n\u0000F${fences.length - 1}\u0000\n`;
      }
    );

    function splitCells(line) {
      let t = String(line || "").trim();
      if (!t.includes("|")) return null;
      if (t.startsWith("|")) t = t.slice(1);
      if (t.endsWith("|")) t = t.slice(0, -1);
      const cells = t.split("|").map((c) => c.trim());
      return cells.length >= 2 ? cells : null;
    }

    function isSepLine(line) {
      const cells = splitCells(line);
      if (!cells) return false;
      return cells.every((c) => /^:?-{3,}:?$/.test(c));
    }

    function explodeTableLine(line) {
      const re = /(\|(?:\s*:?-{3,}:?\s*\|)+)/g;
      if (!re.test(line)) return [line];
      const parts = [];
      let last = 0;
      let m;
      const re2 = /(\|(?:\s*:?-{3,}:?\s*\|)+)/g;
      while ((m = re2.exec(line))) {
        const before = line.slice(last, m.index).trim();
        if (before) parts.push(before);
        parts.push(m[1].trim());
        last = m.index + m[1].length;
      }
      const after = line.slice(last).trim();
      if (after) parts.push(after);
      return parts.length ? parts : [line];
    }

    const lines = [];
    text.split("\n").forEach((line) => {
      explodeTableLine(line).forEach((part) => lines.push(part));
    });
    const out = [];
    let i = 0;
    let para = [];

    function flushPara() {
      if (!para.length) return;
      const html = inline(para.join(" ").trim());
      if (html) out.push(`<p class="md-p">${html}</p>`);
      para = [];
    }

    function flushList(items, ordered) {
      if (!items.length) return;
      const tag = ordered ? "ol" : "ul";
      out.push(
        `<${tag} class="md-list">${items
          .map((it) => `<li>${inline(it)}</li>`)
          .join("")}</${tag}>`
      );
    }

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // fence placeholder
      const fenceMatch = trimmed.match(/^\u0000F(\d+)\u0000$/);
      if (fenceMatch) {
        flushPara();
        const f = fences[Number(fenceMatch[1])];
        const langClass = f.lang ? ` class="language-${escapeHtml(f.lang)}"` : "";
        out.push(
          `<pre class="md-pre"><code${langClass}>${f.body}</code></pre>`
        );
        i += 1;
        continue;
      }

      if (!trimmed) {
        flushPara();
        i += 1;
        continue;
      }

      if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
        flushPara();
        out.push('<hr class="md-hr" />');
        i += 1;
        continue;
      }

      const h = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (h) {
        flushPara();
        const level = h[1].length;
        out.push(`<h${level} class="md-h${level}">${inline(h[2])}</h${level}>`);
        i += 1;
        continue;
      }

      // escapeHtml 后 '>' 变成 '&gt;'
      if (/^(&gt;|>)\s?/.test(trimmed)) {
        flushPara();
        const quote = [];
        while (i < lines.length && /^(&gt;|>)\s?/.test(lines[i].trim())) {
          quote.push(lines[i].trim().replace(/^(&gt;|>)\s?/, ""));
          i += 1;
        }
        out.push(`<blockquote class="md-quote">${inline(quote.join(" "))}</blockquote>`);
        continue;
      }

      if (splitCells(trimmed) && i + 1 < lines.length && isSepLine(lines[i + 1])) {
        flushPara();
        const header = splitCells(trimmed);
        const cols = header.length;
        i += 2;
        const rows = [];
        const pending = [];
        const looseCells = (line) => {
          let s = String(line || "").trim();
          if (!s.includes("|")) return null;
          if (s.startsWith("|")) s = s.slice(1);
          if (s.endsWith("|")) s = s.slice(0, -1);
          return s.split("|").map((c) => c.trim());
        };
        while (i < lines.length) {
          const t = lines[i].trim();
          if (!t || isSepLine(t) || !t.includes("|")) break;
          pending.push(...looseCells(t));
          while (pending.length >= cols) rows.push(pending.splice(0, cols));
          i += 1;
        }
        if (pending.length) {
          const t = i < lines.length ? lines[i].trim() : "";
          if (t && !t.includes("|") && !isSepLine(t)) lines.splice(i, 0, pending.join(" "));
          else rows.push(pending.splice(0, cols));
        }
        const norm = (arr) => {
          const next = arr.slice(0, cols);
          while (next.length < cols) next.push("");
          return next;
        };
        out.push(
          `<div class="md-table-wrap"><table class="md-table"><thead><tr>${norm(header)
            .map((c) => `<th>${inline(c)}</th>`)
            .join("")}</tr></thead><tbody>${rows
            .map(
              (r) =>
                `<tr>${norm(r)
                  .map((c) => `<td>${inline(c)}</td>`)
                  .join("")}</tr>`
            )
            .join("")}</tbody></table></div>`
        );
        continue;
      }

      if (/^[-*+]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
        flushPara();
        const ordered = /^\d+\.\s+/.test(trimmed);
        const items = [];
        while (i < lines.length) {
          const t = lines[i].trim();
          if (ordered) {
            const m = t.match(/^\d+\.\s+(.+)$/);
            if (!m) break;
            items.push(m[1]);
          } else {
            const m = t.match(/^[-*+]\s+(.+)$/);
            if (!m) break;
            items.push(m[1]);
          }
          i += 1;
        }
        flushList(items, ordered);
        continue;
      }

      para.push(trimmed);
      i += 1;
    }
    flushPara();

    return out.join("");
  }

  return {
    escapeHtml,
    render,
    inline,
    normalizeModelMarkup,
    normalizeLooseMarkdown,
  };
})();
