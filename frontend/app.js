/**
 * 混元翻译 Web 网页主程序驱动控制器 (app.js)
 * 具备抢占式防抖调度、SSE 流式打字机渲染、PDF 深度清洗、Debian 13 ARM 硬件状态交互
 */
import { cleanPdfText } from './text_cleaner.js?v=2.7.0';
import { renderMarkdown } from './markdown.js?v=2.7.0';
import { analyzeGrammar } from './grammar.js?v=2.7.0';
import { createGrammarRenderer } from './grammar_ui.js?v=2.7.0';

// Hy-MT3 全量 102 语种清单 (分组展示，常用语种置顶)
const HYMT3_LANGUAGE_GROUPS = [
  {
    label: '常用语言',
    options: [
      { code: 'en', label: 'English (英语)' },
      { code: 'zh-Hans', label: '简体中文' },
      { code: 'zh-Hant', label: '繁体中文' },
      { code: 'ja', label: '日本語 (日语)' },
      { code: 'ko', label: '한국어 (韩语)' },
      { code: 'fr', label: 'Français (法语)' },
      { code: 'de', label: 'Deutsch (德语)' },
      { code: 'es', label: 'Español (西班牙语)' },
      { code: 'ru', label: 'Русский (俄语)' },
      { code: 'pt', label: 'Português (葡萄牙语)' },
      { code: 'it', label: 'Italiano (意大利语)' },
      { code: 'ar', label: 'العربية (阿拉伯语)' }
    ]
  },
  {
    label: '亚洲与国内方言 / 民族语言',
    options: [
      { code: 'yue', label: '粤语 (Cantonese)' },
      { code: 'bo', label: '藏语 (Tibetan)' },
      { code: 'ug', label: '维吾尔语 (Uyghur)' },
      { code: 'mn', label: '传统蒙古语 (Traditional Mongolian)' },
      { code: 'mn-Cyrl', label: '西里尔蒙古语 (Cyrillic Mongolian)' },
      { code: 'kk', label: '阿拉伯字母哈萨克语 (Arabic Kazakh)' },
      { code: 'kk-Cyrl', label: '西里尔哈萨克语 (Cyrillic Kazakh)' },
      { code: 'th', label: 'ไทย (泰语)' },
      { code: 'vi', label: 'Tiếng Việt (越南语)' },
      { code: 'id', label: 'Bahasa Indonesia (印尼语)' },
      { code: 'ms', label: 'Bahasa Melayu (马来语)' },
      { code: 'tl', label: 'Filipino (菲律宾语)' },
      { code: 'hi', label: 'हिन्दी (印地语)' },
      { code: 'bn', label: 'বাংলা (孟加拉语)' },
      { code: 'ur', label: 'اردو (乌尔都语)' },
      { code: 'ta', label: 'தமிழ் (泰米尔语)' },
      { code: 'te', label: 'తెలుగు (泰卢固语)' },
      { code: 'mr', label: 'मराठी (马拉地语)' },
      { code: 'gu', label: 'ગુજરાતી (古吉拉特语)' },
      { code: 'kn', label: 'ಕನ್ನಡ (卡纳达语)' },
      { code: 'ml', label: 'മലയാളം (马拉雅拉姆语)' },
      { code: 'pa', label: 'ਪੰਜਾਬੀ (旁遮普语)' },
      { code: 'or', label: 'ଓଡ଼ିଆ (奥里亚语)' },
      { code: 'as', label: 'অসমীয়া (阿萨姆语)' },
      { code: 'sd', label: 'سنڌي (信德语)' },
      { code: 'ne', label: 'नेपाली (尼泊尔语)' },
      { code: 'si', label: 'සිංහල (僧伽罗语)' },
      { code: 'sa', label: 'संस्कृतम् (梵语)' },
      { code: 'my', label: 'မြန်မာဘာသာ (缅甸语)' },
      { code: 'km', label: 'ភាសាខ្មែរ (高棉语)' },
      { code: 'lo', label: 'ລາວ (老挝语)' },
      { code: 'jv', label: 'Basa Jawa (爪哇语)' },
      { code: 'su', label: 'Basa Sunda (巽他语)' },
      { code: 'ceb', label: 'Cebuano (宿务语)' },
      { code: 'war', label: 'Waray (瓦瑞语)' }
    ]
  },
  {
    label: '欧洲语言',
    options: [
      { code: 'nl', label: 'Nederlands (荷兰语)' },
      { code: 'pl', label: 'Polski (波兰语)' },
      { code: 'uk', label: 'Українська (乌克兰语)' },
      { code: 'cs', label: 'Čeština (捷克语)' },
      { code: 'el', label: 'Ελληνικά (希腊语)' },
      { code: 'ro', label: 'Română (罗马尼亚语)' },
      { code: 'hu', label: 'Magyar (匈牙利语)' },
      { code: 'sv', label: 'Svenska (瑞典语)' },
      { code: 'da', label: 'Dansk (丹麦语)' },
      { code: 'nb', label: 'Norsk Bokmål (挪威语)' },
      { code: 'nn', label: 'Norsk Nynorsk (新挪威语)' },
      { code: 'fi', label: 'Suomi (芬兰语)' },
      { code: 'is', label: 'Íslenska (冰岛语)' },
      { code: 'bg', label: 'Български (保加利亚语)' },
      { code: 'sr', label: 'Српски (塞尔维亚语)' },
      { code: 'hr', label: 'Hrvatski (克罗地亚语)' },
      { code: 'sk', label: 'Slovenčina (斯洛伐克语)' },
      { code: 'sl', label: 'Slovenščina (斯洛文尼亚语)' },
      { code: 'sq', label: 'Shqip (阿尔巴尼亚语)' },
      { code: 'mk', label: 'Македонски (马其顿语)' },
      { code: 'be', label: 'Беларуская (白俄罗斯语)' },
      { code: 'lt', label: 'Lietuvių (立陶宛语)' },
      { code: 'lv', label: 'Latviešu (拉脱维亚语)' },
      { code: 'et', label: 'Eesti (爱沙尼亚语)' },
      { code: 'ga', label: 'Gaeilge (爱尔兰语)' },
      { code: 'gd', label: 'Gàidhlig (苏格兰盖尔语)' },
      { code: 'cy', label: 'Cymraeg (威尔士语)' },
      { code: 'ca', label: 'Català (加泰罗尼亚语)' },
      { code: 'gl', label: 'Galego (加利西亚语)' },
      { code: 'eu', label: 'Euskara (巴斯克语)' },
      { code: 'lb', label: 'Lëtzebuergesch (卢森堡语)' },
      { code: 'mt', label: 'Malti (马耳他语)' },
      { code: 'eo', label: 'Esperanto (世界语)' },
      { code: 'yi', label: 'ייִדיש (意第绪语)' }
    ]
  },
  {
    label: '中东、中亚、非洲及其他语言',
    options: [
      { code: 'tr', label: 'Türkçe (土耳其语)' },
      { code: 'fa', label: 'فارسی (波斯语)' },
      { code: 'he', label: 'עברית (希伯来语)' },
      { code: 'hy', label: 'Հայերեն (亚美尼亚语)' },
      { code: 'ka', label: 'ქართული (格鲁吉亚语)' },
      { code: 'az', label: 'Azərbaycan (阿塞拜疆语)' },
      { code: 'uz', label: 'Oʻzbek (乌兹别克语)' },
      { code: 'ky', label: 'Кыргызча (吉尔吉斯语)' },
      { code: 'tk', label: 'Türkmen (土库曼语)' },
      { code: 'tg', label: 'Тоҷикӣ (塔吉克语)' },
      { code: 'tt', label: 'Татар (鞑靼语)' },
      { code: 'ba', label: 'Башҡорт (巴什基尔语)' },
      { code: 'ku', label: 'Kurdî (库尔德语)' },
      { code: 'ckb', label: 'کوردیی ناوەندی (中库尔德语)' },
      { code: 'ps', label: 'پښتو (普什图语)' },
      { code: 'af', label: 'Afrikaans (南非荷兰语)' },
      { code: 'sw', label: 'Kiswahili (斯瓦希里语)' },
      { code: 'am', label: 'አማርኛ (阿姆哈拉语)' },
      { code: 'so', label: 'Soomaali (索马里语)' },
      { code: 'mg', label: 'Malagasy (马达加斯加语)' },
      { code: 'ht', label: 'Kreyòl Ayisyen (海地克里奥尔语)' }
    ]
  }
];

function populateLanguageSelects() {
  if (!DOM.sourceLangSelect || !DOM.targetLangSelect) return;

  const groupsFrag = document.createDocumentFragment();
  for (const group of HYMT3_LANGUAGE_GROUPS) {
    const og = document.createElement('optgroup');
    og.label = group.label;
    for (const opt of group.options) {
      const el = document.createElement('option');
      el.value = opt.code;
      el.textContent = opt.label;
      og.appendChild(el);
    }
    groupsFrag.appendChild(og);
  }

  const sourceFrag = document.createDocumentFragment();
  const autoOpt = document.createElement('option');
  autoOpt.value = 'auto';
  autoOpt.textContent = '🌐 自动检测语言';
  sourceFrag.appendChild(autoOpt);
  sourceFrag.appendChild(groupsFrag.cloneNode(true));

  const targetFrag = document.createDocumentFragment();
  const smartOpt = document.createElement('option');
  smartOpt.value = 'smart';
  smartOpt.textContent = '✨ 智能选择';
  targetFrag.appendChild(smartOpt);
  targetFrag.appendChild(groupsFrag);

  DOM.sourceLangSelect.replaceChildren(sourceFrag);
  DOM.targetLangSelect.replaceChildren(targetFrag);
}

