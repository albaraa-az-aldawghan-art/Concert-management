import { readFile } from "node:fs/promises";
import path from "node:path";
import { buildMaterialRequestsAggregatePdf } from "../material-requests-aggregate-pdf";
import type { MaterialRequest, MaterialSection } from "../material-requests";
import { launchPdfBrowser } from "./pdf-browser";

export async function renderMaterialRequestsAggregatePdf(requests: MaterialRequest[], section: MaterialSection, period: { from?: string; to?: string }) {
  const font = await readFile(path.join(process.cwd(), "node_modules/@fontsource/cairo/files/cairo-arabic-400-normal.woff2"), "base64");
  const html = buildMaterialRequestsAggregatePdf(requests, section, font, period);
  const browser = await launchPdfBrowser();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 734, height: 1062 });
    await page.emulateMediaType("print");
    await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      const sheets = Array.from(document.querySelectorAll<HTMLElement>(".sheet"));
      for (let step = 1; step <= 12; step++) {
        const overflow = sheets.filter(sheet => sheet.getBoundingClientRect().height > 1030);
        if (!overflow.length) return;
        for (const sheet of overflow) sheet.style.zoom = String(1 - step * 0.05);
      }
    });
    return await page.pdf({ format: "A4", landscape: false, printBackground: true,
      margin: { top: "8mm", bottom: "8mm", left: "8mm", right: "8mm" } });
  } finally { await browser.close(); }
}
