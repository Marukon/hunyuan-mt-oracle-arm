/**
 * 混元翻译 Web 网页主程序驱动控制器 (app.js)
 * 具备抢占式防抖调度、SSE 流式打字机渲染、PDF 深度清洗、Debian 13 ARM 硬件状态交互
 */
import { cleanPdfText } from './text_cleaner.js?v=1.5.4';
import { renderMarkdown } from './markdown.js?v=1.5.4';

// --- 全局配置与状态 ---
const STATE = {
  sourceText: '',
  targetText: '',
  sourceLang: 'auto',
  targetLang: 'zh-Hans',
  mode: 'auto', // 'auto' | 'dictionary' | 'translate'
  autoClean: true,
  realtime: true,
  dictPhonetics: false,
  dictExamples: false,
  translStyle: 'general', // 'general' | 'academic'
  isTranslating: false,
  theme: 'light',
  durationMs: 0,
  activeSessionId: 0,
  abortController: null,
  history: []
};

// 本地存储键名
const STORAGE_KEYS = {
  SETTINGS: 'hunyuan_web_settings',
  HISTORY: 'hunyuan_web_history',
  THEME: 'hunyuan_web_theme'
};

// API 基地址：显式使用不含 userinfo 的 origin 拼接，
// 避免页面 URL 内嵌 user:pass@ 时相对路径解析出带凭据的 URL 导致 fetch 抛错
const API_BASE = location.origin;

// DOM 元素引用缓存
const DOM = {};

function initDOMElements() {
  DOM.sourceTextarea = document.getElementById('sourceTextarea');
  DOM.targetOutput = document.getElementById('targetOutput');
  DOM.sourceLangSelect = document.getElementById('sourceLangSelect');
  DOM.targetLangSelect = document.getElementById('targetLangSelect');
  DOM.modeSelect = document.getElementById('modeSelect');
  DOM.swapCenterBtn = document.getElementById('swapCenterBtn');
  DOM.swapLangBtn = document.getElementById('swapLangBtn');
  
  DOM.charCount = document.getElementById('charCount');
  DOM.targetTitle = document.getElementById('targetTitle');
  DOM.translateSpeed = document.getElementById('translateSpeed');
  DOM.loadingSpinner = document.getElementById('loadingSpinner');
  DOM.engineStatusDot = document.getElementById('engineStatusDot');
  DOM.engineStatusText = document.getElementById('engineStatusText');

  DOM.cleanBtn = document.getElementById('cleanBtn');
  DOM.clearBtn = document.getElementById('clearBtn');
  DOM.pasteBtn = document.getElementById('pasteBtn');
  DOM.copySourceBtn = document.getElementById('copySourceBtn');
  DOM.copyTargetBtn = document.getElementById('copyTargetBtn');
  DOM.speakSourceBtn = document.getElementById('speakSourceBtn');
  DOM.speakTargetBtn = document.getElementById('speakTargetBtn');

  DOM.themeToggleBtn = document.getElementById('themeToggleBtn');
  DOM.historyToggleBtn = document.getElementById('historyToggleBtn');
  DOM.settingsToggleBtn = document.getElementById('settingsToggleBtn');

  DOM.historyDrawer = document.getElementById('historyDrawer');
  DOM.closeHistoryBtn = document.getElementById('closeHistoryBtn');
  DOM.clearHistoryBtn = document.getElementById('clearHistoryBtn');
  DOM.historyList = document.getElementById('historyList');

  DOM.settingsModal = document.getElementById('settingsModal');
  DOM.closeSettingsBtn = document.getElementById('closeSettingsBtn');

  // 设置项 DOM
  DOM.optAutoClean = document.getElementById('optAutoClean');
  DOM.optRealtime = document.getElementById('optRealtime');
  DOM.optDictPhonetics = document.getElementById('optDictPhonetics');
  DOM.optDictExamples = document.getElementById('optDictExamples');
  DOM.optTranslStyle = document.getElementById('optTranslStyle');

  // 硬件展示
  DOM.hwCpuModel = document.getElementById('hwCpuModel');
  DOM.hwArch = document.getElementById('hwArch');
  DOM.hwNeon = document.getElementById('hwNeon');
  DOM.hwThreads = document.getElementById('hwThreads');
  DOM.hwMem = document.getElementById('hwMem');
  DOM.hwAdvice = document.getElementById('hwAdvice');
  DOM.btnApplyRec = document.getElementById('btnApplyRec');

  // 线程调节
  DOM.threadSlider = document.getElementById('threadSlider');
  DOM.threadValue = document.getElementById('threadValue');
  DOM.threadHint = document.getElementById('threadHint');
  DOM.applyThreadsBtn = document.getElementById('applyThreadsBtn');

  // 日志
  DOM.consoleLogs = document.getElementById('consoleLogs');

  // 模型管理
  DOM.modelList = document.getElementById('modelList');
  DOM.modelUrlInput = document.getElementById('modelUrlInput');
  DOM.startDownloadBtn = document.getElementById('startDownloadBtn');
}

