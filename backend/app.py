"""
混元翻译 Web 网页程序后端服务 (FastAPI)
专为 Linux Debian 13 ARM64 环境深度优化，支持前后端分离与全功能流式 SSE 翻译
"""
import os
import re
import glob
import time
import json
import shutil
import asyncio
from contextlib import asynccontextmanager
from typing import Optional, Dict, Any, List
from fastapi import FastAPI, BackgroundTasks, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from hunyuan_engine import HunyuanEngine
from hardware_arm import get_full_hardware_report, get_arm_cpu_info, get_debian_arm_recommendations
from text_cleaner import clean_academic_pdf_text

# 基础目录配置
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(BASE_DIR)
MODELS_DIR = os.path.join(PROJECT_ROOT, "models")
FRONTEND_DIR = os.path.join(PROJECT_ROOT, "frontend")
os.makedirs(MODELS_DIR, exist_ok=True)

# 实例化混元引擎 (llama-server 固定运行于内网 127.0.0.1:10800，不对外暴露)
LLAMA_SERVER_URL = os.getenv("LLAMA_SERVER_URL", "http://127.0.0.1:10800")
engine = HunyuanEngine(llama_server_url=LLAMA_SERVER_URL)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    yield
    await engine.aclose()


app = FastAPI(
    title="Hunyuan MT Oracle ARM · 翻译服务端",
    description="面向 Debian 13 (ARM64) 的本地化混元 Hy-MT3 翻译服务：ARM NEON / KleidiAI 加速、aria2 多线程模型下载、学术级 PDF 清洗与三模合一调度",
    version="2.0.0",
    lifespan=lifespan,
)

# 允许跨域请求 (CORS) 确保前后端分离模式畅通
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 模型下载状态与进程记录
download_tasks: Dict[str, Dict[str, Any]] = {}
download_processes: Dict[str, asyncio.subprocess.Process] = {}

# Hy-MT3 官方 GGUF 预设清单（HuggingFace + ModelScope 双源）
HYMT3_MODEL_PRESETS = [
    {
        "id": "hy-mt3-1.8b-q4_k_m",
        "name": "Hy-MT3-1.8B-Q4_K_M",
        "filename": "Hy-MT3-1.8B-Q4_K_M.gguf",
        "size_label": "~1.26 GB",
        "tag": "日常推荐 · 速度快",
        "desc": "日常首选 · 2核12G 响应最快（支持 102 语种）",
        "hf_url": "https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/resolve/main/Hy-MT3-1.8B-Q4_K_M.gguf",
        "ms_url": "https://www.modelscope.cn/models/Tencent-Hunyuan/Hy-MT3-1.8B-GGUF/resolve/master/Hy-MT3-1.8B-Q4_K_M.gguf",
    },
    {
        "id": "hy-mt3-1.8b-q8_0",
        "name": "Hy-MT3-1.8B-Q8_0",
        "filename": "Hy-MT3-1.8B-Q8_0.gguf",
        "size_label": "~1.78 GB",
        "tag": "效果好但慢",
        "desc": "高精度轻量版 · 译文质量更好但推理速度较慢",
        "hf_url": "https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/resolve/main/Hy-MT3-1.8B-Q8_0.gguf",
        "ms_url": "https://www.modelscope.cn/models/Tencent-Hunyuan/Hy-MT3-1.8B-GGUF/resolve/master/Hy-MT3-1.8B-Q8_0.gguf",
    },
    {
        "id": "hy-mt3-7b-q4_k_m",
        "name": "Hy-MT3-7B-Q4_K_M",
        "filename": "Hy-MT3-7B-Q4_K_M.gguf",
        "size_label": "~3.60 GB",
        "tag": "效果更好 · 很慢",
        "desc": "7B 中型旗舰 · 12G 内存可装载，2核 CPU 推理较慢",
        "hf_url": "https://huggingface.co/tencent/Hy-MT3-7B-GGUF/resolve/main/Hy-MT3-7B-Q4_K_M.gguf",
        "ms_url": "https://www.modelscope.cn/models/Tencent-Hunyuan/Hy-MT3-7B-GGUF/resolve/master/Hy-MT3-7B-Q4_K_M.gguf",
    },
    {
        "id": "hy-mt3-30b-a3b-q4_k_m",
        "name": "Hy-MT3-30B-A3B-Q4_K_M",
        "filename": "Hy-MT3-30B-A3B-Q4_K_M.gguf",
        "size_label": "~12.2 GB",
        "tag": "需 16GB+ 内存",
        "desc": "MoE 旗舰版（激活 3B）· 12G 内存不足，建议 16G/24G 实例",
        "hf_url": "https://huggingface.co/tencent/Hy-MT3-30B-A3B-GGUF/resolve/main/Hy-MT3-30B-A3B-Q4_K_M.gguf",
        "ms_url": "https://www.modelscope.cn/models/Tencent-Hunyuan/Hy-MT3-30B-A3B-GGUF/resolve/master/Hy-MT3-30B-A3B-Q4_K_M.gguf",
    },
]

