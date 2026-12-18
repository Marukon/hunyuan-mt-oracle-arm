"""
Debian 13 ARM 架构硬件嗅探与状态监控模块
支持读取 /proc/cpuinfo, /proc/meminfo, lscpu 探测 aarch64 / ARM NEON 指令集与系统负载
"""
import os
import platform
import re
import subprocess
from functools import lru_cache
from typing import Dict, Any, Optional

# 常见 ARM64 (CPU implementer, CPU part) 对照表
_ARM_PART_MAP = {
    ("0x41", "0xd03"): "ARM Cortex-A53",
    ("0x41", "0xd05"): "ARM Cortex-A55",
    ("0x41", "0xd07"): "ARM Cortex-A57",
    ("0x41", "0xd08"): "ARM Cortex-A72",
    ("0x41", "0xd09"): "ARM Cortex-A73",
    ("0x41", "0xd0a"): "ARM Cortex-A75",
    ("0x41", "0xd0b"): "ARM Cortex-A76",
    ("0x41", "0xd0c"): "ARM Neoverse-N1",
    ("0x41", "0xd0d"): "ARM Cortex-A77",
    ("0x41", "0xd40"): "ARM Neoverse-V1",
    ("0x41", "0xd41"): "ARM Cortex-A78",
    ("0x41", "0xd44"): "ARM Cortex-X1",
    ("0x41", "0xd46"): "ARM Cortex-A510",
    ("0x41", "0xd47"): "ARM Cortex-A710",
    ("0x41", "0xd48"): "ARM Cortex-X2",
    ("0x41", "0xd49"): "ARM Neoverse-N2",
    ("0x41", "0xd4a"): "ARM Neoverse-E1",
    ("0x41", "0xd4d"): "ARM Cortex-A715",
    ("0x41", "0xd4e"): "ARM Cortex-X3",
    ("0x41", "0xd4f"): "ARM Neoverse-V2",
    ("0x41", "0xd81"): "ARM Cortex-A720",
    ("0xc0", "0xac3"): "Ampere-1",
    ("0xc0", "0xac4"): "AmpereOne",
}


def _read_lscpu_model() -> Optional[str]:
    try:
        env = dict(os.environ, LC_ALL="C")
        out = subprocess.check_output(["lscpu"], env=env, text=True, stderr=subprocess.DEVNULL, timeout=2)
        model = ""
        vendor = ""
        for line in out.splitlines():
            if ":" not in line:
                continue
            k, v = [x.strip() for x in line.split(":", 1)]
            if k.lower() == "model name" and v and v != "-" and not v.lower().startswith("0x"):
                model = v
            elif k.lower() == "vendor id" and v and v != "-" and not v.lower().startswith("0x"):
                vendor = v
        if model and vendor and vendor.lower() not in model.lower():
            return f"{vendor} {model}"
        return model or vendor or None
    except Exception:
        return None


