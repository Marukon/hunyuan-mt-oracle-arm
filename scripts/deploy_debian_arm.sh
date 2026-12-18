#!/usr/bin/env bash
# ==============================================================================
# Hunyuan MT Oracle ARM · 一键部署与升级脚本 (Debian 13 / ARM64)
#
# 自动完成：编译最新 llama-server (ARM64 Native + KleidiAI) → aria2 多线程下载 Hy-MT3 模型
#           → 升级 Python 虚拟环境 → systemd 守护进程（llama-server + FastAPI）
#
# 通信约定（单入口架构，仅由你自己的 Nginx 对外提供 80/443 域名）：
#   - llama-server : 127.0.0.1:10800                            （仅内网，不对外暴露）
#   - FastAPI 后端 : unix:/run/hunyuan-web/hunyuan-web.sock     （不占用任何 TCP 端口）
#   - 静态前端     : 由你的 Nginx 直接读取 frontend/ 目录        （Nginx 托管）
#
# 用法：
#   ./deploy_debian_arm.sh                     # 交互式，会询问是否下载 Hy-MT3 模型
#   ./deploy_debian_arm.sh --download-model    # 不询问，直接下载默认 Hy-MT3-1.8B-Q4_K_M
#   ./deploy_debian_arm.sh --no-download-model # 不询问，跳过下载（稍后手动放置）
#   ./deploy_debian_arm.sh --upgrade-llama     # 强制拉取并重新编译最新 llama.cpp
#   ./deploy_debian_arm.sh --ctx 8192          # 指定 llama-server 上下文长度
#   ./deploy_debian_arm.sh --model-url <URL>   # 指定 GGUF 直链下载
#   ./deploy_debian_arm.sh --model /path/x.gguf# 指定使用已有的本地模型文件
#
# 本脚本不含 Nginx 站点配置，接入方法请参考 scripts/nginx_hunyuan.conf
# ==============================================================================

set -e

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="$(dirname "$SCRIPT_DIR")"
MODELS_DIR="$APP_ROOT/models"
RUNTIMES_DIR="$APP_ROOT/runtimes"
ARCH=$(uname -m)

# 统一端口 / Socket 约定
LLAMA_PORT=10800
WEB_RUNTIME_DIR="/run/hunyuan-web"
WEB_SOCKET="$WEB_RUNTIME_DIR/hunyuan-web.sock"

# ------------------------------------------------------------------------------
# 默认模型下载直链（Hy-MT3-1.8B Q4_K_M，支持 102 语种）
#   HuggingFace 与 ModelScope 双源，主链失败会自动尝试备用镜像
# ------------------------------------------------------------------------------
DEFAULT_MODEL_URL="https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/resolve/main/Hy-MT3-1.8B-Q4_K_M.gguf"
FALLBACK_MODEL_URL="https://www.modelscope.cn/models/Tencent-Hunyuan/Hy-MT3-1.8B-GGUF/resolve/master/Hy-MT3-1.8B-Q4_K_M.gguf"

# 可选参数解析
MODEL_ARG=""          # --model  指定使用已有的本地模型文件
MODEL_URL_ARG=""      # --model-url 指定下载直链
DOWNLOAD_MODE="ask"   # ask | yes | no
UPGRADE_LLAMA="no"    # yes | no
CTX_ARG=""            # --ctx 上下文长度覆盖
while [ $# -gt 0 ]; do
    case "$1" in
        --model)             MODEL_ARG="$2"; shift 2 ;;
        --model=*)           MODEL_ARG="${1#*=}"; shift ;;
        --model-url)         MODEL_URL_ARG="$2"; shift 2 ;;
        --model-url=*)       MODEL_URL_ARG="${1#*=}"; shift ;;
        --download-model)    DOWNLOAD_MODE="yes"; shift ;;
        --no-download-model) DOWNLOAD_MODE="no";  shift ;;
        --upgrade-llama|--rebuild-llama) UPGRADE_LLAMA="yes"; shift ;;
        --ctx)               CTX_ARG="$2"; shift 2 ;;
        --ctx=*)             CTX_ARG="${1#*=}"; shift ;;
        -h|--help)
            sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
            exit 0 ;;
        *) shift ;;
    esac
