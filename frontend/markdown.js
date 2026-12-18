/**
 * 轻量级 Markdown 渲染器 (零依赖，适合词典模式流式渲染)
 * 支持：标题、加粗、斜体、行内代码、代码块、有序/无序列表、引用块、分隔线、链接
 * 安全策略：先统一转义 HTML 再拼接标签，杜绝注入
 */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(text) {
  let s = escapeHtml(text);
  // 行内代码
  s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // 加粗 **text** / __text__
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  // 斜体 *text* (避免吞掉列表标记，仅匹配非行首场景)
  s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?=[^\w*]|$)/g, '$1<em>$2</em>');
  // 删除线 ~~text~~
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  // 链接 [text](https://...)，仅允许 http(s)
  s = s.replace(
    /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  return s;
}

/**
 * 词典输出归一化容错：
 * 小模型经常不守提示词，直接吐「apple / n. 苹果 / /ˈæpl/」这类纯文本，
 * 此时没有任何 Markdown 标记可渲染。这里做三件事，保证颜色与粗体一定可见：
 *   1. 词头缺失时补一个 `## 单词` 二级标题（青色词头）
 *   2. 裸词性（n. / vt. / 名词 / 动词 …）自动加粗 → 触发词性胶囊配色
 *   3. 裸音标（/ˈæpl/）自动包成行内代码 → 触发音标配色
 */
function normalizeDictionary(text, word, options = {}) {
  const showPhonetics = options.showPhonetics !== false;
  const showExamples = options.showExamples !== false;
  let lines = text.split('\n');

  if (!showPhonetics) {
    const phoneticLineRe = /^\s*(?:[-*•]\s*)?(?:\*\*(?:英|美|音标|读音|IPA|UK|US)[^*]*\*\*\s*[:：]?\s*)?(?:(?:音标|读音|IPA|Phonetics?)\s*[:：]\s*)?(?:\[(?:英|美|UK|US)\]\s*)?`?\/[^/\n]{1,40}\/`?(?:\s*(?:·|,|;)?\s*(?:\[(?:英|美|UK|US)\]\s*)?`?\/[^/\n]{1,40}\/`?)*\s*$/i;
    const labelPhoneticRe = /^\s*(?:[-*•]\s*)?(?:英|美|英式|美式)?(?:音标|读音|IPA|Phonetics?)\s*[:：]\s*.+$/i;
    lines = lines.filter((line) => !phoneticLineRe.test(line) && !labelPhoneticRe.test(line));
  }

  if (!showExamples) {
    const exampleHeaderRe = /^\s*\*{0,2}(?:实用例句|双语例句|例句)\*{0,2}\s*[:：]?\s*$/;
    lines = lines.filter((line) => !/^\s*>/.test(line) && !exampleHeaderRe.test(line));
  }

  // 1) 保证有词头标题
  if (word) {
    const idx = lines.findIndex((l) => l.trim());
    if (idx !== -1) {
      const first = lines[idx].trim();
      if (/^#{1,4}\s/.test(first)) {
        // 模型已按规范输出标题，保持原样
      } else if (first.toLowerCase() === String(word).trim().toLowerCase()) {
        lines[idx] = `## ${first}`;
      } else {
        lines.splice(idx, 0, `## ${word}`, '');
      }
    }
  }

  // 2) / 3) 逐行补标记（已含 ** 的行说明模型自己写过，避免二次套娃；代码块内一律不动）
  let inFence = false;
  return lines.map((line) => {
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      return line;
    }
    if (inFence || line.includes('**')) return line;
    let l = line;
    // 英文词性缩写：n. / v. / vt. / adj. / adv. / prep. ...
    l = l.replace(
      /(^|[\s>•*\-–—])((?:n|v|vt|vi|adj|adv|prep|pron|conj|num|art|int|aux|abbr|phr)\.)(?=\s*\S)/gi,
      '$1**$2**'
    );
    // 中文词性：名词 / 动词 / 形容词 / 副词 ...
    l = l.replace(
      /(^|[\s>•*\-–—])((?:名词|动词|形容词|副词|介词|代词|连词|数词|量词|助词|叹词|短语|词组))(?=[\s：:（(])/g,
      '$1**$2**'
    );
    // 裸音标 /ˈæpl/ → 行内代码（仅在开启音标时启用）
    if (showPhonetics) {
      l = l.replace(/(^|\s)(\/[^/\n]{1,40}\/)(?=\s|$|\[|（|\()/g, '$1`$2`');
    }
    return l;
  }).join('\n');
}

export function renderMarkdown(src, options = {}) {
  if (!src) return '';
  const raw = String(src).replace(/\r\n?/g, '\n');
  const lines = (options.word ? normalizeDictionary(raw, options.word, options) : raw).split('\n');

  const out = [];
  let inCode = false;
  let codeBuf = [];
  let listType = null;
  let listBuf = [];
  let quoteBuf = [];

  const flushList = () => {
    if (listBuf.length) {
      out.push(`<${listType}>` + listBuf.join('') + `</${listType}>`);
      listBuf = [];
      listType = null;
    }
  };

  const flushQuote = () => {
    if (quoteBuf.length) {
      out.push('<blockquote>' + quoteBuf.join('') + '</blockquote>');
      quoteBuf = [];
    }
  };

  const flushAll = () => {
    flushList();
    flushQuote();
  };

  for (const line of lines) {
    // 代码块围栏 ```
    if (/^```/.test(line.trim())) {
      if (inCode) {
        out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
        codeBuf = [];
        inCode = false;
      } else {
        flushAll();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    // 空行
    if (!line.trim()) {
      flushAll();
      continue;
    }

    // 标题 # ~ ####
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushAll();
      const level = h[1].length;
      out.push(`<h${level}>` + renderInline(h[2].replace(/\s*#+\s*$/, '')) + `</h${level}>`);
      continue;
    }

    // 分隔线 --- / ***
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
      flushAll();
      out.push('<hr>');
      continue;
    }

    // 引用块 >
    const q = line.match(/^>\s?(.*)$/);
    if (q) {
      flushList();
      quoteBuf.push('<p>' + (renderInline(q[1]) || '&nbsp;') + '</p>');
      continue;
    }

    // 无序列表 - / * / •
    const ul = line.match(/^\s*[-*•]\s+(.+)$/);
    if (ul) {
      flushQuote();
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listBuf.push('<li>' + renderInline(ul[1]) + '</li>');
      continue;
    }

    // 有序列表 1. / 1、 / 1)
    const ol = line.match(/^\s*\d+[.、)]\s+(.+)$/);
    if (ol) {
      flushQuote();
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listBuf.push('<li>' + renderInline(ol[1]) + '</li>');
      continue;
    }

    // 普通段落
    flushAll();
    out.push('<p>' + renderInline(line) + '</p>');
  }

  if (inCode && codeBuf.length) {
    out.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
  }
  flushAll();

  return out.join('\n');
}
