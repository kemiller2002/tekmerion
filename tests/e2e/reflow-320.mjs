// WCAG 1.4.10 (Reflow) gate for WI-0016: at 320 CSS px wide, no published page
// may scroll horizontally. Every .html file of the built site is checked, not
// a sample, so a new page type cannot regress unnoticed.
//
//   TEKMERION_SITE=http://localhost:8765/ TEKMERION_SITE_DIR=.tmp/site \
//     node tests/e2e/reflow-320.mjs
//
// Redirect stubs (meta refresh) are loaded from their markup rather than
// followed, so the stub itself is measured. Exits non-zero on any overflow,
// or if no pages were found (a vacuous pass is a failure).

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { chromium } from "playwright";

const base = process.env.TEKMERION_SITE ?? "http://localhost:8765/";
const dir = process.env.TEKMERION_SITE_DIR ?? ".tmp/site";

const pages = [];
const walk = (current) => {
  for (const name of readdirSync(current)) {
    const full = join(current, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith(".html")) pages.push(relative(dir, full).split(sep).join("/"));
  }
};
walk(dir);
pages.sort();

const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
const failures = [];
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 }, javaScriptEnabled: false });
  for (const path of pages) {
    const html = readFileSync(join(dir, path), "utf8");
    const stub = /http-equiv="refresh"/i.test(html);
    // Drop the refresh directive so the stub's own layout is what is measured.
    if (stub) await page.setContent(html.replace(/<meta[^>]*http-equiv="refresh"[^>]*>/i, ""));
    else await page.goto(base + path);
    const result = await page.evaluate(() => {
      const root = document.documentElement;
      const width = root.clientWidth;
      const wide = [...document.querySelectorAll("body *")]
        .filter((e) => e.getBoundingClientRect().right > width + 0.5)
        .slice(0, 3)
        .map((e) => `${e.tagName.toLowerCase()}.${e.className}`);
      return { overflow: root.scrollWidth - width, wide };
    });
    if (result.overflow > 0) failures.push(`${path}: ${result.overflow}px (${result.wide.join(", ")})`);
  }
} finally {
  await browser.close();
}

if (pages.length === 0) failures.push(`no .html pages found under ${dir}`);
console.log(`${failures.length === 0 ? "ok  " : "FAIL"} 320px reflow: ${pages.length} pages, ${failures.length} overflowing`);
for (const f of failures) console.log(`  ${f}`);
if (failures.length > 0) process.exitCode = 1;
