
export const MISSING_CAVEAT =
  'Cannot see hand-charted hosts without a source origin, connectors that are not scheduled ' +
  'or whose last look failed, or devices known only from scans and DHCP leases.';

export const MOVED_CAVEAT =
  'Cannot see switch-port moves from scans, DHCP leases, or observe-only reads, moves on ' +
  'connectors without hypervisor parent tracking, or IP-only changes without an origin or MAC.';

export function badgeCount(payload) {
  if (!payload || typeof payload !== 'object') return 0;
  if (payload.summary && typeof payload.summary.total === 'number') {
    return Math.max(0, payload.summary.total);
  }
  return Math.max(0, Number(payload.undocumented) || 0);
}

export function summaryLine(summary) {
  if (!summary || typeof summary !== 'object') return '';
  const parts = [];
  const n = Number(summary.new) || 0;
  const m = Number(summary.missing) || 0;
  const mv = Number(summary.moved) || 0;
  if (n > 0) parts.push(`${n} new device${n === 1 ? '' : 's'}`);
  if (m > 0) parts.push(`${m} no longer reported`);
  if (mv > 0) parts.push(`${mv} moved`);
  return parts.join(' · ');
}

export function badgeTitle(summary) {
  const line = summaryLine(summary);
  return line ? `Survey: ${line}` : '';
}
