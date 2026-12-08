import { editOverlay, readOverlays, saveOverlay } from './overlay-storage.js';
import { readShot } from './shot-state.js';
import { mountNamePlacement } from './name-placement.js';

const mounted = new WeakMap();
const fingerprints = new WeakMap();

async function fingerprint(blob) {
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function displayedImage({ root, preview, getPageId }) {
  const pageId = getPageId();
  if (root.hidden || preview.hidden || !pageId || !preview.complete || !preview.naturalWidth) return;
  return { pageId, src: preview.src };
}

function sameImage(context, image) {
  const current = displayedImage(context);
  return current?.pageId === image.pageId && current.src === image.src;
}

function displayFingerprint(preview, src) {
  const known = fingerprints.get(preview);
  if (known?.src === src) return known.hash;
  const hash = fetch(src).then(response => {
    if (!response.ok) throw new Error('Could not read the displayed storyboard image');
    return response.blob();
  }).then(fingerprint);
  fingerprints.set(preview, { src, hash });
  return hash;
}

async function storeCapture(context, capture, stillCurrent, editingId, signal) {
  const saved = await saveOverlay(capture, stillCurrent, editingId, signal);
  if (saved) await mounted.get(context.root)?.();
  return saved;
}

export async function commitNameOverlay(context, { pageId, image, panel, frame, blob, snapshot, stillCurrent }) {
  const displayed = displayedImage(context);
  if (displayed?.pageId !== pageId || !stillCurrent()) return false;
  const [imageHash, shownHash, png] = await Promise.all([
    fingerprint(image),
    displayFingerprint(context.preview, displayed.src),
    blob.arrayBuffer(),
  ]);
  if (imageHash !== shownHash) return false;
  return storeCapture(context, { pageId, panel, frame, imageHash, png, snapshot },
    () => stillCurrent() && sameImage(context, displayed));
}

export async function getOverlayTarget(context, record) {
  const displayed = displayedImage(context);
  if (!displayed || displayed.pageId !== record.pageId) return;
  const isCurrent = () => sameImage(context, displayed);
  const shownHash = await displayFingerprint(context.preview, displayed.src);
  if (shownHash !== record.imageHash || !isCurrent()) return;

  const { frame } = record;
  const { naturalWidth, naturalHeight } = context.preview;
  const left = Math.round(frame?.left * naturalWidth);
  const top = Math.round(frame?.top * naturalHeight);
  const width = Math.round(frame?.width * naturalWidth);
  const height = Math.round(frame?.height * naturalHeight);
  if (![left, top, width, height].every(Number.isSafeInteger)
      || left < 0 || top < 0 || width < 1 || height < 1
      || left + width > naturalWidth || top + height > naturalHeight) return;
  return { isCurrent, width, height };
}

export async function commitEditedOverlay(context, record, blob, snapshot, stillCurrent, signal) {
  const { pageId, panel, frame, imageHash, id } = record;
  if (!stillCurrent()) return false;
  // The preview in this tab can still show the old Blob after another tab replaces it.
  const stored = await context.readPageImage(pageId);
  if (!stored || await fingerprint(stored) !== imageHash || !stillCurrent()) return false;
  const png = await blob.arrayBuffer();
  return storeCapture(context, { pageId, panel, frame, imageHash, png, snapshot }, stillCurrent, id, signal);
}

function panelFrame(element, { left, top, width, height }) {
  Object.assign(element.style, {
    left: left * 100 + '%',
    top: top * 100 + '%',
    width: width * 100 + '%',
    height: height * 100 + '%',
  });
}

function applyAppearance(item, { opacity, panelOpacity = 100, hidden } = item.record) {
  item.node.style.opacity = String(opacity / 100);
  item.node.hidden = hidden;
  item.backing.style.opacity = String((100 - panelOpacity) / 100);
  item.backing.hidden = hidden || panelOpacity === 100;
}

export function mountNameOverlays(context, openEditor) {
  const { root, preview, actions, trigger } = context;
  if (mounted.has(root)) return;

  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('./name-overlays.css', import.meta.url).href;
  document.head.append(style);

  const layer = document.createElement('div');
  layer.id = 'koma-name-model-layer';
  layer.hidden = true;
  layer.setAttribute('aria-hidden', 'true');
  preview.after(layer);

  const showModels = document.createElement('button');
  showModels.id = 'koma-name-models';
  showModels.type = 'button';
  showModels.textContent = 'モデル表示';
  showModels.setAttribute('aria-haspopup', 'dialog');
  showModels.hidden = true;
  actions.prepend(showModels);

  const manage = document.createElement('dialog');
  manage.id = 'koma-name-model-dialog';
  manage.setAttribute('aria-labelledby', 'koma-name-model-title');
  manage.innerHTML = `
    <header>
      <h2 id="koma-name-model-title">コマのモデル</h2>
      <button type="button" autofocus>閉じる</button>
    </header>
    <div class="koma-model-list"></div>
    <p role="status"></p>
  `;
  const list = manage.querySelector('.koma-model-list');
  const status = manage.querySelector('[role=status]');
  const items = new Map();
  const placement = mountNamePlacement({
    actions, layer, panelFrame,
    items: () => [...items.values()],
    getTarget: item => getOverlayTarget(context, item.record),
    commit: (item, png, snapshot, isCurrent, signal) =>
      commitEditedOverlay(context, item.record, png, snapshot, isCurrent, signal),
  });
  manage.querySelector('button').addEventListener('click', () => manage.close());
  let modalVersion = 0;
  manage.addEventListener('close', () => {
    modalVersion += 1;
    list.replaceChildren();
    status.textContent = '';
    for (const item of items.values()) applyAppearance(item);
  });
  document.body.append(manage);

  let request = 0;
  let startingEdit = false;

  // Both elements share the image area. Express the contained image as a fraction
  // of that area so its overlay follows subpixel layout changes and page zoom.
  function resizeLayer() {
    if (!preview.naturalWidth || !preview.naturalHeight) return;
    const ratio = preview.naturalWidth / preview.naturalHeight;
    const { width: boxWidth, height: boxHeight } = preview.getBoundingClientRect();
    if (!boxWidth || !boxHeight) return;
    const width = Math.min(boxWidth, boxHeight * ratio);
    const height = width / ratio;
    panelFrame(layer, {
      left: (1 - width / boxWidth) / 2,
      top: (1 - height / boxHeight) / 2,
      width: width / boxWidth,
      height: height / boxHeight,
    });
  }

  function removeItem(item) {
    item.node.remove();
    item.backing.remove();
    URL.revokeObjectURL(item.url);
    items.delete(item.record.id);
  }

  function updateAvailability() {
    layer.hidden = items.size === 0;
    showModels.hidden = items.size === 0;
    placement.setAvailable(items.size > 0);
  }

  function clear() {
    placement.stop();
    for (const item of items.values()) removeItem(item);
    updateAvailability();
    if (manage.open) manage.close();
  }

  function showRecord(record) {
    const { frame } = record;
    const url = URL.createObjectURL(new Blob([record.png], { type: 'image/png' }));
    const node = document.createElement('img');
    node.alt = '';
    node.draggable = false;
    node.dataset.panel = String(record.panel);
    panelFrame(node, frame);

    // Cover the panel with the page's paper color. Preserve the outer rim of the source frame.
    const { naturalWidth, naturalHeight } = preview;
    const rim = Math.min(3, Math.min(frame.width * naturalWidth, frame.height * naturalHeight) * 0.05);
    const insetX = rim / naturalWidth;
    const insetY = rim / naturalHeight;
    const backing = document.createElement('div');
    backing.className = 'koma-panel-backing';
    backing.dataset.panel = node.dataset.panel;
    panelFrame(backing, {
      left: frame.left + insetX,
      top: frame.top + insetY,
      width: frame.width - 2 * insetX,
      height: frame.height - 2 * insetY,
    });
    const item = { record, node, backing, url };
    applyAppearance(item);
    node.src = url;
    items.set(record.id, item);
    layer.append(backing, node);
  }

  async function refresh() {
    const version = ++request;
    clear();
    const image = displayedImage(context);
    if (!image || !preview.naturalWidth) return;
    try {
      const records = await readOverlays(image.pageId);
      if (version !== request || !records.length || !sameImage(context, image)) return;
      const hash = await displayFingerprint(preview, image.src);
      if (version !== request || !sameImage(context, image)) return;
      for (const record of records) {
        if (record.imageHash === hash) showRecord(record);
      }
      resizeLayer();
      updateAvailability();
    } catch {
      // Normal page editing can continue when trial storage is unavailable.
      if (version === request) clear();
    }
  }

  function controlsFor(item) {
    const { record } = item;
    const title = 'コマ' + record.panel;
    const row = document.createElement('section');
    row.dataset.panel = String(record.panel);
    row.innerHTML = `
      <h3></h3>
      <p class="koma-model-legacy" hidden>以前に保存したモデルのポーズは復元できません。このコマで撮り直せます。</p>
      <div class="koma-blend-values"><output class="koma-model-opacity"></output><output class="koma-panel-opacity"></output></div>
      <input type="range" min="-100" max="100" step="1">
      <div class="koma-blend-scale" aria-hidden="true"><span>モデルを薄く</span><span>両方100%</span><span>絵を薄く</span></div>
      <p class="koma-model-hidden" hidden>非表示中は元の絵を100%で表示します。</p>
      <div class="koma-model-actions">
        <button type="button" data-edit></button>
        <button type="button" data-toggle></button>
        <button type="button" data-delete>削除</button>
      </div>
    `;
    row.querySelector('h3').textContent = title;
    const opacity = row.querySelector('input');
    const modelValue = row.querySelector('.koma-model-opacity');
    const panelValue = row.querySelector('.koma-panel-opacity');
    const edit = row.querySelector('[data-edit]');
    const legacy = row.querySelector('.koma-model-legacy');
    const snapshot = readShot(record.snapshot);
    edit.textContent = snapshot ? '編集' : '撮り直す';
    legacy.hidden = Boolean(snapshot);
    if (!snapshot) {
      legacy.id = 'koma-model-legacy-' + record.panel;
      edit.setAttribute('aria-describedby', legacy.id);
    }
    const toggle = row.querySelector('[data-toggle]');
    const hiddenNote = row.querySelector('.koma-model-hidden');
    const remove = row.querySelector('[data-delete]');
    opacity.setAttribute('aria-label', title + 'の不透明度');

    function showValues(blend) {
      modelValue.textContent = 'モデル ' + blend.opacity + '%';
      panelValue.textContent = '絵 ' + (blend.panelOpacity ?? 100) + '%';
      opacity.setAttribute('aria-valuetext', panelValue.textContent + '、' + modelValue.textContent);
    }

    function blendForSlider() {
      const position = opacity.valueAsNumber;
      return { opacity: 100 + Math.min(0, position), panelOpacity: 100 - Math.max(0, position) };
    }

    function syncControls() {
      const panelOpacity = record.panelOpacity ?? 100;
      opacity.value = String(panelOpacity < 100 ? 100 - panelOpacity : record.opacity - 100);
      showValues(record);
      toggle.textContent = record.hidden ? '再表示' : '非表示';
      hiddenNote.hidden = !record.hidden;
    }

    async function persist(patch) {
      for (const control of [opacity, edit, toggle, remove]) control.disabled = true;
      status.textContent = '';
      try {
        if (!await editOverlay(record, patch)) {
          void refresh();
          return;
        }
        if (!items.has(record.id)) return;
        if (patch) {
          Object.assign(record, patch);
          applyAppearance(item);
        } else {
          removeItem(item);
          row.remove();
          updateAvailability();
          if (!items.size) {
            manage.close();
            trigger.focus({ preventScroll: true });
          }
        }
      } catch {
        applyAppearance(item);
        status.textContent = '変更を保存できませんでした。もう一度お試しください。';
      } finally {
        syncControls();
        for (const control of [opacity, edit, toggle, remove]) control.disabled = false;
      }
    }

    edit.addEventListener('click', async () => {
      if (startingEdit) return;
      const version = modalVersion;
      const active = () => manage.open && version === modalVersion && items.has(record.id);
      startingEdit = true;
      edit.disabled = true;
      status.textContent = '撮影画面を開いています…';
      try {
        const opened = await openEditor(context, record, {
          trigger: showModels,
          beforeShow() {
            if (!active()) return false;
            manage.close();
            return true;
          },
        });
        if (!opened && active()) status.textContent = 'コマを開けませんでした。元のネーム画像を確認してください。';
      } catch {
        if (active()) status.textContent = '撮影画面を開けませんでした。もう一度お試しください。';
      } finally {
        startingEdit = false;
        edit.disabled = false;
      }
    });

    opacity.addEventListener('input', () => {
      const blend = blendForSlider();
      applyAppearance(item, { ...blend, hidden: record.hidden });
      showValues(blend);
    });
    opacity.addEventListener('change', () => { void persist(blendForSlider()); });
    toggle.addEventListener('click', () => { void persist({ hidden: !record.hidden }); });
    remove.addEventListener('click', () => {
      if (window.confirm(title + 'のモデルを削除しますか？')) void persist(null);
    });
    syncControls();
    return row;
  }

  showModels.addEventListener('click', () => {
    if (!items.size || manage.open) return;
    modalVersion += 1;
    status.textContent = '';
    list.replaceChildren(...Array.from(items.values(), controlsFor));
    manage.showModal();
  });
  const observer = new MutationObserver(() => { void refresh(); });
  observer.observe(root, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(preview, { attributes: true, attributeFilter: ['src', 'hidden'] });
  new ResizeObserver(resizeLayer).observe(preview);
  preview.addEventListener('load', () => { void refresh(); });
  mounted.set(root, refresh);
  void refresh();
}