// --- 本地存储持久化 ---
function loadSettings() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (saved) {
      const parsed = JSON.parse(saved);
      STATE.autoClean = parsed.autoClean ?? true;
      STATE.realtime = parsed.realtime ?? true;
      STATE.dictPhonetics = parsed.dictPhonetics ?? false;
      STATE.dictExamples = parsed.dictExamples ?? false;
      STATE.translStyle = parsed.translStyle || 'general';
      STATE.mode = parsed.mode || 'auto';
      STATE.sourceLang = parsed.sourceLang || 'auto';
      STATE.targetLang = parsed.targetLang || 'zh-Hans';
    }

    const savedHist = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (savedHist) {
      STATE.history = JSON.parse(savedHist);
    }

    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME);
    if (savedTheme) {
      STATE.theme = savedTheme;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      STATE.theme = 'dark';
    }
  } catch (e) {
    console.error('加载本地存储失败:', e);
  }
}

function saveSettings() {
  try {
    const toSave = {
      autoClean: STATE.autoClean,
      realtime: STATE.realtime,
      dictPhonetics: STATE.dictPhonetics,
      dictExamples: STATE.dictExamples,
      translStyle: STATE.translStyle,
      mode: STATE.mode,
      sourceLang: STATE.sourceLang,
      targetLang: STATE.targetLang
    };
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(toSave));
  } catch (e) {
    console.error('保存设置失败:', e);
  }
}

function applyTheme(theme) {
  STATE.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEYS.THEME, theme);
  if (DOM.themeToggleBtn) {
    DOM.themeToggleBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
  }
}

