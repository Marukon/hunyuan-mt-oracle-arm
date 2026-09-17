"""
混元翻译 Web 网页程序后端服务 (FastAPI)
专为 Linux Debian 13 ARM64 环境深度优化，支持前后端分离与全功能流式 SSE 翻译
"""
import os
import glob
import time
import json
import asyncio
from typing import Optional, Dict, Any
from fastapi import FastAPI, Request, BackgroundTasks, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from hunyuan_engine import HunyuanEngine
from hardware_arm import get_full_hardware_report, get_arm_cpu_info, get_debian_arm_recommendations
from text_cleaner import clean_academic_pdf_text

app = FastAPI(
    title="Hunyuan MT Oracle ARM · 翻译服务端",
    description="面向 Debian 13 (ARM64) 的本地化翻译服务：ARM NEON 加速推理、学术级 PDF 文本清洗、三模合一调度与词典深度解析",
    version="1.5.4"
)

# 允许跨域请求 (CORS) 确保前后端分离模式畅通
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 基础目录配置
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(BASE_DIR)
MODELS_DIR = os.path.join(PROJECT_ROOT, "models")
FRONTEND_DIR = os.path.join(PROJECT_ROOT, "frontend")
os.makedirs(MODELS_DIR, exist_ok=True)

# 实例化混元引擎 (llama-server 固定运行于内网 127.0.0.1:10800，不对外暴露)
LLAMA_SERVER_URL = os.getenv("LLAMA_SERVER_URL", "http://127.0.0.1:10800")
engine = HunyuanEngine(llama_server_url=LLAMA_SERVER_URL)

# 模型下载状态记录
download_tasks: Dict[str, Dict[str, Any]] = {}

# 请求体模型定义
class TranslateRequest(BaseModel):
    text: str
    source_lang: str = "auto"
    target_lang: str = "zh-Hans"
    mode: str = "auto"  # "auto", "dictionary", "translate"
    show_phonetics: bool = False
    show_examples: bool = False
    transl_style: str = "general"  # "general"(通用) | "academic"(学术论文风格)
    temperature: float = 0.3
    top_p: float = 0.85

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
LLAMA_SERVICE = "hunyuan-llama.service"


