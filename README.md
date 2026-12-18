# Hunyuan MT Oracle ARM

面向 **Debian 13 / ARM64** 的本地化混元 **Hy-MT3** 翻译 Web 服务：最新 `llama.cpp` (`llama-server`) 本地推理 + FastAPI 后端 + `aria2` 多线程模型下载 + 零依赖前端，
对外只暴露 Nginx 一个入口，无任何外部 API 依赖，数据不出内网。

```
浏览器  ──▶  Nginx (80 / 443)
               ├── /        → frontend/ 静态文件（Nginx 直接读，零额外进程）
               └── /api/    → FastAPI (Unix domain socket，不占 TCP 端口)
                                └──▶ llama-server  127.0.0.1:10800（仅本机）
```

---

## 目录

- [功能特性](#功能特性)
- [目录结构](#目录结构)
- [环境要求](#环境要求)
- [快速部署（一键脚本，推荐）](#快速部署一键脚本推荐)
- [手动分步部署](#手动分步部署)
- [接入 Nginx（必需）](#接入-nginx必需)
- [API 参考](#api-参考)
- [配置与调优](#配置与调优)
- [前端开发约定](#前端开发约定)
- [常见问题（FAQ）](#常见问题faq)
- [更新与卸载](#更新与卸载)
- [致谢与许可](#致谢与许可)

---

## 功能特性

| 能力 | 说明 |
|---|---|
| 🧠 本地推理 | 最新 llama.cpp 编译静态 `llama-server`，ARM64 启用 `GGML_NATIVE` + `Arm KleidiAI` 加速内核，原生支持 Hy-MT3 (`hunyuan-dense` / `hy_v3`) |
| 🌍 102 语种 | 对齐 **Hy-MT3** 全量 102 语种（含粤语、藏语、维吾尔语、传统蒙古语等及 64 种新增小语种），自带官方风格/术语/上下文模板 |
| 🚀 aria2 下载 | 部署脚本与 Web 模型管理均内置 `aria2c` 16 线程断点续传（缺失时自动降级 `wget` / `httpx`），支持 HuggingFace 与 ModelScope 双源 |
| 🔌 单入口架构 | 对外仅 Nginx 的 80/443；FastAPI 走 Unix socket；llama-server 仅监听 `127.0.0.1:10800` |
| 🎯 三模合一 | **自动模式**（短词自动走词典、长文自动走直译）、**词典模式**（Markdown 结构化解析）、**翻译模式**（纯净直译） |
| 📖 词典渲染 | 零依赖 Markdown 渲染器，词头着色、词性胶囊、音标高亮；模型不守格式时自动归一化补全 |
| 📝 翻译风格 | 通用 / **学术论文** 两套预设，通过提示词注入语域约束（术语统一、客观书面、保留引用与公式编号） |
| 🧹 学术文本清洗 | 前端 + 后端双实现的 PDF 复制文本清洗：连字还原、断词连字符合并、异常换行归一 |
| ⚡ 实时流式 | SSE 打字机输出，前端 `requestAnimationFrame` 节流渲染；后端 `proxy_buffering off` 保证零延迟 |
| 💻 硬件面板 | 设置页实时读取 CPU 型号、架构、NEON 支持、内存占用，并支持在线调节推理线程数 |
| 📚 历史记录 | 本地 `localStorage` 持久化，抽屉式回看与一键清空 |

---

## 目录结构

```
hunyuan-mt-oracle-arm/
├── backend/                     # FastAPI 服务端
│   ├── app.py                   # API 网关、SSE 流式接口、静态托管开关
│   ├── hunyuan_engine.py        # 提示词工程 + llama-server 通信管道（含风格注入）
│   ├── hardware_arm.py          # ARM 硬件嗅探、内存 / 线程推荐
│   ├── text_cleaner.py          # 学术级 PDF 文本清洗（Python 实现）
│   ├── llama_env.conf           # 推理线程配置（部署脚本生成，Web 设置页可改）
│   └── requirements.txt         # Python 依赖
├── frontend/                    # 纯静态前端（全部平铺，便于整体上传）
│   ├── index.html               # 主页面
│   ├── style.css                # 样式与暗色主题
│   ├── app.js                   # 交互驱动、SSE 渲染、状态持久化
│   ├── markdown.js              # 词典模式 Markdown 渲染器
│   ├── text_cleaner.js          # 浏览器端文本清洗（与 Python 版逻辑对齐）
│   └── favicon.ico              # 站点图标
├── scripts/
│   ├── deploy_debian_arm.sh     # 一键部署脚本
│   └── nginx_hunyuan.conf       # Nginx 站点配置模板
├── models/                      # 模型目录（部署时自动创建，GGUF 放这里）
└── runtimes/                    # 编译产物（部署时自动创建，存放 llama-server）
```

---

## 环境要求

| 项目 | 要求 |
|---|---|
| 操作系统 | Debian 13 (trixie) / Ubuntu 24.04+，**ARM64 (aarch64)** 为推荐平台（x86_64 同样可用，但不启用 NEON 专用编译项） |
| CPU / 内存 | 4 核 4 GB 起可跑 1.8B Q4 量化；7B Q4 建议 ≥ 8 GB 内存 |
| 磁盘 | 编译过程约需 3 GB（llama.cpp 源码 + 中间产物），模型另计（Hy-MT3-1.8B Q4 ≈ 1.35 GB） |
| 软件 | `bash`、`sudo` 权限、`git`、`cmake`、`gcc`、`python3-venv`、`libssl-dev`、`aria2`、`nginx`（脚本会自动安装并升级除 nginx 外的依赖） |
| 网络 | 首次部署需能访问 GitHub（拉取 llama.cpp）与模型下载站（HuggingFace / ModelScope） |

---

## 快速部署（一键脚本，推荐）

### 1. 获取代码

```bash
sudo mkdir -p /var/www && cd /var/www
git clone https://github.com/Marukon/hunyuan-mt-oracle-arm.git
cd hunyuan-mt-oracle-arm
```

### 2. 运行部署脚本

```bash
chmod +x scripts/deploy_debian_arm.sh
./scripts/deploy_debian_arm.sh
```

脚本会依次执行 7 个步骤：

| 步骤 | 内容 |
|---|---|
| `[1/7]` | `apt` 安装并升级构建依赖（build-essential / cmake / git / python3-venv / libssl-dev / aria2） |
| `[2/7]` | 克隆最新 llama.cpp 并**就地静态编译** `llama-server`（ARM64 启用 `GGML_NATIVE` + `KleidiAI`），产物放入 `runtimes/` |
| `[3/7]` | **询问是否现在下载 Hy-MT3 模型**（默认 `Y`），使用 `aria2c` 16 线程断点续传到 `models/`，主链失败自动切换 ModelScope 镜像 |
| `[4/7]` | 生成 `backend/llama_env.conf`，按 CPU 核心数给出推荐线程数 |
| `[5/7]` | 创建/升级 `backend/venv` 并更新 `requirements.txt` 依赖 |
| `[6/7]` | 探测 Nginx 运行用户（默认 `www-data`），用于 socket 权限协同 |
| `[7/7]` | 写入并重启 `hunyuan-llama.service` 与 `hunyuan-web.service`（按内存自动匹配 `-c 4096/8192` 并启用 `--jinja`） |

第 3 步的交互长这样：

```
==> [3/7] 准备 Hy-MT3 模型文件...
    模型目录：/var/www/hunyuan-mt-oracle-arm/models

    是否现在下载混元翻译模型（Hy-MT3-1.8B Q4_K_M，约 1.35 GB）？
    下载模型？[Y/n] y
    GGUF 直链（回车使用默认 Hy-MT3-1.8B-Q4_K_M）：
    直链：https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/resolve/main/Hy-MT3-1.8B-Q4_K_M.gguf
    保存：/var/www/hunyuan-mt-oracle-arm/models/Hy-MT3-1.8B-Q4_K_M.gguf
[✔] 模型下载完成：Hy-MT3-1.8B-Q4_K_M.gguf  (1.3G)
```

> 不想联网下载？第 3 步输入 `n`，脚本会再问一次"已有模型的绝对路径"，留空则稍后自行放置模型并重启服务即可。
>
> 默认直链指向 HuggingFace 官方仓库 `tencent/Hy-MT3-1.8B-GGUF` 的 `Hy-MT3-1.8B-Q4_K_M.gguf`（约 1.35 GB），
> 主链失败会自动切换 ModelScope 镜像；若需切换 7B / 30B-A3B 或其他版本，用 `--model-url <新直链>` 覆盖即可。

### 3. 脚本参数（非交互部署 / 升级 / 自定义模型）

```bash
./scripts/deploy_debian_arm.sh                     # 交互式（默认行为）
./scripts/deploy_debian_arm.sh --download-model    # 不询问，直接下载默认 Hy-MT3-1.8B-Q4_K_M
./scripts/deploy_debian_arm.sh --no-download-model # 不询问，跳过下载
./scripts/deploy_debian_arm.sh --upgrade-llama     # 强制拉取并重新编译最新 llama-server
./scripts/deploy_debian_arm.sh --ctx 8192          # 自定义 llama-server 上下文长度
./scripts/deploy_debian_arm.sh --model-url <URL>   # 指定任意 GGUF 直链下载
./scripts/deploy_debian_arm.sh --model /path/x.gguf# 使用本地已有的模型文件（只校验，不复制）
./scripts/deploy_debian_arm.sh --help              # 查看用法
```

### 4. 验证服务

```bash
# 推理引擎与后端服务状态
sudo systemctl status hunyuan-llama hunyuan-web

# 后端 API 是否就绪
curl http://127.0.0.1:10800/v1/models          # llama-server
curl --unix-socket /run/hunyuan-web/hunyuan-web.sock http://localhost/api/status

# 跟踪推理日志
journalctl -u hunyuan-llama -f
```

三个检查点都通过后，进入下一节接入 Nginx，即可用浏览器访问。

---

## 手动分步部署

不喜欢一键脚本，或需要自定义路径时，按下面步骤执行。

### 1. 编译 llama-server

```bash
cd /var/www/hunyuan-mt-oracle-arm
mkdir -p runtimes models

cd /tmp && rm -rf llama.cpp
git clone --depth=1 https://github.com/ggml-org/llama.cpp.git
cd llama.cpp

# ARM64 平台（静态编译 + Native + KleidiAI）
cmake -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=ON -DGGML_CPU_KLEIDIAI=ON -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=ON
# x86_64 平台去掉 -DGGML_CPU_KLEIDIAI=ON

cmake --build build -j$(nproc) --target llama-server
cp build/bin/llama-server /var/www/hunyuan-mt-oracle-arm/runtimes/llama-server
chmod +x /var/www/hunyuan-mt-oracle-arm/runtimes/llama-server
```

### 2. 下载模型（aria2c 16 线程）

```bash
cd /var/www/hunyuan-mt-oracle-arm/models
aria2c -c -x 16 -s 16 -k 1M -o Hy-MT3-1.8B-Q4_K_M.gguf \
  "https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/resolve/main/Hy-MT3-1.8B-Q4_K_M.gguf"
# 国内网络可用 ModelScope 镜像：
# aria2c -c -x 16 -s 16 -k 1M -o Hy-MT3-1.8B-Q4_K_M.gguf \
#   "https://www.modelscope.cn/models/Tencent-Hunyuan/Hy-MT3-1.8B-GGUF/resolve/master/Hy-MT3-1.8B-Q4_K_M.gguf"
```

> 支持 `Hy-MT3-1.8B`、`Hy-MT3-7B` 及 `Hy-MT3-30B-A3B` 等 GGUF 模型，修改 systemd 里的 `-m` 路径即可；后端会自动识别模型体量并匹配推荐采样参数。

### 3. Python 环境

```bash
cd /var/www/hunyuan-mt-oracle-arm/backend
python3 -m venv venv
source venv/bin/activate
pip install -U pip
pip install -r requirements.txt
```

### 4. 持久化配置（llama_env.conf）

```bash
cat > /var/www/hunyuan-mt-oracle-arm/backend/llama_env.conf <<'EOF'
LLAMA_THREADS=3
LLAMA_CTX=4096
LLAMA_MODEL=/var/www/hunyuan-mt-oracle-arm/models/Hy-MT3-1.8B-Q4_K_M.gguf
EOF
```

### 5. systemd 服务

`/etc/systemd/system/hunyuan-llama.service`：

```ini
[Unit]
Description=Hunyuan Hy-MT3 Inference (llama-server ARM64)
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/hunyuan-mt-oracle-arm
Environment=LLAMA_THREADS=3
Environment=LLAMA_CTX=4096
Environment=LLAMA_MODEL=/var/www/hunyuan-mt-oracle-arm/models/Hy-MT3-1.8B-Q4_K_M.gguf
EnvironmentFile=/var/www/hunyuan-mt-oracle-arm/backend/llama_env.conf
ExecStart=/var/www/hunyuan-mt-oracle-arm/runtimes/llama-server -m ${LLAMA_MODEL} --port 10800 --host 127.0.0.1 -c ${LLAMA_CTX} --jinja -t ${LLAMA_THREADS}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/hunyuan-web.service`：

```ini
[Unit]
Description=Hunyuan Web Translator (FastAPI via Unix Socket)
After=network.target hunyuan-llama.service

[Service]
Type=simple
User=www-data
Group=www-data
UMask=0007
RuntimeDirectory=hunyuan-web
RuntimeDirectoryMode=0755
WorkingDirectory=/var/www/hunyuan-mt-oracle-arm/backend
Environment=LLAMA_SERVER_URL=http://127.0.0.1:10800
Environment=SERVE_FRONTEND=0
ExecStart=/var/www/hunyuan-mt-oracle-arm/backend/venv/bin/uvicorn app:app --uds /run/hunyuan-web/hunyuan-web.sock
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now hunyuan-llama.service hunyuan-web.service
```

---

## 接入 Nginx（必需）

模板见 `scripts/nginx_hunyuan.conf`，核心要点：

```nginx
server {
    listen 80;
    server_name your-domain.com;

    root /var/www/hunyuan-mt-oracle-arm/frontend;   # ← 改成你的实际路径
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # 静态资源强缓存（前端用 ?v= 版本号主动击穿）
    location ~* \.(css|js|mjs|png|jpe?g|gif|svg|ico|webp|woff2?|ttf)$ {
        expires 30d;
        access_log off;
        try_files $uri =404;
    }

    # API：反代到 Unix socket
    location /api/ {
        proxy_pass http://unix:/run/hunyuan-web/hunyuan-web.sock;

        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection        "";

        proxy_buffering off;      # 关键：关闭缓冲，否则打字机 SSE 会一顿一顿
        proxy_cache off;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
        chunked_transfer_encoding on;
    }

    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options SAMEORIGIN always;
    add_header Referrer-Policy no-referrer-when-downgrade always;
}
```

应用配置：

```bash
sudo cp scripts/nginx_hunyuan.conf /etc/nginx/sites-available/hunyuan-mt
sudo ln -s /etc/nginx/sites-available/hunyuan-mt /etc/nginx/sites-enabled/
# 编辑 server_name 与 root 为你的实际值
sudo nginx -t && sudo systemctl reload nginx
```

### HTTPS

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

### 加访问密码（可选，HTTP 401 Basic Auth）

**只在 `server` 块里加两行**，其它地方（尤其是 `location /api/` 反代块）**不需要、也不要**再写任何认证指令：

```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;
    root /var/www/hunyuan-mt-oracle-arm/frontend;

    # ↓↓↓ 就加这两行，作用域覆盖本 server 下所有 location，包含 /api/
    auth_basic "Authorization";
    auth_basic_user_file /etc/nginx/.htpasswd;
    # ↑↑↑

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        # 只写反代，禁止在这里加 auth_basic / satisfy 等认证配置
        proxy_pass http://unix:/run/hunyuan-web/hunyuan-web.sock;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_buffering off;          # SSE 必须保持关闭缓冲
        proxy_read_timeout 600s;
    }
}
```

生成密码文件（Debian）：

```bash
sudo apt install -y apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd <用户名>
sudo nginx -t && sudo systemctl reload nginx
```

宝塔面板用户：进「网站 → 你的站点 → 配置文件」，把这两行加到 `server { }` 里即可（密码文件路径按面板实际填写，例如 `/www/server/pass/你的域名.pass`）。

#### 为什么认证写在 server 级就能保护 API

1. `auth_basic` 是**继承性指令**：写在 `server` 块，其下所有 `location`（含 `location /api/`）自动生效，无需重复配置；
2. 浏览器通过页面登录后会把这个域的凭据放进**认证缓存**，此后同源的所有 `fetch`（包括 SSE 的 `/api/translate`）都会自动带上 `Authorization: Basic ...`；
3. 若真的需要"内网免密、外网要密"这类例外，那属于**访问控制**需求，应放在 `location /api/` 内用 `allow / deny` 表达，而**不是**重复添加 `auth_basic`。

> ⚠️ 两点提醒：
> 1. 请勿用 `https://用户:密码@域名/` 这种内嵌凭据的地址访问——浏览器规范禁止 `fetch` 使用含 userinfo 的 URL。
>    本项目前端已用 `location.origin` 拼接 API 地址规避该问题，但仍建议直接在导航弹窗中登录。
> 2. 401 认证**不会**对 `fetch` 弹出登录框（弹窗只发生在导航请求上）。若看到"服务端连接中断"，先刷新页面并在弹窗里登录一次即可。

### 权限提示

Nginx 的 worker 用户（Debian 默认 `www-data`）必须能读取 `root` 指向的目录，并且能连接 `/run/hunyuan-web/hunyuan-web.sock`。
一键脚本已通过 `Group=` + `UMask=0007` 让服务组与 Nginx 用户一致，从而只给组内 0770 权限，无需 0777 裸放。

---

## API 参考

所有接口默认前缀 `/api/`，返回 JSON；`/api/translate` 为 SSE 流。

| 方法 | 路径 | 说明 |
|---|---|---|
| `POST` | `/api/translate` | 流式翻译 / 词典解析（SSE） |
| `GET` | `/api/status` | 推理引擎与后端运行状态 |
| `GET` | `/api/hardware` | CPU 型号、架构、NEON 支持、内存与推荐配置 |
| `GET` | `/api/config` | 读取持久化的推理线程数、上下文长度与当前选中模型 |
| `POST` | `/api/config` | 永久保存线程数 / 上下文长度到 `llama_env.conf` 并重启 llama-server |
| `GET` | `/api/settings` | 读取服务端永久保存的前端与采样优化设置（`settings.json`） |
| `POST` | `/api/settings` | 永久保存前端与采样优化设置到 `settings.json` |
| `POST` | `/api/clean` | 学术级文本清洗（可单独调用） |
| `GET` | `/api/models` | 列出 `models/` 下的 GGUF 文件（含校验与选中状态）、Hy-MT3 预设与下载任务 |
| `POST` | `/api/models/select` | 选择并永久切换活跃 GGUF 模型，自动重启 `llama-server` |
| `POST` | `/api/models/download` | 后台 `aria2c` 16 线程直链下载模型（自动降级 `httpx`） |
| `POST` | `/api/models/download/{task_id}/cancel` | 取消进行中的模型下载任务 |

### `POST /api/translate` 请求体

```json
{
  "text": "The results demonstrate a significant improvement.",
  "source_lang": "auto",
  "target_lang": "zh-Hans",
  "mode": "auto",
  "show_phonetics": false,
  "show_examples": false,
  "transl_style": "academic",
  "glossary": [{"source": "TransRubric", "target": "TransRubric"}],
  "context": "Optional preceding context"
}
```

| 字段 | 取值 | 说明 |
|---|---|---|
| `mode` | `auto` / `dictionary` / `translate` | 工作模式；`auto` 下短词自动走词典 |
| `transl_style` | `general` / `academic` | 翻译风格预设，仅对 `translate` 模式生效 |
| `show_phonetics` / `show_examples` | bool | 词典模式是否输出音标、双语例句 |
| `temperature` / `top_p` / `top_k` / `repeat_penalty` / `max_tokens` | 可选数值 | 缺省时自动按已装载模型匹配 Hy-MT3 官方参数（1.8B/7B 为 `0.7/0.6/20/1.05`；30B-A3B 为 `0.7/1.0/0/1.0`） |
| `glossary` / `context` | 可选 | Hy-MT3 官方术语表干预与上文参考 |

### SSE 响应片段

```
data: {"mode": "translate", "delta": "", "is_start": true, "elapsed_ms": 2.1}

data: {"mode": "translate", "delta": "该结果", "elapsed_ms": 88.4}

data: {"mode": "translate", "done": true, "elapsed_ms": 1520.7}
```

命令行快速验证：

```bash
curl -N -X POST http://your-domain.com/api/translate \
  -H 'Content-Type: application/json' \
  -d '{"text":"hello world","target_lang":"zh-Hans","mode":"translate"}'
```

---

## 配置与调优

### 推理与优化配置（永久保存）

- 引擎运行参数保存在 `backend/llama_env.conf`（`LLAMA_THREADS`、`LLAMA_CTX`、`LLAMA_MODEL`），在 Web 界面「设置 → 基础与硬件 / 模型管理」中修改并应用后立即写入文件并重启 `hunyuan-llama.service`，服务重启或代码升级均会保留。
- 界面偏好与采样优化（语种、模式、翻译风格、自定义 `temperature/top_p/top_k/repeat_penalty/max_tokens`）同步持久化在 `backend/settings.json`，跨浏览器及重启后自动恢复。
- 经验值：Oracle ARM64 2 核心 12 GB 实例推荐取满 **2 线程** 与 `-c 4096`（或 `2048`，Neoverse-N1 无超线程，2 核心即 2 硬件线程，设为 1 会闲置一半算力）。部署脚本默认自动探测并启用 `-np 1 --cache-ram 512 -fa auto -b 512 -ub 256` 启动 `llama-server`，避免多槽 KV 拆分与 8 GiB 主机缓存挤占内存。

### 上下文长度

默认按系统内存自动设置 `-c 4096` 或 `-c 8192`，也可在 Web 界面「设置 → 基础与硬件 → 上下文窗口 (-c)」中直接调节并永久保存，或部署时通过 `--ctx` 覆盖。Hy-MT3 推荐单次输出上限 `max_tokens=4096`，内存 ≥ 8 GB 时建议保持 `4096` 或 `8192`。

### 学术论文风格

`transl_style: "academic"` 时注入的约束包括：术语统一且全文一致、客观非人称化表述、禁止口语化、
完整保留引用标注 / 公式 / 变量名 / 单位 / 图表编号、长难句可依目标语学术规范调整语序但不增删原意。
中译外与外译外分别使用中文 / 英文两套指令，兼容 Hy-MT 官方指令模板。

> 小参数模型（1.8B）对指令的遵守程度有限。若需要极致术语一致性，建议在
> `backend/hunyuan_engine.py` 的提示词中追加术语表白名单（glossary）。

---

## 前端开发约定

- **无构建步骤**：所有文件平铺在 `frontend/`，改完直接上传即可，无需 webpack/vite
- **版本号人工维护**：`index.html` 与 `app.js` 中的 `?v=` 必须手动递增（当前 `2.6.4`），
  否则浏览器会命中 30 天强缓存导致改动不生效；`app.js` 里 `import ... ?v=` 也要同步改
- **模块加载**：`index.html` 用 `<script type="module">`，故必须通过 HTTP 访问，`file://` 直接打开会被 CORS 拦截
- **本地联调**：`cd backend && SERVE_FRONTEND=1 python app.py`，浏览器访问 `http://127.0.0.1:10801`，
  单进程同时提供页面与 API（未启动 llama-server 时自动进入离线预览模式）

---

## 常见问题（FAQ）

**Q1. 部署完成打开网页，右上角状态红点 / 「服务端连接中断」**
先看后端是否起来：`systemctl status hunyuan-web`。
若是 502，多数是 socket 权限问题——Nginx 用户不在服务组内。检查
`ls -l /run/hunyuan-web/hunyuan-web.sock`，应类似 `srwxrwx--- root www-data`。

**Q2. 推理服务反复重启，日志报模型加载失败**
`journalctl -u hunyuan-llama -n 50`。常见原因是模型文件不存在或下载不完整
（`ls -lh models/` 看体积，Hy-MT3-1.8B Q4_K_M 约 1.35 GB）。使用 `aria2c` 断点续传：
`aria2c -c -x 16 -s 16 -k 1M -d models -o Hy-MT3-1.8B-Q4_K_M.gguf "<直链>"`，然后 `sudo systemctl restart hunyuan-llama`。

**Q3. 输出是一顿一顿的，不是逐字打字机效果**
Nginx 的 `location /api/` 必须保留 `proxy_buffering off;`，否则 SSE 会被缓冲成整段返回。

**Q4. 改了前端文件但页面没变化**
强缓存所致。递增 `index.html` 中对应的 `?v=` 版本号（以及 `app.js` 内部 import 的版本号），
然后 Ctrl+F5（macOS：Cmd+Shift+R）。

**Q5. 词典模式下颜色 / 粗体不生效**
词典渲染依赖模型输出 Markdown。若模型没按格式输出，前端会自动补词头、加粗词性、包裹音标；
若仍无颜色，说明 `style.css` 未更新到最新版本，检查 `<link rel="stylesheet" href="style.css?v=...">` 是否已同步上传。

**Q6. 下载了多个模型（如 Q4_K_M 与 Q8_0）如何切换？**
在 Web 界面「⚙️ 设置 → 📥 模型管理 → 本地模型与切换」中直接点击对应模型右侧的「切换使用」即可永久写入 `llama_env.conf` 并重启 `llama-server`。若从旧版升级后切换时提示需要更新服务模板或 `llama-server` 不识别 `Hy-MT3-1.8B-Q8_0.gguf`，在服务器运行一次 `./scripts/deploy_debian_arm.sh --upgrade-llama --no-download-model` 更新 `llama-server` 与 systemd 模板即可。

**Q7. 端口被占用 / 想改端口**
`LLAMA_PORT=10800` 定义在 `scripts/deploy_debian_arm.sh` 顶部；改完重跑脚本并同步 Nginx 反代目标即可。

**Q8. 编译 llama-server 失败**
确认磁盘 ≥ 3 GB、内存 ≥ 2 GB（`cmake --build` 阶段易 OOM）。内存紧张时降低并发：
`cmake --build . -j2 --target llama-server`。

**Q9. 加了 401 密码后，页面能打开但翻译一直转圈 / 提示服务异常**
按下面顺序排查：

1. `auth_basic` 是否只写在 `server` 块（**不要**写进 `location /api/`），写错位置会出现前端拿到 401 却没有登录框的状态；
2. 是否已经在**页面弹出的登录框**里登录过一次——401 不会对 `fetch` 弹框，只有导航请求才会弹；
3. 用带凭据的命令行自测，确认后端本身正常：
   ```bash
   curl -u 用户名:密码 https://your-domain.com/api/status
   ```
4. 若是通过 `https://用户:密码@域名/` 访问的页面，请改成直接访问域名并在弹窗登录（内嵌凭据会让 `fetch` 直接抛错）。

---

## 更新与卸载

### 升级代码、依赖、aria2 与 llama.cpp

**方式一：Git 仓库部署**

```bash
cd /var/www/hunyuan-mt-oracle-arm
git pull                                                              # 拉取最新前后端与脚本
./scripts/deploy_debian_arm.sh --upgrade-llama --no-download-model    # 升级依赖/aria2 并重新编译最新 llama-server
```

**方式二：压缩包 / 非 Git 目录部署**

```bash
cd /var/www/hunyuan-mt-oracle-arm
curl -L https://github.com/Marukon/hunyuan-mt-oracle-arm/archive/refs/heads/main.tar.gz -o /tmp/hunyuan-main.tar.gz
mkdir -p /tmp/hunyuan-extract
tar -xzf /tmp/hunyuan-main.tar.gz -C /tmp/hunyuan-extract --strip-components=1
cp -a /tmp/hunyuan-extract/backend/*.py /tmp/hunyuan-extract/backend/requirements.txt backend/
cp -a /tmp/hunyuan-extract/frontend/. frontend/
cp -a /tmp/hunyuan-extract/scripts/. scripts/
cp -a /tmp/hunyuan-extract/README.md /tmp/hunyuan-extract/.gitignore .
chmod +x scripts/deploy_debian_arm.sh
./scripts/deploy_debian_arm.sh --upgrade-llama --no-download-model
```

### 完全卸载

```bash
sudo systemctl disable --now hunyuan-web.service hunyuan-llama.service
sudo rm -f /etc/systemd/system/hunyuan-{web,llama}.service
sudo systemctl daemon-reload
sudo rm -rf /www/server/... # 若有 Nginx 站点：删除 sites-enabled 中的软链并 reload
```

---

## 致谢与许可

- 推理引擎：[llama.cpp](https://github.com/ggml-org/llama.cpp)（MIT License）
- 翻译模型：[Tencent Hunyuan MT](https://github.com/Tencent-Hunyuan)（遵循模型自身的开源许可）
- 界面视觉参考：[fancy-translator](https://github.com/daidr/fancy-translator)

本项目代码以 MIT License 发布，模型权重与推理引擎遵循各自上游许可。
使用前请确认你的部署场景符合模型许可条款。
