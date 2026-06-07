'use strict';

// ---------------------------------------------------------------------------
// Output renderers:
//   renderTerminal  — colourised ANSI output (degrades when not a TTY)
//   renderMarkdown  — clean Markdown text
//   renderJson      — JSON
//   renderHtml      — standalone beautiful HTML report
// ---------------------------------------------------------------------------

// ── ANSI colour helpers (degrade to plain when not a TTY) ─────────────────

const IS_TTY = Boolean(process.stdout.isTTY);

const ansi = (code) => (IS_TTY ? `\x1b[${code}m` : '');
const RESET  = ansi('0');
const BOLD   = ansi('1');
const DIM    = ansi('2');
const ITALIC = ansi('3');

// Foreground colours
const RED     = ansi('31');
const YELLOW  = ansi('33');
const GREEN   = ansi('32');
const CYAN    = ansi('36');
const MAGENTA = ansi('35');
const WHITE   = ansi('97');
const GREY    = ansi('90');

// Background + bright
const BG_DARK   = ansi('48;5;235');
const BG_HEADER = ansi('48;5;17');

const c = {
  bold:    (s) => `${BOLD}${s}${RESET}`,
  dim:     (s) => `${DIM}${s}${RESET}`,
  italic:  (s) => `${ITALIC}${s}${RESET}`,
  red:     (s) => `${RED}${s}${RESET}`,
  yellow:  (s) => `${YELLOW}${s}${RESET}`,
  green:   (s) => `${GREEN}${s}${RESET}`,
  cyan:    (s) => `${CYAN}${s}${RESET}`,
  magenta: (s) => `${MAGENTA}${s}${RESET}`,
  white:   (s) => `${WHITE}${s}${RESET}`,
  grey:    (s) => `${GREY}${s}${RESET}`,
  header:  (s) => `${BOLD}${BG_HEADER}${WHITE} ${s} ${RESET}`,
  banner:  (s) => `${BOLD}${BG_DARK}${CYAN} ${s} ${RESET}`,
};

// ── Shared helpers ────────────────────────────────────────────────────────

const PRIORITY_ANSI = {
  high:   (s) => c.red(s),
  medium: (s) => c.yellow(s),
  low:    (s) => c.green(s),
};

const PRIORITY_LABEL = { high: 'HIGH', medium: 'MED', low: 'LOW' };
const PRIORITY_ICON  = { high: '●', medium: '◐', low: '○' };
const PRIORITY_HTML  = { high: 'high', medium: 'medium', low: 'low' };

const priorityBadge = (priority) => {
  const label = PRIORITY_LABEL[priority] ?? priority;
  const fn = PRIORITY_ANSI[priority] ?? ((s) => s);
  return fn(`[${label}]`);
};

const ownerBadge = (owner) =>
  owner === 'Unassigned' ? c.grey(`(${owner})`) : c.magenta(`@${owner}`);

const confStyle = (item, text) =>
  item.confidence === 'low' ? c.dim(text) : text;