// --- 全局配置与状态 ---
const STATE = {
  activeTab: 'translate', // 'translate' | 'grammar'
  sourceText: '',
  targetText: '',
  sourceLang: 'auto',
  targetLang: 'smart',
  resolvedTargetLang: '',
  resolvedMode: 'translate',
  mode: 'auto', // 'auto' | 'dictionary' | 'translate'
  grammarCheckErrors: true,
  grammarCheckIdiomatic: true,
  grammarResult: null,
  autoClean: true,
  realtime: true,
  dictPhonetics: false,
  dictExamples: false,
  translStyle: 'general', // 'general' | 'academic'
  samplingMode: 'auto', // 'auto' | 'custom'
  temperature: 0.7,
  topP: 0.6,
  topK: 20,
  repeatPenalty: 1.05,
  maxTokens: 4096,
  isTranslating: false,
  theme: 'light',
  manualThemeOverride: false,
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
let grammarRenderer = null;

function initDOMElements() {
  DOM.workspaceTablist = document.getElementById('workspaceTablist');
  DOM.tabTranslate = document.getElementById('tab-translate');
  DOM.tabGrammar = document.getElementById('tab-grammar');

  DOM.sourceTextarea = document.getElementById('sourceTextarea');
  DOM.targetOutput = document.getElementById('targetOutput');
  DOM.grammarOutput = document.getElementById('grammarOutput');
  DOM.targetCardSection = document.getElementById('targetCardSection');
  DOM.targetLangWrap = document.getElementById('targetLangWrap');
  DOM.grammarSwitchGroup = document.getElementById('grammarSwitchGroup');
  DOM.switchGrammarErrors = document.getElementById('switchGrammarErrors');
  DOM.switchGrammarErrorsState = document.getElementById('switchGrammarErrorsState');
  DOM.switchGrammarIdiomatic = document.getElementById('switchGrammarIdiomatic');
  DOM.switchGrammarIdiomaticState = document.getElementById('switchGrammarIdiomaticState');

  DOM.sourceLangSelect = document.getElementById('sourceLangSelect');
  DOM.targetLangSelect = document.getElementById('targetLangSelect');
  DOM.modeSelect = document.getElementById('modeSelect');
  DOM.translationWorkspace = document.getElementById('translationWorkspace');
  DOM.swapCenterBtn = document.getElementById('swapCenterBtn');
  
  DOM.charCount = document.getElementById('charCount');
  DOM.targetTitle = document.getElementById('targetTitle');
  DOM.translateSpeed = document.getElementById('translateSpeed');
  DOM.loadingSpinner = document.getElementById('loadingSpinner');
  DOM.engineStatusDot = document.getElementById('engineStatusDot');
  DOM.engineStatusText = document.getElementById('engineStatusText');
  DOM.historyCountBadge = document.getElementById('historyCountBadge');

  DOM.cleanBtn = document.getElementById('cleanBtn');
  DOM.clearBtn = document.getElementById('clearBtn');
  DOM.pasteBtn = document.getElementById('pasteBtn');
  DOM.useTargetAsSourceBtn = document.getElementById('useTargetAsSourceBtn');
  DOM.sendToGrammarBtn = document.getElementById('sendToGrammarBtn');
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
  DOM.optSamplingMode = document.getElementById('optSamplingMode');
  DOM.customSamplingBox = document.getElementById('customSamplingBox');
  DOM.optTemp = document.getElementById('optTemp');
  DOM.optTopP = document.getElementById('optTopP');
  DOM.optTopK = document.getElementById('optTopK');
  DOM.optRepeatPenalty = document.getElementById('optRepeatPenalty');
  DOM.optMaxTokens = document.getElementById('optMaxTokens');
  DOM.resetSamplingBtn = document.getElementById('resetSamplingBtn');
  DOM.settingsPersistHint = document.getElementById('settingsPersistHint');

  // 硬件展示
  DOM.hwCpuModel = document.getElementById('hwCpuModel');
  DOM.hwArch = document.getElementById('hwArch');
  DOM.hwNeon = document.getElementById('hwNeon');
  DOM.hwThreads = document.getElementById('hwThreads');
  DOM.hwMem = document.getElementById('hwMem');
  DOM.hwAdvice = document.getElementById('hwAdvice');
  DOM.btnApplyRec = document.getElementById('btnApplyRec');
  DOM.recConfigBadge = document.getElementById('recConfigBadge');

  // 线程与上下文调节
  DOM.threadSlider = document.getElementById('threadSlider');
  DOM.threadValue = document.getElementById('threadValue');
  DOM.ctxSizeSelect = document.getElementById('ctxSizeSelect');
  DOM.threadHint = document.getElementById('threadHint');
  DOM.applyThreadsBtn = document.getElementById('applyThreadsBtn');

  // 日志
  DOM.consoleLogs = document.getElementById('consoleLogs');

  // 主界面模型切换 + 模型管理
  DOM.mainModelSelect = document.getElementById('mainModelSelect');
  DOM.modelList = document.getElementById('modelList');
  DOM.modelActionHint = document.getElementById('modelActionHint');
  DOM.modelUrlInput = document.getElementById('modelUrlInput');
  DOM.startDownloadBtn = document.getElementById('startDownloadBtn');
  DOM.aria2StatusBadge = document.getElementById('aria2StatusBadge');
  DOM.modelPresets = document.getElementById('modelPresets');
  DOM.downloadTasksList = document.getElementById('downloadTasksList');
}

function applyParsedSettings(parsed) {
  if (!parsed) return;
  if (parsed.activeTab === 'translate' || parsed.activeTab === 'grammar') {
    STATE.activeTab = parsed.activeTab;
  }
  if (parsed.grammarCheckErrors !== undefined) STATE.grammarCheckErrors = Boolean(parsed.grammarCheckErrors);
  if (parsed.grammar_check_errors !== undefined) STATE.grammarCheckErrors = Boolean(parsed.grammar_check_errors);
  if (parsed.grammarCheckIdiomatic !== undefined) STATE.grammarCheckIdiomatic = Boolean(parsed.grammarCheckIdiomatic);
  if (parsed.grammar_check_idiomatic !== undefined) STATE.grammarCheckIdiomatic = Boolean(parsed.grammar_check_idiomatic);
  if (!STATE.grammarCheckErrors && !STATE.grammarCheckIdiomatic) {
    STATE.grammarCheckErrors = true;
  }
  if (parsed.autoClean !== undefined) STATE.autoClean = Boolean(parsed.autoClean);
  if (parsed.auto_clean !== undefined) STATE.autoClean = Boolean(parsed.auto_clean);
  if (parsed.realtime !== undefined) STATE.realtime = Boolean(parsed.realtime);
  if (parsed.dictPhonetics !== undefined) STATE.dictPhonetics = Boolean(parsed.dictPhonetics);
  if (parsed.dict_phonetics !== undefined) STATE.dictPhonetics = Boolean(parsed.dict_phonetics);
  if (parsed.dictExamples !== undefined) STATE.dictExamples = Boolean(parsed.dictExamples);
  if (parsed.dict_examples !== undefined) STATE.dictExamples = Boolean(parsed.dict_examples);
  if (parsed.translStyle || parsed.transl_style) STATE.translStyle = parsed.translStyle || parsed.transl_style;
  if (parsed.mode) {
    if (parsed.mode === 'grammar') {
      STATE.activeTab = 'grammar';
      STATE.mode = 'auto';
    } else {
      STATE.mode = parsed.mode;
    }
  }
  if (parsed.sourceLang || parsed.source_lang) STATE.sourceLang = parsed.sourceLang || parsed.source_lang;
  if (parsed.targetLang || parsed.target_lang) STATE.targetLang = parsed.targetLang || parsed.target_lang;
  if (parsed.samplingMode || parsed.sampling_mode) STATE.samplingMode = parsed.samplingMode || parsed.sampling_mode;
  if (parsed.temperature !== undefined) STATE.temperature = Number(parsed.temperature);
  if (parsed.topP !== undefined) STATE.topP = Number(parsed.topP);
  if (parsed.top_p !== undefined) STATE.topP = Number(parsed.top_p);
  if (parsed.topK !== undefined) STATE.topK = Number(parsed.topK);
  if (parsed.top_k !== undefined) STATE.topK = Number(parsed.top_k);
  if (parsed.repeatPenalty !== undefined) STATE.repeatPenalty = Number(parsed.repeatPenalty);
  if (parsed.repeat_penalty !== undefined) STATE.repeatPenalty = Number(parsed.repeat_penalty);
  if (parsed.maxTokens !== undefined) STATE.maxTokens = Number(parsed.maxTokens);
  if (parsed.max_tokens !== undefined) STATE.maxTokens = Number(parsed.max_tokens);
  if (parsed.theme) STATE.theme = parsed.theme;
}

function syncSettingsControls() {
  if (DOM.sourceLangSelect) DOM.sourceLangSelect.value = STATE.sourceLang;
  if (DOM.targetLangSelect) DOM.targetLangSelect.value = STATE.targetLang;
  if (DOM.modeSelect) DOM.modeSelect.value = STATE.mode;
  if (DOM.optAutoClean) DOM.optAutoClean.checked = STATE.autoClean;
  if (DOM.optRealtime) DOM.optRealtime.checked = STATE.realtime;
  if (DOM.optDictPhonetics) DOM.optDictPhonetics.checked = STATE.dictPhonetics;
  if (DOM.optDictExamples) DOM.optDictExamples.checked = STATE.dictExamples;
  if (DOM.optTranslStyle) DOM.optTranslStyle.value = STATE.translStyle;
  if (DOM.optSamplingMode) DOM.optSamplingMode.value = STATE.samplingMode;
  if (DOM.customSamplingBox) {
    DOM.customSamplingBox.style.display = STATE.samplingMode === 'custom' ? 'flex' : 'none';
  }
  if (DOM.optTemp) DOM.optTemp.value = STATE.temperature;
  if (DOM.optTopP) DOM.optTopP.value = STATE.topP;
  if (DOM.optTopK) DOM.optTopK.value = STATE.topK;
  if (DOM.optRepeatPenalty) DOM.optRepeatPenalty.value = STATE.repeatPenalty;
  if (DOM.optMaxTokens) DOM.optMaxTokens.value = STATE.maxTokens;
  updateGrammarSwitchesUI();
}

// --- 本地 + 服务端永久存储 ---
function loadSettings() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (saved) {
      applyParsedSettings(JSON.parse(saved));
    }

    const savedHist = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (savedHist) {
      STATE.history = JSON.parse(savedHist);
    }

    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      STATE.theme = savedTheme;
      STATE.manualThemeOverride = true;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      STATE.theme = 'dark';
    }
  } catch (e) {
    console.error('加载本地存储失败:', e);
  }
}

