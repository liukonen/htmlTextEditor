import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');
const DOCS_IMG = path.join(ROOT, 'docs', 'img');

test.describe('Extracted SVG assets', () => {
  test('all 17 unique SVG files exist in docs/img/', () => {
    const expectedFiles = [
      'cache.svg', 'chevron.svg', 'clear.svg', 'copy.svg', 'doc-origin-cache.svg',
      'document.svg', 'info.svg', 'inspector.svg', 'moon.svg', 'plus.svg',
      'speak.svg', 'sun.svg', 'upload.svg', 'vscode-extension.svg', 'word-wrap.svg',
      'wrap.svg', 'zoom.svg'
    ];

    for (const file of expectedFiles) {
      const filePath = path.join(DOCS_IMG, file);
      expect(fs.existsSync(filePath), `Missing: ${file}`).toBe(true);

      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).toContain('<svg');
      expect(content).toContain('xmlns="http://www.w3.org/2000/svg"');
      // Root id must match filename (without .svg)
      const idMatch = content.match(/id="([^"]+)"/);
      expect(idMatch).toBeTruthy();
      expect(idMatch[1]).toBe(file.replace('.svg', ''));
    }
  });

  test('index.html uses <use> wrappers referencing ./img/*.svg#id', () => {
    const html = fs.readFileSync(path.join(ROOT, 'docs', 'index.html'), 'utf8');

    // Find all <use href="./img/...#id"> references
    const useMatches = html.matchAll(/<use href="(\.\/img\/[^#]+#\w+)"/g);
    const refs = [...useMatches].map(m => m[1]);

    expect(refs.length).toBeGreaterThan(0); // at least some wrappers exist

    for (const ref of refs) {
      const [filePart, fragment] = ref.split('#');
      // filePart like "./img/chevron.svg"
      const filePath = path.join(ROOT, 'docs', filePart.replace('./', ''));
      expect(fs.existsSync(filePath), `Referenced file not found: ${filePart}`).toBe(true);

      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).toContain(`id="${fragment}"`);
    }
  });

  test('template.html uses <use> wrappers referencing ./docs/img/*.svg#id', () => {
    const html = fs.readFileSync(path.join(ROOT, 'template.html'), 'utf8');

    const useMatches = html.matchAll(/<use href="(\.\/docs\/img\/[^#]+#\w+)"/g);
    const refs = [...useMatches].map(m => m[1]);

    expect(refs.length).toBeGreaterThan(0);

    for (const ref of refs) {
      const [filePart, fragment] = ref.split('#');
      // filePart like "./docs/img/chevron.svg"
      const filePath = path.join(ROOT, filePart.replace('./', ''));
      expect(fs.existsSync(filePath), `Referenced file not found: ${filePart}`).toBe(true);

      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).toContain(`id="${fragment}"`);
    }
  });

  test('no inline SVG markup remains in index.html (no xmlns, no <path>)', () => {
    const html = fs.readFileSync(path.join(ROOT, 'docs', 'index.html'), 'utf8');
    // Wrappers contain <svg class="..."><use .../></svg> — they should NOT have xmlns or path
    expect(html).not.toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(html).not.toContain('<path');
  });

  test('no inline SVG markup remains in template.html', () => {
    const html = fs.readFileSync(path.join(ROOT, 'template.html'), 'utf8');
    expect(html).not.toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(html).not.toContain('<path');
  });

  test('SVG files are served correctly by static server', async ({ page }) => {
    // Check a few key icons are loadable via HTTP
    const testFiles = ['chevron.svg', 'document.svg', 'sun.svg', 'wrap.svg'];
    for (const file of testFiles) {
      const response = await page.request.get(`/docs/img/${file}`);
      expect(response.status()).toBe(200);
      const contentType = response.headers()['content-type'];
      expect(contentType).toContain('svg');
      const body = await response.text();
      expect(body).toContain('<svg');
    }
  });
});