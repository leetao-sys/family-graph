/**
 * 极简 Markdown → rich-text HTML。
 * 只用小程序 <rich-text> 支持的标签，并把样式写成内联（rich-text 内部节点读不到页面样式）。
 */
const { mediaUrl } = require("./api");

const STYLE = {
  p: "margin:0 0 10px;line-height:1.85;",
  h2: "margin:18px 0 8px;font-size:18px;font-family:'Songti SC',serif;font-weight:600;",
  h3: "margin:16px 0 8px;font-size:16px;font-family:'Songti SC',serif;font-weight:600;",
  h4: "margin:14px 0 6px;font-size:15px;font-family:'Songti SC',serif;font-weight:600;",
  quote: "margin:10px 0;padding:6px 12px;border-left:2px solid #bdae94;color:#645a4a;background:rgba(236,227,210,.5);",
  code: "font-family:Menlo,Consolas,monospace;font-size:12px;background:rgba(228,216,195,.6);padding:1px 4px;border-radius:2px;",
  pre: "margin:10px 0;padding:10px 12px;background:rgba(228,216,195,.5);font-size:12px;line-height:1.7;white-space:pre-wrap;word-break:break-all;",
  ul: "margin:6px 0 10px;padding-left:20px;",
  ol: "margin:6px 0 10px;padding-left:20px;",
  li: "margin:2px 0;line-height:1.8;",
  hr: "margin:18px 0;border:none;border-top:1px solid #d7cab4;",
  img: "max-width:100%;height:auto;margin:8px 0;border-radius:2px;",
  a: "color:#a53a29;text-decoration:none;",
  blockquote: "",
  table: "border-collapse:collapse;width:100%;margin:10px 0;font-size:13px;",
  td: "border:1px solid #d7cab4;padding:4px 8px;",
  th: "border:1px solid #d7cab4;padding:4px 8px;background:rgba(228,216,195,.5);",
};

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function tableCells(line) {
  let value = String(line || "").trim();
  if (value.charAt(0) === "|") value = value.slice(1);
  if (value.charAt(value.length - 1) === "|") value = value.slice(0, -1);
  return value.split("|").map(function (cell) {
    return cell.trim();
  });
}

function isTableSeparator(line) {
  const cells = tableCells(line);
  if (!cells.length) return false;
  return cells.every(function (cell) {
    return /^:?-{3,}:?$/.test(cell);
  });
}

function tableAlign(cell) {
  const value = String(cell || "").trim();
  if (/^:-+:$/.test(value)) return "center";
  if (/^:-+$/.test(value)) return "left";
  if (/^-+:$/.test(value)) return "right";
  return "";
}

function renderTable(headers, aligns, rows) {
  function cell(tag, text, index) {
    const align = aligns[index] ? "text-align:" + aligns[index] + ";" : "";
    const style = (tag === "th" ? STYLE.th : STYLE.td) + align;
    return "<" + tag + ' style="' + style + '">' + inline(text) + "</" + tag + ">";
  }
  const head = headers.map(function (text, index) {
    return cell("th", text, index);
  }).join("");
  const body = rows.map(function (row) {
    return "<tr>" + headers.map(function (_, index) {
      return cell("td", row[index] || "", index);
    }).join("") + "</tr>";
  }).join("");
  return (
    '<table style="' + STYLE.table + '"><thead><tr>' + head + "</tr></thead>" +
    (body ? "<tbody>" + body + "</tbody>" : "") +
    "</table>"
  );
}

