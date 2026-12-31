(function () {
  'use strict';

  /* ======================================================================
     DOM References & Application State
     ====================================================================== */
  const editor = document.getElementById('editor');
  const lineGutter = document.getElementById('lineGutter');
  const inspectorSidebar = document.getElementById('inspectorSidebar');
  const btnToggleInspector = document.getElementById('btnToggleInspector');
  const docTitle = document.getElementById('docTitle');
  const docOriginIcon = document.getElementById('docOriginIcon');
  const statusToast = document.getElementById('statusToast');
  const hiddenFileInput = document.getElementById('hiddenFileInput');
  const dropOverlay = document.getElementById('dropOverlay');
  const aboutModal = document.getElementById('aboutModal');
  const saveAsModal = document.getElementById('saveAsModal');
  const saveFileName = document.getElementById('saveFileName');
  const saveFileType = document.getElementById('saveFileType');
  const savedCacheList = document.getElementById('savedCacheList');
  const desktopStage = document.getElementById('desktopStage');

  const statLines = document.getElementById('statLines');
  const statWords = document.getElementById('statWords');
  const statChars = document.getElementById('statChars');
  const statSel = document.getElementById('statSel');
  const statSelWrap = document.getElementById('statSelWrap');

  const findInput = document.getElementById('findInput');
  const replaceInput = document.getElementById('replaceInput');
  const matchCounter = document.getElementById('matchCounter');
  const chkCaseSensitive = document.getElementById('chkCaseSensitive');
  const chkRegex = document.getElementById('chkRegex');
  const delimiterInput = document.getElementById('delimiterInput');
  const affixInput = document.getElementById('affixInput');
  const listSepInput = document.getElementById('listSepInput');

  let toastTimer = null;
  let isSpeaking = false;
  let databasePromise = null;
  let legacyCacheDatabasePromise = null;
  let savedCacheEntries = new Map();
  let saveTimer = null;
  let pendingDraft = null;
  let saveInProgress = false;
  let draftRevision = 0;
  let lastRenderedLineCount = 0;
  let lastActiveLine = 0;
  let metricsTimer = null;

  const LARGE_FILE_WARNING_BYTES = 10 * 1024 * 1024;
  const LARGE_OPERATION_WARNING_CHARS = 5 * 1024 * 1024;
  const LARGE_DOCUMENT_SAVE_DELAY_MS = 2500;
  const MAX_GUTTER_LINES = 2000;
  const MAX_FIND_COUNT_CHARS = 2 * 1024 * 1024;
  const MAX_METRIC_SCAN_CHARS = 2 * 1024 * 1024;
  const LEGACY_MIGRATION_LIMIT_CHARS = 1024 * 1024;
  const SAVE_FILE_TYPES = [
    { extension: 'txt', description: 'Plain text', mime: 'text/plain' },
    { extension: 'json', description: 'JSON', mime: 'application/json' },
    { extension: 'xml', description: 'XML', mime: 'application/xml' },
    { extension: 'html', description: 'HTML', mime: 'text/html' },
    { extension: 'csv', description: 'CSV', mime: 'text/csv' },
    { extension: 'css', description: 'CSS', mime: 'text/css' },
    { extension: 'sql', description: 'SQL', mime: 'application/sql' },
    { extension: 'md', description: 'Markdown', mime: 'text/markdown' },
    { extension: 'js', description: 'JavaScript', mime: 'text/javascript' }
  ];
  const LARGE_DOCUMENT_ACTIONS = new Set([
    'formatJson', 'minifyJson', 'formatXml', 'stripXmlNs', 'formatSql', 'formatCss',
    'minifyXml', 'minifySql', 'minifyCss', 'b64Encode', 'b64Decode', 'urlEncode',
    'urlDecode', 'toUpper', 'toLower', 'toTitle', 'trimLines', 'trimStartLines',
    'trimEndLines', 'dupicateLines', 'distinctItemsFromLists', 'getMatchingItemsFromLists',
    'removeEmptyLines', 'singleLine', 'distinctLines', 'duplicatesOnly', 'sortAsc',
    'sortDesc', 'reverseLines', 'parseList', 'joinList'
  ]);

  function openDatabase() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB is unavailable'));
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open('HTMLTextEditorDraftDB', 1);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains('documents')) {
            database.createObjectStore('documents', { keyPath: 'key' });
          }
          if (!database.objectStoreNames.contains('summaries')) {
            database.createObjectStore('summaries', { keyPath: 'key' });
          }
        };
        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => database.close();
          resolve(database);
        };
        request.onerror = () => reject(request.error || new Error('Could not open local document storage'));
        request.onblocked = () => reject(new Error('Local document storage is blocked by another open app tab'));
      });
    }
    return databasePromise;
  }

  async function readStoredDocument(key) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('documents', 'readonly').objectStore('documents').get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read local document'));
    });
  }

  async function writeStoredDocument(key, text, name, origin = 'untitled', slot = null) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(['documents', 'summaries'], 'readwrite');
      const updatedAt = Date.now();
      transaction.objectStore('documents').put({
        key,
        text,
        name: name || '',
        origin,
        slot,
        updatedAt,
        version: 1
      });
      transaction.objectStore('summaries').put({ key, length: text.length, name: name || '', origin, slot, updatedAt });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save local document'));
      transaction.onabort = () => reject(transaction.error || new Error('Local document save was interrupted'));
    });
  }

  async function readStoredSummary(key) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('summaries', 'readonly').objectStore('summaries').get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read local document summary'));
    });
  }

  async function readAllStoredSummaries() {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('summaries', 'readonly').objectStore('summaries').getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('Could not list saved document summaries'));
    });
  }

  async function writeCacheSummary(key, length, name, updatedAt) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('summaries', 'readwrite');
      transaction.objectStore('summaries').put({ key: `legacy-cache:${key}`, length, name, updatedAt, origin: 'cache' });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save cache summary'));
      transaction.onabort = () => reject(transaction.error || new Error('Cache summary save was interrupted'));
    });
  }

  async function deleteStoredDocument(key) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(['documents', 'summaries'], 'readwrite');
      transaction.objectStore('documents').delete(key);
      transaction.objectStore('summaries').delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not delete local document'));
      transaction.onabort = () => reject(transaction.error || new Error('Local document delete was interrupted'));
    });
  }

  function openLegacyCacheDatabase() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB is unavailable'));
    if (!legacyCacheDatabasePromise) {
      legacyCacheDatabasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open('HTMLTextEditorDB', 1);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains('cache')) {
            database.createObjectStore('cache', { keyPath: 'key' });
          }
        };
        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => database.close();
          resolve(database);
        };
        request.onerror = () => reject(request.error || new Error('Could not open saved document cache'));
        request.onblocked = () => reject(new Error('Saved document cache is blocked by another open tab'));
      });
    }
    return legacyCacheDatabasePromise;
  }

  async function readLegacyCacheKeys() {
    const database = await openLegacyCacheDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('cache', 'readonly').objectStore('cache').getAllKeys();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('Could not list saved documents'));
    });
  }

  async function readLegacyCacheItem(key) {
    const database = await openLegacyCacheDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('cache', 'readonly').objectStore('cache').get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read saved document'));
    });
  }

  async function writeLegacyCacheItem(item) {
    const database = await openLegacyCacheDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('cache', 'readwrite');
      transaction.objectStore('cache').put(item);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save to cache'));
      transaction.onabort = () => reject(transaction.error || new Error('Cache save was interrupted'));
    });
  }

  async function deleteLegacyCacheItem(key) {
    const database = await openLegacyCacheDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('cache', 'readwrite');
      transaction.objectStore('cache').delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not remove cached document'));
      transaction.onabort = () => reject(transaction.error || new Error('Cache removal was interrupted'));
    });
  }

  async function compressCacheText(text) {
    if (typeof CompressionStream === 'undefined') throw new Error('This browser cannot compress saved documents');
    const stream = new CompressionStream('gzip');
    const reading = new Response(stream.readable).arrayBuffer();
    const writer = stream.writable.getWriter();
    await writer.write(new TextEncoder().encode(text));
    await writer.close();
    return reading;
  }

  async function decompressCacheValue(value) {
    if (typeof value === 'string') return value;
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress legacy saved documents');
    const bytes = value instanceof ArrayBuffer
      ? new Uint8Array(value)
      : ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : new Uint8Array(value);
    const stream = new DecompressionStream('gzip');
    const reading = new Response(stream.readable).arrayBuffer();
    const writer = stream.writable.getWriter();
    await writer.write(bytes);
    await writer.close();
    return new TextDecoder().decode(await reading);
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  }

  async function readLegacyLocalCacheItems() {
    let raw;
    try { raw = localStorage.getItem('items'); } catch (_) { return []; }
    if (!raw) return [];
    try {
      const binary = atob(raw);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      const decoded = await decompressCacheValue(bytes);
      const items = JSON.parse(decoded);
      return Array.isArray(items) ? items : [];
    } catch (error) {
      console.warn('Could not read older local cache entries', error);
      return [];
    }
  }

  async function removeLegacyLocalCacheItem(key) {
    const items = await readLegacyLocalCacheItems();
    const remaining = items.filter((item) => String(item.key) !== String(key));
    if (remaining.length === items.length) return;
    if (remaining.length === 0) {
      localStorage.removeItem('items');
      return;
    }
    const compressed = await compressCacheText(JSON.stringify(remaining));
    localStorage.setItem('items', bytesToBase64(new Uint8Array(compressed)));
  }

  async function readSavedCacheEntries() {
    const byKey = new Map();
    const localItems = await readLegacyLocalCacheItems();
    for (const item of localItems) {
      if (item && item.key !== undefined) {
        const key = String(item.key);
        byKey.set(key, { id: `legacy:${key}`, key, name: key, source: 'legacy-local' });
      }
    }

    let legacyKeys = [];
    let cachedSummaries = [];
    try {
      legacyKeys = await readLegacyCacheKeys();
      cachedSummaries = await readAllStoredSummaries();
    } catch (error) {
      console.warn('Could not list legacy cache database entries', error);
    }
    const summariesByKey = new Map(cachedSummaries.map((summary) => [summary.key, summary]));
    for (const rawKey of legacyKeys) {
      const key = String(rawKey);
      const summary = summariesByKey.get(`legacy-cache:${key}`);
      byKey.set(key, {
        id: `legacy:${key}`,
        key: rawKey,
        name: summary?.name || key,
        updatedAt: summary?.updatedAt || null,
        source: 'legacy-idb'
      });
    }

    const entries = [...byKey.values()];
    for (const slot of [1, 2, 3]) {
      let summary = null;
      try { summary = await readStoredSummary(`slot:${slot}`); } catch (_) { /* IndexedDB may be unavailable. */ }
      let legacy = null;
      try { legacy = localStorage.getItem(`hte_slot_${slot}`); } catch (_) { /* unavailable */ }
      if (summary || legacy !== null) {
        entries.push({
          id: `draft-slot:${slot}`,
          key: `slot:${slot}`,
          name: summary?.name || `Cache Slot ${slot}`,
          source: summary ? 'draft-slot' : 'legacy-slot',
          slot,
          updatedAt: summary?.updatedAt || null
        });
      }
    }
    return entries.sort((a, b) => String(b.key).localeCompare(String(a.key)));
  }

  function createCacheIcon() {
    const icon = document.createElement('span');
    icon.className = 'saved-cache-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16h16V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>';
    return icon;
  }

  function renderSavedCacheEntries(entries) {
    if (!savedCacheList) return;
    savedCacheEntries = new Map(entries.map((entry) => [entry.id, entry]));
    savedCacheList.replaceChildren();
    if (entries.length === 0) {
      const emptyState = document.createElement('p');
      emptyState.className = 'cache-empty-state';
      emptyState.textContent = 'No cached documents yet.';
      savedCacheList.appendChild(emptyState);
      return;
    }

    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'saved-cache-item';
      row.setAttribute('role', 'listitem');

      const loadButton = document.createElement('button');
      loadButton.className = 'saved-cache-load';
      loadButton.type = 'button';
      loadButton.dataset.cacheLoad = entry.id;
      loadButton.setAttribute('aria-label', `Load cached document ${entry.name}`);
      loadButton.appendChild(createCacheIcon());

      const copy = document.createElement('span');
      copy.className = 'saved-cache-copy';
      const name = document.createElement('span');
      name.className = 'saved-cache-name';
      name.textContent = entry.name;
      const meta = document.createElement('span');
      meta.className = 'saved-cache-meta';
      meta.textContent = entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : 'Saved document';
      copy.append(name, meta);
      loadButton.appendChild(copy);

      const deleteButton = document.createElement('button');
      deleteButton.className = 'saved-cache-delete';
      deleteButton.type = 'button';
      deleteButton.dataset.cacheDelete = entry.id;
      deleteButton.title = `Remove ${entry.name} from cache`;
      deleteButton.setAttribute('aria-label', `Remove ${entry.name} from cache`);
      deleteButton.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg><span>Remove</span>';

      row.append(loadButton, deleteButton);
      savedCacheList.appendChild(row);
    }
  }

  async function refreshSavedCacheList() {
    if (!savedCacheList) return;
    try {
      renderSavedCacheEntries(await readSavedCacheEntries());
    } catch (error) {
      console.warn('Could not list cached documents', error);
      savedCacheList.replaceChildren();
      const errorState = document.createElement('p');
      errorState.className = 'cache-empty-state';
      errorState.textContent = 'Saved documents are unavailable.';
      savedCacheList.appendChild(errorState);
    }
  }

  function createCacheKey() {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, '0')}`;
  }

  async function saveCurrentToCache() {
    if (!confirmLargeOperation('Save to cache')) return;
    try {
      const key = createCacheKey();
      const text = editor.value;
      const name = new Date().toLocaleString();
      const updatedAt = Date.now();
      const value = await compressCacheText(text);
      await writeLegacyCacheItem({ key, value, name, updatedAt, textLength: text.length });
      await writeCacheSummary(key, text.length, name, updatedAt);
      await refreshSavedCacheList();
      notify('Saved current document to cache');
    } catch (error) {
      notify(`Could not save to cache: ${error.message}`, true);
    }
  }

  async function loadSavedCacheEntry(entry) {
    let text;
    let title = entry.name;
    let slot = null;
    if (entry.source === 'draft-slot') {
      const saved = await readStoredDocument(entry.key);
      if (!saved) throw new Error('Cached document no longer exists');
      text = saved.text;
      title = saved.name || entry.name;
      slot = entry.slot;
    } else if (entry.source === 'legacy-slot') {
      text = localStorage.getItem(`hte_slot_${entry.slot}`);
      if (text === null) throw new Error('Cached document no longer exists');
      title = entry.name;
      slot = entry.slot;
    } else if (entry.source === 'legacy-idb') {
      const saved = await readLegacyCacheItem(entry.key);
      if (!saved) throw new Error('Cached document no longer exists');
      text = await decompressCacheValue(saved.value);
      title = saved.name || entry.name;
    } else {
      const items = await readLegacyLocalCacheItems();
      const saved = items.find((item) => String(item.key) === String(entry.key));
      if (!saved) throw new Error('Cached document no longer exists');
      text = String(saved.value ?? '');
    }

    setDocumentIdentity(title.startsWith('Cache ') ? title : `Cache · ${title}`, 'cache', slot);
    applyTextTransform(text, `Loaded ${title} from cache`);
  }

  async function deleteSavedCacheEntry(entry) {
    if (!window.confirm(`Remove “${entry.name}” from cache?`)) return;
    try {
      if (entry.source === 'draft-slot') {
        await deleteStoredDocument(entry.key);
        try { localStorage.removeItem(`hte_slot_${entry.slot}`); } catch (_) { /* unavailable */ }
      } else if (entry.source === 'legacy-slot') {
        localStorage.removeItem(`hte_slot_${entry.slot}`);
      } else if (entry.source === 'legacy-idb') {
        await deleteLegacyCacheItem(entry.key);
        await deleteStoredDocument(`legacy-cache:${entry.key}`);
        await removeLegacyLocalCacheItem(entry.key);
      } else {
        await removeLegacyLocalCacheItem(entry.key);
      }
      await refreshSavedCacheList();
      notify('Removed document from cache');
    } catch (error) {
      notify(`Could not remove cached document: ${error.message}`, true);
    }
  }

  if (savedCacheList) savedCacheList.addEventListener('click', (event) => {
    const loadButton = event.target.closest('[data-cache-load]');
    const deleteButton = event.target.closest('[data-cache-delete]');
    const entry = savedCacheEntries.get(loadButton?.dataset.cacheLoad || deleteButton?.dataset.cacheDelete);
    if (!entry) return;
    if (deleteButton) {
      void deleteSavedCacheEntry(entry);
    } else if (loadButton) {
      if (entry.source === 'draft-slot') {
        void (async () => {
          const summary = await readStoredSummary(entry.key);
          if (summary && summary.length >= LARGE_OPERATION_WARNING_CHARS && !window.confirm(
            'This cached document is large and may use several times its file size in browser memory. Load it anyway?'
          )) return;
          await loadSavedCacheEntry(entry);
        })().catch((error) => notify(`Could not load cache item: ${error.message}`, true));
      } else {
        void loadSavedCacheEntry(entry).catch((error) => notify(`Could not load cache item: ${error.message}`, true));
      }
    }
  });

  document.getElementById('btnSaveToCache').addEventListener('click', (event) => {
    event.stopPropagation();
    void saveCurrentToCache();
  });

  function setDraftStatus(message, isError = false) {
    const state = document.getElementById('draftSaveState');
    state.textContent = message;
    state.classList.toggle('save-error', isError);
  }

  function setDocumentIdentity(name = 'Untitled.txt', origin = 'untitled', slot = null) {
    const title = name || 'Untitled.txt';
    docTitle.textContent = title;
    docTitle.title = title;
    docOriginIcon.dataset.origin = origin;
    docOriginIcon.dataset.slot = slot === null ? '' : String(slot);
    const slotNumber = docOriginIcon.querySelector('.doc-origin-slot');
    slotNumber.textContent = origin === 'cache' && slot ? String(slot) : '';
  }

  function confirmLargeOperation(label) {
    if (editor.value.length < LARGE_OPERATION_WARNING_CHARS) return true;
    return window.confirm(
      `${label} may create one or more additional copies of this large document in memory. ` +
      'It may take time or fail if the browser runs low on memory. Continue?'
    );
  }

  function queueDraftSave(immediate = false) {
    draftRevision += 1;
    pendingDraft = { revision: draftRevision };
    setDraftStatus('Unsaved changes');
    clearTimeout(saveTimer);
    if (immediate) {
      void flushDraftSaves();
    } else {
      const delay = editor.value.length >= LARGE_OPERATION_WARNING_CHARS
        ? LARGE_DOCUMENT_SAVE_DELAY_MS
        : 800;
      saveTimer = setTimeout(() => void flushDraftSaves(), delay);
    }
  }

  async function flushDraftSaves() {
    clearTimeout(saveTimer);
    if (saveInProgress) return;
    saveInProgress = true;
    try {
      while (pendingDraft) {
        const revision = pendingDraft.revision;
        pendingDraft = null;
        const snapshot = {
          text: editor.value,
          name: docTitle.textContent || 'Untitled.txt',
          origin: docOriginIcon.dataset.origin || 'untitled',
          slot: docOriginIcon.dataset.slot || null,
          revision
        };
        setDraftStatus('Saving…');
        try {
          await writeStoredDocument('draft:current', snapshot.text, snapshot.name, snapshot.origin, snapshot.slot);
          try { localStorage.removeItem('hte_autosave'); } catch (_) { /* IndexedDB save is already complete. */ }
        } catch (error) {
          if (snapshot.text.length <= 1024 * 1024) {
            try {
              localStorage.setItem('hte_autosave', snapshot.text);
            } catch (_) {
              setDraftStatus('Autosave unavailable', true);
            }
          } else {
            setDraftStatus('Autosave failed; document remains open', true);
          }
          console.warn('Draft autosave failed', error);
        }
        if (!pendingDraft && snapshot.revision === draftRevision) {
          const state = document.getElementById('draftSaveState');
          if (state.textContent === 'Saving…') setDraftStatus('Saved locally');
        }
      }
    } finally {
      saveInProgress = false;
      if (pendingDraft) void flushDraftSaves();
    }
  }

  async function migrateLegacyDrafts() {
    let pendingLegacyDraft = null;
    try {
      const legacyDraft = localStorage.getItem('hte_autosave');
      if (legacyDraft !== null) {
        const currentDraft = await readStoredDocument('draft:current');
        if (!currentDraft && legacyDraft.length > LEGACY_MIGRATION_LIMIT_CHARS) {
          pendingLegacyDraft = legacyDraft;
        } else {
          if (!currentDraft) await writeStoredDocument('draft:current', legacyDraft, 'Restored.txt', 'restored');
          localStorage.removeItem('hte_autosave');
        }
      }
      for (const slot of [1, 2, 3]) {
        const oldKey = `hte_slot_${slot}`;
        const legacySlot = localStorage.getItem(oldKey);
        if (legacySlot !== null) {
          const currentSlot = await readStoredSummary(`slot:${slot}`);
          if (!currentSlot && legacySlot.length <= LEGACY_MIGRATION_LIMIT_CHARS) {
            await writeStoredDocument(`slot:${slot}`, legacySlot, `Cache Slot ${slot}`, 'cache', slot);
            localStorage.removeItem(oldKey);
          } else if (currentSlot) {
            localStorage.removeItem(oldKey);
          }
        }
      }
    } catch (error) {
      console.warn('Could not migrate older browser drafts', error);
    }
    return pendingLegacyDraft;
  }

  /* ======================================================================
     Toast Feedback Helper
     ====================================================================== */
  function notify(message, isError = false) {
    statusToast.textContent = (isError ? '⚠ ' : '✓ ') + message;
    statusToast.style.color = isError ? 'var(--danger)' : 'var(--accent)';
    statusToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      statusToast.classList.remove('show');
    }, 2600);
  }

  /* ======================================================================
     Theme Management (Light / Dark Mode)
     ====================================================================== */
  const btnThemeLight = document.getElementById('btnThemeLight');
  const btnThemeDark = document.getElementById('btnThemeDark');
  const metaThemeColor = document.getElementById('metaThemeColor');

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('hte_theme', theme);
    } catch (_) {
      // Keep the selected theme for this session when storage is unavailable.
    }
    btnThemeLight.setAttribute('aria-pressed', String(theme === 'light'));
    btnThemeDark.setAttribute('aria-pressed', String(theme === 'dark'));
    metaThemeColor.setAttribute('content', theme === 'dark' ? '#28282a' : '#f5f5f7');
  }

  btnThemeLight.addEventListener('click', () => setTheme('light'));
  btnThemeDark.addEventListener('click', () => setTheme('dark'));

  // Initialize theme from storage or OS preference
  let savedTheme = null;
  try {
    savedTheme = localStorage.getItem('hte_theme');
  } catch (_) {
    // Fall back to the system preference.
  }
  if (savedTheme) {
    setTheme(savedTheme);
  } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    setTheme('dark');
  }

  try {
    const savedWordWrap = localStorage.getItem('hte_word_wrap') === 'true';
    editor.classList.toggle('word-wrap', savedWordWrap);
    document.querySelectorAll('[data-action="toggleWrap"]').forEach((button) => {
      button.setAttribute('aria-pressed', String(savedWordWrap));
    });
  } catch (_) {
    // Word wrap remains available for this session when storage is unavailable.
  }

  /* ======================================================================
     Editor Updates, Line Numbers & Real-Time Metrics
     ====================================================================== */
  function updateSelectionMetric() {
    const selectionLength = Math.abs(editor.selectionEnd - editor.selectionStart);
    statSelWrap.style.display = selectionLength > 0 ? 'inline-flex' : 'none';
    if (selectionLength > 0) statSel.textContent = selectionLength.toLocaleString();
  }

  function updateEditorMetrics() {
    const val = editor.value;
    statChars.textContent = val.length.toLocaleString();
    updateSelectionMetric();

    if (val.length > MAX_METRIC_SCAN_CHARS) {
      statLines.textContent = 'Large';
      statWords.textContent = '—';
      lineGutter.hidden = true;
      lastRenderedLineCount = 0;
      lastActiveLine = 0;
      updateFindMatchesCount();
      return;
    }

    let lineCount = 1;
    let wordCount = 0;
    let inWord = false;
    const whitespace = /\s/;
    for (let index = 0; index < val.length; index += 1) {
      const character = val[index];
      if (character === '\n') lineCount += 1;
      if (whitespace.test(character)) {
        inWord = false;
      } else if (!inWord) {
        wordCount += 1;
        inWord = true;
      }
    }

    statLines.textContent = lineCount.toLocaleString();
    statWords.textContent = wordCount.toLocaleString();
    statChars.textContent = val.length.toLocaleString();

    const canRenderGutter = lineCount <= MAX_GUTTER_LINES;
    lineGutter.hidden = !canRenderGutter;
    if (canRenderGutter) {
      let activeLine = 1;
      const cursorPos = editor.selectionStart;
      for (let index = 0; index < cursorPos; index += 1) {
        if (val[index] === '\n') activeLine += 1;
      }
      if (lineCount !== lastRenderedLineCount || activeLine !== lastActiveLine) {
        let gutterHtml = '';
        for (let line = 1; line <= lineCount; line += 1) {
          gutterHtml += line === activeLine
            ? `<div class="current-line-num">${line}</div>`
            : `<div>${line}</div>`;
        }
        lineGutter.innerHTML = gutterHtml;
        lastRenderedLineCount = lineCount;
        lastActiveLine = activeLine;
      }
    } else {
      lastRenderedLineCount = 0;
      lastActiveLine = 0;
    }
    if (val.length <= MAX_FIND_COUNT_CHARS) updateFindMatchesCount();
  }

  // Sync gutter scroll with textarea scroll
  editor.addEventListener('scroll', () => {
    lineGutter.scrollTop = editor.scrollTop;
  });

  editor.addEventListener('input', () => {
    clearTimeout(metricsTimer);
    metricsTimer = setTimeout(updateEditorMetrics, 250);
    queueDraftSave();
  });

  editor.addEventListener('click', updateSelectionMetric);
  editor.addEventListener('keyup', updateSelectionMetric);
  editor.addEventListener('select', updateSelectionMetric);

  // Support Tab key indentation inside textarea
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      const text = editor.value;
      editor.value = text.substring(0, start) + '  ' + text.substring(end);
      editor.selectionStart = editor.selectionEnd = start + 2;
      queueDraftSave();
      updateEditorMetrics();
    }
  });

  function applyTextTransform(newText, toastMsg) {
    editor.focus();
    editor.value = newText;
    queueDraftSave();
    updateEditorMetrics();
    if (toastMsg) notify(toastMsg);
  }

  /* ======================================================================
     Find & Replace Logic
     ====================================================================== */
  function buildSearchRegex(globalFlag = true) {
    const query = findInput.value;
    if (!query) return null;
    const flags = (globalFlag ? 'g' : '') + (chkCaseSensitive.checked ? '' : 'i');
    try {
      if (chkRegex.checked) {
        return new RegExp(query, flags);
      }
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(escaped, flags);
    } catch (err) {
      return null;
    }
  }

  function updateFindMatchesCount() {
    const text = editor.value;
    if (text.length > MAX_FIND_COUNT_CHARS) {
      matchCounter.textContent = 'Not counted (large document)';
      return;
    }
    const regex = buildSearchRegex(true);
    if (!regex) {
      matchCounter.textContent = '0 matches';
      return;
    }
    let count = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      count += 1;
      if (match[0].length === 0) regex.lastIndex += 1;
    }
    matchCounter.textContent = `${count} ${count === 1 ? 'match' : 'matches'}`;
  }

  let findCountTimer = null;
  function scheduleFindCount() {
    clearTimeout(findCountTimer);
    findCountTimer = setTimeout(updateFindMatchesCount, 250);
  }
  findInput.addEventListener('input', scheduleFindCount);
  chkCaseSensitive.addEventListener('change', scheduleFindCount);
  chkRegex.addEventListener('change', scheduleFindCount);

  document.getElementById('btnFindNext').addEventListener('click', () => {
    if (!confirmLargeOperation('Find')) return;
    const regex = buildSearchRegex(true);
    if (!regex) {
      notify('Enter a valid search pattern', true);
      return;
    }
    const text = editor.value;
    regex.lastIndex = editor.selectionEnd || 0;
    let match = regex.exec(text);
    if (!match) {
      regex.lastIndex = 0;
      match = regex.exec(text);
    }
    if (match) {
      editor.focus();
      editor.setSelectionRange(match.index, match.index + match[0].length);
      updateEditorMetrics();
    } else {
      notify('No matches found', true);
    }
  });

  document.getElementById('btnReplaceAll').addEventListener('click', () => {
    if (!confirmLargeOperation('Replace All')) return;
    const regex = buildSearchRegex(true);
    if (!regex) {
      notify('Enter text to find first', true);
      return;
    }
    const text = editor.value;
    let count = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      count += 1;
      if (match[0].length === 0) regex.lastIndex += 1;
    }
    if (count === 0) {
      notify('0 matches found to replace', true);
      return;
    }
    const rep = replaceInput.value.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    const updated = text.replace(regex, rep);
    applyTextTransform(updated, `Replaced ${count} ${count === 1 ? 'occurrence' : 'occurrences'}`);
  });

  /* ======================================================================
     Line Slice & Affix Tools (Cut @ First/Last L/R, Insert Start/End)
     ====================================================================== */
  document.querySelectorAll('[data-cut]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!confirmLargeOperation('Line transform')) return;
      const delim = delimiterInput.value;
      if (!delim) {
        notify('Enter a delimiter character first', true);
        return;
      }
      const mode = btn.getAttribute('data-cut');
      const lines = editor.value.split('\n');
      const result = lines.map((line) => {
        if (mode === 'firstL') {
          const idx = line.indexOf(delim);
          return idx === -1 ? line : line.slice(0, idx);
        }
        if (mode === 'firstR') {
          const idx = line.indexOf(delim);
          return idx === -1 ? line : line.slice(idx + delim.length);
        }
        if (mode === 'lastL') {
          const idx = line.lastIndexOf(delim);
          return idx === -1 ? line : line.slice(0, idx);
        }
        if (mode === 'lastR') {
          const idx = line.lastIndexOf(delim);
          return idx === -1 ? line : line.slice(idx + delim.length);
        }
        return line;
      }).join('\n');

      const labels = {
        firstL: 'Cut @ First (Left)',
        firstR: 'Cut @ First (Right)',
        lastL: 'Cut @ Last (Left)',
        lastR: 'Cut @ Last (Right)'
      };
      applyTextTransform(result, `Applied ${labels[mode]}`);
    });
  });

  document.getElementById('btnInsertStart').addEventListener('click', () => {
    if (!confirmLargeOperation('Insert Prefix')) return;
    const affix = affixInput.value;
    const lines = editor.value.split('\n').map((l) => affix + l).join('\n');
    applyTextTransform(lines, 'Inserted prefix at start of each line');
  });

  document.getElementById('btnInsertEnd').addEventListener('click', () => {
    if (!confirmLargeOperation('Insert Suffix')) return;
    const affix = affixInput.value;
    const lines = editor.value.split('\n').map((l) => l + affix).join('\n');
    applyTextTransform(lines, 'Inserted suffix at end of each line');
  });

  /* ======================================================================
     List Split / Join Controls
     ====================================================================== */
  /* ======================================================================
     Formatters (JSON, XML, SQL) & Encoders
     ====================================================================== */
  function prettyPrintXml(xml) {
    const reg = /(>)(<)(\/*)/g;
    let formatted = '';
    xml = xml.replace(reg, '$1\n$2$3');
    let pad = 0;
    xml.split('\n').forEach((node) => {
      let indent = 0;
      if (node.match(/.+<\/\w[^>]*>$/)) {
        indent = 0;
      } else if (node.match(/^<\/\w/)) {
        if (pad !== 0) pad -= 1;
      } else if (node.match(/^<\w([^>]*[^/])?>.*$/)) {
        indent = 1;
      } else {
        indent = 0;
      }
      formatted += '  '.repeat(pad) + node.trim() + '\n';
      pad += indent;
    });
    return formatted.trim();
  }

  function prettyPrintSql(sql) {
    const keywords = [
      'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'INNER JOIN', 'LEFT JOIN',
      'RIGHT JOIN', 'FULL JOIN', 'JOIN', 'ON', 'GROUP BY', 'ORDER BY',
      'HAVING', 'LIMIT', 'OFFSET', 'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM'
    ];
    let out = sql.replace(/\s+/g, ' ').trim();
    keywords.forEach((kw) => {
      const rx = new RegExp(`\\b${kw}\\b`, 'gi');
      out = out.replace(rx, `\n${kw}`);
    });
    return out.replace(/^\n+/, '').replace(/,\s*/g, ',\n  ');
  }

  const fromList = (listToJoin) => (listToJoin.length == 0 && listToJoin[0] == '') ? '' : listToJoin.join('\n');

  const extractLists = () => {
    const text = editor.value;
    const lists3 = text.split(/\n{2,}/);
    return lists3.map(list => list.split('\n').filter(item => item.trim() !== '')).filter(list => list.length > 0)
  };

  const getUniqueItemsFromArrays = (arrays) => { 
    const flattenedArray = arrays.flat()
    const itemCounts = {}
    for (const item of flattenedArray) {
      itemCounts[item] = (itemCounts[item] || 0) + 1
    }
    const uniqueItems = Object.keys(itemCounts).filter(item => itemCounts[item] === 1)
    return uniqueItems
  };

  function suggestedSaveName() {
    if (docOriginIcon.dataset.origin === 'cache') return 'document.txt';
    const currentName = docTitle.textContent.trim();
    if (!currentName) return 'Untitled.txt';
    if (currentName === 'Untitled.txt') return currentName;
    const extension = currentName.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase();
    if (SAVE_FILE_TYPES.some((type) => type.extension === extension)) return currentName;
    const stem = extension ? currentName.slice(0, -(extension.length + 1)) : currentName;
    return `${stem}.txt`;
  }

  function openSaveAsFallback(suggestedName) {
    const extensionMatch = suggestedName.match(/\.([a-z0-9]{1,8})$/i);
    const extension = extensionMatch && SAVE_FILE_TYPES.some((type) => type.extension === extensionMatch[1].toLowerCase())
      ? extensionMatch[1].toLowerCase()
      : 'txt';
    saveFileName.value = suggestedName;
    saveFileType.value = extension;
    saveAsModal.classList.add('open');
    saveFileName.focus();
    saveFileName.select();
  }

  function downloadBlob(filename, mimeType) {
    const blob = new Blob([editor.value], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDocumentIdentity(filename, 'file');
    queueDraftSave();
    notify(`Downloaded ${filename}`);
  }

  async function openSaveAsDialog() {
    const suggestedName = suggestedSaveName();
    if (typeof window.showSaveFilePicker === 'function') {
      let fileHandle;
      try {
        fileHandle = await window.showSaveFilePicker({
          suggestedName,
          types: SAVE_FILE_TYPES.map((type) => ({
            description: type.description,
            accept: { [type.mime]: [`.${type.extension}`] }
          }))
        });
      } catch (error) {
        if (error.name === 'AbortError') return;
        console.warn('Native save picker unavailable; opening fallback dialog', error);
        openSaveAsFallback(suggestedName);
        return;
      }

      try {
        const writable = await fileHandle.createWritable();
        await writable.write(editor.value);
        await writable.close();
        setDocumentIdentity(fileHandle.name, 'file');
        queueDraftSave();
        notify(`Saved ${fileHandle.name}`);
      } catch (error) {
        notify(`Could not save file: ${error.message}`, true);
      }
      return;
    }

    openSaveAsFallback(suggestedName);
  }

  function closeSaveAsFallback() {
    saveAsModal.classList.remove('open');
  }

  function saveFallbackDownload() {
    if (!confirmLargeOperation('Save')) return;
    const format = SAVE_FILE_TYPES.find((type) => type.extension === saveFileType.value) || SAVE_FILE_TYPES[0];
    const requestedName = saveFileName.value.trim();
    const stem = (requestedName || 'document')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/\.[^.]+$/, '')
      .trim() || 'document';
    downloadBlob(`${stem}.${format.extension}`, format.mime);
    closeSaveAsFallback();
  }

  function copyToClipboard() {
    if (!confirmLargeOperation('Copy')) return;
    editor.select();
    try {
      document.execCommand('copy');
      notify('Copied buffer to clipboard');
    } catch (err) {
      notify('Unable to copy text', true);
    }
    window.getSelection().removeAllRanges();
    updateEditorMetrics();
  }

  /* ======================================================================
     Central Action Dispatcher
     ====================================================================== */
  const actions = {
    newDoc() {
      setDocumentIdentity();
      applyTextTransform('', 'Created empty buffer');
    },
    openFile() {
      hiddenFileInput.click();
    },
    saveAs() {
      void openSaveAsDialog();
    },
    undo() {
      editor.focus();
      document.execCommand('undo');
      updateEditorMetrics();
    },
    redo() {
      editor.focus();
      document.execCommand('redo');
      updateEditorMetrics();
    },
    copyAll: copyToClipboard,
    selectAll() {
      editor.focus();
      editor.select();
      updateEditorMetrics();
    },
    toggleWrap() {
      const shouldWrap = !editor.classList.contains('word-wrap');
      if (shouldWrap && editor.value.length >= LARGE_OPERATION_WARNING_CHARS && !window.confirm(
        'Word wrap on a large document can trigger a costly layout pass. Enable it anyway?'
      )) return;
      editor.classList.toggle('word-wrap', shouldWrap);
      const wrapped = shouldWrap;
      document.querySelectorAll('[data-action="toggleWrap"]').forEach((button) => {
        button.setAttribute('aria-pressed', String(wrapped));
      });
      try {
        localStorage.setItem('hte_word_wrap', String(wrapped));
      } catch (_) {
        // Session-only preference: storage unavailable, nothing to recover.
        void _;
      }
      notify(wrapped ? 'Soft Word Wrap Enabled' : 'Soft Word Wrap Disabled');
    },
    clearAll() {
      setDocumentIdentity();
      applyTextTransform('', 'Cleared editor buffer');
    },
    parseList() {
      const separator = listSepInput.value || ',';
      const items = editor.value.split(separator).map((item) => item.trim()).filter(Boolean);
      applyTextTransform(items.join('\n'), `Split into ${items.length} lines`);
    },
    joinList() {
      const separator = listSepInput.value || ',';
      const lines = editor.value.split('\n').map((line) => line.trim()).filter(Boolean);
      applyTextTransform(lines.join(`${separator} `), `Joined ${lines.length} lines`);
    },
    formatJson() {
      try {
        const parsed = JSON.parse(editor.value);
        applyTextTransform(JSON.stringify(parsed, null, 2), 'Formatted JSON');
      } catch (e) {
        notify('Invalid JSON: ' + e.message, true);
      }
    },
    minifyJson() {
      try {
        const parsed = JSON.parse(editor.value);
        applyTextTransform(JSON.stringify(parsed), 'Minified JSON');
      } catch (e) {
        notify('Invalid JSON: ' + e.message, true);
      }
    },
    formatXml() {
      if (!editor.value.trim()) return;
      applyTextTransform(prettyPrintXml(editor.value), 'Formatted XML / HTML');
    },
    stripXmlNs() {
      const cleaned = editor.value
        .replace(/\s+xmlns(:[a-zA-Z0-9_.-]+)?="[^"]*"/g, '')
        .replace(/<(\/?)[a-zA-Z0-9_.-]+:/g, '<$1');
      applyTextTransform(cleaned, 'Stripped XML namespaces & prefixes');
    },
    formatSql() {
      if (!editor.value.trim()) return;
      applyTextTransform(prettyPrintSql(editor.value), 'Formatted SQL query');
    },
    formatCss() {
      if (!window.vkbeautify || !vkbeautify.css) { notify('vkbeautify CSS support not available', true); return; }
      applyTextTransform(vkbeautify.css(editor.value, 2), 'Formatted CSS');
    },
    minifyXml() {
      if (!window.vkbeautify || !vkbeautify.xmlmin) { notify('vkbeautify XML minify not available', true); return; }
      applyTextTransform(vkbeautify.xmlmin(editor.value, false), 'Minified XML');
    },
    minifySql() {
      if (!window.vkbeautify || !vkbeautify.sqlmin) { notify('vkbeautify SQL minify not available', true); return; }
      applyTextTransform(vkbeautify.sqlmin(editor.value), 'Minified SQL');
    },
    minifyCss() {
      if (!window.vkbeautify || !vkbeautify.cssmin) { notify('vkbeautify CSS minify not available', true); return; }
      applyTextTransform(vkbeautify.cssmin(editor.value, false), 'Minified CSS');
    },
    b64Encode() {
      try {
        const encoded = btoa(unescape(encodeURIComponent(editor.value)));
        applyTextTransform(encoded, 'Encoded to Base64');
      } catch (e) {
        notify('Base64 encoding failed', true);
      }
    },
    b64Decode() {
      try {
        const decoded = decodeURIComponent(escape(atob(editor.value.trim())));
        applyTextTransform(decoded, 'Decoded from Base64');
      } catch (e) {
        notify('Invalid Base64 string', true);
      }
    },
    urlEncode() {
      applyTextTransform(encodeURIComponent(editor.value), 'URL Encoded');
    },
    urlDecode() {
      try {
        applyTextTransform(decodeURIComponent(editor.value), 'URL Decoded');
      } catch (e) {
        notify('Malformed URI sequence', true);
      }
    },
    toUpper() {
      applyTextTransform(editor.value.toUpperCase(), 'Converted to UPPERCASE');
    },
    toLower() {
      applyTextTransform(editor.value.toLowerCase(), 'Converted to lowercase');
    },
    toTitle() {
      const titled = editor.value.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
      applyTextTransform(titled, 'Converted to Title Case');
    },
    trimLines() {
      const trimmed = editor.value.split('\n').map((l) => l.trim()).join('\n');
      applyTextTransform(trimmed, 'Trimmed whitespace on all lines');
    },
    trimStartLines() {
      const trimmed = editor.value.split('\n').map((l) => l.trimStart()).join('\n');
      applyTextTransform(trimmed, 'Trimmed start of each line');
    },
    trimEndLines() {
      const trimmed = editor.value.split('\n').map((l) => l.trimEnd()).join('\n');
      applyTextTransform(trimmed, 'Trimmed end of each line');
    },
    dupicateLines() {
      const duplicated = editor.value.split('\n').map((l) => l + l).join('\n');
      applyTextTransform(duplicated, 'Duplicated each line');
    },
    distinctItemsFromLists() {
      const lists = extractLists();
      const distinct = getUniqueItemsFromArrays(lists);
      applyTextTransform(lists.map(list => fromList(list.filter(obj => distinct.includes(obj)))).join("\n\n"), 'Kept items that appear in one list');
    },
    getMatchingItemsFromLists() {
      const nonEmptyLists = extractLists();
      const commonStrings = nonEmptyLists.reduce((common, list) => list.filter(str => common.includes(str)), nonEmptyLists[0] || []);
      applyTextTransform(fromList(commonStrings), 'Kept items shared by the lists');
    },
    removeEmptyLines() {
      const filtered = editor.value.split('\n').filter((l) => l.trim().length > 0).join('\n');
      applyTextTransform(filtered, 'Removed empty lines');
    },
    singleLine() {
      const single = editor.value.replace(/\s*\n+\s*/g, ' ').trim();
      applyTextTransform(single, 'Collapsed to single line');
    },
    distinctLines() {
      const lines = editor.value.split('\n');
      const unique = Array.from(new Set(lines));
      const removed = lines.length - unique.length;
      applyTextTransform(unique.join('\n'), `Kept ${unique.length} unique lines (removed ${removed})`);
    },
    duplicatesOnly() {
      const lines = editor.value.split('\n');
      const counts = new Map();
      lines.forEach((l) => counts.set(l, (counts.get(l) || 0) + 1));
      const dupes = Array.from(counts.entries()).filter(([, c]) => c > 1).map(([l]) => l);
      applyTextTransform(dupes.join('\n'), `Found ${dupes.length} duplicate line(s)`);
    },
    sortAsc() {
      const sorted = editor.value.split('\n').sort((a, b) => a.localeCompare(b)).join('\n');
      applyTextTransform(sorted, 'Sorted lines A → Z');
    },
    sortDesc() {
      const sorted = editor.value.split('\n').sort((a, b) => b.localeCompare(a)).join('\n');
      applyTextTransform(sorted, 'Sorted lines Z → A');
    },
    reverseLines() {
      const reversed = editor.value.split('\n').reverse().join('\n');
      applyTextTransform(reversed, 'Reversed line order');
    },
  };

  function runAction(actionName) {
    if (!actions[actionName]) return;
    if (LARGE_DOCUMENT_ACTIONS.has(actionName) && !confirmLargeOperation(actionName)) return;
    try {
      actions[actionName]();
    } catch (error) {
      notify(`Action failed: ${error.message}`, true);
    }
  }

  // Bind all [data-action] buttons across menus, sidebar, and statusbar
  document.querySelectorAll('[data-action]').forEach((el) => {
    el.addEventListener('click', () => {
      const act = el.getAttribute('data-action');
      closeAllMenus();
      runAction(act);
    });
  });

  /* ======================================================================
     Dropdown Menus, Inspector Toggle, Window Traffic Lights & Speech
     ====================================================================== */
  function closeAllMenus() {
    document.querySelectorAll('.mac-menu.open').forEach((m) => m.classList.remove('open'));
    document.querySelectorAll('.menu-trigger[aria-expanded="true"], .mac-btn[aria-expanded="true"]').forEach((b) => {
      b.setAttribute('aria-expanded', 'false');
    });
  }

  document.querySelectorAll('[data-menu]').forEach((trigger) => {
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetId = trigger.getAttribute('data-menu');
      const menu = document.getElementById(targetId);
      const isOpen = menu.classList.contains('open');
      closeAllMenus();
      if (!isOpen) {
        menu.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        if (targetId === 'menuCache') void refreshSavedCacheList();
      }
    });
  });

  document.addEventListener('click', closeAllMenus);

  // Collapsible Inspector Sections
  document.querySelectorAll('.section-toggle').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      toggle.closest('.inspector-section').classList.toggle('closed');
    });
  });

  // Toggle Inspector Sidebar
  function toggleInspector() {
    const collapsed = inspectorSidebar.classList.toggle('collapsed');
    btnToggleInspector.setAttribute('aria-pressed', String(!collapsed));
  }

  btnToggleInspector.addEventListener('click', toggleInspector);

  // Quick Copy & Text-to-Speech
  document.getElementById('btnQuickCopy').addEventListener('click', copyToClipboard);

  const btnSpeak = document.getElementById('btnSpeak');
  btnSpeak.addEventListener('click', () => {
    if (!('speechSynthesis' in window)) {
      notify('Text-to-speech not supported in this browser', true);
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      isSpeaking = false;
      btnSpeak.setAttribute('aria-pressed', 'false');
      notify('Stopped speaking');
      return;
    }
    if (!confirmLargeOperation('Text-to-speech')) return;
    const text = editor.value.trim();
    if (!text) {
      notify('Nothing to speak', true);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onend = () => {
      isSpeaking = false;
      btnSpeak.setAttribute('aria-pressed', 'false');
    };
    isSpeaking = true;
    btnSpeak.setAttribute('aria-pressed', 'true');
    window.speechSynthesis.speak(utterance);
    notify('Reading buffer aloud…');
  });

  // Traffic light window actions (macOS window controls)
  document.getElementById('btnWindowClear')?.addEventListener('click', () => runAction('clearAll'));
  document.getElementById('btnWindowWrap')?.addEventListener('click', () => runAction('toggleWrap'));
  document.getElementById('btnWindowZoom')?.addEventListener('click', () => {
    const max = desktopStage?.classList.toggle('maximized');
    notify(max ? 'Full-bleed workspace mode' : 'Desktop window frame mode');
  });

  // VS Code Extension button
  document.getElementById('btnVSCodeExt')?.addEventListener('click', () => {
    const win = window.open('https://liukonen.dev/LineWrangler/', '_blank', 'noopener,noreferrer');
    if (win) win.opener = null;
  });

  // File Open & Drag-and-Drop
  function loadFileObject(file) {
    if (!file) return;
    if (file.size >= LARGE_FILE_WARNING_BYTES && !window.confirm(
      `This file is ${(file.size / (1024 * 1024)).toFixed(1)} MiB. Loading it into the editor requires the full text in browser memory. ` +
      'Large-file operations may use substantially more memory. Continue?'
    )) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setDocumentIdentity(file.name, 'file');
      applyTextTransform(ev.target.result, `Opened ${file.name}`);
    };
    reader.onerror = () => notify(`Could not read ${file.name}`, true);
    reader.readAsText(file);
  }

  hiddenFileInput.addEventListener('change', (e) => {
    loadFileObject(e.target.files[0]);
    e.target.value = '';
  });

  const appShell = document.getElementById('appShell');
  appShell.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropOverlay.classList.add('visible');
  });
  appShell.addEventListener('dragleave', (e) => {
    if (!appShell.contains(e.relatedTarget)) {
      dropOverlay.classList.remove('visible');
    }
  });
  appShell.addEventListener('drop', (e) => {
    e.preventDefault();
    dropOverlay.classList.remove('visible');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      loadFileObject(e.dataTransfer.files[0]);
    }
  });

  // About Sheet Modal
  document.getElementById('btnAbout').addEventListener('click', () => aboutModal.classList.add('open'));
  document.getElementById('btnCloseAbout').addEventListener('click', () => aboutModal.classList.remove('open'));
  aboutModal.addEventListener('click', (e) => {
    if (e.target === aboutModal) aboutModal.classList.remove('open');
  });

  document.getElementById('btnCancelSaveAs').addEventListener('click', closeSaveAsFallback);
  document.getElementById('btnConfirmSaveAs').addEventListener('click', saveFallbackDownload);
  saveAsModal.addEventListener('click', (event) => {
    if (event.target === saveAsModal) closeSaveAsFallback();
  });
  saveFileName.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveFallbackDownload();
    }
  });

  // Global Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    const editorFocused = document.activeElement === editor;

    if (mod && e.altKey && key === 'j') {
      e.preventDefault();
      runAction('formatJson');
    } else if (mod && e.altKey && key === 'x') {
      e.preventDefault();
      runAction('formatXml');
    } else if (mod && e.altKey && key === 'q') {
      e.preventDefault();
      runAction('formatSql');
    } else if (mod && e.altKey && key === 'z') {
      e.preventDefault();
      runAction('toggleWrap');
    } else if (mod && e.altKey && key === 'c') {
      e.preventDefault();
      runAction('copyAll');
    } else if (mod && e.shiftKey && key === 'backspace' && editorFocused) {
      e.preventDefault();
      runAction('clearAll');
    } else if (mod && key === 'n') {
      e.preventDefault();
      runAction('newDoc');
    } else if (mod && key === 'o') {
      e.preventDefault();
      runAction('openFile');
    } else if (mod && key === 's') {
      e.preventDefault();
      runAction('saveAs');
    } else if (mod && e.key === '\\') {
      e.preventDefault();
      toggleInspector();
    } else if (e.key === 'Escape') {
      closeAllMenus();
      aboutModal.classList.remove('open');
      closeSaveAsFallback();
    }
  });

  /* ======================================================================
     Initial Boot
     ====================================================================== */
  void (async () => {
    try {
      const pendingLegacyDraft = await migrateLegacyDrafts();
      const draft = await readStoredDocument('draft:current');
      if (draft) {
        editor.value = draft.text;
        const origin = draft.origin || (draft.name === 'Untitled.txt' ? 'untitled' : 'restored');
        setDocumentIdentity(draft.name || 'Restored.txt', origin, draft.slot || null);
        setDraftStatus('Restored saved draft');
      } else if (pendingLegacyDraft !== null) {
        editor.value = pendingLegacyDraft;
        setDocumentIdentity('Restored.txt', 'restored');
        setDraftStatus('Restored older draft');
      } else {
        editor.value = '';
        setDocumentIdentity();
        setDraftStatus('Draft not saved');
      }
    } catch (error) {
      console.warn('Browser draft storage unavailable', error);
      setDraftStatus('Autosave unavailable', true);
      try {
        const fallbackDraft = localStorage.getItem('hte_autosave');
        if (fallbackDraft !== null) {
          editor.value = fallbackDraft;
          setDocumentIdentity('Restored.txt', 'restored');
        } else {
          editor.value = '';
          setDocumentIdentity();
        }
      } catch (_) {
        editor.value = '';
        setDocumentIdentity();
      }
    }
    updateEditorMetrics();
  })();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && pendingDraft) void flushDraftSaves();
  });
  window.addEventListener('pagehide', () => {
    if (pendingDraft) void flushDraftSaves();
  });

  /* Font preference (default / geist / slop) — persisted to localStorage */
  const FONT_KEY = 'hte_editor_font';
  const fontOptions = [
    { btn: document.getElementById('btnFontDefault'), font: 'default' },
    { btn: document.getElementById('btnFontGeist'), font: 'geist' },
    { btn: document.getElementById('btnFontSlop'), font: 'slop' },
  ];

  function setActiveFontButton(font) {
    fontOptions.forEach((o) => {
      if (o.btn) {
        o.btn.setAttribute('aria-pressed', String(o.font === font));
      }
    });
  }

  function applyFont(font) {
    if (!editor) return;
    editor.dataset.editorFont = font;
    setActiveFontButton(font);
    try {
      localStorage.setItem(FONT_KEY, font);
    } catch (_) {
      // Session-only preference when storage is unavailable.
    }
  }

  // Initialize from saved preference on load
  try {
    const saved = localStorage.getItem(FONT_KEY);
    if (saved && ['default', 'geist', 'slop'].includes(saved)) {
      applyFont(saved);
    } else {
      applyFont('default');
    }
  } catch (_) {
    // Fall back to the default font when storage is unavailable.
    void _;
    applyFont('default');
  }

  fontOptions.forEach((o) => {
    if (o.btn) o.btn.addEventListener('click', () => applyFont(o.font));
  });

  if ('serviceWorker' in navigator) {
    const appScope = new URL('./', window.location.href).href;
    const controllerScript = navigator.serviceWorker.controller?.scriptURL;
    navigator.serviceWorker.getRegistrations()
      .then((registrations) => Promise.all(registrations
        .filter((registration) => registration.scope === appScope || [
          registration.active,
          registration.waiting,
          registration.installing
        ].some((worker) => worker && worker.scriptURL === controllerScript))
        .map((registration) => registration.unregister())))
      .catch((error) => console.warn('Service worker cleanup failed', error));
  }
})();