// --- 词典单字自动感知 ---
function isDictionaryCandidate(text) {
  if (!text) return false;
  const clean = text.trim();
  if (!clean || clean.includes('\n') || clean.includes('\r')) return false;
  if (/[.。!?！？;；]$/.test(clean)) return false;

  const words = clean.match(/[a-zA-Z0-9'-]+/g) || [];
  const cjkChars = clean.match(/[\u4e00-\u9fff]/g) || [];

  if (cjkChars.length > 0 && cjkChars.length <= 8 && words.length === 0) return true;
  if (words.length > 0 && words.length <= 4 && cjkChars.length === 0) return true;
  return false;
}

// 更新界面模式指示
function updateModeUI(resolvedMode) {
  const currentMode = resolvedMode || STATE.mode;
  if (currentMode === 'dictionary' || (currentMode === 'auto' && isDictionaryCandidate(STATE.sourceText))) {
    DOM.targetTitle.textContent = '📖 词典解析';
    DOM.targetTitle.style.color = 'var(--accent-teal)';
  } else {
    DOM.targetTitle.textContent = '译文';
    DOM.targetTitle.style.color = 'inherit';
  }
}

// --- 抢占式防抖流式翻译调度 ---
let debounceTimer = null;

function scheduleTranslate(immediate = false) {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  // 立即中止上一轮未完成的 HTTP 流式请求
  if (STATE.abortController) {
    STATE.abortController.abort();
    STATE.abortController = null;
  }

  const delay = immediate ? 0 : 500;
  debounceTimer = setTimeout(() => {
    executeStreamTranslate();
  }, delay);
}

async function executeStreamTranslate() {
  const text = STATE.sourceText.trim();
  if (!text) {
    DOM.targetOutput.textContent = '';
    DOM.translateSpeed.textContent = '';
    STATE.isTranslating = false;
    DOM.loadingSpinner.style.display = 'none';
    updateModeUI();
    return;
  }

  const sessionId = ++STATE.activeSessionId;
  STATE.isTranslating = true;
  DOM.loadingSpinner.style.display = 'inline-block';
  DOM.targetOutput.textContent = '';
  DOM.targetOutput.classList.remove('md-content');
  DOM.translateSpeed.textContent = '正在连接混元推理引擎...';

  STATE.abortController = new AbortController();

  const startTime = performance.now();
  let receivedText = '';
  let resolvedMode = STATE.mode === 'dictionary' ? 'dictionary' : 'translate';
  let mdFramePending = false;

  try {
    const response = await fetch(`${API_BASE}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text,
        source_lang: STATE.sourceLang,
        target_lang: STATE.targetLang,
        mode: STATE.mode,
        show_phonetics: STATE.dictPhonetics,
        show_examples: STATE.dictExamples,
        transl_style: STATE.translStyle
      }),
      signal: STATE.abortController.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      // 严格校验当前会话版本，若已被新请求取代则停止渲染
      if (STATE.activeSessionId !== sessionId) return;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop(); // 保留尚未结束的行

      for (const block of lines) {
        if (!block.trim().startsWith('data:')) continue;
        const jsonStr = block.replace(/^data:\s*/, '').trim();
        try {
          const chunk = JSON.parse(jsonStr);

          if (chunk.mode) {
            resolvedMode = chunk.mode;
            updateModeUI(chunk.mode);
          }

          if (chunk.delta) {
            receivedText += chunk.delta;
            if (resolvedMode === 'dictionary') {
              // 词典模式：流式 Markdown 渲染 (requestAnimationFrame 节流合并)
              if (!mdFramePending) {
                mdFramePending = true;
                requestAnimationFrame(() => {
                  mdFramePending = false;
                  DOM.targetOutput.classList.add('md-content');
                  // 传入原文，模型未输出词头标题时自动补一个彩色词头
                  DOM.targetOutput.innerHTML = renderMarkdown(receivedText, { word: text });
                });
              }
            } else {
              // 翻译模式：保持纯净文本输出
              DOM.targetOutput.classList.remove('md-content');
              DOM.targetOutput.textContent = receivedText;
            }
          }

          if (chunk.elapsed_ms) {
            const chars = receivedText.length;
            const sec = (chunk.elapsed_ms / 1000).toFixed(2);
            const speed = sec > 0 ? (chars / sec).toFixed(1) : 0;
            DOM.translateSpeed.textContent = `${chunk.elapsed_ms} ms · ${speed} 字/秒`;
          }

          if (chunk.done) {
            break;
          }
        } catch (e) {}
      }
    }

    if (STATE.activeSessionId === sessionId) {
      STATE.targetText = receivedText;
      const totalElapsed = (performance.now() - startTime).toFixed(0);
      DOM.translateSpeed.textContent = `完成 · 耗时 ${totalElapsed} ms`;
      addHistoryItem(text, receivedText, STATE.sourceLang, STATE.targetLang);
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      // 被新任务主动中断，属于正常预期
      return;
    }
    console.error('翻译请求异常:', err);
    if (STATE.activeSessionId === sessionId) {
      DOM.targetOutput.classList.remove('md-content');
      DOM.targetOutput.textContent = '❌ 连接失败或后端异常，请检查服务状态。';
      DOM.translateSpeed.textContent = '发生错误';
    }
  } finally {
    if (STATE.activeSessionId === sessionId) {
      STATE.isTranslating = false;
      DOM.loadingSpinner.style.display = 'none';
    }
  }
}

// --- 历史记录管理 ---
function formatHistoryTime(timestamp) {
  if (!timestamp) return '';
  const diff = Date.now() - timestamp;
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  const d = new Date(timestamp);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

function addHistoryItem(src, tgt, srcLang, tgtLang) {
  if (!src || !tgt) return;
  if (STATE.history.length > 0 && STATE.history[0].src === src) return;

  const item = {
    id: Date.now(),
    src,
    tgt,
    srcLang,
    tgtLang,
    timestamp: Date.now()
  };

  STATE.history.unshift(item);
  if (STATE.history.length > 80) STATE.history.pop();
  try {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(STATE.history));
  } catch (e) {}
  renderHistory();
}

function removeHistoryItem(id) {
  STATE.history = STATE.history.filter(item => item.id !== id);
  try {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(STATE.history));
  } catch (e) {}
  renderHistory();
}

function renderHistory() {
  if (!DOM.historyList) return;
  DOM.historyList.innerHTML = '';
  
  // 更新历史记录角标数量
  const countBadge = document.getElementById('historyCountBadge');
  if (countBadge) {
    countBadge.textContent = STATE.history.length;
    countBadge.style.display = STATE.history.length > 0 ? 'inline-block' : 'none';
  }

  if (STATE.history.length === 0) {
    DOM.historyList.innerHTML = `
      <div style="text-align:center;color:var(--text-dim);padding:3rem 1rem;display:flex;flex-direction:column;align-items:center;gap:0.75rem;">
        <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="opacity:0.4;">
          <circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>
        </svg>
        <span>暂无翻译历史记录</span>
      </div>
    `;
    return;
  }

  STATE.history.forEach(item => {
    const card = document.createElement('div');
    card.className = 'history-card';
    const timeStr = item.timestamp ? formatHistoryTime(item.timestamp) : (item.time || '');
    
    card.innerHTML = `
      <div class="history-card-header">
        <span style="font-weight:600;color:var(--primary);">${item.srcLang} ➔ ${item.tgtLang}</span>
        <span>${timeStr}</span>
      </div>
      <div class="history-text" title="${escapeHtml(item.src)}">${escapeHtml(item.src)}</div>
      <div class="history-target" title="${escapeHtml(item.tgt)}">${escapeHtml(item.tgt)}</div>
      <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:0.35rem;padding-top:0.35rem;border-top:1px dashed var(--border-subtle);" onclick="event.stopPropagation();">
        <button class="btn btn-sm btn-icon" title="复制译文" style="width:26px;height:26px;padding:0;font-size:0.75rem;" data-action="copy">📋</button>
        <button class="btn btn-sm btn-icon" title="删除此条" style="width:26px;height:26px;padding:0;font-size:0.75rem;color:#ef4444;" data-action="delete">🗑️</button>
      </div>
    `;

    // 点击卡片回填原文并重新翻译
    card.addEventListener('click', () => {
      STATE.sourceText = item.src;
      DOM.sourceTextarea.value = item.src;
      if (item.srcLang && item.srcLang !== 'auto') {
        STATE.sourceLang = item.srcLang;
        DOM.sourceLangSelect.value = item.srcLang;
      }
      if (item.tgtLang) {
        STATE.targetLang = item.tgtLang;
        DOM.targetLangSelect.value = item.tgtLang;
      }
      updateCharCount();
      updateModeUI();
      DOM.historyDrawer.parentElement.classList.remove('active');
      scheduleTranslate(true);
    });

    // 复制按钮
    const copyBtn = card.querySelector('[data-action="copy"]');
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyToClipboard(item.tgt, copyBtn);
    });

    // 单条删除按钮
    const delBtn = card.querySelector('[data-action="delete"]');
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeHistoryItem(item.id);
    });

    DOM.historyList.appendChild(card);
  });
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// --- 文本字数更新 ---
function updateCharCount() {
  const len = STATE.sourceText.length;
  DOM.charCount.textContent = `${len} 字符`;
  DOM.cleanBtn.style.display = (!STATE.autoClean && len > 0) ? 'inline-flex' : 'none';
  DOM.clearBtn.style.display = len > 0 ? 'inline-flex' : 'none';
  DOM.pasteBtn.style.display = len === 0 ? 'inline-flex' : 'none';
}

// --- 互换逻辑 ---
function handleSwap() {
  // 对调语言
  const oldSrcLang = STATE.sourceLang;
  const oldTgtLang = STATE.targetLang;
  STATE.sourceLang = oldTgtLang === 'auto' ? 'zh-Hans' : oldTgtLang;
  STATE.targetLang = oldSrcLang === 'auto' ? 'en' : oldSrcLang;
  DOM.sourceLangSelect.value = STATE.sourceLang;
  DOM.targetLangSelect.value = STATE.targetLang;

  // 对调内容
  const oldTarget = STATE.targetText;
  if (oldTarget) {
    STATE.sourceText = oldTarget;
    DOM.sourceTextarea.value = oldTarget;
    updateCharCount();
    saveSettings();
    scheduleTranslate(true);
  }
}

// --- 语音朗读 TTS ---
function speakText(text, lang) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  if (lang && lang.startsWith('zh')) {
    utterance.lang = 'zh-CN';
  } else if (lang && lang.startsWith('en')) {
    utterance.lang = 'en-US';
  }
  window.speechSynthesis.speak(utterance);
}

// --- 复制反馈 ---
async function copyToClipboard(text, btn) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const originalText = btn.innerHTML;
    btn.innerHTML = '<span>✅ 已复制</span>';
    setTimeout(() => {
      btn.innerHTML = originalText;
    }, 1500);
  } catch (e) {
    console.error('复制失败:', e);
  }
}

// --- 硬件状态读取与展示 ---
async function fetchHardwareInfo() {
  try {
    const res = await fetch(`${API_BASE}/api/hardware`);
    if (!res.ok) return;
    const data = await res.json();
    
    if (DOM.hwCpuModel) DOM.hwCpuModel.textContent = data.cpu.model_name;
    if (DOM.hwArch) DOM.hwArch.textContent = `${data.cpu.architecture} (${data.os})`;
    if (DOM.hwNeon) {
      DOM.hwNeon.textContent = data.cpu.features.neon_asimd ? '⚡ 支持 ARM NEON (满血加速)' : '普通向量模式';
    }
    if (DOM.hwThreads) DOM.hwThreads.textContent = `${data.cpu.total_threads} 线程`;
    if (DOM.hwMem) DOM.hwMem.textContent = `${data.memory.used_mb} MB / ${data.memory.total_mb} MB (${data.memory.usage_pct}%)`;
    if (DOM.hwAdvice) {
      DOM.hwAdvice.innerHTML = `
        <strong>💡 优化建议：</strong>推荐使用 <code>${data.recommendations.recommended_threads}</code> 线程，
        ${data.recommendations.model_tier_advice}。<br>
        <small style="color:var(--accent-teal);">${data.recommendations.acceleration_tip}</small>
      `;
    }
  } catch (e) {
    console.error('获取硬件信息失败:', e);
  }
}

// 获取引擎就绪状态
async function checkEngineStatus() {
  try {
    const res = await fetch(`${API_BASE}/api/status`);
    if (!res.ok) return;
    const data = await res.json();

    if (data.is_ready) {
      DOM.engineStatusDot.className = 'status-dot';
      DOM.engineStatusText.textContent = data.message;
    } else {
      DOM.engineStatusDot.className = 'status-dot yellow';
      DOM.engineStatusText.textContent = data.message;
    }
  } catch (e) {
    DOM.engineStatusDot.className = 'status-dot red';
    DOM.engineStatusText.textContent = '服务端连接中断';
  }
}

// --- 推理线程在线调节 ---
async function loadThreadConfig() {
  if (!DOM.threadSlider) return;
  try {
    const res = await fetch(`${API_BASE}/api/config`);
    if (!res.ok) return;
    const cfg = await res.json();

    DOM.threadSlider.max = cfg.total_threads;
    DOM.threadSlider.value = cfg.threads;
    DOM.threadValue.textContent = cfg.threads;
    DOM.threadHint.textContent = `推荐 ${cfg.recommended_threads}（共 ${cfg.total_threads} 核心）· 点击「应用」保存并重启 llama-server 生效`;
  } catch (e) {
    DOM.threadHint.textContent = '无法读取后端线程配置';
  }
}

async function applyThreadConfig() {
  if (!DOM.threadSlider) return;
  const threads = parseInt(DOM.threadSlider.value, 10);
  if (!threads || threads < 1) return;

  DOM.applyThreadsBtn.disabled = true;
  DOM.applyThreadsBtn.textContent = '应用中...';
  DOM.threadHint.textContent = '正在写入配置并重启 llama-server（最长约 30 秒）...';

  try {
    const res = await fetch(`${API_BASE}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threads })
    });
    const data = await res.json();
    DOM.threadHint.textContent = data.message || data.detail || '操作完成';
  } catch (e) {
    DOM.threadHint.textContent = '应用失败：无法连接后端';
  } finally {
    DOM.applyThreadsBtn.disabled = false;
    DOM.applyThreadsBtn.textContent = '应用';
  }
}

