'use strict';

// ---------------------------------------------------------------------------
// Output renderers — Markdown (default) and JSON
// ---------------------------------------------------------------------------

const PRIORITY_ICON = { high: '🔴', medium: '🟡', low: '🟢' };

const renderMarkdown = ({ summary, decisions, actionItems, engine }) => {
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

  if (decisions.length === 0) {
    lines.push('_No explicit decisions detected._');
  } else {
    decisions.forEach((d) => lines.push(`- ${d}`));
  }

  lines.push('', '## Action Items', '');

  if (actionItems.length === 0) {
    lines.push('_No action items detected._');
  } else {
    const header = '| # | Owner | Task | Due | Priority |';
    const sep = '|---|-------|------|-----|----------|';
    lines.push(header, sep);

    actionItems.forEach((item, i) => {
      const icon = PRIORITY_ICON[item.priority] ?? '';
      const due = item.due ?? '—';
      const task = (item.task ?? '').replace(/\|/g, '\\|');
      lines.push(`| ${i + 1} | ${item.owner} | ${task} | ${due} | ${icon} ${item.priority} |`);
    });
  }

  lines.push('');
  return lines.join('\n');
};

const renderJson = (result) => JSON.stringify(result, null, 2);

export { renderMarkdown, renderJson };