# 请求体模型定义
class TranslateRequest(BaseModel):
    text: str
    source_lang: str = "auto"
    target_lang: str = "zh-Hans"
    mode: str = "auto"  # "auto", "dictionary", "translate"
    show_phonetics: bool = False
    show_examples: bool = False
    transl_style: str = "general"  # "general"(通用) | "academic"(学术论文风格)
    temperature: Optional[float] = None
    top_p: Optional[float] = None
    top_k: Optional[int] = None
    repeat_penalty: Optional[float] = None
    max_tokens: Optional[int] = None
    glossary: Optional[List[Dict[str, str]]] = None
    context: Optional[str] = None

class CleanRequest(BaseModel):
    text: str

class DownloadRequest(BaseModel):
    url: str
    filename: Optional[str] = None

@app.get("/api/hardware")
async def get_hardware():
    """获取 Debian 13 ARM 硬件特征与推荐配置"""
    return get_full_hardware_report()

# ---------------------------------------------------------------------------
# llama-server 推理线程在线调节
# 线程值持久化于 backend/llama_env.conf (LLAMA_THREADS=N)，
# systemd 服务通过 EnvironmentFile 读取该文件 (见 scripts/deploy_debian_arm.sh)，
# 修改后自动尝试重启 hunyuan-llama 服务使其立即生效。
# ---------------------------------------------------------------------------
LLAMA_ENV_FILE = os.path.join(BASE_DIR, "llama_env.conf")
SETTINGS_FILE = os.path.join(BASE_DIR, "settings.json")
LLAMA_SERVICE = "hunyuan-llama.service"
LLAMA_SERVICE_FILE = f"/etc/systemd/system/{LLAMA_SERVICE}"

DEFAULT_USER_SETTINGS: Dict[str, Any] = {
    "source_lang": "auto",
    "target_lang": "smart",
    "mode": "auto",
    "transl_style": "general",
    "dict_phonetics": False,
    "dict_examples": False,
    "auto_clean": True,
    "realtime": True,
    "theme": "light",
    "sampling_mode": "auto",
    "temperature": 0.7,
    "top_p": 0.6,
    "top_k": 20,
    "repeat_penalty": 1.05,
    "max_tokens": 4096,
    "grammar_check_errors": True,
    "grammar_check_idiomatic": True,
}


_LLAMA_ENV_CACHE: Dict[str, Any] = {"sig": None, "data": {}}
_USER_SETTINGS_CACHE: Dict[str, Any] = {"sig": None, "data": None}
_SERVICE_DYNAMIC_CACHE: Dict[str, Any] = {"sig": None, "value": True}
_GGUF_VALID_CACHE: Dict[str, tuple[tuple[int, int], bool]] = {}
_MODEL_PROBE_TS: float = 0.0


def _file_sig(path: str) -> Optional[tuple[int, int]]:
    try:
        st = os.stat(path)
        return (st.st_mtime_ns, st.st_size)
    except OSError:
        return None


def _atomic_write_text(path: str, content: str):
    tmp_path = f"{path}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        f.write(content)
    os.replace(tmp_path, path)