// --- 初始化与事件监听绑定 ---
export function initApp() {
  initDOMElements();
  loadSettings();
  applyTheme(STATE.theme);

  // 回显配置
  DOM.sourceLangSelect.value = STATE.sourceLang;
  DOM.targetLangSelect.value = STATE.targetLang;
  DOM.modeSelect.value = STATE.mode;
  if (DOM.optAutoClean) DOM.optAutoClean.checked = STATE.autoClean;
  if (DOM.optRealtime) DOM.optRealtime.checked = STATE.realtime;
  if (DOM.optDictPhonetics) DOM.optDictPhonetics.checked = STATE.dictPhonetics;
  if (DOM.optDictExamples) DOM.optDictExamples.checked = STATE.dictExamples;
  if (DOM.optTranslStyle) DOM.optTranslStyle.value = STATE.translStyle;

  updateModeUI();
  updateCharCount();
  renderHistory();
  fetchHardwareInfo();
  checkEngineStatus();
  setInterval(checkEngineStatus, 10000);

  // 输入监听与防抖
  DOM.sourceTextarea.addEventListener('input', (e) => {
    STATE.sourceText = e.target.value;
    updateCharCount();
    updateModeUI();
    if (STATE.realtime) {
      scheduleTranslate();
    }
  });

  // 粘贴监听 (学术级 PDF 清洗)
  DOM.sourceTextarea.addEventListener('paste', (e) => {
    if (!STATE.autoClean) return;
    const pasted = e.clipboardData?.getData('text');
    if (!pasted) return;

    e.preventDefault();
    const cleaned = cleanPdfText(pasted);
    const textarea = DOM.sourceTextarea;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    textarea.value = val.substring(0, start) + cleaned + val.substring(end);
    textarea.selectionStart = textarea.selectionEnd = start + cleaned.length;

    STATE.sourceText = textarea.value;
    updateCharCount();
    updateModeUI();
    if (STATE.realtime) {
      scheduleTranslate();
    }
  });

  // 模式切换
  DOM.modeSelect.addEventListener('change', (e) => {
    STATE.mode = e.target.value;
    saveSettings();
    updateModeUI();
    if (STATE.sourceText.trim()) {
      scheduleTranslate(true);
    }
  });

  // 语言选择
  DOM.sourceLangSelect.addEventListener('change', (e) => {
    STATE.sourceLang = e.target.value;
    saveSettings();
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });

  DOM.targetLangSelect.addEventListener('change', (e) => {
    STATE.targetLang = e.target.value;
    saveSettings();
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });

  // 互换按钮
  DOM.swapCenterBtn.addEventListener('click', handleSwap);
  if (DOM.swapLangBtn) DOM.swapLangBtn.addEventListener('click', handleSwap);

  // 清洗按钮 (手动模式)
  DOM.cleanBtn.addEventListener('click', () => {
    if (!STATE.sourceText) return;
    STATE.sourceText = cleanPdfText(STATE.sourceText);
    DOM.sourceTextarea.value = STATE.sourceText;
    updateCharCount();
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });

  // 清空按钮
  DOM.clearBtn.addEventListener('click', () => {
    STATE.sourceText = '';
    DOM.sourceTextarea.value = '';
    STATE.targetText = '';
    DOM.targetOutput.textContent = '';
    DOM.targetOutput.classList.remove('md-content');
    DOM.translateSpeed.textContent = '';
    updateCharCount();
    updateModeUI();
  });

  // 粘贴按钮
  DOM.pasteBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        STATE.sourceText = STATE.autoClean ? cleanPdfText(text) : text;
        DOM.sourceTextarea.value = STATE.sourceText;
        updateCharCount();
        updateModeUI();
        if (STATE.realtime) scheduleTranslate(true);
      }
    } catch (err) {
      console.error('无法读取剪贴板:', err);
    }
  });

  // 复制按钮
  DOM.copySourceBtn.addEventListener('click', () => copyToClipboard(STATE.sourceText, DOM.copySourceBtn));
  DOM.copyTargetBtn.addEventListener('click', () => copyToClipboard(STATE.targetText, DOM.copyTargetBtn));

  // 朗读按钮
  DOM.speakSourceBtn.addEventListener('click', () => speakText(STATE.sourceText, STATE.sourceLang));
  DOM.speakTargetBtn.addEventListener('click', () => speakText(STATE.targetText, STATE.targetLang));

  // 主题切换
  DOM.themeToggleBtn.addEventListener('click', () => {
    const next = STATE.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  // 历史抽屉开关
  DOM.historyToggleBtn.addEventListener('click', () => {
    DOM.historyDrawer.parentElement.classList.add('active');
    renderHistory();
  });
  DOM.closeHistoryBtn.addEventListener('click', () => {
    DOM.historyDrawer.parentElement.classList.remove('active');
  });
  DOM.historyDrawer.parentElement.addEventListener('click', (e) => {
    if (e.target === DOM.historyDrawer.parentElement) {
      DOM.historyDrawer.parentElement.classList.remove('active');
    }
  });
  DOM.clearHistoryBtn.addEventListener('click', () => {
    STATE.history = [];
    localStorage.removeItem(STORAGE_KEYS.HISTORY);
    renderHistory();
  });

  // 设置模态框开关
  DOM.settingsToggleBtn.addEventListener('click', () => {
    DOM.settingsModal.classList.add('active');
    fetchHardwareInfo();
    loadThreadConfig();
  });
  DOM.closeSettingsBtn.addEventListener('click', () => {
    DOM.settingsModal.classList.remove('active');
  });
  DOM.settingsModal.addEventListener('click', (e) => {
    if (e.target === DOM.settingsModal) {
      DOM.settingsModal.classList.remove('active');
    }
  });

  // 设置 Tab 切换
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.style.display = 'none');
      btn.classList.add('active');
      const targetPane = document.getElementById(btn.dataset.tab);
      if (targetPane) targetPane.style.display = 'flex';
    });
  });

  // 设置项绑定
  DOM.optAutoClean.addEventListener('change', (e) => {
    STATE.autoClean = e.target.checked;
    saveSettings();
    updateCharCount();
  });
  DOM.optRealtime.addEventListener('change', (e) => {
    STATE.realtime = e.target.checked;
    saveSettings();
  });
  DOM.optDictPhonetics.addEventListener('change', (e) => {
    STATE.dictPhonetics = e.target.checked;
    saveSettings();
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });
  DOM.optDictExamples.addEventListener('change', (e) => {
    STATE.dictExamples = e.target.checked;
    saveSettings();
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });
  DOM.optTranslStyle.addEventListener('change', (e) => {
    STATE.translStyle = e.target.value;
    saveSettings();
    // 风格切换后立即按新风格重译当前内容
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });

  // 线程滑杆与应用按钮
  if (DOM.threadSlider) {
    DOM.threadSlider.addEventListener('input', () => {
      DOM.threadValue.textContent = DOM.threadSlider.value;
    });
  }
  if (DOM.applyThreadsBtn) {
    DOM.applyThreadsBtn.addEventListener('click', applyThreadConfig);
  }

  // 快捷键支持 (Ctrl + Enter 立即强制重新翻译)
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      scheduleTranslate(true);
    }
  });
}

// 页面加载完成执行
window.addEventListener('DOMContentLoaded', initApp);
