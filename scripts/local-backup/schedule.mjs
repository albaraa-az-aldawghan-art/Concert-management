// Riyadh uses UTC+3 year-round. Pacific midnight changes with DST.
export function windowAt(now) {
  const local = new Date(+now + 3 * 3600000);
  const day = local.getUTCDay();
  const date = local.toISOString().slice(0, 10);
  const end = Date.parse(date + 'T09:50:00+03:00');
  return { day, date, weekly: day === 1, end, allowed: +now >= end - 170 * 60000 && +now < end };
}
export function quotaStart(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit', day:'2-digit'
  }).formatToParts(now).map(p => [p.type,p.value]));
  const seven = Date.parse(parts.year+'-'+parts.month+'-'+parts.day+'T07:00:00Z');
  const hour = new Intl.DateTimeFormat('en-GB',{timeZone:'America/Los_Angeles',hour:'2-digit',hourCycle:'h23'}).format(seven);
  return new Date(seven + (hour === '00' ? 0 : 3600000)).toISOString();
}
export function selectRoots(ids, day) {
  if (day === 1) return ids;
  const priority = /expense|voucher|receipt|payment|material_?request/i;
  return ids.filter((id,i) => {
    if (priority.test(id)) return true;
    return i % 6 === (day + 5) % 7;
  }).sort((a,b) => Number(priority.test(b))-Number(priority.test(a)));
}
export function allowance(used, weekly) {
  if (!Number.isSafeInteger(used) || used < 0) return 0;
  // Keep a reserve, including collection discovery and delayed metrics.
  return Math.max(0,Math.min(weekly ? 20000 : 1500, Math.floor((50000 - used - 5000)/2)));
}
// Audit trail only: ~44k documents of click/page-view history. Business data does not
// depend on it, and reading it would exceed the document limit and the free read quota.
export const EXCLUDED_ROOTS = ['activity_logs'];
export function withoutExcludedRoots(ids) {
  return ids.filter(id => !EXCLUDED_ROOTS.includes(id));
}
