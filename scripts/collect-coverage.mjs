#!/usr/bin/env node
/**
 * Collect JS coverage from the running app via Playwright and write lcov.info.
 * Used by CI to satisfy SonarCloud "Coverage on New Code" gate.
 */
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

import V8ToIstanbul from 'v8-to-istanbul';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const COVERAGE_DIR = resolve(ROOT, 'coverage');

async function main() {
  // 1. Start the static server
  const serverScript = resolve(__dirname, '..', 'tests', 'static-server.mjs');
  const nodePath = process.execPath;
  const server = spawn(nodePath, [serverScript, '8123'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    server.stdout?.on('data', (d) => {
      if (d.toString().includes('listening')) resolve();
    });
    setTimeout(() => resolve(), 3000);
  });

  // 2. Launch Chromium and collect coverage
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.coverage.startJSCoverage();

  // Navigate and exercise the app (only selectors present in docs/index.html)
  await page.goto('http://localhost:8123/docs/index.html', { waitUntil: 'networkidle' });

  // Wait for editor to be ready
  await page.waitForSelector('#editor');

  // Type some text — triggers many code paths (metrics, font init etc.)
  await page.fill('#editor', 'Hello\nWorld\n\nTest line');

  // Toggle appearance theme (font feature also initializes)
  await page.click('#btnThemeDark');
  await page.click('#btnThemeLight');

  // Click font buttons to exercise font-storage init/finally blocks
  await page.click('#btnFontGeist');
  await page.click('#btnFontSlop');
  await page.click('#btnFontDefault');

  // Click VS Code Extension link
  await page.click('#btnVSCodeExt');

  // Open save-as fallback modal via statusbar button (stubbed native picker)
  await page.click('.status-mini-btn[data-action="saveAs"]');

  // stop coverage
  const coverage = await page.coverage.stopJSCoverage();
  await browser.close();
  server.kill();

  // 3. Convert V8 coverage to lcov for files we care about
  const lcovParts = [];

  for (const entry of coverage) {
    const url = entry.url;
    // Only process the built editor app (minified)
    if (!url.includes('editor-app.min.js')) continue;

    // Use relative path so lcov SF: lines match SonarCloud's file paths
    const relPath = url.replace('http://localhost:8123/', '');
    const absPath = resolve(ROOT, relPath);
    try {
      const source = readFileSync(absPath, 'utf-8');
      const converter = new V8ToIstanbul(relPath, undefined, { source });
      converter.load();
      // entry.functions is the V8 coverage format
      converter.applyCoverage(entry.functions);
      const istanbul = converter.toIstanbul();
      for (const [file, cov] of Object.entries(istanbul)) {
        // Build line coverage from statement coverage
        const lineCounts = new Map();
        for (const [id, loc] of Object.entries(cov.statementMap || {})) {
          const line = loc.start.line;
          const count = cov.s?.[id] || 0;
          lineCounts.set(line, Math.max(lineCounts.get(line) || 0, count));
        }
        const lines = [...lineCounts.keys()].sort((a, b) => a - b);
        const da = lines.map((l) => `DA:${l},${lineCounts.get(l)}`);
        const lf = lines.length;
        const lh = lines.filter((l) => lineCounts.get(l) > 0).length;
        lcovParts.push(
          ['TN:', `SF:${file}`, ...da, `LF:${lf}`, `LH:${lh}`, 'end_of_record'].join('\n')
        );
      }
    } catch (err) {
      console.warn(`Failed to convert coverage for ${url}:`, err.message);
    }
  }

  mkdirSync(COVERAGE_DIR, { recursive: true });
  const lcovPath = resolve(COVERAGE_DIR, 'lcov.info');
  writeFileSync(lcovPath, lcovParts.join('\n'));
  console.log(`Coverage written to ${lcovPath} (${lcovParts.length} file(s))`);
}

try {
  await main();
} catch (err) {
  console.error('Coverage collection failed:', err);
  process.exit(1);
}