def _read_llama_env() -> Dict[str, str]:
    sig = _file_sig(LLAMA_ENV_FILE)
    if sig is not None and _LLAMA_ENV_CACHE["sig"] == sig:
        return dict(_LLAMA_ENV_CACHE["data"])
    env: Dict[str, str] = {}
    try:
        with open(LLAMA_ENV_FILE, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    except Exception:
        pass
    _LLAMA_ENV_CACHE["sig"] = sig
    _LLAMA_ENV_CACHE["data"] = env
    return dict(env)


def _update_llama_env(updates: Dict[str, Any]) -> Dict[str, str]:
    env = _read_llama_env()
    for k, v in updates.items():
        if v is not None:
            env[k] = str(v)
    lines = [f"{k}={v}" for k, v in env.items()]
    _atomic_write_text(LLAMA_ENV_FILE, "\n".join(lines) + "\n")
    _LLAMA_ENV_CACHE["sig"] = _file_sig(LLAMA_ENV_FILE)
    _LLAMA_ENV_CACHE["data"] = dict(env)
    return env


def _read_int_env(env: Dict[str, str], key: str) -> Optional[int]:
    val = env.get(key)
    if val is None:
        return None
    try:
        return int(val)
    except ValueError:
        return None


def _read_user_settings() -> Dict[str, Any]:
    sig = _file_sig(SETTINGS_FILE)
    if sig is not None and _USER_SETTINGS_CACHE["sig"] == sig and _USER_SETTINGS_CACHE["data"] is not None:
        return dict(_USER_SETTINGS_CACHE["data"])
    merged = dict(DEFAULT_USER_SETTINGS)
    try:
        with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
            saved = json.load(f)
        if isinstance(saved, dict):
            for k in DEFAULT_USER_SETTINGS:
                if k in saved:
                    merged[k] = saved[k]
    except Exception:
        pass
    _USER_SETTINGS_CACHE["sig"] = sig
    _USER_SETTINGS_CACHE["data"] = merged
    return dict(merged)


def _write_user_settings(updates: Dict[str, Any]) -> Dict[str, Any]:
    merged = _read_user_settings()
    for k, v in updates.items():
        if k in DEFAULT_USER_SETTINGS and v is not None:
            merged[k] = v
    _atomic_write_text(SETTINGS_FILE, json.dumps(merged, ensure_ascii=False, indent=2) + "\n")
    _USER_SETTINGS_CACHE["sig"] = _file_sig(SETTINGS_FILE)
    _USER_SETTINGS_CACHE["data"] = dict(merged)
    return merged


def _service_supports_dynamic_env() -> bool:
    sig = _file_sig(LLAMA_SERVICE_FILE)
    if sig is None:
        return True
    if _SERVICE_DYNAMIC_CACHE["sig"] == sig:
        return _SERVICE_DYNAMIC_CACHE["value"]
    try:
        with open(LLAMA_SERVICE_FILE, "r", encoding="utf-8", errors="ignore") as f:
            content = f.read()
        val = "LLAMA_MODEL" in content
        _SERVICE_DYNAMIC_CACHE["sig"] = sig
        _SERVICE_DYNAMIC_CACHE["value"] = val
        return val
    except Exception:
        return True


def _is_valid_gguf(path: str) -> bool:
    try:
        if os.path.exists(path + ".aria2"):
            return False
        sig = _file_sig(path)
        if sig is None or sig[1] < 1024:
            return False
        cached = _GGUF_VALID_CACHE.get(path)
        if cached and cached[0] == sig:
            return cached[1]
        with open(path, "rb") as f:
            ok = f.read(4) == b"GGUF"
        _GGUF_VALID_CACHE[path] = (sig, ok)
        return ok
    except Exception:
        return False


_RELOAD_STATE: Dict[str, Any] = {"active": False, "target_model": "", "started_at": 0.0}


async def _is_systemd_llama_activating() -> bool:
    try:
        proc = await asyncio.create_subprocess_exec(
            "systemctl", "is-active", LLAMA_SERVICE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=2)
        state = (stdout or b"").decode(errors="ignore").strip().lower()
        return state in ("activating", "reloading")
    except Exception:
        return False


async def _restart_llama_service(wait_ready: bool = True, target_model: str = "") -> Dict[str, Any]:
    """尝试热重启 hunyuan-llama.service 并探测健康状态"""
    applied = False
    ready = False
    error_detail = ""
    loaded_model = None
    needs_service_update = not _service_supports_dynamic_env()

    _RELOAD_STATE["active"] = True
    _RELOAD_STATE["target_model"] = target_model or _RELOAD_STATE.get("target_model", "")
    _RELOAD_STATE["started_at"] = time.time()

    try:
        proc = await asyncio.create_subprocess_exec(
            "sudo", "-n", "systemctl", "restart", LLAMA_SERVICE,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(), timeout=45)
        if proc.returncode == 0:
            applied = True
        else:
            error_detail = (stderr or b"").decode(errors="ignore").strip()
            _RELOAD_STATE["active"] = False
    except FileNotFoundError:
        error_detail = "未找到 sudo/systemctl（非 systemd 环境）"
        _RELOAD_STATE["active"] = False
    except Exception as e:
        error_detail = str(e)
        _RELOAD_STATE["active"] = False

    if applied and wait_ready:
        global _MODEL_PROBE_TS
        engine.detected_model = ""
        _MODEL_PROBE_TS = 0.0
        for _ in range(30):
            try:
                res = await engine.client.get(f"{engine.llama_server_url}/health", timeout=1.5)
                if res.status_code == 200:
                    ready = True
                    loaded_model = await engine.refresh_loaded_model()
                    _RELOAD_STATE["active"] = False
                    break
            except Exception:
                pass
            await asyncio.sleep(0.5)

    return {
        "applied": applied,
        "ready": ready,
        "loaded_model": loaded_model,
        "error_detail": error_detail,
        "needs_service_update": needs_service_update,
    }


class RuntimeConfigRequest(BaseModel):
    threads: Optional[int] = None
    ctx_size: Optional[int] = None


class UserSettingsRequest(BaseModel):
    source_lang: Optional[str] = None
    target_lang: Optional[str] = None
    mode: Optional[str] = None
    transl_style: Optional[str] = None
    dict_phonetics: Optional[bool] = None
    dict_examples: Optional[bool] = None
    auto_clean: Optional[bool] = None
    realtime: Optional[bool] = None
    theme: Optional[str] = None
    sampling_mode: Optional[str] = None
    temperature: Optional[float] = None
    top_p: Optional[float] = None
    top_k: Optional[int] = None
    repeat_penalty: Optional[float] = None
    max_tokens: Optional[int] = None
    grammar_check_errors: Optional[bool] = None
    grammar_check_idiomatic: Optional[bool] = None


class SelectModelRequest(BaseModel):
    filename: str


@app.get("/api/config")
async def get_runtime_config():
    """读取当前持久化推理引擎配置 (线程数、上下文长度、已选模型)"""
    env = _read_llama_env()
    recs = get_debian_arm_recommendations()
    total = get_arm_cpu_info()["total_threads"]
    selected_path = env.get("LLAMA_MODEL", "")
    return {
        "threads": _read_int_env(env, "LLAMA_THREADS") or recs["recommended_threads"],
        "ctx_size": _read_int_env(env, "LLAMA_CTX") or recs["recommended_ctx"],
        "selected_model": os.path.basename(selected_path) if selected_path else "",
        "total_threads": total,
        "recommended_threads": recs["recommended_threads"],
        "recommended_ctx": recs["recommended_ctx"],
        "env_file": LLAMA_ENV_FILE,
        "service_supports_dynamic_env": _service_supports_dynamic_env(),
    }


@app.post("/api/config")
async def set_runtime_config(req: RuntimeConfigRequest):
    """永久保存推理线程数 / 上下文长度到 llama_env.conf 并尝试重启 llama-server"""
    env = _read_llama_env()
    recs = get_debian_arm_recommendations()
    total = get_arm_cpu_info()["total_threads"]

    threads = req.threads if req.threads is not None else (_read_int_env(env, "LLAMA_THREADS") or recs["recommended_threads"])
    ctx_size = req.ctx_size if req.ctx_size is not None else (_read_int_env(env, "LLAMA_CTX") or recs["recommended_ctx"])

    if threads < 1 or threads > total:
        raise HTTPException(status_code=400, detail=f"threads 必须在 1 ~ {total} 之间")
    if ctx_size < 512 or ctx_size > 32768:
        raise HTTPException(status_code=400, detail="ctx_size 必须在 512 ~ 32768 之间")

    _update_llama_env({"LLAMA_THREADS": threads, "LLAMA_CTX": ctx_size})
    restart = await _restart_llama_service(wait_ready=True)

    if restart["applied"]:
        if restart["needs_service_update"]:
            message = f"已永久保存配置（线程={threads}, 上下文={ctx_size}）。提示：请运行一次 ./scripts/deploy_debian_arm.sh 更新 systemd 模板以启用动态上下文。"
        elif restart["ready"]:
            message = f"已永久保存并重启 llama-server：线程 {threads} · 上下文 {ctx_size} 立即生效。"
        else:
            message = f"已永久保存并触发重启（线程={threads}, 上下文={ctx_size}），llama-server 正在加载中。"
    else:
        message = f"已永久保存到 {LLAMA_ENV_FILE}（线程={threads}, 上下文={ctx_size}）。请执行 sudo systemctl restart {LLAMA_SERVICE} 使其生效。"
        if restart["error_detail"]:
            message += f"（自动重启返回：{restart['error_detail']}）"

    return {
        "applied": restart["applied"],
        "ready": restart["ready"],
        "threads": threads,
        "ctx_size": ctx_size,
        "message": message,
    }


@app.get("/api/settings")
async def get_user_settings():
    """读取服务端永久保存的前端与优化设置"""
    return _read_user_settings()


@app.post("/api/settings")
async def save_user_settings(req: UserSettingsRequest):
    """永久保存前端与优化设置到 settings.json"""
    updates = req.model_dump(exclude_none=True)
    if "temperature" in updates and not (0.0 <= updates["temperature"] <= 2.0):
        raise HTTPException(status_code=400, detail="temperature 必须在 0.0 ~ 2.0 之间")
    if "top_p" in updates and not (0.0 < updates["top_p"] <= 1.0):
        raise HTTPException(status_code=400, detail="top_p 必须在 0.0 ~ 1.0 之间")
    if "top_k" in updates and not (-1 <= updates["top_k"] <= 200):
        raise HTTPException(status_code=400, detail="top_k 必须在 -1 ~ 200 之间")
    if "repeat_penalty" in updates and not (0.5 <= updates["repeat_penalty"] <= 2.0):
        raise HTTPException(status_code=400, detail="repeat_penalty 必须在 0.5 ~ 2.0 之间")
    if "max_tokens" in updates and not (64 <= updates["max_tokens"] <= 16384):
        raise HTTPException(status_code=400, detail="max_tokens 必须在 64 ~ 16384 之间")

    saved = _write_user_settings(updates)
    return {"saved": True, "settings": saved}

_ARIA2_VERSION_CACHE: Optional[Dict[str, Any]] = None


async def _get_aria2_info() -> Dict[str, Any]:
    global _ARIA2_VERSION_CACHE
    if _ARIA2_VERSION_CACHE is not None:
        return _ARIA2_VERSION_CACHE
    aria2_bin = shutil.which("aria2c")
    if not aria2_bin:
        _ARIA2_VERSION_CACHE = {"available": False, "version": None}
        return _ARIA2_VERSION_CACHE
    version = None
    try:
        proc = await asyncio.create_subprocess_exec(
            aria2_bin, "--version",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=5)
        first_line = (stdout or b"").decode(errors="ignore").splitlines()[0]
        m = re.search(r"aria2\s+version\s+([\d.]+)", first_line, re.IGNORECASE)
        if m:
            version = m.group(1)
    except Exception:
        pass
    _ARIA2_VERSION_CACHE = {"available": True, "version": version}
    return _ARIA2_VERSION_CACHE


@app.get("/api/status")
async def get_engine_status():
    """获取混元大模型与 llama-server 的运行状态（含模型重载中探测）"""
    global _MODEL_PROBE_TS
    is_ready = False
    is_reloading = False
    loaded_model = None
    try:
        res = await engine.client.get(f"{engine.llama_server_url}/health", timeout=2.0)
        if res.status_code == 200:
            is_ready = True
            was_reloading = _RELOAD_STATE["active"]
            _RELOAD_STATE["active"] = False
            now = time.time()
            if was_reloading or not engine.detected_model or (now - _MODEL_PROBE_TS >= 60.0):
                loaded_model = await engine.refresh_loaded_model()
                _MODEL_PROBE_TS = now
            else:
                loaded_model = engine.detected_model
        elif res.status_code == 503:
            is_reloading = True
    except Exception:
        pass

    if not is_ready and not is_reloading:
        if _RELOAD_STATE["active"] and (time.time() - _RELOAD_STATE["started_at"] < 60):
            is_reloading = True
        elif await _is_systemd_llama_activating():
            is_reloading = True
        else:
            _RELOAD_STATE["active"] = False

    # 扫描已安装的模型与持久化选中模型
    model_files = sorted(
        os.path.basename(p) for p in glob.glob(os.path.join(MODELS_DIR, "*.gguf"))
    )
    env = _read_llama_env()
    selected_model = os.path.basename(env["LLAMA_MODEL"]) if env.get("LLAMA_MODEL") else ""
    reload_target = _RELOAD_STATE.get("target_model", "") if is_reloading else ""
    active_model = loaded_model or reload_target or selected_model or (
        model_files[0] if model_files else "Hy-MT3-1.8B-Q4_K_M.gguf (等待装载)"
    )
    aria2_info = await _get_aria2_info()

    if is_ready:
        status_code = "ready"
        status_msg = f"引擎就绪 ({os.path.basename(active_model)})"
    elif is_reloading:
        status_code = "loading"
        status_msg = f"模型重载中 ({os.path.basename(active_model)})..."
    else:
        status_code = "offline_preview"
        status_msg = "演示预览模式 (本地 llama-server 暂未就绪)"

    return {
        "status": status_code,
        "llama_server_url": engine.llama_server_url,
        "is_ready": is_ready,
        "is_reloading": is_reloading,
        "current_model": active_model,
        "loaded_model": loaded_model,
        "selected_model": selected_model,
        "models_available": model_files,
        "aria2": aria2_info,
        "sampling_profile": engine.get_recommended_sampling(active_model),
        "message": status_msg,
    }

@app.post("/api/clean")
async def clean_text_api(req: CleanRequest):
    """文本清洗 API (供外部调用或验证)"""
    cleaned = clean_academic_pdf_text(req.text)
    return {"cleaned_text": cleaned}

@app.post("/api/translate")
async def stream_translate_api(req: TranslateRequest):
    """
    流式翻译与词典接口 (SSE 格式)
    """
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty")

    saved_settings = _read_user_settings()
    custom_sampling = saved_settings.get("sampling_mode") == "custom" and req.mode != "dictionary"
    eff_temp = req.temperature if req.temperature is not None else (saved_settings["temperature"] if custom_sampling else None)
    eff_top_p = req.top_p if req.top_p is not None else (saved_settings["top_p"] if custom_sampling else None)
    eff_top_k = req.top_k if req.top_k is not None else (saved_settings["top_k"] if custom_sampling else None)
    eff_repeat = req.repeat_penalty if req.repeat_penalty is not None else (saved_settings["repeat_penalty"] if custom_sampling else None)
    eff_max_tokens = req.max_tokens if req.max_tokens is not None else (saved_settings["max_tokens"] if custom_sampling else None)

    async def event_generator():
        start_time = time.time()
        try:
            async for chunk in engine.stream_translate(
                text=req.text,
                source_lang=req.source_lang,
                target_lang=req.target_lang,
                mode=req.mode,
                show_phonetics=req.show_phonetics,
                show_examples=req.show_examples,
                transl_style=req.transl_style,
                temperature=eff_temp,
                top_p=eff_top_p,
                top_k=eff_top_k,
                repeat_penalty=eff_repeat,
                max_tokens=eff_max_tokens,
                glossary=req.glossary,
                context=req.context,
            ):
                # 附带耗时信息
                chunk["elapsed_ms"] = round((time.time() - start_time) * 1000, 1)
                yield f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n"
        except asyncio.CancelledError:
            pass
        except Exception as e:
            err_chunk = {"error": str(e), "done": True}
            yield f"data: {json.dumps(err_chunk, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"  # 禁用 Nginx 缓冲区以保证打字机即时推送
        }
    )

