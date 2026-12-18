"""
腾讯混元翻译大模型提示词工程与推理管道调度引擎 (Hunyuan Prompt & Engine Manager)
支持：
1. 三模合一判定 (自动感知单词/短语、强制词典解析、强制纯直译)
2. 词典音标与双语例句动态提示词构建
3. 流式 SSE 接口转发至本地 ARM llama-server
4. 容错与无服务时优雅模拟/在线降级

提示词严格对标腾讯混元翻译模型 (Hy-MT3 / Hy-MT2) 官方规范：
- 无默认 system_prompt，指令直接通过 user role 下发
- 中文与其他语言互译 → 中文指令模板
- 非中文语言之间互译 → 英文指令模板
- 支持 Hy-MT3 全量 102 语种、风格控制、术语干预与上下文辅助翻译
- 推理统一走 /v1/chat/completions (自动套用模型对话模板)
"""
import json
import re
import asyncio
from typing import AsyncGenerator, Dict, Any, List, Optional
import httpx

# 目标语言中文名 (用于中文指令模板，覆盖 Hy-MT3 官方 102 语种)
LANGUAGE_NAME_MAP = {
    "auto": "自动检测语言",
    "zh": "中文",
    "zh-Hans": "简体中文",
    "zh-Hant": "繁体中文",
    "zh-TR": "繁体中文",
    "en": "英语",
    "ja": "日语",
    "ko": "韩语",
    "fr": "法语",
    "de": "德语",
    "es": "西班牙语",
    "ru": "俄语",
    "pt": "葡萄牙语",
    "it": "意大利语",
    "ar": "阿拉伯语",
    "th": "泰语",
    "vi": "越南语",
    "ms": "马来语",
    "id": "印尼语",
    "tl": "菲律宾语",
    "tr": "土耳其语",
    "hi": "印地语",
    "pl": "波兰语",
    "cs": "捷克语",
    "nl": "荷兰语",
    "uk": "乌克兰语",
    "km": "高棉语",
    "my": "缅甸语",
    "fa": "波斯语",
    "gu": "古吉拉特语",
    "ur": "乌尔都语",
    "te": "泰卢固语",
    "mr": "马拉地语",
    "he": "希伯来语",
    "bn": "孟加拉语",
    "ta": "泰米尔语",
    "bo": "藏语",
    "mn": "传统蒙古语",
    "yue": "粤语",
    "kk": "阿拉伯字母哈萨克语",
    "ug": "维吾尔语",
    "el": "希腊语",
    "ro": "罗马尼亚语",
    "hu": "匈牙利语",
    "bg": "保加利亚语",
    "sr": "塞尔维亚语",
    "hr": "克罗地亚语",
    "sk": "斯洛伐克语",
    "sl": "斯洛文尼亚语",
    "sq": "阿尔巴尼亚语",
    "mk": "马其顿语",
    "be": "白俄罗斯语",
    "lt": "立陶宛语",
    "lv": "拉脱维亚语",
    "et": "爱沙尼亚语",
    "fi": "芬兰语",
    "sv": "瑞典语",
    "da": "丹麦语",
    "nb": "挪威语",
    "nn": "新挪威语",
    "is": "冰岛语",
    "ga": "爱尔兰语",
    "gd": "苏格兰盖尔语",
    "cy": "威尔士语",
    "ca": "加泰罗尼亚语",
    "gl": "加利西亚语",
    "eu": "巴斯克语",
    "af": "南非荷兰语",
    "lb": "卢森堡语",
    "mt": "马耳他语",
    "eo": "世界语",
    "yi": "意第绪语",
    "hy": "亚美尼亚语",
    "ka": "格鲁吉亚语",
    "az": "阿塞拜疆语",
    "uz": "乌兹别克语",
    "ky": "吉尔吉斯语",
    "tk": "土库曼语",
    "tg": "塔吉克语",
    "tt": "鞑靼语",
    "ba": "巴什基尔语",
    "ku": "库尔德语",
    "ckb": "中库尔德语",
    "ps": "普什图语",
    "ne": "尼泊尔语",
    "si": "僧伽罗语",
    "pa": "旁遮普语",
    "sd": "信德语",
    "as": "阿萨姆语",
    "or": "奥里亚语",
    "kn": "卡纳达语",
    "ml": "马拉雅拉姆语",
    "sa": "梵语",
    "lo": "老挝语",
    "jv": "爪哇语",
    "su": "巽他语",
    "ceb": "宿务语",
    "war": "瓦瑞语",
    "sw": "斯瓦希里语",
    "am": "阿姆哈拉语",
    "so": "索马里语",
    "mg": "马达加斯加语",
    "ht": "海地克里奥尔语",
    "kk-Cyrl": "西里尔哈萨克语",
    "mn-Cyrl": "西里尔蒙古语"
}

