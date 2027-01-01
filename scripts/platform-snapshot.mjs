// لقطة سلوك صفحة: شكلها، ثم كل زر فيها، ثم كل زر في النافذة التي يفتحها.
// تُقارَن لقطتان قبل إعادة ترتيب الكود وبعده — التطابق يعني أن الصفحة لم تتغير.
// الاستعمال: QA_SNAPSHOT=tmp/before.json QA_FILTER=^/admin/concerts/demo$ npm run test:platform
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const FIXED_NOW = Date.UTC(2026, 11, 20, 9, 0, 0);

function freeze(now) {
  const Real = Date;
  class Frozen extends Real {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  window.Date = Frozen;
  window.print = () => {};
  window.open = () => null;
  const realFetch = window.fetch;
  window.calls = [];
  window.fetch = (input, options) => {
    const url = new URL(input, location.href);
    window.calls.push(`${options?.method ?? 'GET'} ${url.pathname}${url.search} ${options?.body ?? ''}`);
    return realFetch(input, options);
  };
}

const hash = (text) => createHash('sha1').update(text).digest('hex').slice(0, 12);

export async function snapshot(browser, origin, prepare, routes, file) {
  const out = {};
  for (const route of routes) {
    const page = await browser.newPage();
    await page.setViewport({width: 1440, height: 900, deviceScaleFactor: 1});
    await page.evaluateOnNewDocument(prepare);
    await page.evaluateOnNewDocument(freeze, FIXED_NOW);
    // تنبيه مغادرة صفحة فيها تعديل غير محفوظ يُقبل كي تُفتح نسخة جديدة؛ وما عداه من تأكيدات يُرفض
    page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    const settle = () => page.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 250));
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    const load = async () => {
      await page.goto(origin + route);
      await page.waitForFunction(() => document.querySelector('main')?.innerText.trim().length > 0, {timeout: 10000});
      await settle();
      await page.evaluate(() => { window.calls = []; });
    };
    // معرّفات React (useId) تتبع موضع المكوّن في الشجرة لا معناه — تُوحَّد قبل المقارنة
    const state = () => page.evaluate(() => {
      const norm = (s) => s.replace(/«[^»]*»|:r[0-9a-z]+:|_r_[0-9a-z]+_/g, 'ID');
      const dialogs = [...document.querySelectorAll('[role=dialog],[role=alertdialog]')];
      return {
        body: norm(document.body.innerHTML),
        dialog: norm(dialogs.map((d) => d.outerHTML).join('\n')),
        calls: window.calls.slice(),
        destination: window.destination ?? null,
      };
    });
    const clickIn = (root, index) => page.evaluate((root, index) => {
      const el = [...document.querySelectorAll(root === 'main' ? 'main button' : '[role=dialog] button,[role=alertdialog] button')][index];
      if (!el) return null;
      el.click();
      return el.textContent.trim().slice(0, 60) || el.getAttribute('aria-label') || el.title || '?';
    }, root, index);
    const count = (root) => page.evaluate((root) => document.querySelectorAll(root === 'main' ? 'main button' : '[role=dialog] button,[role=alertdialog] button').length, root);

    await load();
    const base = await state();
    const result = {base: base.body, calls: base.calls, buttons: []};
    const mainCount = await count('main');
    for (let i = 0; i < mainCount; i++) {
      await load();
      const label = await clickIn('main', i);
      await settle();
      const after = await state();
      const entry = {i, label, body: hash(after.body), dialog: after.dialog, calls: after.calls, destination: after.destination, inner: []};
      if (after.dialog) {
        const inner = await count('dialog');
        for (let j = 0; j < inner; j++) {
          await load();
          await clickIn('main', i);
          await settle();
          const innerLabel = await clickIn('dialog', j);
          await settle();
          const s = await state();
          entry.inner.push({j, label: innerLabel, body: hash(s.body), dialog: hash(s.dialog), calls: s.calls, destination: s.destination});
        }
      }
      result.buttons.push(entry);
      process.stdout.write(`\r${route}: ${i + 1}/${mainCount}`);
    }
    // QA_FLOW=ملف: مسار تعبئة يُشغَّل بعد الضغطات (يصدّر دالة تستلم الصفحة) — يغطي ما تحتاجه الكتابة لا الضغط وحده
    if (process.env.QA_FLOW) {
      await load();
      const flow = (await import(pathToFileURL(path.resolve(process.env.QA_FLOW)).href)).default;
      result.flow = await flow(page);
    }
    result.errors = [...new Set(errors)];
    out[route] = result;
    process.stdout.write('\n');
    await page.close();
  }
  await fs.writeFile(file, JSON.stringify(out, null, 1));
  const total = Object.values(out).reduce((n, r) => n + r.buttons.length + r.buttons.reduce((m, b) => m + b.inner.length, 0), 0);
  console.log(`snapshot: ${Object.keys(out).length} page(s), ${total} clicks → ${file}`);
}
