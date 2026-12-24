const finite = value => Number.isFinite(Number(value)) ? Number(value) : 0;

export function summarizeUsage(rows = [], days = 30, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(now);
  const [year, month, date] = today.split('-').map(Number);
  const cutoff = new Date(Date.UTC(year, month - 1, date - Math.max(1, Math.min(90, Number(days) || 30)) + 1)).toISOString().slice(0, 10);
  const filtered = rows.filter(row => {
    const day = String(row?.day ?? '');
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= cutoff && day <= today;
  });
  const totals = filtered.reduce((out, row) => {
    out.calls += finite(row.calls);
    out.input += finite(row.tin);
    out.output += finite(row.tout);
    out.costMicro += finite(row.cost_micro);
    return out;
  }, { calls: 0, input: 0, output: 0, costMicro: 0 });
  const byDay = new Map();
  for (const row of filtered) {
    const item = byDay.get(row.day) ?? { day: row.day, calls: 0, input: 0, output: 0, costMicro: 0 };
    item.calls += finite(row.calls);
    item.input += finite(row.tin);
    item.output += finite(row.tout);
    item.costMicro += finite(row.cost_micro);
    byDay.set(row.day, item);
  }
  return { totals, byDay: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)), rows: filtered };
}

export function createFeedbackBrief(input) {
  if (!input || input.aggregateConsent !== true || input.withdrawn === true || input.private === true) return null;
  const up = Math.max(0, Math.trunc(finite(input.up)));
  const down = Math.max(0, Math.trunc(finite(input.down)));
  const samples = up + down;
  if (!samples) return null;
  const share = down / samples;
  return {
    samples,
    up,
    down,
    suggestion: share >= 0.5
      ? '建议优先人工复核负向反馈覆盖的功能与最近变更，再决定是否调整。'
      : '当前正向反馈较多；建议继续观察，并抽查负向反馈对应场景。',
    caveat: '这是已授权反馈样本的描述性汇总，不代表全站用户比例，也不是因果结论。',
  };
}

export function dailyBarWidth(value, max) {
  const n = finite(value), top = Math.max(0, finite(max));
  return top ? Math.max(2, Math.round(n / top * 100)) : 0;
}

export function feedbackBriefForOwner(lastBrief, owner) {
  return lastBrief?.owner === owner ? lastBrief.value : null;
}
