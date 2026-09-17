"""
腾讯混元翻译大模型提示词工程与推理管道调度引擎 (Hunyuan Prompt & Engine Manager)
支持：
1. 三模合一判定 (自动感知单词/短语、强制词典解析、强制纯直译)
2. 词典音标与双语例句动态提示词构建
3. 流式 SSE 接口转发至本地 ARM llama-server
4. 容错与无服务时优雅模拟/在线降级

提示词严格对标混元翻译模型 (Hy-MT) 官方规范：
- 中文与其他语言互译 → 中文指令模板
- 非中文语言之间互译 → 英文指令模板
- 推理统一走 /v1/chat/completions (messages 对话格式，自动套用模型对话模板)
"""
import json
import re
import asyncio
from typing import AsyncGenerator, Dict, Any
import httpx

# 目标语言中文名 (用于中文指令模板)
LANGUAGE_NAME_MAP = {
    "auto": "自动检测语言",
    "zh": "中文",
    "zh-Hans": "简体中文",
    "zh-Hant": "繁体中文",
    "en": "英语",
    "ja": "日语",
    "ko": "韩语",
    "fr": "法语",
    "de": "德语",
    "es": "西班牙语",
    "ru": "俄语",
    "pt": "葡萄牙语",
    "it": "意大利语",
    "ar": "阿拉伯语"
}

# 目标语言英文名 (用于非中文语言互译的英文指令模板)
LANGUAGE_ENGLISH_NAME_MAP = {
    "auto": "English",
    "zh": "Chinese",
    "zh-Hans": "Simplified Chinese",
    "zh-Hant": "Traditional Chinese",
    "en": "English",
    "ja": "Japanese",
    "ko": "Korean",
    "fr": "French",
    "de": "German",
    "es": "Spanish",
    "ru": "Russian",
    "pt": "Portuguese",
    "it": "Italian",
    "ar": "Arabic"
}


def get_lang_name(code: str) -> str:
    return LANGUAGE_NAME_MAP.get(code, code)


def get_lang_english_name(code: str) -> str:
    return LANGUAGE_ENGLISH_NAME_MAP.get(code, code)


def detect_script(text: str) -> str:
    """
    检测文本的书写语系 (仅判定字符集，无需模型)：
    返回 zh / ja / ko / ru / ar / en
    """
    if not text or not text.strip():
        return "en"

    cjk = ja = ko = cyrillic = arabic = latin = 0
    for ch in text:
        o = ord(ch)
        if 0x4E00 <= o <= 0x9FFF:          # CJK 统一表意文字 (中日韩共用汉字)
            cjk += 1
        elif 0x3040 <= o <= 0x30FF:        # 平假名 + 片假名
            ja += 1
        elif 0xAC00 <= o <= 0xD7AF:        # 韩文谚文
            ko += 1
        elif 0x0400 <= o <= 0x04FF:        # 西里尔字母 (俄语等)
            cyrillic += 1
        elif 0x0600 <= o <= 0x06FF:        # 阿拉伯字母
            arabic += 1
        elif ch.isascii() and ch.isalpha():
            latin += 1

    if ja > 0:
        return "ja"
    if ko > 0:
        return "ko"
    if cjk > 0 and cjk > latin:
        return "zh"
    if cyrillic > latin:
        return "ru"
    if arabic > 0:
        return "ar"
    return "en"


def _is_chinese_code(code: str) -> bool:
    return code in ("zh", "zh-Hans", "zh-Hant", "zh-CN", "zh-TW")


def resolve_target_lang(text: str, source_lang: str, target_lang: str) -> str:
    """
    智能解析目标语言 (对标参考实现的智能规避「中文→中文」逻辑)：
    - 目标为 auto：输入是中文 → 英语；输入是外语 → 简体中文
    - 源语言为 auto 检测：检测为中文而目标也是中文 → 自动切换为英语
    """
    if target_lang in ("auto", "smart"):
        return "en" if detect_script(text) == "zh" else "zh-Hans"
    if source_lang in ("auto", "smart"):
        if detect_script(text) == "zh" and _is_chinese_code(target_lang):
            return "en"
    return target_lang


