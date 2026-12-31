# HTML Text Editor: Recommendations for the Next Refactor

This document began as a plan and now records the implementation baseline. The foundational refactor is in place; the large-file thresholds remain protective starting points and should be tuned with broader browser/device measurements.

## Implementation completed

- `docs/index.html` is now a full-viewport app surface without the centered desktop frame or simulated window controls. The manifest opens the PWA in standalone mode.
- The redesigned page has no inline stylesheet or application script. Its behavior is maintained in `docs/js/src/EditorApp.js`; the older `docs/js/src/TextApp.js` and its outputs remain for `docs/original.html`.
- The redesigned styles are maintained in `docs/css/editor.scss` and compiled to `docs/css/editor.css`.
- `package.json`, `pnpm-lock.yaml`, and `pnpm-workspace.yaml` now define the pnpm/Sass/Terser build workflow. The build produces the redesigned JS, original-page JS, service worker, and CSS.
- Draft autosave uses IndexedDB. The cache is a saved-document list with one Save Current action and a per-entry Load and Remove action. It reads the original `HTMLTextEditorDB/cache` gzip records and compressed localStorage `items`, and still exposes prior three-slot saves as removable list entries.
- The editor starts blank as `Untitled.txt`; file loads show the file name, cache loads show the cache item's name, and the origin icon changes accordingly. Word wrap is available from both the toolbar and Edit menu, with a warning before enabling it on large documents.
- Save As now has one action, offers the supported text formats in the native save picker when available, and uses an in-app filename/type dialog with a download fallback otherwise. Icon-only controls have accessible names, and abbreviated utility buttons have descriptive tooltips.
- Draft save queues retain only a revision until the debounced save, and large drafts use a longer debounce. Input metrics are debounced, detailed counts/search counts stop scanning above the configured size, the line-number gutter is hidden for very large line counts, and opening large files or running memory-heavy actions prompts first.
- Browser verification covered full-viewport layout at desktop and mobile sizes, draft restore after reload, JSON formatting, CSS minification, legacy-cache visibility in the original page, per-item cache removal, both Save As paths, word-wrap toggling, and accessible button names.

The file-size thresholds are guardrails, not a claim that every document below them is safe on every device. Benchmark representative files on the browsers/devices you intend to support before treating any size as a product limit.

## Remaining validation

- The browser checks verified the app in the available Chromium environment, not across the intended desktop/mobile device matrix. Benchmark representative files and tune the 2/5/10 MiB thresholds before publishing them as supported limits.
- A Worker or custom virtualized editor remains measurement-gated. A Worker may improve responsiveness, but passing a full document to it can increase peak memory; a custom editing surface would also need separate selection, undo/redo, search, and accessibility validation.

## Goals

1. Make the editor a full-viewport web app, with the installed PWA opening in its standalone app surface.
2. Keep application behavior in the existing JavaScript source files instead of duplicating it as inline JavaScript.
3. Treat SCSS as the maintained stylesheet source and compile it to browser-ready CSS.
4. Restore the user's working document after an app or browser restart without making persistence a source of freezes or excessive storage use.
5. Make large-file behavior deliberate, measurable, and memory-conscious.

## Baseline observations at the start of implementation

- `docs/index.html` currently embeds a large stylesheet (`<style>`, approximately lines 14–957) and a large application script (approximately lines 1379–2176).
- There is already JavaScript source under `docs/js/src/`, including `TextApp.js`, and a minified `docs/js/app.min.js`. `TextApp.js` targets older element IDs such as `TextBox1`, while the redesigned page uses IDs such as `editor`. The UI and existing source therefore need a deliberate integration pass rather than simply adding another script tag.
- `docs/css/editor.scss` and generated CSS files exist, but the SCSS describes the older interface; it is not currently a source equivalent of the redesigned page's embedded styles. Port the desired styles into SCSS before connecting it to the new page.
- `package.json` has Terser build scripts, but no Sass dependency or stylesheet build script. Its `test` command is a placeholder, and the `build` script does not compile CSS. A `pnpm-lock.yaml` is present, so the project should settle on one package manager and keep its lockfile and documented commands consistent.
- The new page writes the entire editor value to `localStorage` on each input event. Older code in `TextApp.js` already contains compression, IndexedDB, and session-restoration logic, but it is tied to the older UI and should be reviewed before reuse.
- The PWA manifest already requests `display: "standalone"`. The page and service worker asset lists should be checked together when moving styles and scripts out of the HTML.