# 目标语言英文名 (用于非中文语言互译的英文指令模板，覆盖 Hy-MT3 官方 102 语种)
LANGUAGE_ENGLISH_NAME_MAP = {
    "auto": "English",
    "zh": "Chinese",
    "zh-Hans": "Simplified Chinese",
    "zh-Hant": "Traditional Chinese",
    "zh-TR": "Traditional Chinese",
    "en": "English",
    "ja": "Japanese",
    "ko": "Korean",
    "fr": "French",
    "de": "German",
    "es": "Spanish",
    "ru": "Russian",
    "pt": "Portuguese",
    "it": "Italian",
    "ar": "Arabic",
    "th": "Thai",
    "vi": "Vietnamese",
    "ms": "Malay",
    "id": "Indonesian",
    "tl": "Filipino",
    "tr": "Turkish",
    "hi": "Hindi",
    "pl": "Polish",
    "cs": "Czech",
    "nl": "Dutch",
    "uk": "Ukrainian",
    "km": "Khmer",
    "my": "Burmese",
    "fa": "Persian",
    "gu": "Gujarati",
    "ur": "Urdu",
    "te": "Telugu",
    "mr": "Marathi",
    "he": "Hebrew",
    "bn": "Bengali",
    "ta": "Tamil",
    "bo": "Tibetan",
    "mn": "Traditional Mongolian",
    "yue": "Cantonese",
    "kk": "Arabic Kazakh",
    "ug": "Uyghur",
    "el": "Greek",
    "ro": "Romanian",
    "hu": "Hungarian",
    "bg": "Bulgarian",
    "sr": "Serbian",
    "hr": "Croatian",
    "sk": "Slovak",
    "sl": "Slovenian",
    "sq": "Albanian",
    "mk": "Macedonian",
    "be": "Belarusian",
    "lt": "Lithuanian",
    "lv": "Latvian",
    "et": "Estonian",
    "fi": "Finnish",
    "sv": "Swedish",
    "da": "Danish",
    "nb": "Norwegian",
    "nn": "Norwegian Nynorsk",
    "is": "Icelandic",
    "ga": "Irish",
    "gd": "Scottish Gaelic",
    "cy": "Welsh",
    "ca": "Catalan",
    "gl": "Galician",
    "eu": "Basque",
    "af": "Afrikaans",
    "lb": "Luxembourgish",
    "mt": "Maltese",
    "eo": "Esperanto",
    "yi": "Yiddish",
    "hy": "Armenian",
    "ka": "Georgian",
    "az": "Azerbaijani",
    "uz": "Uzbek",
    "ky": "Kyrgyz",
    "tk": "Turkmen",
    "tg": "Tajik",
    "tt": "Tatar",
    "ba": "Bashkir",
    "ku": "Kurdish",
    "ckb": "Central Kurdish",
    "ps": "Pashto",
    "ne": "Nepali",
    "si": "Sinhala",
    "pa": "Punjabi",
    "sd": "Sindhi",
    "as": "Assamese",
    "or": "Odia",
    "kn": "Kannada",
    "ml": "Malayalam",
    "sa": "Sanskrit",
    "lo": "Lao",
    "jv": "Javanese",
    "su": "Sundanese",
    "ceb": "Cebuano",
    "war": "Waray",
    "sw": "Swahili",
    "am": "Amharic",
    "so": "Somali",
    "mg": "Malagasy",
    "ht": "Haitian Creole",
    "kk-Cyrl": "Cyrillic Kazakh",
    "mn-Cyrl": "Cyrillic Mongolian"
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
    # 中英混排技术文本中单个英文词通常含 4~10 个字母，按词密度加权判断主语系
    if cjk > 0 and cjk * 3 > latin:
        return "zh"
    if cyrillic > latin:
        return "ru"
    if arabic > 0:
        return "ar"
    return "en"


def _is_chinese_code(code: str) -> bool:
    return code in ("zh", "zh-Hans", "zh-Hant", "zh-TR", "zh-CN", "zh-TW")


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
        self.client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=5.0, read=300.0, write=30.0, pool=10.0),
            limits=httpx.Limits(
                max_keepalive_connections=10,
                max_connections=20,
                keepalive_expiry=65.0,
            ),
        )
        self.detected_model: str = ""

    async def aclose(self):
        await self.client.aclose()

    async def refresh_loaded_model(self) -> Optional[str]:
        """从 llama-server 探测当前已加载的模型标识"""
        try:
            res = await self.client.get(f"{self.llama_server_url}/v1/models", timeout=2.0)
            if res.status_code == 200:
                payload = res.json()
                data = payload.get("data") or []
                if data and isinstance(data[0], dict):
                    model_id = data[0].get("id") or ""
                    if model_id:
                        self.detected_model = model_id
                        return model_id
        except Exception:
            pass
        return None

    @staticmethod
    def get_recommended_sampling(model_name: str = "") -> Dict[str, Any]:
        """
        返回官方推荐采样参数：
        - Hy-MT3-30B-A3B: temperature=0.7, top_p=1.0, top_k=0(-1), repeat_penalty=1.0, max_tokens=4096
        - Hy-MT3-1.8B / 7B (默认): temperature=0.7, top_p=0.6, top_k=20, repeat_penalty=1.05, max_tokens=4096
        """
        lower = (model_name or "").lower()
        if "30b" in lower or "a3b" in lower:
            return {
                "temperature": 0.7,
                "top_p": 1.0,
                "top_k": 0,
                "repeat_penalty": 1.0,
                "max_tokens": 4096,
            }
        return {
            "temperature": 0.7,
            "top_p": 0.6,
            "top_k": 20,
            "repeat_penalty": 1.05,
            "max_tokens": 4096,
        }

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

        # 包含句子或从句标点符号（含逗号、顿号、冒号、引号、括号、句末标点等）不按单词词典处理
        if any(ch in clean for ch in '，,、：:。！？!?;；~～""“”《》()（）'):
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
        transl_style: str = "general",
        glossary: Optional[List[Dict[str, str]]] = None,
        context: Optional[str] = None
    ) -> tuple[str, str]:
        """
        构建符合混元 Hy-MT3 官方规范的 Prompt
        transl_style: "general"(通用直译) | "academic"(学术论文风格)
        支持可选的术语表 (glossary) 与上文参考 (context)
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

        # ---------- 词典模式 (使用目标词 {text} 锚定词头，禁止使用虚构示例词) ----------
        if resolved_mode == "dictionary":
            rules = [
                f"第一行必须是二级标题「## {text}」",
                f"随后每条义项单独一行、以「- **词性** 」开头（词性必须用 ** 加粗），再给出「{text}」的常用{tgt_name}释义",
            ]
            format_lines = [f"## {text}"]
            if show_phonetics:
                rules.append("标题下面一行给出音标并用反引号包裹")
                format_lines.append("`/音标/`")
            else:
                rules.append("严禁输出音标或读音")

            format_lines.append(f"- **词性.** {tgt_name}释义")

            if show_examples:
                rules.append("最后用引用块（每行以 > 开头）附 1-2 条双语例句")
                format_lines.extend(["> 例句原文", "> 例句译文"])
            else:
                rules.append("严禁输出例句")

            prompt = (
                f"你是权威双语词典。请解析词语「{text}」：\n"
                + "；".join(rules)
                + "。\n严格按以下骨架输出，不要输出任何额外解释、前言或后记：\n"
                + "\n".join(format_lines)
            )
            return prompt, resolved_mode

        # ---------- 翻译模式（对标 Hy-MT3 官方指令规范） ----------
        # 判断是否涉及中文互译 (ZH <=> XX)
        is_chinese_pair = _is_chinese_code(source_lang) or _is_chinese_code(target_lang)
        if source_lang in ("auto", "smart"):
            is_chinese_pair = is_chinese_pair or detect_script(text) == "zh"

        clean_glossary = [
            (g.get("source", "").strip(), g.get("target", "").strip())
            for g in (glossary or [])
            if g.get("source", "").strip() and g.get("target", "").strip()
        ]
        clean_context = context.strip() if context else ""

        if is_chinese_pair:
            # 中文与其他语言互译：采用 Hy-MT3 中文指令模板（固定任务约束置前，便于 KV 缓存命中）
            if transl_style == "academic":
                task_line = (
                    f"请将以下文本翻译为{tgt_name}。\n"
                    f"注意翻译的风格要严格符合【学术论文】\n"
                    f"{self.ACADEMIC_STYLE_ZH}\n"
                    f"只输出翻译后的结果，不要额外解释："
                )
            else:
                task_line = (
                    f"将以下文本翻译为{tgt_name}，"
                    f"注意只需要输出翻译后的结果，不要额外解释："
                )

            prefix_parts = [task_line]
            if clean_glossary:
                terms = "\n".join(f"{src} 翻译成 {tgt}" for src, tgt in clean_glossary)
                prefix_parts.append(f"参考下面的翻译：\n{terms}")
            if clean_context:
                prefix_parts.append(
                    f"参考上面的信息（注意不需要翻译上文）：\n{clean_context}"
                )

            header = "\n".join(prefix_parts)
            prompt = f"{header}\n\n{text}"
        else:
            # 非中文语言之间互译：采用 Hy-MT3 英文指令与全称英文语言名
            tgt_en_name = get_lang_english_name(target_lang)
            if transl_style == "academic":
                task_line = (
                    f"Please translate the following text into {tgt_en_name}. "
                    f"Note that the translation style must strictly conform to [formal academic writing]:\n"
                    f"{self.ACADEMIC_STYLE_EN}\n"
                    f"Only output the translated result without any additional explanation:"
                )
            else:
                task_line = (
                    f"Translate the following text into {tgt_en_name}. "
                    f"Note that you should only output the translated result without any additional explanation:"
                )

            prefix_parts = [task_line]
            if clean_glossary:
                terms = "\n".join(
                    f"{src} translates to {tgt}" for src, tgt in clean_glossary
                )
                prefix_parts.append(f"Reference the following translations:\n{terms}")
            if clean_context:
                prefix_parts.append(
                    f"Referring to the context below (do not translate the context):\n{clean_context}"
                )

            header = "\n".join(prefix_parts)
            prompt = f"{header}\n\n{text}"

        return prompt, resolved_mode

    async def stream_translate(
        self,
        text: str,
        source_lang: str,
        target_lang: str,
        mode: str = "auto",
        show_phonetics: bool = False,
        show_examples: bool = False,
        temperature: Optional[float] = None,
        top_p: Optional[float] = None,
        top_k: Optional[int] = None,
        repeat_penalty: Optional[float] = None,
        max_tokens: Optional[int] = None,
        transl_style: str = "general",
        glossary: Optional[List[Dict[str, str]]] = None,
        context: Optional[str] = None
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        流式生成翻译/词典解析结果 (异步生成器，通过 SSE 产生 chunk)
        统一走 /v1/chat/completions：Hy-MT3 无默认 system_prompt，必须套用对话模板
        """
        prompt, resolved_mode = self.build_prompt(
            text=text,
            source_lang=source_lang,
            target_lang=target_lang,
            mode=mode,
            transl_style=transl_style,
            show_phonetics=show_phonetics,
            show_examples=show_examples,
            glossary=glossary,
            context=context
        )
        effective_target = resolve_target_lang(text.strip(), source_lang, target_lang)

        if not self.detected_model:
            await self.refresh_loaded_model()

        if resolved_mode == "dictionary":
            defaults = {
                "temperature": 0.3,
                "top_p": 0.85,
                "top_k": 20,
                "repeat_penalty": 1.0,
                "max_tokens": 1024,
            }
        else:
            defaults = self.get_recommended_sampling(self.detected_model)

        eff_temp = defaults["temperature"] if temperature is None else temperature
        eff_top_p = defaults["top_p"] if top_p is None else top_p
        eff_top_k = defaults["top_k"] if top_k is None else (0 if top_k < 0 else top_k)
        eff_repeat = defaults["repeat_penalty"] if repeat_penalty is None else repeat_penalty
        if max_tokens is not None:
            eff_max_tokens = max_tokens
        elif resolved_mode == "dictionary":
            eff_max_tokens = min(defaults["max_tokens"], 1024)
        else:
            # 按原文长度动态收敛默认 max_tokens，避免短句偶发复读拖慢 2 核 ARM64 推理
            eff_max_tokens = min(defaults["max_tokens"], max(256, len(text) * 4 + 256))

        payload: Dict[str, Any] = {
            "messages": [
                {"role": "user", "content": prompt}
            ],
            "temperature": eff_temp,
            "top_p": eff_top_p,
            "top_k": eff_top_k,
            "repeat_penalty": eff_repeat,
            "max_tokens": eff_max_tokens,
            "stream": True,
            "cache_prompt": True
        }

        try:
            url = f"{self.llama_server_url}/v1/chat/completions"
            async with self.client.stream("POST", url, json=payload) as response:
                if response.status_code == 200:
                    # 首先告知前端当前生效的模式与实际目标语种
                    yield {"mode": resolved_mode, "target_lang": effective_target, "delta": "", "is_start": True}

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
                raw_err = (await response.aread()).decode("utf-8", errors="ignore").strip()
                yield {"mode": resolved_mode, "target_lang": effective_target, "delta": "", "is_start": True}
                if response.status_code == 503:
                    yield {"mode": resolved_mode, "delta": "⚠️ 推理模型正在加载或重载中，请稍候几秒后重试。"}
                else:
                    yield {
                        "mode": resolved_mode,
                        "delta": f"⚠️ llama-server 返回异常 (HTTP {response.status_code})：{raw_err[:240] or '请查看 journalctl -u hunyuan-llama'}",
                    }
                yield {"mode": resolved_mode, "done": True}
                return
        except httpx.ConnectError:
            # llama-server 未启动或尚未监听端口，提供离线预览降级
            pass
        except Exception as exc:
            yield {"mode": resolved_mode, "target_lang": effective_target, "delta": "", "is_start": True}
            yield {"mode": resolved_mode, "delta": f"⚠️ 推理请求异常：{type(exc).__name__}: {exc}"}
            yield {"mode": resolved_mode, "done": True}
            return

        # 降级处理：模拟混元流式响应 (方便无本地模型环境时的交互体验与调试)
        yield {"mode": resolved_mode, "target_lang": effective_target, "delta": "", "is_start": True}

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