done

echo -e "${BLUE}==> Hunyuan MT Oracle ARM 后端部署 / 升级 ($(uname -m))${NC}"
mkdir -p "$MODELS_DIR" "$RUNTIMES_DIR"

# ---------- 1. 构建与下载依赖 ----------
echo -e "${BLUE}==> [1/7] 安装并升级构建依赖与 aria2...${NC}"
sudo apt-get update -qq
sudo apt-get install -y build-essential cmake git python3 python3-venv libssl-dev aria2 curl wget
sudo apt-get install -y --only-upgrade aria2 >/dev/null 2>&1 || true
if command -v aria2c >/dev/null 2>&1; then
    echo -e "${GREEN}[✔] aria2 就绪：$(aria2c --version | head -n 1)${NC}"
fi

# ---------- 2. 编译 llama-server ----------
LLAMA_BIN="$RUNTIMES_DIR/llama-server"
if [ "$UPGRADE_LLAMA" = "yes" ] && [ -f "$LLAMA_BIN" ]; then
    echo -e "${YELLOW}    检测到 --upgrade-llama，清理旧版 llama-server 并重新编译...${NC}"
    rm -f "$LLAMA_BIN"
fi

if [ -f "$LLAMA_BIN" ]; then
    echo -e "${GREEN}[✔] llama-server 已存在，跳过编译。如需升级，加参数 --upgrade-llama 重新执行脚本。${NC}"
else
    echo -e "${BLUE}==> [2/7] 编译最新 llama-server (静态链接)...${NC}"
    cd /tmp && rm -rf llama.cpp
    git clone --depth=1 https://github.com/ggml-org/llama.cpp.git
    cd llama.cpp

    CMAKE_COMMON_FLAGS=(
        -B build
        -DCMAKE_BUILD_TYPE=Release
        -DBUILD_SHARED_LIBS=OFF
        -DGGML_NATIVE=ON
        -DLLAMA_BUILD_TESTS=OFF
        -DLLAMA_BUILD_TOOLS=ON
        -DLLAMA_BUILD_EXAMPLES=OFF
        -DLLAMA_BUILD_SERVER=ON
    )

    if [[ "$ARCH" == "aarch64" || "$ARCH" == "arm64" ]]; then
        echo -e "${GREEN}    [ARM64] 启用 GGML_NATIVE + Arm KleidiAI 加速内核${NC}"
        if ! cmake "${CMAKE_COMMON_FLAGS[@]}" -DGGML_CPU_KLEIDIAI=ON; then
            echo -e "${YELLOW}    [!] KleidiAI 拉取或配置失败，回退为标准 ARM64 Native 编译...${NC}"
            rm -rf build
            cmake "${CMAKE_COMMON_FLAGS[@]}"
        fi
    else
        cmake "${CMAKE_COMMON_FLAGS[@]}"
    fi

    cmake --build build -j"$(nproc)" --target llama-server
    cp build/bin/llama-server "$LLAMA_BIN"
    chmod +x "$LLAMA_BIN"
    echo -e "${GREEN}[✔] llama-server 编译完成：$LLAMA_BIN${NC}"
fi

# ---------- 3. 准备模型（不检索本地目录，直接询问是否下载） ----------
echo -e "${BLUE}==> [3/7] 准备 Hy-MT3 模型文件...${NC}"
echo -e "    模型目录：$MODELS_DIR"

MODEL_FILE=""