def _parse_size_to_bytes(size_str: str) -> int:
    """将 aria2c 输出体积字符串 (如 128MiB / 1.35GB) 转换为字节数"""
    m = re.match(r"^\s*([0-9.]+)\s*([A-Za-z]*)\s*$", size_str or "")
    if not m:
        return 0
    val = float(m.group(1))
    unit = m.group(2).lower()
    multipliers = {
        "": 1,
        "b": 1,
        "k": 1024,
        "kb": 1000,
        "kib": 1024,
        "m": 1024 ** 2,
        "mb": 1000 ** 2,
        "mib": 1024 ** 2,
        "g": 1024 ** 3,
        "gb": 1000 ** 3,
        "gib": 1024 ** 3,
    }
    return int(val * multipliers.get(unit, 1))


_ARIA2_PROGRESS_RE = re.compile(
    r"\[#\w+\s+([0-9.]+[A-Za-z]*)/([0-9.]+[A-Za-z]*)\((\d+)%\)"
    r"(?:.*?DL:([0-9.]+[A-Za-z]*))?"
    r"(?:.*?ETA:([^\s\]]+))?"
)


@app.get("/api/models")
async def list_models():
    """列出 models/ 目录下的可用 GGUF 模型、当前选中/活跃模型、预设与下载任务"""
    env = _read_llama_env()
    selected_name = os.path.basename(env["LLAMA_MODEL"]) if env.get("LLAMA_MODEL") else ""
    active_name = os.path.basename(engine.detected_model) if engine.detected_model else ""

    files = []
    for p in sorted(glob.glob(os.path.join(MODELS_DIR, "*.gguf"))):
        name = os.path.basename(p)
        size_bytes = os.path.getsize(p)
        size_mb = round(size_bytes / (1024 * 1024), 1)
        incomplete = os.path.exists(p + ".aria2")
        valid_gguf = _is_valid_gguf(p)
        files.append({
            "filename": name,
            "size_mb": size_mb,
            "path": p,
            "valid_gguf": valid_gguf,
            "incomplete": incomplete,
            "is_selected": bool(selected_name and name == selected_name),
            "is_active": bool(active_name and active_name.endswith(name)),
        })
    aria2_info = await _get_aria2_info()
    return {
        "models_dir": MODELS_DIR,
        "selected_model": selected_name,
        "active_model": active_name,
        "service_supports_dynamic_env": _service_supports_dynamic_env(),
        "models": files,
        "presets": HYMT3_MODEL_PRESETS,
        "aria2": aria2_info,
        "downloads": download_tasks,
    }


