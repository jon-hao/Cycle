/**
 * Markdown → 安全 HTML（AI 分析 / Agent 回复）
 * 支持：标题、加粗/斜体、行内代码、代码块、列表、引用、链接、分隔线、表格、段落
 */
window.CycleMD = (function () {
  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function inline(raw) {
    let s = String(raw || "");
    // 先保护行内代码
    const codes = [];
    s = s.replace(/`([^`\n]+?)`/g, (_, c) => {
      codes.push(c);
      return `\u0000C${codes.length - 1}\u0000`;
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
    const src = String(raw || "").replace(/\r\n/g, "\n").trim();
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

  return { escapeHtml, render, inline };
})();
