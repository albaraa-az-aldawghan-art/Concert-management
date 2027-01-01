// يقارن لقطتين من scripts/platform-snapshot.mjs ويطبع أول الفروق
import fs from 'node:fs';
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
let diffs = 0;
const report = (where, x, y) => {
  if (++diffs > 15) return;
  const sx = typeof x === 'string' ? x : JSON.stringify(x), sy = typeof y === 'string' ? y : JSON.stringify(y);
  let k = 0; while (k < sx.length && sx[k] === sy[k]) k++;
  console.log(`✗ ${where}\n   قبل: …${sx.slice(Math.max(0, k - 80), k + 160)}\n   بعد: …${sy.slice(Math.max(0, k - 80), k + 160)}`);
};
for (const route of new Set([...Object.keys(a), ...Object.keys(b)])) {
  const x = a[route], y = b[route];
  if (!x || !y) { report(route + ' (مفقودة)', !!x, !!y); continue; }
  if (x.base !== y.base) report(route + ' الشكل', x.base, y.base);
  if (JSON.stringify(x.calls) !== JSON.stringify(y.calls)) report(route + ' طلبات التحميل', x.calls, y.calls);
  if (JSON.stringify(x.errors) !== JSON.stringify(y.errors)) report(route + ' الأخطاء', x.errors, y.errors);
  for (const key of Object.keys({ ...x.flow, ...y.flow }))
    if (JSON.stringify(x.flow?.[key]) !== JSON.stringify(y.flow?.[key])) report(`${route} مسار التعبئة: ${key}`, x.flow?.[key], y.flow?.[key]);
  const n = Math.max(x.buttons.length, y.buttons.length);
  for (let i = 0; i < n; i++) {
    const p = x.buttons[i], q = y.buttons[i];
    if (!p || !q) { report(`${route} زر ${i}`, p?.label, q?.label); continue; }
    for (const key of ['label', 'body', 'dialog', 'calls', 'destination'])
      if (JSON.stringify(p[key]) !== JSON.stringify(q[key])) report(`${route} زر ${i} «${p.label}» ${key}`, p[key], q[key]);
    const m = Math.max(p.inner.length, q.inner.length);
    for (let j = 0; j < m; j++) {
      const u = p.inner[j], v = q.inner[j];
      if (JSON.stringify(u) !== JSON.stringify(v)) report(`${route} زر ${i} «${p.label}» ← ${j} «${u?.label}»`, u, v);
    }
  }
}
console.log(diffs ? `${diffs} فرق` : 'متطابقتان ✓');
process.exitCode = diffs ? 1 : 0;