@app.post("/api/models/select")
async def select_active_model(req: SelectModelRequest):
    """选择并永久保存当前启用的 GGUF 模型，随后尝试重启 llama-server"""
    filename = os.path.basename((req.filename or "").strip())
    if not filename or filename in (".", ".."):
        raise HTTPException(status_code=400, detail="无效的模型文件名")

    target_path = os.path.join(MODELS_DIR, filename)
    if not os.path.isfile(target_path):
        raise HTTPException(status_code=404, detail=f"模型不存在: {filename}")
    if os.path.exists(target_path + ".aria2"):
        raise HTTPException(status_code=400, detail=f"模型 {filename} 尚未下载完成（存在 .aria2 断点文件）")
    if not _is_valid_gguf(target_path):
        raise HTTPException(status_code=400, detail=f"文件 {filename} 未通过 GGUF 格式校验（可能下载损坏或不完整）")

    _update_llama_env({"LLAMA_MODEL": target_path})
    restart = await _restart_llama_service(wait_ready=True, target_model=filename)

    if restart["needs_service_update"]:
        message = (
            f"已将默认模型永久保存为 {filename}。"
            "检测到旧版 systemd 服务文件尚未读取 LLAMA_MODEL 变量，请在服务器运行一次 "
            "./scripts/deploy_debian_arm.sh --upgrade-llama 完成服务模板升级。"
        )
    elif restart["applied"] and restart["ready"]:
        message = f"已永久切换并加载模型：{filename}"
    elif restart["applied"] and not restart["ready"]:
        message = (
            f"已保存模型 {filename} 并触发重启，但 llama-server 暂未就绪。"
            "若升级前编译过旧版 llama-server，请执行 ./scripts/deploy_debian_arm.sh --upgrade-llama 重新编译最新版本。"
        )
    else:
        message = f"已将模型永久保存为 {filename}。请手动执行: sudo systemctl restart {LLAMA_SERVICE} 使其生效。"
        if restart["error_detail"]:
            message += f"（自动重启返回：{restart['error_detail']}）"

    return {
        "selected_model": filename,
        "model_path": target_path,
        "applied": restart["applied"],
        "ready": restart["ready"],
        "loaded_model": restart["loaded_model"],
        "needs_service_update": restart["needs_service_update"],
        "message": message,
    }