async function loadServerSettings() {
  try {
    const res = await fetch(`${API_BASE}/api/settings`);
    if (!res.ok) return;
    const serverCfg = await res.json();
    applyParsedSettings(serverCfg);
    applyTheme(STATE.theme, false);
    syncSettingsControls();
    updateWorkspaceTabUI();
    updateSwapButtonVisibility();
    updateModeUI();
    updateCharCount();
    saveLocalSettings();
  } catch (e) {
    // 离线预览时回退 localStorage
  }
}

function saveLocalSettings() {
  try {
    const toSave = {
      activeTab: STATE.activeTab,
      grammarCheckErrors: STATE.grammarCheckErrors,
      grammarCheckIdiomatic: STATE.grammarCheckIdiomatic,
      autoClean: STATE.autoClean,
      realtime: STATE.realtime,
      dictPhonetics: STATE.dictPhonetics,
      dictExamples: STATE.dictExamples,
      translStyle: STATE.translStyle,
      mode: STATE.mode,
      sourceLang: STATE.sourceLang,
      targetLang: STATE.targetLang,
      samplingMode: STATE.samplingMode,
      temperature: STATE.temperature,
      topP: STATE.topP,
      topK: STATE.topK,
      repeatPenalty: STATE.repeatPenalty,
      maxTokens: STATE.maxTokens,
      theme: STATE.theme
    };
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(toSave));
  } catch (e) {
    console.error('保存设置失败:', e);
  }
}

let serverSaveTimer = null;

function saveSettings() {
  saveLocalSettings();
  if (serverSaveTimer) clearTimeout(serverSaveTimer);
  serverSaveTimer = setTimeout(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_lang: STATE.sourceLang,
          target_lang: STATE.targetLang,
          mode: STATE.mode,
          transl_style: STATE.translStyle,
          dict_phonetics: STATE.dictPhonetics,
          dict_examples: STATE.dictExamples,
          auto_clean: STATE.autoClean,
          realtime: STATE.realtime,
          theme: STATE.theme,
          sampling_mode: STATE.samplingMode,
          temperature: STATE.temperature,
          top_p: STATE.topP,
          top_k: STATE.topK,
          repeat_penalty: STATE.repeatPenalty,
          max_tokens: STATE.maxTokens,
          grammar_check_errors: STATE.grammarCheckErrors,
          grammar_check_idiomatic: STATE.grammarCheckIdiomatic
        })
      });
      if (res.ok && DOM.settingsPersistHint) {
        DOM.settingsPersistHint.textContent = '已永久保存至服务端（跨浏览器与重启生效）。';
      }
    } catch (e) {}
  }, 150);
}

const SUN_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
const MOON_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

function applyTheme(theme, persist = true) {
  STATE.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  if (persist) {
    STATE.manualThemeOverride = true;
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  }
  if (DOM.themeToggleBtn) {
    DOM.themeToggleBtn.innerHTML = theme === 'dark' ? SUN_ICON_SVG : MOON_ICON_SVG;
  }
  if (persist) saveSettings();
}

