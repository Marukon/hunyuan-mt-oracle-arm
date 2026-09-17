"""
学术文献 / PDF 深度文本清洗引擎 (Text Cleaner Engine)
学术级清洗标准（与前端 text_cleaner.js 逻辑严格对齐）：
1. 连字字形还原 (Ligatures: ﬁ, ﬂ, ﬀ, ﬃ, ﬄ, ﬅ, ﬆ)
2. 过滤软连字符与隐形零宽字符
3. 跨行英文断词缝合 (differ-\n ent -> different)
4. 跨页孤立页码与页眉页脚剔除 (- 12 -, Page 3 of 10)
5. 智能列表与项目符号层级保护 (•, 1., 2., -)
6. 中西文自适应换行缝合 (中文间无缝连接，西文间保留单一空格)
7. 悬空标点符号修整
"""
import re

LIGATURE_MAP = {
    '\ufb00': 'ff',
    '\ufb01': 'fi',
    '\ufb02': 'fl',
    '\ufb03': 'ffi',
    '\ufb04': 'ffl',
    '\ufb05': 'ft',
    '\ufb06': 'st',
}

# 列表项引导符号正则
LIST_BULLET_REGEX = re.compile(r'^\s*(?:[\u2022\u00b7\u25aa\u25ab\u25cf\-*+]|\d+[\.\)]|\([a-zA-Z0-9]+\))\s+')

# 孤立页码/页眉正则 (如 "- 12 -", "12", "Page 3 of 45")
PAGE_NUM_REGEX = re.compile(r'^(?:-?\s*\d+\s*-?|page\s+\d+(?:\s+of\s+\d+)?|\d+\s*/\s*\d+)$', re.IGNORECASE)

# 判断是否中日韩字符
def is_cjk(char: str) -> bool:
    if not char:
        return False
    cp = ord(char)
    return (
        (0x4E00 <= cp <= 0x9FFF) or
        (0x3400 <= cp <= 0x4DBF) or
        (0x20000 <= cp <= 0x2A6DF) or
        (0x3000 <= cp <= 0x303F) or
        (0xFF00 <= cp <= 0xFFEF)
    )

def clean_academic_pdf_text(raw_text: str) -> str:
    if not raw_text:
        return ""

    text = raw_text

    # 1. 还原西文印刷体连字
    for lig, rep in LIGATURE_MAP.items():
        text = text.replace(lig, rep)

    # 2. 过滤软连字符 (Soft Hyphen \u00ad) 与零宽字符
    text = re.sub(r'[\u00ad\u200b\u200c\u200d\ufeff]', '', text)
    # 不间断空格与全角空格转为标准半角空格
    text = text.replace('\u00a0', ' ').replace('\u3000', ' ')

    # 3. 统一换行符
    text = text.replace('\r\n', '\n').replace('\r', '\n')

    # 4. 按行初步预处理，剔除孤立页码与空行标记
    raw_lines = text.split('\n')
    cleaned_lines = []
    
    for line in raw_lines:
        stripped = line.strip()
        # 剔除跨页孤立页码
        if stripped and PAGE_NUM_REGEX.match(stripped):
            continue
        cleaned_lines.append(stripped)

    # 5. 重建段落：识别双换行（真段落）与列表项
    # 将连续空行视作自然段落切分
    paragraphs = []
    current_para_lines = []

    for line in cleaned_lines:
        if not line:
            if current_para_lines:
                paragraphs.append(current_para_lines)
                current_para_lines = []
        else:
            current_para_lines.append(line)
    if current_para_lines:
        paragraphs.append(current_para_lines)

    processed_paragraphs = []

    for para_lines in paragraphs:
        if not para_lines:
            continue

        merged_text = ""
        
        for i, line in enumerate(para_lines):
            if i == 0:
                merged_text = line
                continue

            prev_line = para_lines[i - 1]
            
            # 检查上一行末尾是否是断词连字符 (如 "differ-")
            if re.search(r'[a-zA-Z]+-$', prev_line) and re.match(r'^[a-zA-Z]+', line):
                # 剔除连字符并直接缝合
                merged_text = merged_text[:-1] + line
                continue

            # 检查当前行是否为新的列表项 (如 "1. " 或 "• ")
            if LIST_BULLET_REGEX.match(line):
                merged_text += "\n" + line
                continue

            # 中西文自适应换行缝合
            last_char = merged_text[-1] if merged_text else ""
            first_char = line[0] if line else ""

            if is_cjk(last_char) and is_cjk(first_char):
                # 中文之间换行：直接拼接无空格
                merged_text += line
            else:
                # 西文或中西混合：以单个空格连接
                merged_text += " " + line

        # 6. 修整悬空标点 (例如 "word ," -> "word,")
        merged_text = re.sub(r'\s+([,.:;?!])', r'\1', merged_text)
        # 压缩多余空格
        merged_text = re.sub(r'[ \t]{2,}', ' ', merged_text)

        processed_paragraphs.append(merged_text.strip())

    return "\n\n".join(processed_paragraphs)