async def _download_with_aria2(task_id: str, url: str, target_path: str, aria2c_path: str) -> bool:
    """使用 aria2c 16 线程断点续传下载模型，并解析实时进度"""
    task = download_tasks[task_id]
    task["downloader"] = "aria2c"
    cmd = [
        aria2c_path,
        "-c",
        "-x", "16",
        "-s", "16",
        "-k", "1M",
        "--file-allocation=none",
        "--allow-overwrite=true",
        "--auto-file-renaming=false",
        "--max-tries=5",
        "--retry-wait=3",
        "--connect-timeout=15",
        "--timeout=60",
        "--summary-interval=1",
        "--console-log-level=notice",
        "-d", os.path.dirname(target_path),
        "-o", os.path.basename(target_path),
        url,
    ]
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    download_processes[task_id] = proc
    last_lines: List[str] = []
    buf = ""

    try:
        assert proc.stdout is not None
        while True:
            chunk = await proc.stdout.read(1024)
            if not chunk:
                break
            buf += chunk.decode("utf-8", errors="ignore")
            parts = re.split(r"[\r\n]+", buf)
            buf = parts.pop()
            for line in parts:
                line = line.strip()
                if not line:
                    continue
                last_lines.append(line)
                if len(last_lines) > 10:
                    last_lines.pop(0)
                m = _ARIA2_PROGRESS_RE.search(line)
                if m:
                    dl_bytes = _parse_size_to_bytes(m.group(1))
                    tot_bytes = _parse_size_to_bytes(m.group(2))
                    pct = float(m.group(3))
                    speed = m.group(4) or ""
                    eta = m.group(5) or ""
                    if dl_bytes > 0:
                        task["downloaded_bytes"] = dl_bytes
                    if tot_bytes > 0:
                        task["total_bytes"] = tot_bytes
                    task["progress"] = pct
                    task["speed"] = f"{speed}/s" if speed else ""
                    task["eta"] = eta

        rc = await proc.wait()
        if task.get("status") == "cancelled":
            return True
        if rc == 0 and os.path.exists(target_path) and os.path.getsize(target_path) > 0:
            final_size = os.path.getsize(target_path)
            task["downloaded_bytes"] = final_size
            task["total_bytes"] = final_size
            task["progress"] = 100.0
            task["speed"] = ""
            task["eta"] = "0s"
            task["status"] = "completed"
            return True

        task["status"] = "failed"
        task["error"] = last_lines[-1] if last_lines else f"aria2c exited with code {rc}"
        return False
    finally:
        download_processes.pop(task_id, None)