// --- 词典单字自动感知（仅对英文生效，中文输入直接走翻译模式） ---
function isDictionaryCandidate(text, sourceLang = STATE.sourceLang) {
  if (!text) return false;
  const clean = text.trim();
  if (!clean) return false;

  if (sourceLang && sourceLang !== 'auto' && sourceLang !== 'smart' && !sourceLang.toLowerCase().startsWith('en')) {
    return false;
  }

  if (clean.length > 50 || clean.includes('\n') || clean.includes('\r')) return false;
  if (/[.，,、：:。！？!?;；~～""“”《》()（）]/.test(clean)) return false;

  // 仅允许纯英文字符/数字/空格/撇号/连字符，且至少包含英文字母
  if (!/^[a-z0-9\s'’-]+$/i.test(clean)) return false;
  if (!/[a-z]/i.test(clean)) return false;

  const words = clean.match(/[a-z0-9'’-]+/gi) || [];
  return words.length > 0 && words.length <= 4;
}

function updateSwapButtonVisibility() {
  const hideSwap = STATE.activeTab === 'grammar' || (STATE.sourceLang === 'auto' && STATE.targetLang === 'smart');
  if (DOM.swapCenterBtn) {
    DOM.swapCenterBtn.classList.toggle('is-hidden', hideSwap);
  }
  if (DOM.translationWorkspace) {
    DOM.translationWorkspace.classList.toggle('no-swap', hideSwap);
  }
}

function updateTargetActions() {
  const isGrammar = STATE.activeTab === 'grammar';
  const hasTarget = Boolean(STATE.targetText && STATE.targetText.trim());
  if (DOM.useTargetAsSourceBtn) {
    DOM.useTargetAsSourceBtn.style.display = (!isGrammar && hasTarget) ? 'inline-flex' : 'none';
  }
  if (DOM.sendToGrammarBtn) {
    const showPolishShortcut = !isGrammar && hasTarget && STATE.resolvedMode !== 'dictionary';
    DOM.sendToGrammarBtn.style.display = showPolishShortcut ? 'inline-flex' : 'none';
  }
}

function updateGrammarSwitchesUI() {
  if (DOM.switchGrammarErrors) {
    DOM.switchGrammarErrors.classList.toggle('is-on', STATE.grammarCheckErrors);
    DOM.switchGrammarErrors.setAttribute('aria-checked', STATE.grammarCheckErrors ? 'true' : 'false');
  }
  if (DOM.switchGrammarErrorsState) {
    DOM.switchGrammarErrorsState.textContent = STATE.grammarCheckErrors ? '开' : '关';
  }
  if (DOM.switchGrammarIdiomatic) {
    DOM.switchGrammarIdiomatic.classList.toggle('is-on', STATE.grammarCheckIdiomatic);
    DOM.switchGrammarIdiomatic.setAttribute('aria-checked', STATE.grammarCheckIdiomatic ? 'true' : 'false');
  }
  if (DOM.switchGrammarIdiomaticState) {
    DOM.switchGrammarIdiomaticState.textContent = STATE.grammarCheckIdiomatic ? '开' : '关';
  }
}

function updateWorkspaceTabUI() {
  const isGrammar = STATE.activeTab === 'grammar';

  if (DOM.tabTranslate) {
    DOM.tabTranslate.classList.toggle('is-active', !isGrammar);
    DOM.tabTranslate.setAttribute('aria-selected', !isGrammar ? 'true' : 'false');
    DOM.tabTranslate.tabIndex = !isGrammar ? 0 : -1;
  }
  if (DOM.tabGrammar) {
    DOM.tabGrammar.classList.toggle('is-active', isGrammar);
    DOM.tabGrammar.setAttribute('aria-selected', isGrammar ? 'true' : 'false');
    DOM.tabGrammar.tabIndex = isGrammar ? 0 : -1;
  }
  if (DOM.translationWorkspace) {
    DOM.translationWorkspace.setAttribute('aria-labelledby', isGrammar ? 'tab-grammar' : 'tab-translate');
  }
  if (DOM.targetCardSection) {
    DOM.targetCardSection.setAttribute('aria-label', isGrammar ? '语法和润色' : '目标语言');
  }
  if (DOM.modeSelect) {
    DOM.modeSelect.hidden = isGrammar;
  }
  if (DOM.targetLangWrap) {
    DOM.targetLangWrap.hidden = isGrammar;
  }
  if (DOM.grammarSwitchGroup) {
    DOM.grammarSwitchGroup.hidden = !isGrammar;
  }
  if (DOM.targetOutput) {
    DOM.targetOutput.hidden = isGrammar;
  }
  if (DOM.grammarOutput) {
    DOM.grammarOutput.hidden = !isGrammar;
  }
  if (DOM.sourceTextarea) {
    DOM.sourceTextarea.placeholder = isGrammar
      ? '输入需要检查语法或润色表达的英文/中文文本（纯浏览器本地离线实时分析）'
      : '输入或粘贴文本 / 英文单词（支持文献与 PDF 复制排版自动清洗，停顿自动流式翻译）';
  }

  updateGrammarSwitchesUI();
  updateSwapButtonVisibility();
  updateTargetActions();
  updateModeUI();
}

function switchTab(tab, { focusTab = false } = {}) {
  if (tab !== 'translate' && tab !== 'grammar') return;
  if (STATE.activeTab === tab) {
    if (focusTab) {
      (tab === 'grammar' ? DOM.tabGrammar : DOM.tabTranslate)?.focus();
    }
    return;
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (STATE.abortController) {
    STATE.abortController.abort();
    STATE.abortController = null;
  }
  STATE.activeSessionId++;
  STATE.isTranslating = false;
  if (DOM.loadingSpinner) DOM.loadingSpinner.style.display = 'none';
  grammarRenderer?.closeNote(false);

  STATE.activeTab = tab;
  saveSettings();
  updateWorkspaceTabUI();

  if (focusTab) {
    (tab === 'grammar' ? DOM.tabGrammar : DOM.tabTranslate)?.focus();
  }

  // 切换标签页时保留并平移当前输入内容
  if (tab === 'grammar') {
    if (STATE.sourceText.trim()) {
      scheduleTranslate(true);
    } else {
      STATE.grammarResult = null;
      STATE.targetText = '';
      DOM.translateSpeed.textContent = '';
      grammarRenderer?.render(null, {
        checkGrammar: STATE.grammarCheckErrors,
        checkIdiomatic: STATE.grammarCheckIdiomatic
      });
    }
  } else if (STATE.sourceText.trim()) {
    scheduleTranslate(true);
  } else {
    DOM.translateSpeed.textContent = '';
  }
}

function sendToGrammarTab(text) {
  const clean = String(text ?? '').trim();
  if (clean) {
    STATE.sourceText = clean;
    if (DOM.sourceTextarea) DOM.sourceTextarea.value = clean;
    updateCharCount();
  }
  if (STATE.activeTab !== 'grammar') {
    switchTab('grammar');
  } else if (STATE.sourceText.trim()) {
    scheduleTranslate(true);
  }
}

function toggleGrammarErrors() {
  if (STATE.grammarCheckErrors && !STATE.grammarCheckIdiomatic) {
    // 保证语法纠错与地道润色至少保留一项开启
    STATE.grammarCheckIdiomatic = true;
    STATE.grammarCheckErrors = false;
  } else {
    STATE.grammarCheckErrors = !STATE.grammarCheckErrors;
  }
  updateGrammarSwitchesUI();
  saveSettings();
  if (STATE.activeTab === 'grammar' && STATE.sourceText.trim()) {
    scheduleTranslate(true);
  }
}

function toggleGrammarIdiomatic() {
  if (STATE.grammarCheckIdiomatic && !STATE.grammarCheckErrors) {
    STATE.grammarCheckErrors = true;
    STATE.grammarCheckIdiomatic = false;
  } else {
    STATE.grammarCheckIdiomatic = !STATE.grammarCheckIdiomatic;
  }
  updateGrammarSwitchesUI();
  saveSettings();
  if (STATE.activeTab === 'grammar' && STATE.sourceText.trim()) {
    scheduleTranslate(true);
  }
}

function getBrowserTranslatorAPI() {
  if (typeof globalThis.Translator !== 'undefined') return globalThis.Translator;
  if (typeof globalThis.translation?.createTranslator !== 'undefined') return globalThis.translation;
  if (typeof globalThis.ai?.translator !== 'undefined') return globalThis.ai.translator;
  return null;
}

async function localBackTranslateEn(text, signal) {
  const translatorAPI = getBrowserTranslatorAPI();
  if (!translatorAPI || typeof translatorAPI.availability !== 'function') {
    return null;
  }
  const createFn = typeof translatorAPI.create === 'function'
    ? translatorAPI.create.bind(translatorAPI)
    : (typeof translatorAPI.createTranslator === 'function' ? translatorAPI.createTranslator.bind(translatorAPI) : null);
  if (!createFn) return null;

  const zhCandidates = ['zh-Hans', 'zh'];
  let zhCode = null;
  for (const candidate of zhCandidates) {
    try {
      const fwd = await translatorAPI.availability({ sourceLanguage: 'en', targetLanguage: candidate });
      const rev = await translatorAPI.availability({ sourceLanguage: candidate, targetLanguage: 'en' });
      if ((fwd === 'available' || fwd === 'readily') && (rev === 'available' || rev === 'readily')) {
        zhCode = candidate;
        break;
      }
    } catch {}
  }

  if (!zhCode || signal?.aborted) return null;

  let fwdInstance = null;
  let revInstance = null;
  try {
    fwdInstance = await createFn({ sourceLanguage: 'en', targetLanguage: zhCode });
    if (signal?.aborted) return null;
    const zhText = await fwdInstance.translate(text, { signal });
    if (!zhText || signal?.aborted) return null;
    revInstance = await createFn({ sourceLanguage: zhCode, targetLanguage: 'en' });
    if (signal?.aborted) return null;
    const polishedEn = await revInstance.translate(zhText, { signal });
    return typeof polishedEn === 'string' ? polishedEn : null;
  } catch {
    return null;
  } finally {
    fwdInstance?.destroy?.();
    revInstance?.destroy?.();
  }
}

function useTargetAsSource() {
  const text = (STATE.targetText || '').trim();
  if (!text) return;

  // 若指定了非自动语种，将目标语种带入源语种方向；双智能或自动源语种保持自动检测避免语种错配
  const bothSmart = STATE.sourceLang === 'auto' && STATE.targetLang === 'smart';
  if (!bothSmart) {
    const oldSrc = STATE.sourceLang;
    const oldTgt = STATE.targetLang;
    if (oldSrc === 'auto') {
      STATE.sourceLang = STATE.resolvedTargetLang || 'auto';
      STATE.targetLang = 'smart';
    } else if (oldTgt === 'smart' || oldTgt === 'auto') {
      STATE.sourceLang = STATE.resolvedTargetLang || 'auto';
      STATE.targetLang = oldSrc;
    } else {
      STATE.sourceLang = oldTgt;
      STATE.targetLang = oldSrc;
    }
    if (STATE.sourceLang === STATE.targetLang && STATE.sourceLang !== 'auto') {
      STATE.targetLang = STATE.sourceLang.startsWith('zh') ? 'en' : 'zh-Hans';
    }
    if (DOM.sourceLangSelect) DOM.sourceLangSelect.value = STATE.sourceLang;
    if (DOM.targetLangSelect) DOM.targetLangSelect.value = STATE.targetLang;
    updateSwapButtonVisibility();
  }

  STATE.sourceText = text;
  DOM.sourceTextarea.value = text;
  STATE.targetText = '';
  DOM.targetOutput.textContent = '';
  DOM.targetOutput.classList.remove('md-content');
  updateCharCount();
  updateTargetActions();
  updateModeUI();
  saveSettings();
  scheduleTranslate(true);
}

// 更新界面模式指示
function updateModeUI(resolvedMode) {
  if (STATE.activeTab === 'grammar') {
    DOM.targetTitle.textContent = '';
    DOM.targetTitle.style.display = 'none';
    return;
  }
  const currentMode = resolvedMode || STATE.mode;
  if (currentMode === 'dictionary' || (currentMode === 'auto' && isDictionaryCandidate(STATE.sourceText, STATE.sourceLang))) {
    DOM.targetTitle.textContent = '📖 词典解析';
    DOM.targetTitle.style.display = 'inline-flex';
  } else {
    DOM.targetTitle.textContent = '';
    DOM.targetTitle.style.display = 'none';
  }
}

// --- 抢占式防抖流式翻译 / 纯本地语法检查调度 ---
let debounceTimer = null;

function scheduleTranslate(immediate = false) {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  // 立即中止上一轮未完成的任务
  if (STATE.abortController) {
    STATE.abortController.abort();
    STATE.abortController = null;
  }

  const runTask = () => {
    if (STATE.activeTab === 'grammar') {
      executeGrammarCheck();
    } else {
      executeStreamTranslate();
    }
  };

  if (immediate) {
    runTask();
    return;
  }

  const delay = STATE.activeTab === 'grammar' ? 160 : 350;
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    runTask();
  }, delay);
}

async function executeGrammarCheck() {
  const text = STATE.sourceText.trim();
  if (!text) {
    STATE.grammarResult = null;
    STATE.targetText = '';
    STATE.isTranslating = false;
    if (DOM.loadingSpinner) DOM.loadingSpinner.style.display = 'none';
    if (DOM.translateSpeed) DOM.translateSpeed.textContent = '';
    grammarRenderer?.render(null, {
      checkGrammar: STATE.grammarCheckErrors,
      checkIdiomatic: STATE.grammarCheckIdiomatic
    });
    return;
  }

  const sessionId = ++STATE.activeSessionId;
  STATE.isTranslating = true;
  STATE.abortController = new AbortController();
  const signal = STATE.abortController.signal;
  if (DOM.loadingSpinner) DOM.loadingSpinner.style.display = 'inline-block';

  const startTime = performance.now();
  try {
    const inferredLang = STATE.sourceLang !== 'auto'
      ? STATE.sourceLang
      : (/[\u4E00-\u9FFF]/.test(text) ? 'zh-Hans' : 'en');

    const res = await analyzeGrammar(text, {
      checkGrammar: STATE.grammarCheckErrors,
      checkIdiomatic: STATE.grammarCheckIdiomatic,
      sourceLanguage: inferredLang,
      uiLocale: 'zh-CN',
      signal,
      backTranslate: (t) => localBackTranslateEn(t, signal)
    });

    if (STATE.activeSessionId !== sessionId || signal.aborted) return;

    STATE.grammarResult = res;
    STATE.targetText = res.correctedText;
    grammarRenderer?.render(res, {
      checkGrammar: STATE.grammarCheckErrors,
      checkIdiomatic: STATE.grammarCheckIdiomatic
    });
    const elapsed = performance.now() - startTime;
    if (DOM.translateSpeed) {
      DOM.translateSpeed.textContent = `本地分析 · ${elapsed >= 1000 ? `${(elapsed / 1000).toFixed(2)} s` : `${Math.max(1, Math.round(elapsed))} ms`}`;
    }
  } catch (err) {
    if (err?.name === 'AbortError' || STATE.activeSessionId !== sessionId) return;
    console.error('语法分析异常:', err);
    if (DOM.translateSpeed) DOM.translateSpeed.textContent = '分析异常';
  } finally {
    if (STATE.activeSessionId === sessionId) {
      STATE.isTranslating = false;
      if (DOM.loadingSpinner) DOM.loadingSpinner.style.display = 'none';
    }
  }
}

async function executeStreamTranslate() {
  const text = STATE.sourceText.trim();
  if (!text) {
    DOM.targetOutput.textContent = '';
    DOM.translateSpeed.textContent = '';
    STATE.isTranslating = false;
    STATE.targetText = '';
    STATE.resolvedMode = 'translate';
    DOM.loadingSpinner.style.display = 'none';
    updateTargetActions();
    updateModeUI();
    return;
  }

  const sessionId = ++STATE.activeSessionId;
  STATE.isTranslating = true;
  STATE.targetText = '';
  updateTargetActions();
  DOM.loadingSpinner.style.display = 'inline-block';
  DOM.targetOutput.textContent = '';
  DOM.targetOutput.classList.remove('md-content');

  STATE.abortController = new AbortController();

  const startTime = performance.now();
  let receivedText = '';
  let hasStreamError = false;
  let resolvedMode = STATE.mode === 'dictionary' ? 'dictionary' : 'translate';
  let resolvedTargetLang = STATE.targetLang;
  let lastNotifiedMode = '';
  let renderFrameId = 0;
  let textNode = null;
  let elapsedTimer = null;

  const formatElapsedLabel = (ms, chars, completed = false) => {
    const timeText = ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
    if (completed) {
      if (chars <= 0) return `完成 · ${timeText}`;
      const avgSpeed = (chars / Math.max(0.05, ms / 1000)).toFixed(1);
      return `完成 · ${timeText} · ${avgSpeed} 字/秒`;
    }
    if (chars <= 0) {
      return `${(ms / 1000).toFixed(1)} s`;
    }
    const speed = (chars / Math.max(0.05, ms / 1000)).toFixed(1);
    return `${timeText} · ${speed} 字/秒`;
  };

  DOM.translateSpeed.textContent = '0.0 s';
  elapsedTimer = setInterval(() => {
    if (STATE.activeSessionId !== sessionId) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
      return;
    }
    DOM.translateSpeed.textContent = formatElapsedLabel(performance.now() - startTime, receivedText.length, false);
  }, 100);

  const flushRender = () => {
    renderFrameId = 0;
    if (STATE.activeSessionId !== sessionId) return;

    if (resolvedMode === 'dictionary') {
      DOM.targetOutput.classList.add('md-content');
      DOM.targetOutput.innerHTML = renderMarkdown(receivedText, {
        word: text,
        showPhonetics: STATE.dictPhonetics,
        showExamples: STATE.dictExamples
      });
      textNode = null;
    } else {
      DOM.targetOutput.classList.remove('md-content');
      if (!textNode || !textNode.isConnected) {
        textNode = document.createTextNode(receivedText);
        DOM.targetOutput.replaceChildren(textNode);
      } else {
        textNode.data = receivedText;
      }
    }

    if (receivedText.length > 0) {
      DOM.translateSpeed.textContent = formatElapsedLabel(performance.now() - startTime, receivedText.length, false);
    }
  };

  try {
    const reqBody = {
      text: text,
      source_lang: STATE.sourceLang,
      target_lang: STATE.targetLang,
      mode: STATE.mode,
      show_phonetics: STATE.dictPhonetics,
      show_examples: STATE.dictExamples,
      transl_style: STATE.translStyle
    };
    if (STATE.samplingMode === 'custom') {
      reqBody.temperature = STATE.temperature;
      reqBody.top_p = STATE.topP;
      reqBody.top_k = STATE.topK;
      reqBody.repeat_penalty = STATE.repeatPenalty;
      reqBody.max_tokens = STATE.maxTokens;
    }

    const response = await fetch(`${API_BASE}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqBody),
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
      if (STATE.activeSessionId !== sessionId) {
        if (renderFrameId) cancelAnimationFrame(renderFrameId);
        return;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop(); // 保留尚未结束的行

      for (const block of lines) {
        if (!block.trim().startsWith('data:')) continue;
        const jsonStr = block.replace(/^data:\s*/, '').trim();
        try {
          const chunk = JSON.parse(jsonStr);

          if (chunk.target_lang) {
            resolvedTargetLang = chunk.target_lang;
            STATE.resolvedTargetLang = chunk.target_lang;
          }

          if (chunk.mode && chunk.mode !== lastNotifiedMode) {
            resolvedMode = chunk.mode;
            STATE.resolvedMode = chunk.mode;
            lastNotifiedMode = chunk.mode;
            updateModeUI(chunk.mode);
          }

          if (chunk.error) {
            hasStreamError = true;
          }

          if (chunk.delta) {
            receivedText += chunk.delta;
            if (!renderFrameId) {
              renderFrameId = requestAnimationFrame(flushRender);
            }
          }

          if (chunk.done) {
            break;
          }
        } catch (e) {}
      }
    }

    if (renderFrameId) {
      cancelAnimationFrame(renderFrameId);
      renderFrameId = 0;
    }
    if (STATE.activeSessionId === sessionId) {
      flushRender();
    }

    if (STATE.activeSessionId === sessionId) {
      if (hasStreamError) {
        STATE.targetText = '';
        updateTargetActions();
        DOM.translateSpeed.textContent = '引擎未就绪';
        checkEngineStatus();
      } else {
        STATE.targetText = receivedText;
        updateTargetActions();
        DOM.translateSpeed.textContent = formatElapsedLabel(performance.now() - startTime, receivedText.length, true);
        addHistoryItem(text, receivedText, STATE.sourceLang, resolvedTargetLang);
      }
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
    if (elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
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

function renderHistory(force = false) {
  if (!DOM.historyList) return;

  if (DOM.historyCountBadge) {
    DOM.historyCountBadge.textContent = STATE.history.length;
    DOM.historyCountBadge.style.display = STATE.history.length > 0 ? 'inline-flex' : 'none';
  }

  // 抽屉关闭时跳过内部卡片 DOM 构建，打开抽屉时按需渲染
  const isOpen = DOM.historyDrawer?.parentElement?.classList.contains('active');
  if (!force && !isOpen) return;

  if (!DOM.historyList.dataset.delegated) {
    DOM.historyList.dataset.delegated = '1';
    DOM.historyList.addEventListener('click', (e) => {
      const actionBtn = e.target.closest('button[data-action]');
      const card = e.target.closest('.history-card[data-id]');
      if (!card) return;
      const item = STATE.history.find(h => String(h.id) === card.dataset.id);
      if (!item) return;

      if (actionBtn) {
        e.stopPropagation();
        if (actionBtn.dataset.action === 'copy') {
          copyToClipboard(item.tgt, actionBtn);
        } else if (actionBtn.dataset.action === 'delete') {
          removeHistoryItem(item.id);
        }
        return;
      }

      if (e.target.closest('.history-card-actions')) return;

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
      updateSwapButtonVisibility();
      updateModeUI();
      DOM.historyDrawer.parentElement.classList.remove('active');
      scheduleTranslate(true);
    });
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

  const frag = document.createDocumentFragment();
  STATE.history.forEach(item => {
    const card = document.createElement('div');
    card.className = 'history-card';
    card.dataset.id = String(item.id);
    const timeStr = item.timestamp ? formatHistoryTime(item.timestamp) : (item.time || '');

    card.innerHTML = `
      <div class="history-card-header">
        <span style="font-weight:600;color:var(--primary);">${escapeHtml(item.srcLang)} ➔ ${escapeHtml(item.tgtLang)}</span>
        <span>${escapeHtml(timeStr)}</span>
      </div>
      <div class="history-text" title="${escapeHtml(item.src)}">${escapeHtml(item.src)}</div>
      <div class="history-target" title="${escapeHtml(item.tgt)}">${escapeHtml(item.tgt)}</div>
      <div class="history-card-actions" style="display:flex;justify-content:flex-end;gap:0.4rem;margin-top:0.35rem;padding-top:0.35rem;border-top:1px dashed var(--border-subtle);">
        <button class="btn btn-sm btn-icon btn-ghost" title="复制译文" aria-label="复制译文" style="width:28px;height:28px;padding:0;" data-action="copy">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        </button>
        <button class="btn btn-sm btn-icon btn-ghost btn-danger-text" title="删除此条" aria-label="删除此条" style="width:28px;height:28px;padding:0;" data-action="delete">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </div>
    `;
    frag.appendChild(card);
  });
  DOM.historyList.replaceChildren(frag);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  STATE.sourceLang = (oldTgtLang === 'auto' || oldTgtLang === 'smart') ? 'auto' : oldTgtLang;
  STATE.targetLang = oldSrcLang === 'auto'
    ? (oldTgtLang === 'smart' ? 'smart' : 'en')
    : oldSrcLang;
  DOM.sourceLangSelect.value = STATE.sourceLang;
  DOM.targetLangSelect.value = STATE.targetLang;
  updateSwapButtonVisibility();

  // 对调内容
  const oldTarget = STATE.targetText;
  if (oldTarget) {
    STATE.sourceText = oldTarget;
    DOM.sourceTextarea.value = oldTarget;
    updateCharCount();
  }
  updateModeUI();
  saveSettings();
  if (STATE.sourceText.trim()) {
    scheduleTranslate(true);
  }
}

// --- 语音朗读 TTS ---
function speakText(text, lang) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const ttsMap = {
    'zh': 'zh-CN',
    'zh-Hans': 'zh-CN',
    'zh-Hant': 'zh-TW',
    'yue': 'zh-HK',
    'en': 'en-US',
    'ja': 'ja-JP',
    'ko': 'ko-KR',
    'fr': 'fr-FR',
    'de': 'de-DE',
    'es': 'es-ES',
    'ru': 'ru-RU',
    'pt': 'pt-PT',
    'it': 'it-IT',
    'ar': 'ar-SA'
  };
  if (lang && lang !== 'auto' && lang !== 'smart') {
    utterance.lang = ttsMap[lang] || lang;
  }
  window.speechSynthesis.speak(utterance);
}

// --- 复制反馈 ---
async function copyToClipboard(text, btn) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const originalText = btn.innerHTML;
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span>已复制</span>';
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
      DOM.hwNeon.textContent = data.cpu.features.neon_asimd ? '支持 ARM NEON (满血加速)' : '普通向量模式';
    }
    if (DOM.hwThreads) DOM.hwThreads.textContent = `${data.cpu.total_threads} 线程`;
    if (DOM.hwMem) DOM.hwMem.textContent = `${data.memory.used_mb} MB / ${data.memory.total_mb} MB (${data.memory.usage_pct}%)`;
    if (DOM.hwAdvice) {
      DOM.hwAdvice.innerHTML = `
        <strong>优化建议：</strong>推荐使用 <code>${data.recommendations.recommended_threads}</code> 线程，
        ${data.recommendations.model_tier_advice}。<br>
        <small style="color:var(--accent-teal);">${data.recommendations.acceleration_tip}</small>
      `;
    }
  } catch (e) {
    console.error('获取硬件信息失败:', e);
  }
}

let lastLoggedStatus = '';
let reloadPollTimer = null;
let statusPollTimer = null;
let isCheckingStatus = false;

function appendConsoleLog(line) {
  if (!DOM.consoleLogs) return;
  const now = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  DOM.consoleLogs.textContent += `\n[${now}] ${line}`;
  DOM.consoleLogs.scrollTop = DOM.consoleLogs.scrollHeight;
}

function stopReloadPoll() {
  if (reloadPollTimer) {
    clearInterval(reloadPollTimer);
    reloadPollTimer = null;
  }
}

function startReloadPoll() {
  if (reloadPollTimer) return;
  reloadPollTimer = setInterval(() => {
    if (!document.hidden) checkEngineStatus();
  }, 1000);
}

// 获取引擎就绪状态
async function checkEngineStatus() {
  if (isCheckingStatus) return;
  isCheckingStatus = true;
  try {
    const res = await fetch(`${API_BASE}/api/status`);
    if (!res.ok) return;
    const data = await res.json();

    STATE.currentModel = data.current_model || '';

    if (data.is_ready) {
      STATE.isSwitchingModel = false;
      STATE.switchingTarget = '';
      stopReloadPoll();
      DOM.engineStatusDot.className = 'status-dot';
      DOM.engineStatusText.textContent = data.message;
    } else if (data.is_reloading || data.status === 'loading' || STATE.isSwitchingModel) {
      const targetName = STATE.switchingTarget || data.current_model || '';
      DOM.engineStatusDot.className = 'status-dot yellow';
      DOM.engineStatusText.textContent = data.is_reloading ? data.message : `模型重载中 (${targetName})...`;
      startReloadPoll();
    } else {
      stopReloadPoll();
      DOM.engineStatusDot.className = 'status-dot yellow';
      DOM.engineStatusText.textContent = data.message;
    }

    const summary = `${data.status}|${data.current_model}`;
    const hadPrev = Boolean(lastLoggedStatus);
    if (summary !== lastLoggedStatus) {
      lastLoggedStatus = summary;
      const ariaInfo = data.aria2?.available ? `aria2 ${data.aria2.version || 'ready'}` : 'aria2 未安装(httpx降级)';
      appendConsoleLog(`[Status] ${data.message} · 模型: ${data.current_model} · 下载器: ${ariaInfo}`);
      if (hadPrev && data.is_ready) {
        loadModelsPanel();
      }
    }
  } catch (e) {
    if (STATE.isSwitchingModel) {
      DOM.engineStatusDot.className = 'status-dot yellow';
      DOM.engineStatusText.textContent = `模型重载中 (${STATE.switchingTarget || 'llama-server'})...`;
    } else {
      DOM.engineStatusDot.className = 'status-dot red';
      DOM.engineStatusText.textContent = '服务端连接中断';
    }
  } finally {
    isCheckingStatus = false;
  }
}

// --- 模型管理与 aria2 下载面板 ---
let modelPollTimer = null;
let isLoadingModels = false;
let presetsRendered = false;
let lastModelsSignature = '';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
}

function getModelSpeedMeta(filename) {
  const lower = (filename || '').toLowerCase();
  if (lower.includes('30b') || lower.includes('a3b')) {
    return { label: '旗舰级（需16G+）', shortLabel: '旗舰需16G+', cls: 'quality' };
  }
  if (lower.includes('7b')) {
    return { label: '效果更好 · 很慢', shortLabel: '效果好·很慢', cls: 'quality' };
  }
  if (lower.includes('q8')) {
    return { label: '效果好但慢', shortLabel: '效果好但慢', cls: 'quality' };
  }
  return { label: '日常推荐 · 速度快', shortLabel: '日常推荐·快', cls: 'fast' };
}

function updateMainModelSelector(data) {
  if (!DOM.mainModelSelect || !data) return;
  const models = (data.models || []).filter(m => !m.incomplete && m.valid_gguf !== false);
  DOM.mainModelSelect.innerHTML = '';

  if (models.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '暂无可用模型（设置中下载）';
    DOM.mainModelSelect.appendChild(opt);
    DOM.mainModelSelect.disabled = true;
    return;
  }

  DOM.mainModelSelect.disabled = false;
  let activeVal = '';
  models.forEach(m => {
    const meta = getModelSpeedMeta(m.filename);
    const shortName = m.filename.replace(/\.gguf$/i, '');
    const opt = document.createElement('option');
    opt.value = m.filename;
    opt.textContent = `${shortName}（${meta.shortLabel}）`;
    const isActive = Boolean(m.is_active || (STATE.currentModel && STATE.currentModel.includes(m.filename)));
    if (isActive || (!activeVal && m.is_selected)) {
      activeVal = m.filename;
    }
    DOM.mainModelSelect.appendChild(opt);
  });

  if (activeVal) {
    DOM.mainModelSelect.value = activeVal;
  }
}

async function loadModelsPanel() {
  if ((!DOM.modelList && !DOM.mainModelSelect) || isLoadingModels) return;
  isLoadingModels = true;
  try {
    const res = await fetch(`${API_BASE}/api/models`);
    if (!res.ok) return;
    const data = await res.json();

    if (DOM.aria2StatusBadge) {
      if (data.aria2?.available) {
        DOM.aria2StatusBadge.textContent = `⚡ aria2c ${data.aria2.version || ''} 就绪 (16线程)`;
        DOM.aria2StatusBadge.style.color = 'var(--accent-teal)';
      } else {
        DOM.aria2StatusBadge.textContent = '未检测到 aria2c（使用 httpx 降级）';
        DOM.aria2StatusBadge.style.color = 'var(--accent-amber)';
      }
    }

    if (!presetsRendered && DOM.modelPresets && Array.isArray(data.presets)) {
      presetsRendered = true;
      const frag = document.createDocumentFragment();
      data.presets.forEach(preset => {
        const meta = getModelSpeedMeta(preset.filename);
        const tagText = preset.tag || meta.label;
        const row = document.createElement('div');
        row.className = 'preset-row';
        row.innerHTML = `
          <div>
            <strong>${escapeHtml(preset.name)}</strong>
            <span style="color:var(--text-dim);margin-left:0.35rem;font-size:0.8rem;">(${escapeHtml(preset.size_label)})</span>
            <span class="model-tag ${meta.cls}">${escapeHtml(tagText)}</span>
            <div style="color:var(--text-muted);font-size:0.76rem;margin-top:0.15rem;">${escapeHtml(preset.desc)}</div>
          </div>
          <div style="display:flex;gap:0.35rem;">
            <button class="btn btn-sm" data-url="${escapeHtml(preset.hf_url)}">HuggingFace</button>
            <button class="btn btn-sm" data-url="${escapeHtml(preset.ms_url)}">ModelScope</button>
          </div>
        `;
        frag.appendChild(row);
      });
      DOM.modelPresets.replaceChildren(frag);
      if (!DOM.modelPresets.dataset.delegated) {
        DOM.modelPresets.dataset.delegated = '1';
        DOM.modelPresets.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-url]');
          if (btn && DOM.modelUrlInput) {
            DOM.modelUrlInput.value = btn.dataset.url;
          }
        });
      }
    }

    // 增量更新下载任务列表（位于可供下载的模型上方）
    const tasks = Object.values(data.downloads || {});
    let hasActiveTask = false;
    if (DOM.downloadTasksList) {
      if (!DOM.downloadTasksList.dataset.delegated) {
        DOM.downloadTasksList.dataset.delegated = '1';
        DOM.downloadTasksList.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-cancel]');
          if (btn) cancelModelDownload(btn.dataset.cancel);
        });
      }

      const orderedTasks = tasks.slice().reverse();
      const activeIds = new Set(orderedTasks.map(t => String(t.id)));
      Array.from(DOM.downloadTasksList.children).forEach(node => {
        if (!activeIds.has(node.dataset.taskId)) node.remove();
      });

      orderedTasks.forEach((t, idx) => {
        if (t.status === 'pending' || t.status === 'downloading') hasActiveTask = true;
        const tid = String(t.id);
        const statusLabel = {
          pending: '准备中',
          downloading: '下载中',
          completed: '✅ 已完成',
          failed: `❌ 失败: ${t.error || '未知错误'}`,
          cancelled: '已取消'
        }[t.status] || t.status;
        const meta = [
          t.downloader ? `[${t.downloader}]` : '',
          t.total_bytes ? `${formatBytes(t.downloaded_bytes)} / ${formatBytes(t.total_bytes)}` : (t.downloaded_bytes ? formatBytes(t.downloaded_bytes) : ''),
          t.speed || '',
          t.eta ? `ETA ${t.eta}` : ''
        ].filter(Boolean).join(' · ');
        const pct = Math.min(100, t.progress || 0);
        const canCancel = t.status === 'pending' || t.status === 'downloading';

        let card = DOM.downloadTasksList.querySelector(`.download-card[data-task-id="${CSS.escape(tid)}"]`);
        if (!card) {
          card = document.createElement('div');
          card.className = 'download-card';
          card.dataset.taskId = tid;
          card.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;font-size:0.82rem;">
              <strong data-field="filename"></strong>
              <span data-field="status" style="font-variant-numeric:tabular-nums;"></span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" data-field="fill"></div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;color:var(--text-dim);font-size:0.75rem;font-variant-numeric:tabular-nums;">
              <span data-field="meta"></span>
              <button class="btn btn-sm btn-danger-text" data-cancel="${escapeHtml(tid)}" style="display:none;">取消</button>
            </div>
          `;
          const refNode = DOM.downloadTasksList.children[idx] || null;
          DOM.downloadTasksList.insertBefore(card, refNode);
        }

        card.querySelector('[data-field="filename"]').textContent = t.filename;
        card.querySelector('[data-field="status"]').textContent = `${statusLabel} (${t.progress || 0}%)`;
        card.querySelector('[data-field="fill"]').style.width = `${pct}%`;
        card.querySelector('[data-field="meta"]').textContent = meta;
        const cancelBtn = card.querySelector('button[data-cancel]');
        if (cancelBtn) cancelBtn.style.display = canCancel ? '' : 'none';
      });
    }

    // 仅在模型列表或选中/活跃状态变化时更新选择器与本地列表 DOM
    const models = data.models || [];
    const signature = `${data.selected_model || ''}|${data.active_model || ''}|${STATE.currentModel || ''}|` +
      models.map(m => `${m.filename}:${m.size_mb}:${m.incomplete ? 1 : 0}:${m.valid_gguf === false ? 0 : 1}:${m.is_active ? 1 : 0}:${m.is_selected ? 1 : 0}`).join(',');

    if (signature !== lastModelsSignature) {
      lastModelsSignature = signature;
      updateMainModelSelector(data);

      if (DOM.modelList) {
        if (!DOM.modelList.dataset.delegated) {
          DOM.modelList.dataset.delegated = '1';
          DOM.modelList.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-select]');
            if (btn && !btn.disabled) selectModel(btn.dataset.select, btn);
          });
        }

        if (models.length === 0) {
          DOM.modelList.textContent = 'models/ 目录下暂无 .gguf 模型，可通过上方预设或部署脚本下载。';
        } else {
          const frag = document.createDocumentFragment();
          models.forEach(m => {
            const sizeText = m.size_mb >= 1024 ? `${(m.size_mb / 1024).toFixed(2)} GB` : `${m.size_mb} MB`;
            const isActive = Boolean(m.is_active || (STATE.currentModel && STATE.currentModel.includes(m.filename)));
            const isSelected = Boolean(m.is_selected);
            const speedMeta = getModelSpeedMeta(m.filename);

            let badgeHtml = `<span class="model-tag ${speedMeta.cls}">${escapeHtml(speedMeta.label)}</span>`;
            if (m.incomplete) {
              badgeHtml += '<span class="model-tag danger">下载未完成</span>';
            } else if (m.valid_gguf === false) {
              badgeHtml += '<span class="model-tag danger">文件损坏</span>';
            } else if (isActive) {
              badgeHtml += '<span class="model-tag fast">运行中</span>';
            } else if (isSelected) {
              badgeHtml += '<span class="model-tag">已选默认 · 待重启</span>';
            }

            const row = document.createElement('div');
            row.className = 'model-row';
            row.innerHTML = `
              <div style="display:flex;flex-direction:column;gap:0.15rem;">
                <div><strong>${escapeHtml(m.filename)}</strong> <span style="color:var(--text-dim);">(${sizeText})</span> ${badgeHtml}</div>
              </div>
              <div>
                ${isActive
                  ? '<button class="btn btn-sm" disabled style="opacity:0.6;">当前使用</button>'
                  : `<button class="btn btn-sm btn-primary" data-select="${escapeHtml(m.filename)}" ${m.incomplete || m.valid_gguf === false ? 'disabled' : ''}>切换使用</button>`
                }
              </div>
            `;
            frag.appendChild(row);
          });
          DOM.modelList.replaceChildren(frag);
        }
      }
    }

    if (DOM.modelActionHint && data.service_supports_dynamic_env === false) {
      DOM.modelActionHint.textContent = '⚠️ 检测到旧版 systemd 服务模板，切换后请更新部署脚本';
      DOM.modelActionHint.style.color = 'var(--accent-amber)';
    }

    if (hasActiveTask && !modelPollTimer) {
      modelPollTimer = setInterval(() => {
        if (!document.hidden) loadModelsPanel();
      }, 1500);
    } else if (!hasActiveTask && modelPollTimer) {
      clearInterval(modelPollTimer);
      modelPollTimer = null;
    }
  } catch (e) {
    console.error('加载模型列表失败:', e);
  } finally {
    isLoadingModels = false;
  }
}