## Recommended direction

### 1. Use the whole viewport as the app surface

- Remove the centered, framed “app window” presentation: simulated window controls, outer desktop stage, large surrounding margins, and card-like window shadow/border.
- Make the application shell occupy the available viewport, with the editor taking the flexible remaining space between toolbar and status area. Keep the layout responsive and account for mobile browser safe areas and viewport resizing.
- Keep the PWA manifest's standalone display behavior. The web page itself should also fill its browser viewport; installation should not be required to make the editor feel like a full-page app.
- Preserve useful controls and visual hierarchy, but make them part of the page's own toolbar and panels rather than framing a pretend desktop window.

### 2. Have one source of truth for application behavior

- Keep HTML responsible for semantic structure, accessibility labels, and references to external assets. Remove the inline application script after its behavior has been moved and reconciled with the existing JavaScript source.
- Treat the existing source as the place for behavior. First inventory the current page's actions against `docs/js/src/TextApp.js`, `legacy.js`, and other relevant source files. Reuse working functions where appropriate, port only missing behavior, and eliminate duplicate implementations.
- Separate reusable text transformations from page wiring where practical: transformations should operate on supplied text/arguments; a small UI layer should read editor/control state, invoke them, and update the interface. Keep one action mapping so menu and button controls call the same implementation.
- Resolve the old and new element-ID mismatch explicitly. Avoid keeping two complete app implementations or relying on accidental globals to bridge them.
- Keep generated/minified JavaScript as build output, not as a second hand-maintained source.

### 3. Make SCSS the stylesheet source

- Port the styles currently embedded in `docs/index.html` into SCSS modules or sections organized around tokens, layout, controls, editor, responsive behavior, and themes. Do not simply link the existing `editor.scss` unchanged: it currently describes the older UI.
- Link the compiled CSS from the page and remove the large inline `<style>` block once the compiled output matches the intended design.
- Add Dart Sass as an explicit development dependency and add scripts for development watch mode and production compilation. For example, Sass's CLI supports compiling a source file to an output CSS file and a `--watch` form; select expanded CSS for development and compressed CSS for production if desired.
- Decide which generated CSS files are published with the static site and ensure the service worker caches the actual deployed stylesheet. Keep the generated CSS reproducible from the SCSS source.

### 4. Simplify and clarify package scripts

- Standardize on the package manager represented by the checked-in lockfile (currently pnpm), or deliberately migrate the lockfile and instructions together. Do not maintain competing lockfiles accidentally.
- Make the main build produce the deployable JavaScript and CSS outputs in a predictable order. Add a watch workflow for local editing, and document the static-site serving command.
- Replace the placeholder `test` script with a meaningful check when tests are introduced; until then, avoid presenting a command that always fails as a functioning test suite.
- Review scripts such as the alternate vkbeautify build variants and remove or document any that are not part of the intended build. Keep source, generated output, dependencies, and deployment paths clear.
- Verify that the page references the generated assets using paths that work from the deployed `docs/` site, and update the service-worker precache list whenever those paths or assets change.

### 5. Restore the working document safely