def _read_llama_threads() -> Optional[int]:
    try:
        with open(LLAMA_ENV_FILE, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line.startswith("LLAMA_THREADS="):
                    return int(line.split("=", 1)[1].strip())
    except Exception:
        pass
    return None


def _write_llama_threads(threads: int):
    with open(LLAMA_ENV_FILE, "w", encoding="utf-8") as f:
        f.write(f"LLAMA_THREADS={threads}\n")


class RuntimeConfigRequest(BaseModel):
    threads: int


@app.get("/api/config")
async def get_runtime_config():
    """读取当前推理线程配置"""
    total = get_arm_cpu_info()["total_threads"]
    return {
        "threads": _read_llama_threads() or total,
        "total_threads": total,
        "recommended_threads": get_debian_arm_recommendations()["recommended_threads"],
        "env_file": LLAMA_ENV_FILE
    }


@app.post("/api/config")
async def set_runtime_config(req: RuntimeConfigRequest):
    """设置推理线程数并尝试自动重启 llama-server 生效"""
    total = get_arm_cpu_info()["total_threads"]
    if req.threads < 1 or req.threads > total:
        raise HTTPException(status_code=400, detail=f"threads 必须在 1 ~ {total} 之间")

    _write_llama_threads(req.threads)

    # 尝试热应用：需要 sudo 免密 (sudoers NOPASSWD: systemctl restart hunyuan-llama)
    applied = False
    message = f"已保存线程数 {req.threads}。请手动执行: sudo systemctl restart {LLAMA_SERVICE} 使其生效。"
    try:
        proc = await asyncio.create_subprocess_exec(
            "sudo", "-n", "systemctl", "restart", LLAMA_SERVICE,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(), timeout=45)
        if proc.returncode == 0:
            applied = True
            message = f"已保存并重启 llama-server，线程数 {req.threads} 立即生效。"
        else:
            err = (stderr or b"").decode(errors="ignore").strip()
            if err:
                message += f"（自动重启失败：{err}）"
    except FileNotFoundError:
        pass
    except Exception:
        pass

    return {"applied": applied, "threads": req.threads, "message": message}

@app.get("/api/status")
async def get_engine_status():
    """获取混元大模型与 llama-server 的运行状态"""
    is_ready = False
    error_msg = ""
    try:
        res = await engine.client.get(f"{engine.llama_server_url}/health", timeout=2.0)
        if res.status_code == 200:
            is_ready = True
    except Exception as e:
        error_msg = str(e)

    # 扫描已安装的模型
    model_files = [os.path.basename(p) for p in glob.glob(os.path.join(MODELS_DIR, "*.gguf"))]

    return {
        "status": "ready" if is_ready else "offline_preview",
        "llama_server_url": engine.llama_server_url,
        "is_ready": is_ready,
        "current_model": model_files[0] if model_files else "Hy-MT2-1.8B-Q4_K_M.gguf (等待装载)",
        "models_available": model_files,
        "message": "引擎就绪 (混元大模型 ARM NEON 加速)" if is_ready else "演示预览模式 (本地 llama-server 暂未就绪)"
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

    async def event_generator():
        start_time = time.time()
        token_count = 0
        try:
            async for chunk in engine.stream_translate(
                text=req.text,
                source_lang=req.source_lang,
                target_lang=req.target_lang,
                mode=req.mode,
                show_phonetics=req.show_phonetics,
                show_examples=req.show_examples,
                transl_style=req.transl_style,
                temperature=req.temperature,
                top_p=req.top_p
            ):
                if "delta" in chunk and chunk["delta"]:
                    token_count += len(chunk["delta"])
                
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

@app.get("/api/models")
async def list_models():
    """列出 models/ 目录下的可用 GGUF 模型"""
    files = []
    for p in glob.glob(os.path.join(MODELS_DIR, "*.gguf")):
        size_bytes = os.path.getsize(p)
        size_mb = round(size_bytes / (1024 * 1024), 1)
        files.append({
            "filename": os.path.basename(p),
            "size_mb": size_mb,
            "path": p
        })
    return {
        "models_dir": MODELS_DIR,
        "models": files,
        "downloads": download_tasks
    }

async def run_download_task(task_id: str, url: str, target_path: str):
    """后台多线程/分段下载任务"""
    import httpx
    try:
        download_tasks[task_id]["status"] = "downloading"
        async with httpx.AsyncClient(follow_redirects=True, timeout=None) as client:
            async with client.stream("GET", url) as resp:
                if resp.status_code != 200:
                    download_tasks[task_id]["status"] = "failed"
                    download_tasks[task_id]["error"] = f"HTTP {resp.status_code}"
                    return

                total_size = int(resp.headers.get("content-length", 0))
                download_tasks[task_id]["total_bytes"] = total_size
                downloaded = 0

                with open(target_path, "wb") as f:
                    async for chunk in resp.aiter_bytes(chunk_size=1024 * 1024):
                        f.write(chunk)
                        downloaded += len(chunk)
                        download_tasks[task_id]["downloaded_bytes"] = downloaded
                        if total_size > 0:
                            download_tasks[task_id]["progress"] = round(downloaded / total_size * 100, 1)

        download_tasks[task_id]["status"] = "completed"
        download_tasks[task_id]["progress"] = 100.0
    except Exception as e:
        download_tasks[task_id]["status"] = "failed"
        download_tasks[task_id]["error"] = str(e)

@app.post("/api/models/download")
async def start_model_download(req: DownloadRequest, background_tasks: BackgroundTasks):
    """触发直链模型下载"""
    url = req.url.strip()
    if not url:
        raise HTTPException(status_code=400, detail="URL cannot be empty")

    filename = req.filename
    if not filename:
        # 从 URL 解析文件名
        filename = url.split("?")[0].split("/")[-1]
        if not filename.endswith(".gguf"):
            filename += ".gguf"

    target_path = os.path.join(MODELS_DIR, filename)
    task_id = str(int(time.time()))
    download_tasks[task_id] = {
        "id": task_id,
        "url": url,
        "filename": filename,
        "status": "pending",
        "progress": 0.0,
        "downloaded_bytes": 0,
        "total_bytes": 0
    }

    background_tasks.add_task(run_download_task, task_id, url, target_path)
    return {"task_id": task_id, "message": "下载任务已提交", "filename": filename}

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