# 使用 aria2c 16 线程下载到 models/ 目录（失败时自动回退 wget）
download_model() {
    url="$1"
    name="$(basename "${url%%\?*}")"
    [ -z "$name" ] && name="model.gguf"
    MODEL_FILE="$MODELS_DIR/$name"
    echo -e "${BLUE}    直链：$url${NC}"
    echo -e "${BLUE}    保存：$MODEL_FILE${NC}"

    if command -v aria2c >/dev/null 2>&1; then
        aria2c -c \
            -x 16 -s 16 -k 1M \
            --file-allocation=none \
            --allow-overwrite=true \
            --auto-file-renaming=false \
            --max-tries=5 --retry-wait=3 \
            --connect-timeout=15 --timeout=60 \
            --summary-interval=5 \
            -d "$MODELS_DIR" -o "$name" "$url" || {
                echo -e "${YELLOW}    [!] aria2c 下载中断，尝试使用 wget 续传...${NC}"
                wget -c -O "$MODEL_FILE" "$url" || return 1
            }
    else
        wget -c -O "$MODEL_FILE" "$url" || return 1
    fi

    if [ ! -s "$MODEL_FILE" ]; then
        echo -e "${YELLOW}    [!] 文件为空，判定下载失败${NC}"
        return 1
    fi
    return 0
}

if [ -n "$MODEL_ARG" ]; then
    # A) 用户显式指定了已有的模型文件（只校验，不检索目录）
    if [ -f "$MODEL_ARG" ]; then
        MODEL_FILE="$MODEL_ARG"
        echo -e "${GREEN}[✔] 使用指定的本地模型：$MODEL_FILE${NC}"
    else
        echo -e "${YELLOW}[!] --model 指定的文件不存在：$MODEL_ARG${NC}"
        exit 1
    fi
else
    # B) 询问用户是否现在下载
    DO_DOWNLOAD="no"
    case "$DOWNLOAD_MODE" in
        yes) DO_DOWNLOAD="yes" ;;
        no)  DO_DOWNLOAD="no" ;;
        *)
            if [ -t 0 ]; then
                echo ""
                echo -e "${YELLOW}    是否现在下载混元翻译模型（Hy-MT3-1.8B Q4_K_M，约 1.35 GB）？${NC}"
                printf "    下载模型？[Y/n] "
                read -r answer
                case "$answer" in
                    ""|y|Y|yes|YES) DO_DOWNLOAD="yes" ;;
                    *)              DO_DOWNLOAD="no"  ;;
                esac
            else
                echo -e "${YELLOW}[!] 非交互式终端，未指定参数时默认跳过下载。${NC}"
                echo -e "${YELLOW}    需要下载请加参数：--download-model（或 --model-url <直链>）${NC}"
            fi
            ;;
    esac

    if [ "$DO_DOWNLOAD" = "yes" ]; then
        # 允许自定义直链，否则用默认链
        if [ -n "$MODEL_URL_ARG" ]; then
            TARGET_URL="$MODEL_URL_ARG"
        elif [ -t 0 ]; then
            printf "    GGUF 直链（回车使用默认 Hy-MT3-1.8B-Q4_K_M）："
            read -r custom_url
            TARGET_URL="${custom_url:-$DEFAULT_MODEL_URL}"
        else
            TARGET_URL="$DEFAULT_MODEL_URL"
        fi

        if ! download_model "$TARGET_URL"; then
            echo -e "${YELLOW}[!] 主下载链失败，尝试 ModelScope 备用镜像...${NC}"
            if ! download_model "$FALLBACK_MODEL_URL"; then
                echo -e "${YELLOW}[!] 下载失败：请检查网络连通性，或用 --model-url 指定其它 GGUF 直链后重试。${NC}"
                exit 1
            fi
        fi
        echo -e "${GREEN}[✔] 模型下载完成：$(basename "$MODEL_FILE")  ($(du -h "$MODEL_FILE" | cut -f1))${NC}"
    else
        # 用户选择不下载：可现场给一个已有路径，或稍后自行放置
        echo -e "${YELLOW}    已跳过下载，请稍后把 .gguf 文件放入：$MODELS_DIR${NC}"
        if [ -t 0 ]; then
            printf "    或现在输入已有模型的绝对路径（直接回车跳过）："
            read -r manual_path
            if [ -n "$manual_path" ]; then
                if [ -f "$manual_path" ]; then
                    MODEL_FILE="$manual_path"
                    echo -e "${GREEN}[✔] 使用本地模型：$MODEL_FILE${NC}"
                else
                    echo -e "${YELLOW}[!] 路径不存在：$manual_path${NC}"
                    exit 1
                fi
            fi
        fi
        if [ -z "$MODEL_FILE" ]; then
            EXISTING_ENV_MODEL=""
            if [ -f "$APP_ROOT/backend/llama_env.conf" ]; then
                EXISTING_ENV_MODEL="$(grep -E '^LLAMA_MODEL=' "$APP_ROOT/backend/llama_env.conf" | head -n 1 | cut -d'=' -f2- | tr -d '"' | tr -d "'")"
            fi
            if [ -n "$EXISTING_ENV_MODEL" ] && [ -f "$EXISTING_ENV_MODEL" ]; then
                MODEL_FILE="$EXISTING_ENV_MODEL"
                echo -e "${GREEN}[✔] 沿用 llama_env.conf 中已选模型：$MODEL_FILE${NC}"
            else
                FIRST_EXISTING_GGUF="$(ls -1 "$MODELS_DIR"/*.gguf 2>/dev/null | head -n 1 || true)"
                if [ -n "$FIRST_EXISTING_GGUF" ] && [ -f "$FIRST_EXISTING_GGUF" ]; then
                    MODEL_FILE="$FIRST_EXISTING_GGUF"
                    echo -e "${GREEN}[✔] 检测到已有本地模型：$MODEL_FILE${NC}"
                else
                    MODEL_FILE="$MODELS_DIR/Hy-MT3-1.8B-Q4_K_M.gguf"
                    echo -e "${YELLOW}[!] 暂未提供模型，systemd 将以占位路径写入，推理服务启动会失败。${NC}"
                    echo -e "${YELLOW}    下载完成后执行以下两条命令即可恢复：${NC}"
                    echo -e "      aria2c -c -x 16 -s 16 -k 1M -d \"$MODELS_DIR\" -o Hy-MT3-1.8B-Q4_K_M.gguf \"$DEFAULT_MODEL_URL\""
                    echo -e "      sudo systemctl restart hunyuan-llama"
                fi
            fi
        fi
    fi