async def _download_with_httpx(task_id: str, url: str, target_path: str):
    """降级方案：当系统未安装 aria2c 时使用 httpx 流式下载"""
    import httpx

    task = download_tasks[task_id]
    task["downloader"] = "httpx"
    async with httpx.AsyncClient(follow_redirects=True, timeout=None) as client:
        async with client.stream("GET", url) as resp:
            if resp.status_code != 200:
                task["status"] = "failed"
                task["error"] = f"HTTP {resp.status_code}"
                return

            total_size = int(resp.headers.get("content-length", 0))
            task["total_bytes"] = total_size
            downloaded = 0
            started = time.time()

            with open(target_path, "wb") as f:
                async for chunk in resp.aiter_bytes(chunk_size=1024 * 1024):
                    if task.get("status") == "cancelled":
                        return
                    f.write(chunk)
                    downloaded += len(chunk)
                    task["downloaded_bytes"] = downloaded
                    elapsed = max(0.1, time.time() - started)
                    mb_s = downloaded / (1024 * 1024) / elapsed
                    task["speed"] = f"{mb_s:.1f}MiB/s"
                    if total_size > 0:
                        task["progress"] = round(downloaded / total_size * 100, 1)

    task["status"] = "completed"
    task["progress"] = 100.0


async def run_download_task(task_id: str, url: str, target_path: str):
    """后台多线程模型下载任务（优先 aria2c，缺失时降级 httpx）"""
    try:
        download_tasks[task_id]["status"] = "downloading"
        aria2c_path = shutil.which("aria2c")
        if aria2c_path:
            await _download_with_aria2(task_id, url, target_path, aria2c_path)
        else:
            await _download_with_httpx(task_id, url, target_path)
    except Exception as e:
        if download_tasks[task_id].get("status") != "cancelled":
            download_tasks[task_id]["status"] = "failed"
            download_tasks[task_id]["error"] = str(e)


