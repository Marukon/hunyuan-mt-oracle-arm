/**
 * 学术文献 / PDF 智能深度文本清洗引擎 (Browser ES Module)
 * 采用工业级学术文本清洗规范，与后端 Python 版本逻辑严格对齐
 */

const LIGATURE_MAP = {
  '\ufb00': 'ff',
  '\ufb01': 'fi',
  '\ufb02': 'fl',
  '\ufb03': 'ffi',
  '\ufb04': 'ffl',
  '\ufb05': 'ft',
  '\ufb06': 'st',
};

const LIGATURE_REGEX = /[\ufb00-\ufb06]/g;
const LIST_BULLET_REGEX = /^\s*(?:[\u2022\u00b7\u25aa\u25ab\u25cf\-*+]|\d+[\.\)]|\([a-zA-Z0-9]+\))\s+/;
const PAGE_NUM_REGEX = /^(?:-?\s*\d+\s*-?|page\s+\d+(?:\s+of\s+\d+)?|\d+\s*\/\s*\d+)$/i;

function isCJK(char) {
  if (!char) return false;
  const cp = char.charCodeAt(0);
  return (
    (cp >= 0x4E00 && cp <= 0x9FFF) ||
    (cp >= 0x3400 && cp <= 0x4DBF) ||
    (cp >= 0x3000 && cp <= 0x303F) ||
    (cp >= 0xFF00 && cp <= 0xFFEF)
  );
}

export function cleanPdfText(rawText) {
  if (!rawText) return "";

  let text = rawText;

  // 1. 还原西文印刷体连字（单次正则扫描）
  text = text.replace(LIGATURE_REGEX, (ch) => LIGATURE_MAP[ch] || ch);

  // 2. 清除软连字符 (\u00ad) 与零宽控制符
  text = text.replace(/[\u00ad\u200b\u200c\u200d\ufeff]/g, '');
  // 替换不间断空格与全角空格
  text = text.replace(/\u00a0/g, ' ').replace(/\u3000/g, ' ');

  // 3. 统一回车符为 \n
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // 4. 行预处理，过滤跨页孤立页码
  const rawLines = text.split('\n');
  const cleanedLines = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (trimmed && PAGE_NUM_REGEX.test(trimmed)) {
      continue;
    }
    cleanedLines.push(trimmed);
  }

  // 5. 段落拆解：连续空行视为自然段落
  const paragraphs = [];
  let currentPara = [];
  for (const line of cleanedLines) {
    if (!line) {
      if (currentPara.length > 0) {
        paragraphs.push(currentPara);
        currentPara = [];
      }
    } else {
      currentPara.push(line);
    }
  }
  if (currentPara.length > 0) {
    paragraphs.push(currentPara);
  }

  const processedParagraphs = [];

  for (const paraLines of paragraphs) {
    if (!paraLines || paraLines.length === 0) continue;

    let merged = "";
    for (let i = 0; i < paraLines.length; i++) {
      const line = paraLines[i];
      if (i === 0) {
        merged = line;
        continue;
      }

      const prevLine = paraLines[i - 1];

      // 跨行单词断词自动缝合 (differ-\n ent -> different)
      if (/[a-zA-Z]+-$/.test(prevLine) && /^[a-zA-Z]+/.test(line)) {
        merged = merged.slice(0, -1) + line;
        continue;
      }

      // 列表符号保留独立换行 (•, 1., 2.)
      if (LIST_BULLET_REGEX.test(line)) {
        merged += "\n" + line;
        continue;
      }

      // 中西文自适应拼接
      const lastChar = merged.length > 0 ? merged[merged.length - 1] : "";
      const firstChar = line.length > 0 ? line[0] : "";

      if (isCJK(lastChar) && isCJK(firstChar)) {
        merged += line; // 中文之间无缝拼接
      } else {
        merged += " " + line; // 英文或中西混排补充单空格
      }
    }

    // 悬空标点处理 (word , -> word,)
    merged = merged.replace(/\s+([,.:;?!])/g, '$1');
    // 多空格压缩
    merged = merged.replace(/[ \t]{2,}/g, ' ');

    processedParagraphs.push(merged.trim());
  }

  return processedParagraphs.join('\n\n');
}