fi

# ---------- 4. 推理环境配置文件 (永久保存线程数 / 上下文 / 当前模型) ----------
echo -e "${BLUE}==> [4/7] 初始化/更新推理环境配置 (llama_env.conf)...${NC}"
LLAMA_ENV_FILE="$APP_ROOT/backend/llama_env.conf"
TOTAL_CORES=$(nproc)
if [ "$TOTAL_CORES" -le 2 ]; then
    REC_THREADS=$TOTAL_CORES
elif [ "$TOTAL_CORES" -le 4 ]; then
    REC_THREADS=$(( TOTAL_CORES - 1 ))
else
    REC_THREADS=$(( TOTAL_CORES - 2 ))
fi

TOTAL_MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 4096)
if [ "$TOTAL_MEM_MB" -ge 16000 ]; then
    REC_CTX=8192
elif [ "$TOTAL_MEM_MB" -ge 3500 ]; then
    REC_CTX=4096
else
    REC_CTX=2048
fi

CUR_THREADS=""
CUR_CTX=""
if [ -f "$LLAMA_ENV_FILE" ]; then
    CUR_THREADS="$(grep -E '^LLAMA_THREADS=' "$LLAMA_ENV_FILE" | head -n 1 | cut -d'=' -f2- | tr -d '"' | tr -d "'")"
    CUR_CTX="$(grep -E '^LLAMA_CTX=' "$LLAMA_ENV_FILE" | head -n 1 | cut -d'=' -f2- | tr -d '"' | tr -d "'")"
fi

FINAL_THREADS="${CUR_THREADS:-$REC_THREADS}"
if [ -n "$CTX_ARG" ]; then
    FINAL_CTX="$CTX_ARG"
else
    FINAL_CTX="${CUR_CTX:-$REC_CTX}"
fi