- Store the draft text asynchronously in IndexedDB, not in `localStorage` on every keystroke. Reserve `localStorage` for small preferences such as theme and simple settings.
- Debounce draft saves and serialize them through a single save queue so a slower earlier write cannot overwrite a newer edit. Track save status and handle unavailable storage, quota errors, and private/restricted browsing gracefully.
- On startup, restore the last draft and, when useful, show when it was last saved. Keep an explicit **New/Clear** action so restoring a draft does not make it difficult to start fresh.
- Treat autosave as recovery of the browser draft, not as an implicit write back to the original file. Continue to require a deliberate download/export or file-save action for durable file output.
- Store document metadata (for example, version and save time) alongside the draft. Consider multi-tab conflict handling only after the single-window restore flow is reliable.
- Review the older IndexedDB/compression code before reuse. Compression can reduce stored bytes, but it does not remove the need to hold the current editable text in memory, and compressing/decompressing large documents can itself require substantial temporary memory.

### 6. Plan for large files instead of assuming unlimited capacity

The editor currently uses a `<textarea>`. That is a sensible lightweight choice for ordinary documents, but very large documents can consume much more memory than their file size: the browser may hold the editable string, saved copies, temporary transformation results, and storage serialization data at once. A responsive layout alone does not solve this.

Recommended safeguards and progression:

1. **Measure representative sizes first.** Choose target file sizes based on real use and test on supported desktop and mobile browsers. Record load time, typing responsiveness, transform time, and peak memory where tooling permits. Avoid advertising an untested maximum.
2. **Keep one live copy where possible.** Do not duplicate the complete text into extra state, hidden fields, full-document previews, or synchronous storage writes. Save after a debounce and avoid running expensive transforms on every input event.
3. **Make operations mindful of size.** Operations that split the document into arrays, sort all lines, format an entire file, or produce a second full result can multiply memory use. Prefer bounded/chunked implementations for operations where that is correct; otherwise show a clear size-aware warning or disable the operation above a tested threshold.
4. **Keep the interface responsive.** Consider a Web Worker for expensive transformations so they do not block typing and painting. A worker improves responsiveness but is not automatically a memory optimization: sending or producing full copies can still increase peak memory.
5. **Read files with realistic expectations.** Reading a whole file into a JavaScript string is simple but requires the whole content in memory. Streaming/chunked reading is useful for compatible tasks, but a conventional textarea still needs the editable content available as a whole. Do not claim that streaming input alone makes arbitrarily large files safe to edit.
6. **Revisit the editor control only if measurements require it.** Virtualized, chunk-based editing can reduce rendered UI work, but it is a much larger editor-engine project with implications for selection, undo/redo, search, accessibility, and transformations. Adopt it only if tested requirements exceed what the textarea can handle.
7. **Define failure behavior.** Warn before costly operations on unusually large documents, keep the original text intact if an operation fails, and make it clear when autosave could not complete.

## Suggested implementation order

1. Agree on the full-page visual direction and inventory which current actions must remain.
2. Map each action to one implementation and integrate the existing JS source with the redesigned page's DOM.
3. Move the redesigned styles into maintained SCSS and establish reproducible Sass and JavaScript build outputs.
4. Replace per-input `localStorage` draft writes with debounced, recoverable IndexedDB persistence; verify restart behavior.
5. Measure representative large files and add only safeguards justified by those measurements.
6. Verify the production build, deployed asset paths, service-worker update behavior, installed PWA launch, and browser-tab layout.

## Acceptance checks for the later work

- The editor fills the browser viewport and the installed PWA opens in its standalone surface without a simulated desktop window frame.
- Each transformation has one implementation, is reachable from the intended controls, and remains in maintained JS source files rather than the HTML.
- The page loads compiled CSS produced from the maintained SCSS source; rebuilding produces the same deployable assets.
- After closing and reopening the app, the most recently saved draft can be restored without a large synchronous write during typing.
- A failed save or transformation does not silently erase the current editor content.
- Large-file behavior has been tested against an agreed set of file sizes and browsers, with clear behavior when tested limits are exceeded.
