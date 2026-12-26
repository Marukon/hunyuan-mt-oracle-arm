/**
 * 语法纠错与地道润色结构化结果视图 + 便利贴点击解析浮层 (grammar_ui.js)
 * 纯本地原生 DOM + Modern Web Guidance（无第三方依赖、无 CDN、支持键盘/ARIA/亮暗主题/移动端边界自适应）
 */
import { computeWordDiff } from './grammar.js?v=2.7.0';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  fileCheck: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="opacity:0.55;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="m9 15 2 2 4-4"/></svg>',
  checkCircle: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color:var(--grammar-fix-accent);flex-shrink:0;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  arrowLeft: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
  edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="opacity:0.78;flex-shrink:0;"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
  chevronDown: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
  alert: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  sparkles: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/></svg>',
  bulb: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0;"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/></svg>',
  close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  left: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>',
  right: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>',
};

function getEngineLabel(engine) {
  switch (engine) {
    case 'browser-ai':
      return '浏览器端侧 AI';
    case 'proofreader':
      return '浏览器原生 Proofreader';
    case 'local-rules+backtranslate':
      return '本地规则库 + 本地回译润色';
    default:
      return '本地语法与地道规则库';
  }
}

function renderIssueDiffHtml(issue) {
  if (!issue || (!issue.original && !issue.suggestion)) return '';
  const segs = computeWordDiff(issue.original || '', issue.suggestion || '', [issue]);
  const isIdiom = issue.category === 'idiomatic';
  return segs.map((seg) => {
    const safe = escapeHtml(seg.text);
    if (seg.type === 'equal') {
      return `<span>${safe}</span>`;
    }
    if (seg.type === 'delete') {
      return `<del class="diff-del ${isIdiom ? 'diff-del-idiomatic' : 'diff-del-grammar'}">${safe}</del>`;
    }
    return `<ins class="diff-ins ${isIdiom ? 'diff-ins-idiomatic' : 'diff-ins-grammar'}">${safe}</ins>`;
  }).join('');
}

function renderBadgeHtml(category) {
  const isIdiom = category === 'idiomatic';
  const cls = isIdiom ? 'badge-idiomatic' : 'badge-grammar';
  const icon = isIdiom ? ICONS.sparkles : ICONS.alert;
  const label = isIdiom ? '地道润色' : '语法错误';
  return `<span class="issue-badge ${cls}">${icon}<span>${label}</span></span>`;
}