async function selectModel(filename, btn) {
  if (!filename) return;
  STATE.isSwitchingModel = true;
  STATE.switchingTarget = filename;
  startReloadPoll();

  if (btn) {
    btn.disabled = true;
    btn.textContent = '重载中...';
  }
  if (DOM.mainModelSelect) {
    DOM.mainModelSelect.disabled = true;
  }
  if (DOM.engineStatusDot && DOM.engineStatusText) {
    DOM.engineStatusDot.className = 'status-dot yellow';
    DOM.engineStatusText.textContent = `模型重载中 (${filename})...`;
  }
  if (DOM.modelActionHint) {
    DOM.modelActionHint.textContent = `模型重载中，正在保存并加载 ${filename}...`;
    DOM.modelActionHint.style.color = 'var(--primary)';
  }

  try {
    const res = await fetch(`${API_BASE}/api/models/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || '切换模型失败');
    }
    if (DOM.modelActionHint) {
      DOM.modelActionHint.textContent = data.message;
      DOM.modelActionHint.style.color = data.ready ? 'var(--accent-teal)' : 'var(--accent-amber)';
    }
    appendConsoleLog(`[Model] ${data.message}`);
    if (data.ready) {
      STATE.isSwitchingModel = false;
      STATE.switchingTarget = '';
      stopReloadPoll();
    }
    await checkEngineStatus();
    await loadModelsPanel();
  } catch (e) {
    STATE.isSwitchingModel = false;
    STATE.switchingTarget = '';
    stopReloadPoll();
    if (DOM.modelActionHint) {
      DOM.modelActionHint.textContent = `切换失败：${e.message}`;
      DOM.modelActionHint.style.color = '#ef4444';
    }
    appendConsoleLog(`[Model Error] ${e.message}`);
    await checkEngineStatus();
    await loadModelsPanel();
    if (btn) {
      btn.disabled = false;
      btn.textContent = '切换使用';
    }
  } finally {
    if (DOM.mainModelSelect) {
      DOM.mainModelSelect.disabled = false;
    }
  }
}

async function startModelDownload() {
  if (!DOM.modelUrlInput) return;
  const url = DOM.modelUrlInput.value.trim();
  if (!url) return;

  DOM.startDownloadBtn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/api/models/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || '提交下载失败');
    }
    appendConsoleLog(`[Model] ${data.message}: ${data.filename}`);
    await loadModelsPanel();
  } catch (e) {
    appendConsoleLog(`[Model Error] ${e.message}`);
  } finally {
    DOM.startDownloadBtn.disabled = false;
  }
}

async function cancelModelDownload(taskId) {
  try {
    await fetch(`${API_BASE}/api/models/download/${encodeURIComponent(taskId)}/cancel`, {
      method: 'POST'
    });
    await loadModelsPanel();
  } catch (e) {
    console.error('取消下载失败:', e);
  }
}

// --- 推理线程与上下文在线调节（永久保存至 llama_env.conf） ---
let latestRecommendedConfig = { threads: 2, ctx_size: 8192 };

function updateRecButtonState() {
  if (!DOM.threadSlider) return;
  const curThreads = parseInt(DOM.threadSlider.value, 10);
  const curCtx = DOM.ctxSizeSelect ? parseInt(DOM.ctxSizeSelect.value, 10) : latestRecommendedConfig.ctx_size;
  const isRec = curThreads === latestRecommendedConfig.threads && curCtx === latestRecommendedConfig.ctx_size;
  if (DOM.btnApplyRec) {
    DOM.btnApplyRec.style.display = isRec ? 'none' : 'inline-flex';
  }
  if (DOM.recConfigBadge) {
    DOM.recConfigBadge.style.display = isRec ? 'inline-flex' : 'none';
  }
}

async function loadThreadConfig() {
  if (!DOM.threadSlider) return;
  try {
    const res = await fetch(`${API_BASE}/api/config`);
    if (!res.ok) return;
    const cfg = await res.json();

    latestRecommendedConfig = {
      threads: cfg.recommended_threads,
      ctx_size: cfg.recommended_ctx || 4096
    };

    DOM.threadSlider.max = cfg.total_threads;
    DOM.threadSlider.value = cfg.threads;
    DOM.threadValue.textContent = cfg.threads;
    if (DOM.ctxSizeSelect && cfg.ctx_size) {
      const hasOpt = Array.from(DOM.ctxSizeSelect.options).some(o => Number(o.value) === cfg.ctx_size);
      if (!hasOpt) {
        const customOpt = document.createElement('option');
        customOpt.value = String(cfg.ctx_size);
        customOpt.textContent = String(cfg.ctx_size);
        DOM.ctxSizeSelect.appendChild(customOpt);
      }
      DOM.ctxSizeSelect.value = String(cfg.ctx_size);
    }
    DOM.threadHint.textContent = `推荐 ${cfg.recommended_threads} 线程 / -c ${cfg.recommended_ctx || 4096}（共 ${cfg.total_threads} 核心）· 已永久保存于 llama_env.conf`;
    updateRecButtonState();
  } catch (e) {
    DOM.threadHint.textContent = '无法读取后端推理配置';
  }
}

async function applyThreadConfig(overrideThreads = null, overrideCtx = null) {
  if (!DOM.threadSlider) return;
  const threads = overrideThreads || parseInt(DOM.threadSlider.value, 10);
  const ctxSize = overrideCtx || (DOM.ctxSizeSelect ? parseInt(DOM.ctxSizeSelect.value, 10) : 4096);
  if (!threads || threads < 1) return;

  STATE.isSwitchingModel = true;
  STATE.switchingTarget = STATE.currentModel || 'llama-server';
  startReloadPoll();
  if (DOM.engineStatusDot && DOM.engineStatusText) {
    DOM.engineStatusDot.className = 'status-dot yellow';
    DOM.engineStatusText.textContent = `模型重载中 (${STATE.switchingTarget})...`;
  }

  DOM.applyThreadsBtn.disabled = true;
  DOM.applyThreadsBtn.textContent = '保存中...';
  if (DOM.btnApplyRec) DOM.btnApplyRec.disabled = true;
  DOM.threadHint.textContent = '正在永久写入 llama_env.conf 并重启 llama-server...';

  try {
    const res = await fetch(`${API_BASE}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threads, ctx_size: ctxSize })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || '保存失败');
    DOM.threadSlider.value = data.threads;
    DOM.threadValue.textContent = data.threads;
    if (DOM.ctxSizeSelect && data.ctx_size) DOM.ctxSizeSelect.value = String(data.ctx_size);
    DOM.threadHint.textContent = data.message || '已永久保存';
    updateRecButtonState();
    appendConsoleLog(`[Config] ${data.message}`);
    if (data.ready) {
      STATE.isSwitchingModel = false;
      STATE.switchingTarget = '';
      stopReloadPoll();
    }
    await checkEngineStatus();
  } catch (e) {
    STATE.isSwitchingModel = false;
    STATE.switchingTarget = '';
    stopReloadPoll();
    DOM.threadHint.textContent = `应用失败：${e.message || '无法连接后端'}`;
    await checkEngineStatus();
  } finally {
    DOM.applyThreadsBtn.disabled = false;
    DOM.applyThreadsBtn.textContent = '应用并永久保存';
    if (DOM.btnApplyRec) DOM.btnApplyRec.disabled = false;
  }
}