cat > "$LLAMA_ENV_FILE" <<EOF
LLAMA_THREADS=${FINAL_THREADS}
LLAMA_CTX=${FINAL_CTX}
LLAMA_MODEL=${MODEL_FILE}
EOF
echo -e "${GREEN}[✔] 已写入持久化配置 llama_env.conf (THREADS=${FINAL_THREADS}, CTX=${FINAL_CTX}, MODEL=$(basename "$MODEL_FILE"))${NC}"

# ---------- 5. Python 虚拟环境 ----------
echo -e "${BLUE}==> [5/7] 配置并升级 Python 虚拟环境...${NC}"
cd "$APP_ROOT/backend"
[ ! -d venv ] && python3 -m venv venv
source venv/bin/activate
pip install -q --upgrade pip
pip install -q --upgrade -r requirements.txt
echo -e "${GREEN}[✔] Python 依赖安装/升级完成${NC}"

# ---------- 6. 探测 Nginx 运行用户 ----------
# FastAPI 通过 Unix socket 对外提供服务，必须保证 Nginx 的 worker 用户有权连接该 socket。
echo -e "${BLUE}==> [6/7] 探测 Nginx 运行用户...${NC}"
NGINX_USER="$(awk -F'[[:space:];]+' '/^[[:space:]]*user[[:space:]]/ {print $2; exit}' /etc/nginx/nginx.conf 2>/dev/null)"
if [ -z "$NGINX_USER" ] || ! getent group "$NGINX_USER" >/dev/null 2>&1; then
    NGINX_USER="www-data"
fi

if getent group "$NGINX_USER" >/dev/null 2>&1; then
    echo -e "${GREEN}[✔] Nginx 运行用户/组：$NGINX_USER (socket 权限 0770)${NC}"
    WEB_GROUP_LINE="Group=$NGINX_USER"
    WEB_UMASK_LINE="UMask=0007"
else
    echo -e "${YELLOW}[!] 未找到可用的 Nginx 用户组，socket 将以 0777 权限创建，请自行收紧权限。${NC}"
    WEB_GROUP_LINE=""
    WEB_UMASK_LINE="UMask=0000"
fi

# ---------- 7. systemd 服务与免密热重启权限 ----------
echo -e "${BLUE}==> [7/7] 写入 systemd 服务文件...${NC}"
echo -e "${GREEN}[✔] 上下文窗口大小：-c ${FINAL_CTX} · 活跃模型：$(basename "$MODEL_FILE")${NC}"

LLAMA_HELP="$("$LLAMA_BIN" --help 2>&1 || true)"
LLAMA_EXTRA_ARGS=""
if printf '%s' "$LLAMA_HELP" | grep -q -- '--parallel'; then
    LLAMA_EXTRA_ARGS="$LLAMA_EXTRA_ARGS -np 1"
fi
if printf '%s' "$LLAMA_HELP" | grep -q -- '--cache-ram'; then
    LLAMA_EXTRA_ARGS="$LLAMA_EXTRA_ARGS --cache-ram 512"
fi
if printf '%s' "$LLAMA_HELP" | grep -q -- '--flash-attn'; then
    if printf '%s' "$LLAMA_HELP" | grep -A1 -- '--flash-attn' | grep -qi 'auto'; then
        LLAMA_EXTRA_ARGS="$LLAMA_EXTRA_ARGS -fa auto"
    elif printf '%s' "$LLAMA_HELP" | grep -A1 -- '--flash-attn' | grep -qiE 'on.*off'; then
        LLAMA_EXTRA_ARGS="$LLAMA_EXTRA_ARGS -fa on"
    else
        LLAMA_EXTRA_ARGS="$LLAMA_EXTRA_ARGS -fa"
    fi
fi

# 推理引擎（llama-server，仅监听内网 10800；参数全部从 llama_env.conf 读取以支持网页端永久切换）
sudo tee /etc/systemd/system/hunyuan-llama.service > /dev/null <<EOF
[Unit]
Description=Hunyuan Hy-MT3 Inference (llama-server ARM64)
After=network.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$APP_ROOT
Environment=LLAMA_THREADS=$FINAL_THREADS
Environment=LLAMA_CTX=$FINAL_CTX
Environment=LLAMA_MODEL=$MODEL_FILE
EnvironmentFile=$LLAMA_ENV_FILE
ExecStart=$LLAMA_BIN -m \${LLAMA_MODEL} --port $LLAMA_PORT --host 127.0.0.1 -c \${LLAMA_CTX}${LLAMA_EXTRA_ARGS} -b 512 -ub 256 --jinja -t \${LLAMA_THREADS}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

