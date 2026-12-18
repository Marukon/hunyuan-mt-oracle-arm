"""
Debian 13 ARM 架构硬件嗅探与状态监控模块
支持读取 /proc/cpuinfo, /proc/meminfo, lscpu 探测 aarch64 / ARM NEON 指令集与系统负载
"""
import os
import platform
import re
from typing import Dict, Any

def get_arm_cpu_info() -> Dict[str, Any]:
    """获取 CPU 详细信息与 ARM 架构特征"""
    arch = platform.machine()
    is_arm = "arm" in arch.lower() or "aarch64" in arch.lower()
    
    cpu_model = "Unknown Processor"
    cores = os.cpu_count() or 4
    has_neon = False
    has_sve = False
    has_fp16 = False
    
    # 尝试从 /proc/cpuinfo 读取详细信息
    if os.path.exists("/proc/cpuinfo"):
        try:
            with open("/proc/cpuinfo", "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
                
                # 提取型号名
                model_match = re.search(r"(?:model name|Hardware|Processor|CPU implementer)\s*:\s*(.+)", content, re.IGNORECASE)
                if model_match:
                    cpu_model = model_match.group(1).strip()
                
                # 检查 Features / Flags
                features_match = re.search(r"Features\s*:\s*(.+)", content, re.IGNORECASE)
                if features_match:
                    features = features_match.group(1).lower().split()
                    has_neon = any(feat in features for feat in ["neon", "asimd"])
                    has_sve = any("sve" in feat for feat in features)
                    has_fp16 = any(feat in features for feat in ["fp16", "fphp"])
        except Exception:
            pass

    # 非 Linux / 识别兜底
    if cpu_model == "Unknown Processor":
        cpu_model = platform.processor() or ("ARMv8/v9 Cortex Processor" if is_arm else "x86_64 Processor")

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

def get_debian_arm_recommendations() -> Dict[str, Any]:
    """基于 Debian 13 ARM 硬件特征给出最佳推理配置建议"""
    cpu_info = get_arm_cpu_info()
    mem_info = get_system_memory()
    
    threads = cpu_info["total_threads"]
    recommended_threads = max(1, threads - 1 if threads <= 4 else threads - 2)
    
    if mem_info["total_mb"] >= 16384:
        recommended_ctx = 8192
        model_tier = "可顺畅装载 Hy-MT3-1.8B / Hy-MT3-7B（24GB 内存亦可运行 Hy-MT3-30B-A3B Q4_K_M）"
    elif mem_info["total_mb"] >= 4096:
        recommended_ctx = 4096
        model_tier = "推荐运行 Hy-MT3-1.8B-Q4_K_M (模型体积约 1.35 GB)"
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
    recs = get_debian_arm_recommendations()
    
    os_name = "Linux Debian 13 (Trixie)" if os.path.exists("/etc/debian_version") else f"{platform.system()} {platform.release()}"
    
    return {
        "os": os_name,
        "cpu": cpu,
        "memory": mem,
        "recommendations": recs
    }
