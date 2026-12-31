import { test, expect } from '@playwright/test';

test.describe('HTML Text Editor — core functionality', () => {
  test.beforeEach(async ({ page }) => {
    // Stub out the native File System Access API so the fallback save dialog is used
    await page.addInitScript(() => {
      if ('showSaveFilePicker' in window) {
        delete window.showSaveFilePicker;
      }
    });
    await page.goto('/docs/index.html');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('#editor');
  });

  test('page loads with default state: light theme, default font, untitled doc', async ({ page }) => {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('#btnThemeLight')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#btnThemeDark')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#btnFontDefault')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#editor')).toHaveAttribute('data-editor-font', 'default');
    await expect(page.locator('#docTitle')).toHaveText('Untitled.txt');
    await expect(page.locator('#docOriginIcon')).toHaveAttribute('data-origin', 'untitled');
    await expect(page.locator('#statLines')).toHaveText('1');
    await expect(page.locator('#statWords')).toHaveText('0');
    await expect(page.locator('#statChars')).toHaveText('0');
    await expect(page.locator('#inspectorSidebar')).not.toHaveClass(/collapsed/);
    await expect(page.locator('#btnToggleInspector')).toHaveAttribute('aria-pressed', 'true');
  });

  test('dark/light theme toggle persists via localStorage', async ({ page }) => {
    await page.click('#btnThemeDark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('#btnThemeDark')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.click('#btnThemeLight');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('font preference (default/geist/slop) persists via localStorage', async ({ page }) => {
    await page.click('#btnFontGeist');
    await expect(page.locator('#editor')).toHaveAttribute('data-editor-font', 'geist');
    await expect(page.locator('#btnFontGeist')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#editor')).toHaveAttribute('data-editor-font', 'geist');
    await page.click('#btnFontSlop');
    await expect(page.locator('#editor')).toHaveAttribute('data-editor-font', 'slop');
    await page.click('#btnFontDefault');
    await expect(page.locator('#editor')).toHaveAttribute('data-editor-font', 'default');
  });

  test('editor accepts text input and updates metrics', async ({ page }) => {
    const editor = page.locator('#editor');
    await editor.fill('Hello\nWorld\n\nTest line');
    await expect(page.locator('#statLines')).toHaveText('4');
    await expect(page.locator('#statWords')).toHaveText('4');
    await expect(page.locator('#statChars')).toHaveText('22');
  });

  test('about modal opens and closes', async ({ page }) => {
    await page.click('#btnAbout');
    await expect(page.locator('#aboutModal')).toHaveClass(/open/);
    await page.click('#btnCloseAbout');
    await expect(page.locator('#aboutModal')).not.toHaveClass(/open/);
  });

  test('inspector sidebar toggle', async ({ page }) => {
    await expect(page.locator('#inspectorSidebar')).not.toHaveClass(/collapsed/);
    await page.click('#btnToggleInspector');
    await expect(page.locator('#inspectorSidebar')).toHaveClass(/collapsed/);
    await page.click('#btnToggleInspector');
    await expect(page.locator('#inspectorSidebar')).not.toHaveClass(/collapsed/);
  });

  test('find and replace in inspector (sections open by default)', async ({ page }) => {
    const editor = page.locator('#editor');
    await editor.fill('alpha beta gamma alpha');

    await page.fill('#findInput', 'alpha');
    await page.click('#btnFindNext');
    await expect(page.locator('#matchCounter')).toContainText('2');

    await page.fill('#replaceInput', 'omega');
    await page.click('#btnReplaceAll');
    await expect(editor).toHaveValue('omega beta gamma omega');
  });

  test('list operations in inspector: sort, distinct (scoped selectors)', async ({ page }) => {
    const editor = page.locator('#editor');
    await editor.fill('zeta\nalpha\ngamma\nalpha\nbeta');

    await page.click('#inspectorSidebar [data-action="sortAsc"]');
    await expect(editor).toHaveValue('alpha\nalpha\nbeta\ngamma\nzeta');

    await page.click('#inspectorSidebar [data-action="distinctLines"]');
    await expect(editor).toHaveValue('alpha\nbeta\ngamma\nzeta');
  });

  test('text transform in inspector: uppercase/lowercase (scoped selectors)', async ({ page }) => {
    const editor = page.locator('#editor');
    await editor.fill('Hello World');
    await page.click('#inspectorSidebar [data-action="toUpper"]');
    await expect(editor).toHaveValue('HELLO WORLD');
    await page.click('#inspectorSidebar [data-action="toLower"]');
    await expect(editor).toHaveValue('hello world');
  });

  test('trim lines', async ({ page }) => {
    const editor = page.locator('#editor');
    await editor.fill('  spaced  \n  lines  ');
    await page.click('#inspectorSidebar [data-action="trimLines"]');
    await expect(editor).toHaveValue('spaced\nlines');
  });

  test('encoding: base64 and url encode', async ({ page }) => {
    const editor = page.locator('#editor');
    await editor.fill('hello world');
    await page.click('#inspectorSidebar .tool-btn[data-action="b64Encode"]');
    await expect(editor).toHaveValue('aGVsbG8gd29ybGQ=');
    await editor.fill('hello world');
    await page.click('#inspectorSidebar .tool-btn[data-action="urlEncode"]');
    await expect(editor).toHaveValue('hello%20world');
  });

  test('save-as fallback modal via statusbar button', async ({ page }) => {
    await page.click('.status-mini-btn[data-action="saveAs"]');
    await expect(page.locator('#saveAsModal')).toHaveClass(/open/);
    await page.click('#btnCancelSaveAs');
    await expect(page.locator('#saveAsModal')).not.toHaveClass(/open/);
  });

  test('keyboard shortcuts: Ctrl+N, Ctrl+\\, Escape', async ({ page }) => {
    const editor = page.locator('#editor');
    await editor.fill('Existing content');
    await page.keyboard.press('Control+N');
    await expect(editor).toHaveValue('');
    await expect(page.locator('#statusToast')).toContainText('Created empty buffer');

    await page.keyboard.press('Control+\\');
    await expect(page.locator('#inspectorSidebar')).toHaveClass(/collapsed/);
    await page.keyboard.press('Control+\\');
    await expect(page.locator('#inspectorSidebar')).not.toHaveClass(/collapsed/);

    await page.click('#btnAbout');
    await expect(page.locator('#aboutModal')).toHaveClass(/open/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#aboutModal')).not.toHaveClass(/open/);
  });
});