@app.post("/api/models/download")
async def start_model_download(req: DownloadRequest, background_tasks: BackgroundTasks):
    """触发直链模型下载 (优先使用 aria2c 16 线程断点续传)"""
    url = req.url.strip()
    if not url or not (url.startswith("http://") or url.startswith("https://")):
        raise HTTPException(status_code=400, detail="请输入有效的 http(s) GGUF 下载直链")

    raw_name = (req.filename or "").strip() or url.split("?")[0].split("/")[-1]
    filename = os.path.basename(raw_name)
    if not filename or filename in (".", ".."):
        filename = f"model-{int(time.time())}.gguf"
    if not filename.endswith(".gguf"):
        filename += ".gguf"

    target_path = os.path.join(MODELS_DIR, filename)
    task_id = str(int(time.time() * 1000))
    aria2_info = await _get_aria2_info()
    download_tasks[task_id] = {
        "id": task_id,
        "url": url,
        "filename": filename,
        "status": "pending",
        "downloader": "aria2c" if aria2_info["available"] else "httpx",
        "progress": 0.0,
        "downloaded_bytes": 0,
        "total_bytes": 0,
        "speed": "",
        "eta": "",
    }

    background_tasks.add_task(run_download_task, task_id, url, target_path)
    return {
        "task_id": task_id,
        "message": f"下载任务已提交 ({download_tasks[task_id]['downloader']})",
        "filename": filename,
        "downloader": download_tasks[task_id]["downloader"],
    }


@app.post("/api/models/download/{task_id}/cancel")
async def cancel_model_download(task_id: str):
    """取消正在进行的模型下载任务"""
    task = download_tasks.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="下载任务不存在")
    task["status"] = "cancelled"
    proc = download_processes.get(task_id)
    if proc and proc.returncode is None:
        proc.terminate()
    return {"task_id": task_id, "status": "cancelled", "message": "已取消下载"}

# ---------------------------------------------------------------------------
# 静态前端托管开关
# 生产环境：前端静态文件由你自己的 Nginx 直接托管 (frontend/ 目录)，性能最佳、
#           零额外进程开销；本后端仅对外提供 /api/ 纯 API，默认不挂载静态目录。
# 本地开发：无 Nginx 时可执行 `SERVE_FRONTEND=1 python app.py` 单进程一键预览。
# ---------------------------------------------------------------------------
SERVE_FRONTEND = os.getenv("SERVE_FRONTEND", "0") == "1"
if SERVE_FRONTEND and os.path.exists(FRONTEND_DIR):
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")

if __name__ == "__main__":
    import argparse
    import uvicorn

    parser = argparse.ArgumentParser(description="混元翻译 Web 后端服务 (FastAPI)")
    parser.add_argument(
        "--uds",
        default=os.getenv("UVICORN_UDS", ""),
        help="Unix domain socket 路径 (生产推荐：由 Nginx 反向代理，不占用任何 TCP 端口)"
    )
    parser.add_argument("--host", default=os.getenv("HOST", "127.0.0.1"), help="本地调试监听地址")
    parser.add_argument("--port", type=int, default=int(os.getenv("PORT", "10801")), help="本地调试监听端口")
    args = parser.parse_args()

    if args.uds:
        os.makedirs(os.path.dirname(os.path.abspath(args.uds)), exist_ok=True)
        print(f"🚀 混元翻译后端已启动 (Unix socket: {args.uds})")
        print(f"   llama-server 推理入口 → {LLAMA_SERVER_URL}")
        print("   请使用你自己的 Nginx 反向代理对外提供 80/443 域名服务。")
        uvicorn.run("app:app", uds=args.uds)
    else:
        print(f"🚀 混元翻译后端本地调试模式 (http://{args.host}:{args.port})")
        print(f"   llama-server 推理入口 → {LLAMA_SERVER_URL}")
        uvicorn.run("app:app", host=args.host, port=args.port, reload=True)