export function createGrammarRenderer(containerEl, { onApply } = {}) {
  let currentResult = null;
  let activeIssueId = null;
  let activeTriggerEl = null;
  let noteEl = null;

  function getIssues() {
    return currentResult?.issues || [];
  }

  function resolveIssueForSegment(seg) {
    const issues = getIssues();
    if (seg?.issueId) {
      const exact = issues.find((it) => it.id === seg.issueId);
      if (exact) return exact;
    }
    const needle = String(seg?.text || '').trim().toLowerCase();
    if (needle) {
      const matched = issues.find((it) =>
        String(it.original || '').toLowerCase().includes(needle) ||
        String(it.suggestion || '').toLowerCase().includes(needle),
      );
      if (matched) return matched;
    }
    return issues[0] || null;
  }

  function syncActiveHighlights() {
    if (!containerEl) return;
    const tokenBtns = containerEl.querySelectorAll('.diff-token-btn');
    tokenBtns.forEach((btn) => {
      const isSelected = Boolean(activeIssueId && btn.dataset.issueId === activeIssueId);
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-expanded', isSelected ? 'true' : 'false');
    });

    const issueItems = containerEl.querySelectorAll('.issue-item');
    issueItems.forEach((item) => {
      const isSelected = Boolean(activeIssueId && item.dataset.issueId === activeIssueId);
      item.classList.toggle('is-active', isSelected);
    });
  }

  function positionNote(trigger) {
    if (!noteEl || !trigger || !document.contains(trigger)) return;
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    const padding = 12;
    const noteWidth = Math.min(320, viewportWidth - padding * 2);
    const estimatedHeight = noteEl.offsetHeight || 195;
    const gap = 12;

    const spaceBelow = viewportHeight - rect.bottom;
    const placement = spaceBelow < estimatedHeight + gap && rect.top > estimatedHeight + gap
      ? 'top'
      : 'bottom';

    const anchorCenterX = rect.left + rect.width / 2;
    const rawLeft = anchorCenterX - noteWidth / 2;
    const clampedLeft = Math.max(padding, Math.min(rawLeft, viewportWidth - noteWidth - padding));
    const arrowLeft = Math.max(22, Math.min(anchorCenterX - clampedLeft, noteWidth - 22));

    const top = placement === 'bottom'
      ? Math.min(rect.bottom + gap, viewportHeight - estimatedHeight - padding)
      : Math.max(padding, rect.top - estimatedHeight - gap);

    noteEl.classList.toggle('placement-top', placement === 'top');
    noteEl.classList.toggle('placement-bottom', placement === 'bottom');
    noteEl.style.top = `${Math.round(top)}px`;
    noteEl.style.left = `${Math.round(clampedLeft)}px`;
    noteEl.style.setProperty('--arrow-left', `${Math.round(arrowLeft)}px`);
  }

  function closeNote(restoreFocus = true) {
    const prevTrigger = activeTriggerEl;
    activeIssueId = null;
    activeTriggerEl = null;
    if (noteEl) {
      noteEl.remove();
      noteEl = null;
    }
    syncActiveHighlights();
    if (restoreFocus && prevTrigger && document.contains(prevTrigger)) {
      prevTrigger.focus();
    }
  }

  function renderStickyNote(issue, trigger) {
    const issues = getIssues();
    const idx = issues.findIndex((it) => it.id === issue.id);
    const isIdiom = issue.category === 'idiomatic';

    if (!noteEl) {
      noteEl = document.createElement('div');
      noteEl.setAttribute('role', 'dialog');
      noteEl.setAttribute('aria-modal', 'false');
      noteEl.setAttribute('aria-label', '语法与润色便利贴解析');
      document.body.appendChild(noteEl);
    }

    noteEl.className = `sticky-note ${isIdiom ? 'sticky-note-idiomatic' : 'sticky-note-grammar'}`;
    noteEl.innerHTML = `
      <span class="sticky-tape" aria-hidden="true"></span>
      <span class="sticky-arrow" aria-hidden="true"></span>
      <div class="sticky-header">
        <div class="sticky-title-group">
          ${renderBadgeHtml(issue.category)}
          ${issues.length > 1 ? `<span class="sticky-counter">${idx + 1} / ${issues.length}</span>` : ''}
        </div>
        <button type="button" class="sticky-close-btn" data-sticky-action="close" aria-label="关闭便利贴" title="关闭">
          ${ICONS.close}
        </button>
      </div>
      <div class="sticky-diff-box">${renderIssueDiffHtml(issue)}</div>
      <p class="sticky-reason">${escapeHtml(issue.reason)}</p>
      ${issues.length > 1 ? `
        <div class="sticky-footer">
          <button type="button" class="sticky-nav-btn" data-sticky-action="prev">
            ${ICONS.left}<span>上一条</span>
          </button>
          <button type="button" class="sticky-nav-btn" data-sticky-action="next">
            <span>下一条</span>${ICONS.right}
          </button>
        </div>
      ` : ''}
    `;

    positionNote(trigger);
    requestAnimationFrame(() => {
      if (noteEl) noteEl.classList.add('is-open');
    });
    syncActiveHighlights();
  }

  function openNoteForIssue(issue, trigger) {
    if (!issue) return;
    if (activeIssueId === issue.id && activeTriggerEl === trigger && noteEl) {
      closeNote(false);
      return;
    }
    activeIssueId = issue.id;
    activeTriggerEl = trigger;
    renderStickyNote(issue, trigger);
  }

  function stepNote(delta) {
    const issues = getIssues();
    if (issues.length <= 1 || !activeIssueId) return;
    const curIdx = issues.findIndex((it) => it.id === activeIssueId);
    if (curIdx < 0) return;
    const nextIdx = (curIdx + delta + issues.length) % issues.length;
    const nextIssue = issues[nextIdx];
    if (!nextIssue) return;

    activeIssueId = nextIssue.id;
    const matchedBtn = containerEl?.querySelector(`.diff-token-btn[data-issue-id="${CSS.escape(nextIssue.id)}"]`);
    if (matchedBtn) {
      activeTriggerEl = matchedBtn;
      const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      matchedBtn.scrollIntoView({ block: 'nearest', behavior: prefersReduced ? 'auto' : 'smooth' });
      renderStickyNote(nextIssue, matchedBtn);
    } else if (activeTriggerEl) {
      renderStickyNote(nextIssue, activeTriggerEl);
    }
  }

  function handleContainerClick(e) {
    const applyBtn = e.target.closest('button[data-grammar-action="apply"]');
    if (applyBtn && currentResult?.correctedText) {
      closeNote(false);
      onApply?.(currentResult.correctedText);
      return;
    }

    const tokenBtn = e.target.closest('.diff-token-btn');
    if (tokenBtn && currentResult) {
      const segIdx = Number(tokenBtn.dataset.segIdx);
      const seg = currentResult.diffSegments?.[segIdx];
      const issue = resolveIssueForSegment(seg || { issueId: tokenBtn.dataset.issueId, text: tokenBtn.textContent });
      if (issue) {
        openNoteForIssue(issue, tokenBtn);
      }
      return;
    }
  }

  function handleDocumentPointerDown(e) {
    if (!activeIssueId || !noteEl) return;
    const target = e.target;
    if (!target) return;
    if (noteEl.contains(target)) return;
    if (target.closest?.('.diff-token-btn')) return;
    closeNote(false);
  }

  function handleDocumentClick(e) {
    if (!noteEl || !noteEl.contains(e.target)) return;
    const actionBtn = e.target.closest('button[data-sticky-action]');
    if (!actionBtn) return;
    const action = actionBtn.dataset.stickyAction;
    if (action === 'close') {
      closeNote(true);
    } else if (action === 'prev') {
      stepNote(-1);
    } else if (action === 'next') {
      stepNote(1);
    }
  }

  function handleDocumentKeydown(e) {
    if (!activeIssueId || !noteEl) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeNote(true);
    }
  }

  function handleViewportUpdate() {
    if (activeIssueId && activeTriggerEl && noteEl && document.contains(activeTriggerEl)) {
      positionNote(activeTriggerEl);
    }
  }

  containerEl?.addEventListener('click', handleContainerClick);
  document.addEventListener('mousedown', handleDocumentPointerDown);
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleDocumentKeydown);
  window.addEventListener('resize', handleViewportUpdate, { passive: true });
  window.addEventListener('scroll', handleViewportUpdate, { passive: true, capture: true });

  function render(result, { checkGrammar = true, checkIdiomatic = true } = {}) {
    closeNote(false);
    currentResult = result || null;
    if (!containerEl) return;

    if (!result || !result.originalText) {
      containerEl.innerHTML = `
        <div class="grammar-empty">
          ${ICONS.fileCheck}
          <p>输入英文或中文句子，本地实时标注语法错误与不地道表达</p>
        </div>
      `;
      return;
    }

    const issues = result.issues || [];
    const grammarCount = issues.filter((it) => it.category === 'grammar').length;
    const idiomaticCount = issues.filter((it) => it.category === 'idiomatic').length;

    const countPillsHtml = [
      grammarCount > 0 ? `<span class="count-pill count-pill-grammar">${grammarCount} 处语法</span>` : '',
      idiomaticCount > 0 ? `<span class="count-pill count-pill-idiomatic">${idiomaticCount} 处地道</span>` : '',
    ].join('');

    const applyBtnHtml = !result.noIssues
      ? `<button type="button" class="apply-btn" data-grammar-action="apply" title="将修正后的纯净文本回填至左侧输入框">${ICONS.arrowLeft}<span>应用到输入框</span></button>`
      : '';

    let diffCardHtml = '';
    if (!result.noIssues && Array.isArray(result.diffSegments) && result.diffSegments.length > 0) {
      const legendHtml = [
        checkGrammar ? '<span class="legend-item"><span class="legend-dot legend-dot-grammar"></span><span>语法错误</span></span>' : '',
        checkIdiomatic ? '<span class="legend-item"><span class="legend-dot legend-dot-idiomatic"></span><span>地道润色</span></span>' : '',
      ].join('');

      const segsHtml = result.diffSegments.map((seg, idx) => {
        const safe = escapeHtml(seg.text);
        if (seg.type === 'equal') {
          return `<span>${safe}</span>`;
        }
        const isIdiom = seg.category === 'idiomatic';
        const tokenCls = isIdiom ? 'token-idiomatic' : 'token-grammar';
        const issueIdAttr = escapeHtml(seg.issueId || '');
        if (seg.type === 'delete') {
          return `<button type="button" class="diff-token-btn ${tokenCls}" data-issue-id="${issueIdAttr}" data-seg-idx="${idx}" aria-expanded="false" title="点击查看具体修改原因"><del class="diff-del ${isIdiom ? 'diff-del-idiomatic' : 'diff-del-grammar'}">${safe}</del></button>`;
        }
        return `<button type="button" class="diff-token-btn ${tokenCls}" data-issue-id="${issueIdAttr}" data-seg-idx="${idx}" aria-expanded="false" title="点击查看具体修改原因"><ins class="diff-ins ${isIdiom ? 'diff-ins-idiomatic' : 'diff-ins-grammar'}">${safe}</ins></button>`;
      }).join('');

      diffCardHtml = `
        <div class="grammar-card grammar-card-diff">
          <div class="grammar-card-header">
            <div class="grammar-card-title-group">
              ${ICONS.edit}
              <span class="grammar-card-title">行内对比视图</span>
              <span class="diff-click-hint">点击高亮词查看便利贴解析</span>
            </div>
            <div class="diff-legend" aria-hidden="true">${legendHtml}</div>
          </div>
          <p class="diff-paragraph">${segsHtml}</p>
        </div>
      `;
    }

    let issuesAccordionHtml = '';
    if (issues.length > 0) {
      const itemsHtml = issues.map((issue) => {
        const isIdiom = issue.category === 'idiomatic';
        return `
          <div class="issue-item ${isIdiom ? 'issue-idiomatic' : 'issue-grammar'}" data-issue-id="${escapeHtml(issue.id)}">
            <div class="issue-top">
              ${renderBadgeHtml(issue.category)}
              <span class="issue-change">${renderIssueDiffHtml(issue)}</span>
            </div>
            <p class="issue-reason">${escapeHtml(issue.reason)}</p>
          </div>
        `;
      }).join('');

      issuesAccordionHtml = `
        <details class="grammar-card grammar-issues-accordion" open>
          <summary class="accordion-summary">
            <span class="summary-chevron">${ICONS.chevronDown}</span>
            <span class="grammar-card-title">逐条原因解析（${issues.length} 项）</span>
          </summary>
          <div class="issues-list">${itemsHtml}</div>
        </details>
      `;
    }

    containerEl.innerHTML = `
      <div class="grammar-sections">
        <div class="grammar-card grammar-card-clean">
          <div class="grammar-card-header">
            <div class="grammar-card-title-group">
              ${ICONS.checkCircle}
              <span class="grammar-card-title">${result.noIssues ? '表达很棒，未发现问题' : '修正后全文'}</span>
              ${countPillsHtml}
            </div>
            ${applyBtnHtml}
          </div>
          <div class="corrected-text">${escapeHtml(result.correctedText)}</div>
        </div>
        ${diffCardHtml}
        ${issuesAccordionHtml}
        <div class="engine-meta">
          ${ICONS.bulb}
          <span>本地离线引擎：${escapeHtml(getEngineLabel(result.engine))}</span>
        </div>
      </div>
    `;
  }

  function isNoteOpen() {
    return Boolean(activeIssueId && noteEl);
  }

  function destroy() {
    closeNote(false);
    containerEl?.removeEventListener('click', handleContainerClick);
    document.removeEventListener('mousedown', handleDocumentPointerDown);
    document.removeEventListener('click', handleDocumentClick);
    document.removeEventListener('keydown', handleDocumentKeydown);
    window.removeEventListener('resize', handleViewportUpdate);
    window.removeEventListener('scroll', handleViewportUpdate, true);
  }

  return { render, closeNote, isNoteOpen, destroy };
}