// Pad a string to a fixed width (visual chars, no ANSI codes)
const padEnd = (str, len) => {
  const plain = str.replace(/\x1b\[[0-9;]*m/g, '');
  return str + ' '.repeat(Math.max(0, len - plain.length));
};

// ── Terminal renderer ─────────────────────────────────────────────────────

const renderTerminal = ({ summary, decisions, actionItems, risks, openQuestions, byOwner, engine }) => {
  const lines = [];
  const hr = c.grey('─'.repeat(64));

  lines.push('');
  lines.push(c.banner('  RAVEN — MEETING ANALYSIS  '));
  lines.push(c.grey(`  engine: ${engine}`));
  lines.push('');

  // Summary
  lines.push(c.header('SUMMARY'));
  lines.push('');
  lines.push('  ' + (summary || c.italic('No summary extracted.')));
  lines.push('');

  // Decisions
  lines.push(c.header('KEY DECISIONS'));
  lines.push('');
  if (!decisions || decisions.length === 0) {
    lines.push('  ' + c.dim('No explicit decisions detected.'));
  } else {
    decisions.forEach((d) => lines.push(`  ${c.green('✓')} ${d}`));
  }
  lines.push('');

  // Risks
  if (risks && risks.length > 0) {
    lines.push(c.header('RISKS & BLOCKERS'));
    lines.push('');
    risks.forEach((r) => lines.push(`  ${c.red('⚠')} ${r}`));
    lines.push('');
  }

  // Open Questions
  if (openQuestions && openQuestions.length > 0) {
    lines.push(c.header('OPEN QUESTIONS'));
    lines.push('');
    openQuestions.forEach((q) => lines.push(`  ${c.yellow('?')} ${q}`));
    lines.push('');
  }

  // Action items grouped by owner
  lines.push(c.header('ACTION ITEMS'));
  lines.push('');

  if (!actionItems || actionItems.length === 0) {
    lines.push('  ' + c.dim('No action items detected.'));
  } else {
    const owners = Object.keys(byOwner ?? {});

    owners.forEach((owner) => {
      const items = byOwner[owner];
      lines.push(`  ${c.bold(c.cyan('┌─'))} ${ownerBadge(owner)}`);

      items.forEach((item, idx) => {
        const isLast = idx === items.length - 1;
        const prefix = isLast ? '  └' : '  ├';
        const badge = priorityBadge(item.priority);
        const due = item.due ? c.cyan(` due: ${item.due}`) : c.grey(' (no due date — needs clarification)');
        const conf = item.confidence === 'low' ? c.grey(' [low-conf]') : '';
        const taskText = confStyle(item, item.task);
        lines.push(`  ${prefix}─ ${badge} ${taskText}${due}${conf}`);
      });
      lines.push('');
    });

    // Needs-clarification summary
    const needsClarification = actionItems.filter((i) => !i.due || i.owner === 'Unassigned');
    if (needsClarification.length > 0) {
      lines.push(hr);
      lines.push(`  ${c.yellow('⚑')} ${c.bold(`${needsClarification.length} item(s) need clarification`)} ${c.grey('(no owner or no due date)')}`);
      needsClarification.forEach((item) => {
        const missing = [!item.due && 'due date', item.owner === 'Unassigned' && 'owner']
          .filter(Boolean).join(', ');
        lines.push(`    ${c.grey('·')} ${c.dim(item.task)} ${c.red(`[missing: ${missing}]`)}`);
      });
      lines.push('');
    }
  }

  lines.push(c.grey('─'.repeat(64)));
  lines.push('');

  return lines.join('\n');
};

// ── Markdown renderer ─────────────────────────────────────────────────────

const renderMarkdown = ({ summary, decisions, actionItems, risks, openQuestions, byOwner, engine }) => {
  const lines = [
    '# Raven — Meeting Analysis',
    '',
    `> **Engine**: ${engine}`,
    '',
    '## Summary',
    '',
    summary || '_No summary extracted._',
    '',
    '## Key Decisions',
    '',
  ];

  if (!decisions || decisions.length === 0) {
    lines.push('_No explicit decisions detected._');
  } else {
    decisions.forEach((d) => lines.push(`- ${d}`));
  }

  if (risks && risks.length > 0) {
    lines.push('', '## Risks & Blockers', '');
    risks.forEach((r) => lines.push(`- ⚠ ${r}`));
  }

  if (openQuestions && openQuestions.length > 0) {
    lines.push('', '## Open Questions', '');
    openQuestions.forEach((q) => lines.push(`- ${q}`));
  }

  lines.push('', '## Action Items', '');

  if (!actionItems || actionItems.length === 0) {
    lines.push('_No action items detected._');
  } else {
    // Grouped by owner
    const owners = Object.keys(byOwner ?? {});
    owners.forEach((owner) => {
      lines.push(`### ${owner === 'Unassigned' ? '_(Unassigned)_' : owner}`);
      lines.push('');
      const header = '| # | Task | Due | Priority | Confidence |';
      const sep    = '|---|------|-----|----------|------------|';
      lines.push(header, sep);
      byOwner[owner].forEach((item, i) => {
        const icon = PRIORITY_ICON[item.priority] ?? '';
        const due  = item.due ?? '— _needs clarification_';
        const task = (item.task ?? '').replace(/\|/g, '\\|');
        const conf = item.confidence ?? 'medium';
        lines.push(`| ${i + 1} | ${task} | ${due} | ${icon} ${item.priority} | ${conf} |`);
      });
      lines.push('');
    });

    // Needs clarification
    const nc = actionItems.filter((i) => !i.due || i.owner === 'Unassigned');
    if (nc.length > 0) {
      lines.push('---', '', '### Needs Clarification', '');
      nc.forEach((item) => {
        const missing = [!item.due && 'due date', item.owner === 'Unassigned' && 'owner']
          .filter(Boolean).join(', ');
        lines.push(`- **${item.owner}**: ${item.task} _(missing: ${missing})_`);
      });
      lines.push('');
    }
  }

  return lines.join('\n');
};

// ── JSON renderer ─────────────────────────────────────────────────────────

const renderJson = (result) => JSON.stringify(result, null, 2);

// ── HTML renderer ─────────────────────────────────────────────────────────

const escHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const PRIORITY_COLORS_CSS = `
  .pill-high   { background: #ff4757; color: #fff; }
  .pill-medium { background: #ffa502; color: #1a1a2e; }
  .pill-low    { background: #2ed573; color: #1a1a2e; }
`;

const buildHtmlCards = (byOwner, allItems) => {
  if (!allItems || allItems.length === 0) {
    return '<p class="empty">No action items detected.</p>';
  }

  const owners = Object.keys(byOwner ?? {});
  const sections = owners.map((owner) => {
    const items = byOwner[owner];
    const cards = items.map((item) => {
      const ncFlag = !item.due || owner === 'Unassigned'
        ? '<span class="nc-flag">⚑ needs clarification</span>'
        : '';
      const dueChip = item.due
        ? `<span class="chip chip-due">📅 ${escHtml(item.due)}</span>`
        : `<span class="chip chip-missing">no due date</span>`;
      const confClass = item.confidence === 'low' ? ' card-low-conf' : '';
      return `
        <div class="action-card${confClass}">
          <div class="card-top">
            <span class="pill pill-${escHtml(item.priority)}">${escHtml(item.priority.toUpperCase())}</span>
            ${dueChip}
            ${ncFlag}
          </div>
          <p class="card-task">${escHtml(item.task)}</p>
          <div class="card-meta">
            ${item.confidence === 'low' ? '<span class="conf-dim">low confidence</span>' : ''}
          </div>
        </div>`;
    }).join('');

    const ownerLabel = owner === 'Unassigned'
      ? '<span class="owner-unassigned">Unassigned</span>'
      : `<span class="owner-name">@${escHtml(owner)}</span>`;

    return `
      <section class="owner-section">
        <h3 class="owner-title">${ownerLabel} <span class="owner-count">${items.length} item${items.length !== 1 ? 's' : ''}</span></h3>
        <div class="cards-grid">${cards}</div>
      </section>`;
  }).join('');

  // Needs clarification callout
  const nc = allItems.filter((i) => !i.due || i.owner === 'Unassigned');
  const ncSection = nc.length > 0 ? `
    <section class="nc-section">
      <h3 class="nc-title">⚑ Needs Clarification (${nc.length})</h3>
      <ul>
        ${nc.map((item) => {
          const missing = [!item.due && 'due date', item.owner === 'Unassigned' && 'owner']
            .filter(Boolean).join(', ');
          return `<li><strong>${escHtml(item.owner)}</strong>: ${escHtml(item.task)} <em class="missing-badge">[missing: ${escHtml(missing)}]</em></li>`;
        }).join('')}
      </ul>
    </section>` : '';

  return sections + ncSection;
};

const renderHtml = ({ summary, decisions, actionItems, risks, openQuestions, byOwner, engine, title }) => {
  const meetingTitle = title || 'Meeting Analysis';
  const generated = new Date().toLocaleDateString('en-US', { dateStyle: 'long' });

  const decisionsHtml = (!decisions || decisions.length === 0)
    ? '<p class="empty">No explicit decisions detected.</p>'
    : `<ul>${decisions.map((d) => `<li>${escHtml(d)}</li>`).join('')}</ul>`;

  const risksHtml = risks && risks.length > 0
    ? `<section class="block block-risks">
        <h2>⚠ Risks &amp; Blockers</h2>
        <ul>${risks.map((r) => `<li>${escHtml(r)}</li>`).join('')}</ul>
       </section>`
    : '';

  const questionsHtml = openQuestions && openQuestions.length > 0
    ? `<section class="block block-questions">
        <h2>? Open Questions</h2>
        <ul>${openQuestions.map((q) => `<li>${escHtml(q)}</li>`).join('')}</ul>
       </section>`
    : '';

  const actionCardsHtml = buildHtmlCards(byOwner, actionItems);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(meetingTitle)} — Raven</title>
  <style>
    /* ── Reset & Base ─────────────────────────────────────────────────── */
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg:          #0d1117;
      --bg-card:     #161b22;
      --bg-section:  #1c2128;
      --bg-header:   #0a0e16;
      --accent:      #58a6ff;
      --accent2:     #bc8cff;
      --text:        #e6edf3;
      --text-muted:  #8b949e;
      --border:      #30363d;
      --radius:      10px;
      --radius-sm:   6px;
      --font:        -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
      --font-mono:   'SF Mono', 'Fira Code', 'Cascadia Code', monospace;
    }
    html { font-size: 16px; }
    body {
      font-family: var(--font);
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      min-height: 100vh;
    }

    /* ── Layout ──────────────────────────────────────────────────────── */
    .page-wrap {
      max-width: 960px;
      margin: 0 auto;
      padding: 2rem 1.5rem 4rem;
    }

    /* ── Header ──────────────────────────────────────────────────────── */
    .site-header {
      background: var(--bg-header);
      border-bottom: 1px solid var(--border);
      padding: 2.5rem 0 2rem;
      margin-bottom: 2.5rem;
    }
    .site-header .page-wrap { padding-bottom: 0; padding-top: 0; }
    .header-eyebrow {
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--accent);
      margin-bottom: 0.4rem;
    }
    .header-title {
      font-size: 2rem;
      font-weight: 700;
      color: var(--text);
      line-height: 1.2;
      margin-bottom: 0.5rem;
    }
    .header-meta {
      font-size: 0.85rem;
      color: var(--text-muted);
      display: flex;
      gap: 1.2rem;
      flex-wrap: wrap;
    }
    .header-meta span { display: flex; align-items: center; gap: 0.3rem; }

    /* ── Blocks ──────────────────────────────────────────────────────── */
    .block {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1.5rem;
      margin-bottom: 1.5rem;
    }
    .block h2 {
      font-size: 0.8rem;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--text-muted);
      margin-bottom: 0.9rem;
      padding-bottom: 0.6rem;
      border-bottom: 1px solid var(--border);
    }
    .block p, .block li { font-size: 0.95rem; line-height: 1.65; }
    .block ul { padding-left: 1.4rem; }
    .block ul li { margin-bottom: 0.4rem; }

    .block-summary { border-left: 3px solid var(--accent); }
    .block-summary h2 { color: var(--accent); }
    .block-summary p  { color: var(--text); font-size: 1rem; }

    .block-decisions { border-left: 3px solid #2ed573; }
    .block-decisions h2 { color: #2ed573; }
    .block-decisions li::marker { color: #2ed573; }

    .block-risks { border-left: 3px solid #ff4757; }
    .block-risks h2 { color: #ff4757; }
    .block-risks li::marker { color: #ff4757; }

    .block-questions { border-left: 3px solid #ffa502; }
    .block-questions h2 { color: #ffa502; }
    .block-questions li::marker { color: #ffa502; }

    /* ── Actions section ─────────────────────────────────────────────── */
    .actions-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1.5rem;
    }
    .actions-header h2 {
      font-size: 1.25rem;
      font-weight: 700;
      color: var(--text);
    }
    .actions-count {
      font-size: 0.8rem;
      color: var(--text-muted);
      background: var(--bg-section);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 0.2rem 0.8rem;
    }

    /* ── Owner section ───────────────────────────────────────────────── */
    .owner-section {
      margin-bottom: 2rem;
    }
    .owner-title {
      font-size: 1rem;
      font-weight: 700;
      color: var(--accent2);
      margin-bottom: 0.8rem;
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }
    .owner-name { color: var(--accent2); }
    .owner-unassigned { color: var(--text-muted); font-style: italic; }
    .owner-count {
      font-size: 0.75rem;
      font-weight: 400;
      color: var(--text-muted);
      background: var(--bg-section);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 0.1rem 0.6rem;
    }

    /* ── Cards ───────────────────────────────────────────────────────── */
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 0.9rem;
    }
    .action-card {
      background: var(--bg-section);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1rem 1.1rem;
      transition: border-color 0.15s;
    }
    .action-card:hover { border-color: var(--accent); }
    .action-card.card-low-conf { opacity: 0.6; }
    .card-top {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 0.65rem;
    }
    .card-task {
      font-size: 0.88rem;
      line-height: 1.5;
      color: var(--text);
    }
    .card-meta { margin-top: 0.5rem; }
    .conf-dim {
      font-size: 0.72rem;
      color: var(--text-muted);
      font-style: italic;
    }

    /* ── Pills & Chips ───────────────────────────────────────────────── */
    .pill {
      font-size: 0.65rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      border-radius: 4px;
      padding: 0.18rem 0.55rem;
    }
    ${PRIORITY_COLORS_CSS}
    .chip {
      font-size: 0.75rem;
      border-radius: 20px;
      padding: 0.12rem 0.55rem;
      border: 1px solid var(--border);
    }
    .chip-due     { background: rgba(88,166,255,0.08); color: var(--accent); border-color: rgba(88,166,255,0.3); }
    .chip-missing { background: rgba(255,71,87,0.08);  color: #ff4757; border-color: rgba(255,71,87,0.3); }
    .nc-flag {
      font-size: 0.7rem;
      color: #ffa502;
      font-style: italic;
    }

    /* ── Needs clarification ─────────────────────────────────────────── */
    .nc-section {
      background: rgba(255, 165, 2, 0.05);
      border: 1px solid rgba(255, 165, 2, 0.3);
      border-radius: var(--radius);
      padding: 1.2rem 1.4rem;
      margin-top: 1.5rem;
    }
    .nc-title {
      font-size: 0.9rem;
      font-weight: 700;
      color: #ffa502;
      margin-bottom: 0.8rem;
    }
    .nc-section ul { padding-left: 1.2rem; }
    .nc-section li { font-size: 0.85rem; margin-bottom: 0.4rem; color: var(--text-muted); }
    .nc-section li strong { color: var(--text); }
    .missing-badge { color: #ff4757; font-size: 0.78rem; }

    /* ── Empty states ────────────────────────────────────────────────── */
    .empty { color: var(--text-muted); font-style: italic; font-size: 0.9rem; }

    /* ── Footer ──────────────────────────────────────────────────────── */
    .site-footer {
      margin-top: 3rem;
      padding-top: 1.5rem;
      border-top: 1px solid var(--border);
      font-size: 0.78rem;
      color: var(--text-muted);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .footer-brand { font-weight: 600; color: var(--accent); }

    /* ── Print ───────────────────────────────────────────────────────── */
    @media print {
      body { background: white; color: black; }
      .site-header { background: white; }
      .block, .action-card, .owner-section { break-inside: avoid; }
      .action-card { border: 1px solid #ccc; }
    }

    /* ── Responsive ──────────────────────────────────────────────────── */
    @media (max-width: 600px) {
      .header-title { font-size: 1.4rem; }
      .cards-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>

<header class="site-header">
  <div class="page-wrap">
    <p class="header-eyebrow">Raven Meeting Report</p>
    <h1 class="header-title">${escHtml(meetingTitle)}</h1>
    <div class="header-meta">
      <span>📅 Generated ${escHtml(generated)}</span>
      <span>⚙ Engine: ${escHtml(engine)}</span>
      <span>📋 ${(actionItems ?? []).length} action item${(actionItems ?? []).length !== 1 ? 's' : ''}</span>
      <span>✓ ${(decisions ?? []).length} decision${(decisions ?? []).length !== 1 ? 's' : ''}</span>
    </div>
  </div>
</header>

<main class="page-wrap">

  <section class="block block-summary">
    <h2>Summary</h2>
    <p>${escHtml(summary || 'No summary extracted.')}</p>
  </section>

  <section class="block block-decisions">
    <h2>Key Decisions</h2>
    ${decisionsHtml}
  </section>

  ${risksHtml}
  ${questionsHtml}

  <div class="actions-header">
    <h2>Action Items</h2>
    <span class="actions-count">${(actionItems ?? []).length} total · grouped by owner</span>
  </div>

  ${actionCardsHtml}

  <footer class="site-footer">
    <span><span class="footer-brand">Raven</span> — meeting transcript analyser</span>
    <span>Generated ${escHtml(generated)}</span>
  </footer>

</main>

</body>
</html>`;
};

export { renderTerminal, renderMarkdown, renderJson, renderHtml };