@lru_cache(maxsize=1)
def get_arm_cpu_info() -> Dict[str, Any]:
    """获取 CPU 详细信息与 ARM 架构特征"""
    arch = platform.machine()
    is_arm = "arm" in arch.lower() or "aarch64" in arch.lower()

    cpu_model = _read_lscpu_model() or "Unknown Processor"
    cores = os.cpu_count() or 4
    has_neon = False
    has_sve = False
    has_fp16 = False

    # 从 /proc/cpuinfo 读取详细信息与指令集标志
    if os.path.exists("/proc/cpuinfo"):
        try:
            with open("/proc/cpuinfo", "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()

                if cpu_model == "Unknown Processor":
                    model_match = re.search(r"^(?:model name|Hardware|Processor)\s*:\s*(.+)$", content, re.IGNORECASE | re.MULTILINE)
                    if model_match:
                        cand = model_match.group(1).strip()
                        if cand and not cand.lower().startswith("0x"):
                            cpu_model = cand

                if cpu_model == "Unknown Processor":
                    imp_m = re.search(r"^CPU implementer\s*:\s*(0x[0-9a-fA-F]+)", content, re.IGNORECASE | re.MULTILINE)
                    part_m = re.search(r"^CPU part\s*:\s*(0x[0-9a-fA-F]+)", content, re.IGNORECASE | re.MULTILINE)
                    if imp_m and part_m:
                        key = (imp_m.group(1).lower(), part_m.group(1).lower())
                        cpu_model = _ARM_PART_MAP.get(key, f"ARM64 ({key[0]}:{key[1]})")

                # 检查 Features / Flags
                features_match = re.search(r"(?:Features|flags)\s*:\s*(.+)", content, re.IGNORECASE)
                if features_match:
                    features = features_match.group(1).lower().split()
                    has_neon = any(feat in features for feat in ["neon", "asimd"])
                    has_sve = any("sve" in feat for feat in features)
                    has_fp16 = any(feat in features for feat in ["fp16", "fphp", "asimdhp"])
        except Exception:
            pass

    if cpu_model == "Unknown Processor":
        for sys_path in ("/proc/device-tree/model", "/sys/devices/virtual/dmi/id/product_name"):
            if os.path.exists(sys_path):
                try:
                    with open(sys_path, "r", encoding="utf-8", errors="ignore") as f:
                        val = f.read().replace("\x00", "").strip()
                        if val:
                            cpu_model = val
                            break
                except Exception:
                    pass

    # 非 Linux / 识别兜底
    if cpu_model == "Unknown Processor":
        cpu_model = platform.processor() or ("ARMv8/v9 Processor" if is_arm else "x86_64 Processor")

    return {
        "architecture": arch,
        "is_arm": is_arm,
        "model_name": cpu_model,
        "total_threads": cores,
        "features": {
            "neon_asimd": has_neon or is_arm,  # aarch64 标配 NEON/ASIMD
            "sve": has_sve,
            "fp16": has_fp16
        }
    }

def get_system_memory() -> Dict[str, Any]:
    """获取系统物理内存与当前空闲可用内存 (MB)"""
    total_mb = 0
    available_mb = 0
    
    if os.path.exists("/proc/meminfo"):
        try:
            with open("/proc/meminfo", "r", encoding="utf-8") as f:
                mem_data = {}
                for line in f:
                    parts = line.split(":")
                    if len(parts) == 2:
                        key = parts[0].strip()
                        val = parts[1].strip().split()[0]
                        mem_data[key] = int(val)
                
                total_mb = mem_data.get("MemTotal", 0) // 1024
                available_mb = mem_data.get("MemAvailable", mem_data.get("MemFree", 0)) // 1024
        except Exception:
            pass
            
    # Windows/Fallback 兜底
    if total_mb == 0:
        try:
            import psutil
            vm = psutil.virtual_memory()
            total_mb = vm.total // (1024 * 1024)
            available_mb = vm.available // (1024 * 1024)
        except Exception:
            total_mb = 8192
            available_mb = 5120

    used_mb = max(0, total_mb - available_mb)
    usage_pct = round((used_mb / total_mb * 100), 1) if total_mb > 0 else 0.0

    return {
        "total_mb": total_mb,
        "available_mb": available_mb,
        "used_mb": used_mb,
        "usage_pct": usage_pct
    }

def get_debian_arm_recommendations(
    cpu_info: Optional[Dict[str, Any]] = None,
    mem_info: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """基于 Debian 13 ARM 硬件特征给出最佳推理配置建议"""
    if cpu_info is None:
        cpu_info = get_arm_cpu_info()
    if mem_info is None:
        mem_info = get_system_memory()
    
    threads = cpu_info["total_threads"]
    if threads <= 2:
        recommended_threads = max(1, threads)
    elif threads <= 4:
        recommended_threads = threads - 1
    else:
        recommended_threads = threads - 2
    
    if mem_info["total_mb"] >= 16384:
        recommended_ctx = 8192
        model_tier = "可顺畅装载 Hy-MT3-1.8B / Hy-MT3-7B（24GB 内存亦可运行 Hy-MT3-30B-A3B Q4_K_M）"
    elif mem_info["total_mb"] >= 7500:
        recommended_ctx = 8192
        model_tier = "12GB/8GB 内存可流畅运行 Hy-MT3-1.8B-Q4_K_M（日常推荐）、Q8_0（效果好但慢）及 7B-Q4_K_M（高精度但慢）"
    elif mem_info["total_mb"] >= 3500:
        recommended_ctx = 4096
        model_tier = "推荐运行 Hy-MT3-1.8B-Q4_K_M (模型体积约 1.26 GB)"
    else:
        recommended_ctx = 2048
        model_tier = "推荐运行 Hy-MT3-1.8B-Q4_K_M 或开启 AngelSlim 极端量化"

    neon_tip = (
        "已检测到 ARM NEON 硬件向量加速：llama.cpp 启用 GGML_NATIVE + KleidiAI 优化内核，推理速度显著提升！"
        if cpu_info["features"]["neon_asimd"]
        else "推荐在 ARM64 编译 llama.cpp 时启用 -DGGML_NATIVE=ON -DGGML_CPU_KLEIDIAI=ON"
    )

    return {
        "recommended_threads": recommended_threads,
        "recommended_ctx": recommended_ctx,
        "model_tier_advice": model_tier,
        "acceleration_tip": neon_tip
    }

def get_full_hardware_report() -> Dict[str, Any]:
    """生成完整硬件诊断报告"""
    cpu = get_arm_cpu_info()
    mem = get_system_memory()
    recs = get_debian_arm_recommendations(cpu_info=cpu, mem_info=mem)
    
    os_name = "Linux Debian 13 (Trixie)" if os.path.exists("/etc/debian_version") else f"{platform.system()} {platform.release()}"
    
    return {
        "os": os_name,
        "cpu": cpu,
        "memory": mem,
        "recommendations": recs
    }