# 允许 Web 后端在网页端切换模型/调整线程与上下文后热重启 hunyuan-llama.service
SYSTEMCTL_BIN="$(command -v systemctl)"
SUDOERS_TMP="$(mktemp)"
cat > "$SUDOERS_TMP" <<EOF
$USER ALL=(root) NOPASSWD: $SYSTEMCTL_BIN restart hunyuan-llama.service, $SYSTEMCTL_BIN restart hunyuan-llama
EOF
if sudo visudo -cf "$SUDOERS_TMP" >/dev/null 2>&1; then
    sudo install -m 0440 -o root -g root "$SUDOERS_TMP" /etc/sudoers.d/hunyuan-mt
    echo -e "${GREEN}[✔] 已配置 Web 端热重启权限 (/etc/sudoers.d/hunyuan-mt)${NC}"
else
    echo -e "${YELLOW}[!] sudoers 语法校验未通过，跳过写入 /etc/sudoers.d/hunyuan-mt${NC}"
fi
rm -f "$SUDOERS_TMP"

# FastAPI 后端（Unix socket，不占用任何 TCP 端口，由你自己的 Nginx 反代）
sudo tee /etc/systemd/system/hunyuan-web.service > /dev/null <<EOF
[Unit]
Description=Hunyuan Web Translator (FastAPI via Unix Socket)
After=network.target hunyuan-llama.service

[Service]
Type=simple
User=$USER
$WEB_GROUP_LINE
$WEB_UMASK_LINE
RuntimeDirectory=hunyuan-web
RuntimeDirectoryMode=0755
WorkingDirectory=$APP_ROOT/backend
Environment=LLAMA_SERVER_URL=http://127.0.0.1:$LLAMA_PORT
Environment=SERVE_FRONTEND=0
ExecStart=$APP_ROOT/backend/venv/bin/uvicorn app:app --uds $WEB_SOCKET
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable hunyuan-llama.service hunyuan-web.service
sudo systemctl restart hunyuan-llama.service hunyuan-web.service

# 前端资源版本号说明：
#   frontend/index.html 中 css/js/favicon 的 ?v= 版本号由人工维护（当前 2.0.x）。
#   修改 frontend/ 下任意样式或脚本后，请手动递增该版本号以击穿浏览器缓存。
#   （曾经的自动 mtime 方案 bump_versions.py 已删除，不再使用。）

echo ""
echo -e "${GREEN}================================================================${NC}"
echo -e "${GREEN}[✔] 后端部署完成，两个 systemd 服务已启动${NC}"
echo -e "  llama-server  → 127.0.0.1:${LLAMA_PORT}   （仅本机，不对外暴露）"
echo -e "  FastAPI 后端  → unix:${WEB_SOCKET}   （不占用 TCP 端口）"
echo -e ""
echo -e "  查看服务状态：sudo systemctl status hunyuan-llama hunyuan-web"
echo -e "  跟踪推理日志：journalctl -u hunyuan-llama -f"
echo -e ""
echo -e "${YELLOW}  最后一步（必须执行）：把前端与 API 接入 Nginx${NC}"
echo -e "    1) 参考 scripts/nginx_hunyuan.conf 写入站点配置"
echo -e "    2) root 指向本项目 frontend/ 目录（Nginx 直接托管静态文件）"
echo -e "    3) location /api/ 反代 unix:${WEB_SOCKET}（保留 proxy_buffering off）"
echo -e "    4) sudo nginx -t && sudo systemctl reload nginx"
echo -e "    完成后浏览器直接访问域名即可，无需再进任何目录手动操作。"
echo -e "${GREEN}================================================================${NC}"