class HunyuanEngine:
    def __init__(self, llama_server_url: str = "http://127.0.0.1:10800"):
        self.llama_server_url = llama_server_url.rstrip("/")
        self.client = httpx.AsyncClient(timeout=60.0)

    @staticmethod
    def is_dictionary_candidate(text: str) -> bool:
        """
        判断是否符合单字、单词或简短词组的特征 (适合自动触发词典查询)：
        1. 无换行、无句子终止标点 (。！？!?;；)
        2. 总长度 <= 50 个字符
        3. 分词后 <= 4 个词 (支持 look forward to / break down 等短语)
        4. 含中文时总长度 <= 8 个字
        """
        if not text or not text.strip():
            return False
        clean = text.strip()

        # 包含硬回车换行肯定不是单个单词
        if '\n' in clean or '\r' in clean:
            return False

        # 包含句子终止标点符号
        if any(ch in clean for ch in '。！？!?;；'):
            return False

        # 长度超过 50 个字符不按查词处理
        if len(clean) > 50:
            return False

        # 分词后超过 4 个词不按查词处理
        words = re.findall(r"[A-Za-z0-9'-]+", clean)
        if len(words) > 4:
            return False

        # 中文字符数超过 8 个字判定为句子
        has_cjk = bool(re.search(r'[\u4e00-\u9fff]', clean))
        if has_cjk and len(clean) > 8:
            return False

        return True

    # 学术论文风格约束（中文指令方向）
    ACADEMIC_STYLE_ZH = (
        "翻译风格要求：学术论文风格。"
        "使用严谨规范的书面语与目标语学科术语，同一术语全文保持前后一致；"
        "保持原文的客观、非人称化表述，避免口语化、网络化用词与主观评述；"
        "完整保留引用标注、公式、变量名、单位与图表编号，不得改写或省略；"
        "长难句可依目标语学术写作规范调整语序与断句，但不得增删原意、不得改变论证逻辑；"
        "译文应可直接用于论文正文、摘要或文献段落。"
    )

    # 学术论文风格约束（英文指令方向）
    ACADEMIC_STYLE_EN = (
        "Register requirement: formal academic writing. "
        "Use precise discipline-specific terminology and keep term usage consistent throughout; "
        "maintain an objective, impersonal tone and avoid colloquial or subjective wording; "
        "preserve in-text citations, equations, variable names, units, and figure/table numbers exactly as written; "
        "you may reorder clauses to fit academic conventions of the target language, "
        "but do not add, omit, or alter the meaning and argumentation of the source. "
        "The output must be directly usable in a journal article, abstract, or literature review."
    )

    def build_prompt(
        self,
        text: str,
        source_lang: str,
        target_lang: str,
        mode: str = "auto",
        show_phonetics: bool = False,
        show_examples: bool = False,
        transl_style: str = "general"
    ) -> tuple[str, str]:
        """
        构建符合混元模型官方规范的 Prompt
        transl_style: "general"(通用直译) | "academic"(学术论文风格)
        返回: (prompt, resolved_mode)
        """
        text = text.strip()
        target_lang = resolve_target_lang(text, source_lang, target_lang)
        tgt_name = get_lang_name(target_lang)

        # 判定最终工作模式
        resolved_mode = mode
        if mode == "auto":
            if self.is_dictionary_candidate(text):
                resolved_mode = "dictionary"
            else:
                resolved_mode = "translate"

        # ---------- 词典模式 (优先级最高，输出 Markdown 供前端渲染) ----------
        if resolved_mode == "dictionary":
            prompt = (
                f"你是权威双语词典。请严格按 Markdown 格式解析词语「{text}」："
                f"第一行必须是二级标题「## {text}」，"
                f"随后每条义项单独一行、以「- **词性** 」开头（词性必须用 ** 加粗），"
                f"再给出该词性下的常用{tgt_name}释义。"
            )
            if show_phonetics:
                prompt += "标题下面一行给出音标，必须用反引号包裹，如 `/ˈæpl/`。"
            if show_examples:
                prompt += "最后用引用块（每行以 > 开头）附 1-2 条双语例句。"
            prompt += (
                "。严格参照下面的格式，只输出词典内容本身，"
                "不要输出任何解释、前言或后记：\n"
                f"## {text}\n"
                "`/音标/`\n"
                f"- **n.** {tgt_name}释义一\n"
                f"- **v.** {tgt_name}释义二\n"
                "> 例句原文\n"
                "> 例句译文\n\n"
                f"{text}"
            )
            return prompt, resolved_mode

        # ---------- 翻译模式 ----------
        # 判断是否涉及中文互译 (ZH <=> XX)
        is_chinese_pair = _is_chinese_code(source_lang) or _is_chinese_code(target_lang)
        if source_lang in ("auto", "smart"):
            is_chinese_pair = is_chinese_pair or detect_script(text) == "zh"

        if is_chinese_pair:
            # 中文与其他语言互译：采用中文指令
            prompt = (
                f"将以下文本翻译为{tgt_name}，"
                f"注意只需要输出翻译后的结果，不要额外解释：\n\n{text}"
            )
            if transl_style == "academic":
                prompt = (
                    f"将以下学术文本翻译为{tgt_name}。\n"
                    f"{self.ACADEMIC_STYLE_ZH}\n"
                    f"只输出译文本身，不要输出任何解释、译注或原文：\n\n{text}"
                )
        else:
            # 非中文语言之间互译：采用英文指令与全称英文语言名
            tgt_en_name = get_lang_english_name(target_lang)
            prompt = f"Translate the following segment into {tgt_en_name}, without additional explanation.\n\n{text}"
            if transl_style == "academic":
                prompt = (
                    f"Translate the following academic text into {tgt_en_name}.\n"
                    f"{self.ACADEMIC_STYLE_EN}\n"
                    f"Output the translation only, with no explanation or notes:\n\n{text}"
                )

        return prompt, resolved_mode

    async def stream_translate(
        self,
        text: str,
        source_lang: str,
        target_lang: str,
        mode: str = "auto",
        show_phonetics: bool = False,
        show_examples: bool = False,
        temperature: float = 0.3,
        top_p: float = 0.85,
        transl_style: str = "general"
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        流式生成翻译/词典解析结果 (异步生成器，通过 SSE 产生 chunk)
        统一走 /v1/chat/completions：Hy-MT 为指令模型，必须套用对话模板
        """
        prompt, resolved_mode = self.build_prompt(
            text=text,
            source_lang=source_lang,
            target_lang=target_lang,
            mode=mode,
            transl_style=transl_style,
            show_phonetics=show_phonetics,
            show_examples=show_examples
        )

        payload = {
            "messages": [
                {"role": "user", "content": prompt}
            ],
            "temperature": temperature,
            "top_p": top_p,
            "stream": True,
            "cache_prompt": True
        }

        try:
            url = f"{self.llama_server_url}/v1/chat/completions"
            async with self.client.stream("POST", url, json=payload, timeout=120.0) as response:
                if response.status_code == 200:
                    # 首先告知前端当前生效的模式
                    yield {"mode": resolved_mode, "delta": "", "is_start": True}

                    async for line in response.aiter_lines():
                        if not line:
                            continue
                        if not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if data_str == "[DONE]":
                            break
                        try:
                            chunk_json = json.loads(data_str)
                            choices = chunk_json.get("choices") or []
                            if not choices:
                                continue
                            delta = choices[0].get("delta") or {}
                            content = delta.get("content", "")
                            if content:
                                yield {"mode": resolved_mode, "delta": content}
                        except Exception:
                            pass

                    yield {"mode": resolved_mode, "done": True}
                    return
        except Exception:
            # llama-server 未启动或连接失败，提供智能测试降级模拟输出
            pass

        # 降级处理：模拟混元流式响应 (方便无本地模型环境时的交互体验与调试)
        yield {"mode": resolved_mode, "delta": "", "is_start": True}

        if resolved_mode == "dictionary":
            mock_res = f"## {text}\n\n"
            if show_phonetics:
                mock_res += "`/ˈæpl/` [英] · `/ˈæpl/` [美]\n\n"
            mock_res += (
                f"**词性与释义**（{get_lang_name(resolve_target_lang(text, source_lang, target_lang))}）：\n\n"
                f"- **n.** 苹果；苹果树；珍宝\n"
            )
            if show_examples:
                mock_res += (
                    "\n**实用例句**：\n\n"
                    "> - An apple a day keeps the doctor away.\n"
                    ">   一天一苹果，医生远离我。\n"
                    "> - She is the apple of her father's eye.\n"
                    ">   她是父亲的掌上明珠。\n"
                )
        else:
            mock_res = f"（混元大模型ARM离线预览）: {text} -> [{get_lang_name(resolve_target_lang(text, source_lang, target_lang))}地道翻译]"

        for char in mock_res:
            yield {"mode": resolved_mode, "delta": char}
            await asyncio.sleep(0.015)

        yield {"mode": resolved_mode, "done": True, "notice": "本地未检测到运行中的 llama-server，已呈现预览。"}