function inline(text) {
  let s = escapeHtml(text);
  s = s.replace(/`([^`]+)`/g, '<code style="' + STYLE.code + '">$1</code>');
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (m, alt, url) {
    return '<img src="' + url + '" alt="' + alt + '" style="' + STYLE.img + '"/>';
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (m, label, url) {
    return '<a href="' + url + '" style="' + STYLE.a + '">' + label + "</a>";
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/(^|[^_])_([^_\n]+)_/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return s;
}

/** Markdown 文本 → 可在 rich-text 中显示的 HTML 片段 */
function renderMarkdown(markdown) {
  const lines = String(markdown || "")
    .replace(/\r\n/g, "\n")
    .split("\n");
  const out = [];
  let paragraph = [];
  let i = 0;

  function flush() {
    if (paragraph.length) {
      out.push('<p style="' + STYLE.p + '">' + paragraph.map(inline).join("<br/>") + "</p>");
      paragraph = [];
    }
  }

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      flush();
      i++;
      const buffer = [];
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        buffer.push(lines[i]);
        i++;
      }
      i++;
      out.push('<pre style="' + STYLE.pre + '"><code>' + escapeHtml(buffer.join("\n")) + "</code></pre>");
      continue;
    }

    if (/^\s*$/.test(line)) {
      flush();
      i++;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      const level = Math.min(heading[1].length + 1, 4); // 正文里最多到 h4
      const style = level <= 2 ? STYLE.h2 : level === 3 ? STYLE.h3 : STYLE.h4;
      out.push("<h" + level + ' style="' + style + '">' + inline(heading[2]) + "</h" + level + ">");
      i++;
      continue;
    }

    let separatorIndex = -1;
    if (line.indexOf("|") >= 0 && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      separatorIndex = i + 1;
    } else if (
      line.indexOf("|") >= 0 &&
      i + 2 < lines.length &&
      !lines[i + 1].trim() &&
      isTableSeparator(lines[i + 2])
    ) {
      // 原稿整理时偶尔会在表头与分隔行之间多一个空行
      separatorIndex = i + 2;
    }
    if (separatorIndex >= 0) {
      flush();
      const headers = tableCells(line);
      const aligns = tableCells(lines[separatorIndex]).map(tableAlign);
      i = separatorIndex + 1;
      const rows = [];
      while (i < lines.length) {
        if (!lines[i].trim()) {
          let next = i;
          while (next < lines.length && !lines[next].trim()) next++;
          if (next < lines.length && lines[next].indexOf("|") >= 0 && !isTableSeparator(lines[next])) {
            i = next;
            continue;
          }
          break;
        }
        if (lines[i].indexOf("|") < 0 || isTableSeparator(lines[i])) break;
        rows.push(tableCells(lines[i]));
        i++;
      }
      out.push(renderTable(headers, aligns, rows));
      continue;
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      out.push('<hr style="' + STYLE.hr + '"/>');
      i++;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      flush();
      const buffer = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buffer.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      out.push('<blockquote style="' + STYLE.quote + '">' + buffer.map(inline).join("<br/>") + "</blockquote>");
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      flush();
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      out.push(
        '<ul style="' + STYLE.ul + '">' +
          items.map(function (t) { return '<li style="' + STYLE.li + '">' + inline(t) + "</li>"; }).join("") +
          "</ul>"
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      flush();
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
        i++;
      }
      out.push(
        '<ol style="' + STYLE.ol + '">' +
          items.map(function (t) { return '<li style="' + STYLE.li + '">' + inline(t) + "</li>"; }).join("") +
          "</ol>"
      );
      continue;
    }

    paragraph.push(line.trim());
    i++;
  }
  flush();
  return out.join("");
}

function sanitizeHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

/** 把内容里的相对图片地址补成后端绝对地址（并带上 token） */
function fixMedia(html) {
  return String(html || "").replace(/(<img[^>]*?\ssrc=["'])([^"']+)(["'])/gi, function (m, head, src, tail) {
    const fixed = /^(https?:|data:)/.test(src) ? src : mediaUrl(src);
    let tag = head + fixed + tail;
    return tag;
  }).replace(/<img\b/gi, '<img style="' + STYLE.img + '"');
}

/** 文章 / 小传正文：format 为 html 或 markdown */
function renderContent(content, format) {
  if (!content) return "";
  if (format === "html") return fixMedia(sanitizeHtml(content));
  return fixMedia(renderMarkdown(content));
}

module.exports = { renderMarkdown, renderContent, sanitizeHtml };