// --- 初始化与事件监听绑定 ---
export function initApp() {
  initDOMElements();
  populateLanguageSelects();
  loadSettings();
  applyTheme(STATE.theme, false);

  grammarRenderer = createGrammarRenderer(DOM.grammarOutput, {
    onApply(correctedText) {
      if (!correctedText) return;
      STATE.sourceText = correctedText;
      DOM.sourceTextarea.value = correctedText;
      updateCharCount();
      scheduleTranslate(true);
    }
  });

  syncSettingsControls();
  updateWorkspaceTabUI();
  updateCharCount();
  renderHistory();
  grammarRenderer.render(null, {
    checkGrammar: STATE.grammarCheckErrors,
    checkIdiomatic: STATE.grammarCheckIdiomatic
  });
  Promise.all([loadServerSettings(), checkEngineStatus(), loadModelsPanel()]);

  // 跟随系统明暗主题动态切换（未手动覆写时生效）
  if (window.matchMedia) {
    const colorSchemeMq = window.matchMedia('(prefers-color-scheme: dark)');
    colorSchemeMq.addEventListener?.('change', (e) => {
      if (!STATE.manualThemeOverride) {
        applyTheme(e.matches ? 'dark' : 'light', false);
      }
    });
  }

  // 顶栏多标签切换（点击 + WAI-ARIA 键盘方向键导航）
  if (DOM.tabTranslate) {
    DOM.tabTranslate.addEventListener('click', () => switchTab('translate'));
  }
  if (DOM.tabGrammar) {
    DOM.tabGrammar.addEventListener('click', () => switchTab('grammar'));
  }
  if (DOM.workspaceTablist) {
    DOM.workspaceTablist.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const nextTab = STATE.activeTab === 'translate' ? 'grammar' : 'translate';
        switchTab(nextTab, { focusTab: true });
      } else if (e.key === 'Home') {
        e.preventDefault();
        switchTab('translate', { focusTab: true });
      } else if (e.key === 'End') {
        e.preventDefault();
        switchTab('grammar', { focusTab: true });
      }
    });
  }

  // 语法纠错 / 地道润色独立滑动拨片开关
  if (DOM.switchGrammarErrors) {
    DOM.switchGrammarErrors.addEventListener('click', toggleGrammarErrors);
  }
  if (DOM.switchGrammarIdiomatic) {
    DOM.switchGrammarIdiomatic.addEventListener('click', toggleGrammarIdiomatic);
  }

  // 译文一键送去「语法和润色」标签页
  if (DOM.sendToGrammarBtn) {
    DOM.sendToGrammarBtn.addEventListener('click', () => {
      sendToGrammarTab(STATE.targetText);
    });
  }

  const startStatusPoll = () => {
    if (statusPollTimer) return;
    statusPollTimer = setInterval(() => {
      if (!document.hidden) checkEngineStatus();
    }, 10000);
  };
  startStatusPoll();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (statusPollTimer) {
        clearInterval(statusPollTimer);
        statusPollTimer = null;
      }
    } else {
      checkEngineStatus();
      startStatusPoll();
    }
  });

  // 输入监听与防抖（粘贴立即触发，语法标签页纯本地实时分析）
  let justPasted = false;
  DOM.sourceTextarea.addEventListener('input', (e) => {
    const immediate = justPasted;
    justPasted = false;
    STATE.sourceText = e.target.value;
    updateCharCount();
    updateModeUI();
    if (STATE.activeTab === 'grammar' || STATE.realtime) {
      scheduleTranslate(immediate);
    }
  });

  // 粘贴监听 (学术级 PDF 清洗)
  DOM.sourceTextarea.addEventListener('paste', (e) => {
    if (!STATE.autoClean) {
      justPasted = true;
      return;
    }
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
    if (STATE.activeTab === 'grammar' || STATE.realtime) {
      scheduleTranslate(true);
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
    updateSwapButtonVisibility();
    updateModeUI();
    saveSettings();
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });

  DOM.targetLangSelect.addEventListener('change', (e) => {
    STATE.targetLang = e.target.value;
    updateSwapButtonVisibility();
    saveSettings();
    if (STATE.sourceText.trim()) scheduleTranslate(true);
  });

  // 互换与设为原文按钮
  DOM.swapCenterBtn.addEventListener('click', handleSwap);
  if (DOM.useTargetAsSourceBtn) {
    DOM.useTargetAsSourceBtn.addEventListener('click', useTargetAsSource);
  }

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
    clearTimeout(debounceTimer);
    if (STATE.abortController) {
      STATE.abortController.abort();
    }
    STATE.activeSessionId++;
    STATE.isTranslating = false;
    DOM.loadingSpinner.style.display = 'none';
    STATE.sourceText = '';
    DOM.sourceTextarea.value = '';
    STATE.targetText = '';
    STATE.grammarResult = null;
    STATE.resolvedMode = 'translate';
    DOM.targetOutput.textContent = '';
    DOM.targetOutput.classList.remove('md-content');
    DOM.translateSpeed.textContent = '';
    grammarRenderer?.render(null, {
      checkGrammar: STATE.grammarCheckErrors,
      checkIdiomatic: STATE.grammarCheckIdiomatic
    });
    updateCharCount();
    updateTargetActions();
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
        if (STATE.activeTab === 'grammar' || STATE.realtime) scheduleTranslate(true);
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
  DOM.speakTargetBtn.addEventListener('click', () => {
    if (STATE.activeTab === 'grammar') {
      const grammarLang = STATE.sourceLang !== 'auto'
        ? STATE.sourceLang
        : (/[\u4E00-\u9FFF]/.test(STATE.targetText || '') ? 'zh-Hans' : 'en');
      speakText(STATE.targetText, grammarLang);
      return;
    }
    const ttsLang = STATE.targetLang === 'smart' ? (STATE.resolvedTargetLang || 'auto') : STATE.targetLang;
    speakText(STATE.targetText, ttsLang);
  });

  // 主题切换
  DOM.themeToggleBtn.addEventListener('click', () => {
    const next = STATE.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  // 历史抽屉开关
  DOM.historyToggleBtn.addEventListener('click', () => {
    DOM.historyDrawer.parentElement.classList.add('active');
    renderHistory(true);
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
    loadModelsPanel();
  });
  DOM.closeSettingsBtn.addEventListener('click', () => {
    DOM.settingsModal.classList.remove('active');
  });
  DOM.settingsModal.addEventListener('click', (e) => {
    if (e.target === DOM.settingsModal) {
      DOM.settingsModal.classList.remove('active');
    }
  });

  if (DOM.mainModelSelect) {
    DOM.mainModelSelect.addEventListener('change', (e) => {
      const targetFile = e.target.value;
      if (targetFile) {
        selectModel(targetFile);
      }
    });
  }

  if (DOM.startDownloadBtn) {
    DOM.startDownloadBtn.addEventListener('click', startModelDownload);
  }

  // 设置 Tab 切换
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      tabPanes.forEach(p => { p.style.display = 'none'; });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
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
    if (STATE.activeTab === 'translate' && STATE.sourceText.trim()) scheduleTranslate(true);
  });
  DOM.optDictExamples.addEventListener('change', (e) => {
    STATE.dictExamples = e.target.checked;
    saveSettings();
    if (STATE.activeTab === 'translate' && STATE.sourceText.trim()) scheduleTranslate(true);
  });
  DOM.optTranslStyle.addEventListener('change', (e) => {
    STATE.translStyle = e.target.value;
    saveSettings();
    // 风格切换后立即按新风格重译当前内容
    if (STATE.activeTab === 'translate' && STATE.sourceText.trim()) scheduleTranslate(true);
  });

  if (DOM.optSamplingMode) {
    DOM.optSamplingMode.addEventListener('change', (e) => {
      STATE.samplingMode = e.target.value;
      if (DOM.customSamplingBox) {
        DOM.customSamplingBox.style.display = STATE.samplingMode === 'custom' ? 'flex' : 'none';
      }
      saveSettings();
    });
  }

  const bindNumericSetting = (el, stateKey, isInt = false) => {
    if (!el) return;
    el.addEventListener('change', () => {
      const val = isInt ? parseInt(el.value, 10) : parseFloat(el.value);
      if (!Number.isNaN(val)) {
        STATE[stateKey] = val;
        saveSettings();
      }
    });
  };
  bindNumericSetting(DOM.optTemp, 'temperature');
  bindNumericSetting(DOM.optTopP, 'topP');
  bindNumericSetting(DOM.optTopK, 'topK', true);
  bindNumericSetting(DOM.optRepeatPenalty, 'repeatPenalty');
  bindNumericSetting(DOM.optMaxTokens, 'maxTokens', true);

  if (DOM.resetSamplingBtn) {
    DOM.resetSamplingBtn.addEventListener('click', () => {
      STATE.samplingMode = 'auto';
      STATE.temperature = 0.7;
      STATE.topP = 0.6;
      STATE.topK = 20;
      STATE.repeatPenalty = 1.05;
      STATE.maxTokens = 4096;
      syncSettingsControls();
      saveSettings();
    });
  }

  // 线程滑杆、上下文与应用按钮
  if (DOM.threadSlider) {
    DOM.threadSlider.addEventListener('input', () => {
      DOM.threadValue.textContent = DOM.threadSlider.value;
      updateRecButtonState();
    });
  }
  if (DOM.ctxSizeSelect) {
    DOM.ctxSizeSelect.addEventListener('change', updateRecButtonState);
  }
  if (DOM.applyThreadsBtn) {
    DOM.applyThreadsBtn.addEventListener('click', () => applyThreadConfig());
  }
  if (DOM.btnApplyRec) {
    DOM.btnApplyRec.addEventListener('click', () => {
      applyThreadConfig(latestRecommendedConfig.threads, latestRecommendedConfig.ctx_size);
    });
  }

  // 快捷键支持 (Ctrl + Enter 立即翻译/语法分析；Esc 关闭弹窗/抽屉)
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      scheduleTranslate(true);
    } else if (e.key === 'Escape') {
      if (grammarRenderer?.isNoteOpen()) return;
      if (DOM.settingsModal?.classList.contains('active')) {
        DOM.settingsModal.classList.remove('active');
      }
      if (DOM.historyDrawer?.parentElement?.classList.contains('active')) {
        DOM.historyDrawer.parentElement.classList.remove('active');
      }
    }
  });
}

// 页面加载完成执行
window.addEventListener('DOMContentLoaded', initApp);
