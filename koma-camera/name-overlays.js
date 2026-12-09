import { editOverlay, readOverlays, saveOverlay } from './overlay-storage.js';
import { readSceneShot } from './shot-state.js';
import { openSavedAppearance } from './panel-controls.js';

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

async function storeCapture(context, capture, stillCurrent, editingId, signal, blend) {
  const saved = await saveOverlay(capture, stillCurrent, editingId, signal, blend);
  if (saved) await mounted.get(context.root)?.refresh();
  return saved;
}

export function openInlineShot(context, options) {
  return mounted.get(context.root)?.openStage(options);
}

function panelFrame(element, { left, top, width, height }) {
  Object.assign(element.style, {
    left: left * 100 + '%',
    top: top * 100 + '%',
    width: width * 100 + '%',
    height: height * 100 + '%',
  });
}

function applyAppearance(item, { opacity, panelOpacity = 100, hidden, breakout = item.record.breakout } = item.record) {
  const visible = !hidden && !item.drafting;
  item.node.style.opacity = String(opacity / 100);
  item.node.hidden = !visible || Boolean(item.outside && breakout);
  if (item.outside) {
    item.outside.style.opacity = String(opacity / 100);
    item.outside.hidden = !visible || !breakout;
  }
  if (item.ground) {
    item.ground.style.opacity = String(opacity * 0.55 / 100);
    item.ground.hidden = !visible;
  }
  applyArtOpacity(item.backing, visible ? panelOpacity : 100);
}

function applyArtOpacity(backing, opacity) {
  backing.style.opacity = String((100 - opacity) / 100);
  backing.hidden = opacity === 100;
}

function makePanelBacking(frame, { width, height }) {
  // Cover only the interior with the page's paper color, leaving the outer rule visible.
  const rim = Math.min(3, Math.min(frame.width * width, frame.height * height) * 0.05);
  const insetX = rim / width;
  const insetY = rim / height;
  const backing = document.createElement('div');
  backing.className = 'koma-panel-backing';
  panelFrame(backing, {
    left: frame.left + insetX,
    top: frame.top + insetY,
    width: frame.width - 2 * insetX,
    height: frame.height - 2 * insetY,
  });
  return backing;
}

export function mountNameOverlays(context) {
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
  showModels.textContent = '表示・編集';
  showModels.setAttribute('aria-haspopup', 'dialog');
  showModels.hidden = true;
  actions.classList.add('koma-name-actions');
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
  manage.querySelector('button').addEventListener('click', () => manage.close());
  let modalVersion = 0;
  manage.addEventListener('close', () => {
    modalVersion += 1;
    list.replaceChildren();
    status.textContent = '';
  });
  document.body.append(manage);

  let request = 0;
  let startingEdit = false;
  let editingStage;
  let stageVersion = 0;

  function stopStage() {
    stageVersion += 1;
    editingStage?.close();
  }

  async function openStage({ pageId, panel, ratio, frame, beforeShow, trigger: launcher = trigger,
    isCurrent = () => true, editingRecord, retake = false }) {
    stopStage();
    const version = stageVersion;
    const image = displayedImage(context);
    if (image?.pageId !== pageId || !isCurrent()) return false;
    const current = () => version === stageVersion && isCurrent() && sameImage(context, image);
    const imageHash = await displayFingerprint(preview, image.src);
    if (!current()) return false;
    const item = [...items.values()].find(({ record }) => record.pageId === pageId && record.panel === panel && record.imageHash === imageHash);
    if (editingRecord && item?.record.id !== editingRecord.id) return false;
    const previous = retake ? undefined : readSceneShot(item?.record.snapshot);
    const appearanceOnly = Boolean(editingRecord && !previous && !retake);
    const pictureSize = { width: preview.naturalWidth, height: preview.naturalHeight };
    const storedRatio = previous?.ratio;
    if (!ratio && !storedRatio) {
      const { panelRatio } = await import('./panel-frames.js');
      ratio = panelRatio({
        left: 0, top: 0, right: Math.round(frame.width * pictureSize.width), bottom: Math.round(frame.height * pictureSize.height),
      }).ratio;
    }
    const openPanel = appearanceOnly ? openSavedAppearance : (await import('./panel-stage.js')).openPanelStage;
    if (!current() || (beforeShow && !beforeShow())) return false;
    const draftBacking = appearanceOnly ? undefined : makePanelBacking(frame, pictureSize);
    if (draftBacking) {
      draftBacking.dataset.draftPanel = String(panel);
      layer.append(draftBacking);
      if (item) {
        item.drafting = true;
        applyAppearance(item);
      }
    }
    layer.hidden = false;
    layer.removeAttribute('aria-hidden');
    resizeLayer();
    function restoreAppearance() {
      draftBacking?.remove();
      layer.setAttribute('aria-hidden', 'true');
      if (item) {
        item.drafting = false;
        applyAppearance(item);
      }
      updateAvailability();
    }
    try {
      editingStage = openPanel({
        layer, panelFrame, frame, ratio: ratio ?? storedRatio, panel, pageNumber: context.getPageNumber(),
        pictureSize, previous, breakout: Boolean(item?.record.breakout),
        appearance: item?.record, isCurrent: current, trigger: launcher,
        canReuseRasters: previous && Object.keys(frame).every(side => frame[side] === item.record.frame[side]),
        previewBlend(blend) {
          if (draftBacking) applyArtOpacity(draftBacking, blend.panelOpacity);
          else applyAppearance(item, { ...item.record, ...blend });
        },
        dismissed() {
          editingStage = undefined;
          restoreAppearance();
        },
        async save({ rasters, state, blend, signal }) {
          // This tab may still display the previous Blob after another tab replaced it.
          const stillCurrent = () => current() && !signal.aborted;
          const stored = await context.readPageImage(pageId);
          if (!stored || await fingerprint(stored) !== imageHash || !stillCurrent()) return false;
          if (!rasters) {
            const saved = await editOverlay(item.record, blend ?? {}, { stillCurrent, signal });
            if (saved && blend) Object.assign(item.record, blend);
            return saved;
          }
          const [png, floorPng, outsidePng] = await Promise.all([
            rasters.model.arrayBuffer(), rasters.ground.arrayBuffer(), rasters.outside.arrayBuffer(),
          ]);
          const saved = await storeCapture(context, { pageId, panel, frame, imageHash, snapshot: structuredClone(state),
            png, floorPng, outsidePng }, stillCurrent, item?.record.id, signal, blend);
          if (saved && sameImage(context, image)) launcher?.focus({ preventScroll: true });
          return saved;
        },
      });
      return true;
    } catch (error) {
      restoreAppearance();
      throw error;
    }
  }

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
    for (const node of [item.node, item.ground, item.outside]) {
      if (!node) continue;
      URL.revokeObjectURL(node.src);
      node.remove();
    }
    item.backing.remove();
    items.delete(item.record.id);
  }

  function updateAvailability() {
    layer.hidden = items.size === 0 && !editingStage;
    showModels.hidden = items.size === 0;
  }

  function clear() {
    stopStage();
    for (const item of items.values()) removeItem(item);
    updateAvailability();
    if (manage.open) manage.close();
  }

  function panelImage(bytes, frame, className) {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.className = className;
    image.src = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
    panelFrame(image, frame);
    return image;
  }

  function showRecord(record) {
    const { frame } = record;
    const node = panelImage(record.png, frame, 'koma-panel-figure');
    node.dataset.panel = String(record.panel);
    const ground = record.floorPng && panelImage(record.floorPng, frame, 'koma-panel-ground');
    const outside = record.outsidePng && panelImage(record.outsidePng, { left: 0, top: 0, width: 1, height: 1 }, 'koma-panel-outside');
    if (ground) ground.dataset.groundPanel = String(record.panel);
    if (outside) outside.dataset.outsidePanel = String(record.panel);

    const backing = makePanelBacking(frame, { width: preview.naturalWidth, height: preview.naturalHeight });
    backing.dataset.panel = node.dataset.panel;
    const item = { record, node, backing, ground, outside };
    applyAppearance(item);
    items.set(record.id, item);
    layer.append(backing);
    if (ground) layer.append(ground);
    layer.append(node);
    if (outside) layer.append(outside);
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
      <p class="koma-model-hidden" hidden>非表示中は元の絵を100%で表示します。</p>
      <div class="koma-model-actions">
        <button type="button" data-edit>編集</button>
        <button type="button" data-retake hidden>撮り直す</button>
        <button type="button" data-toggle></button>
        <button type="button" data-breakout aria-pressed="false" hidden>ぶち抜き</button>
        <button type="button" data-delete>削除</button>
      </div>
    `;
    row.querySelector('h3').textContent = title;
    const edit = row.querySelector('[data-edit]');
    const retake = row.querySelector('[data-retake]');
    const legacy = row.querySelector('.koma-model-legacy');
    const snapshot = readSceneShot(record.snapshot);
    legacy.hidden = retake.hidden = Boolean(snapshot);
    if (!snapshot) {
      legacy.id = 'koma-model-legacy-' + record.panel;
      edit.setAttribute('aria-describedby', legacy.id);
    }
    const toggle = row.querySelector('[data-toggle]');
    const breakout = row.querySelector('[data-breakout]');
    breakout.hidden = !item.outside;
    const hiddenNote = row.querySelector('.koma-model-hidden');
    const remove = row.querySelector('[data-delete]');
    function syncControls() {
      toggle.textContent = record.hidden ? '再表示' : '非表示';
      hiddenNote.hidden = !record.hidden;
      breakout.setAttribute('aria-pressed', String(Boolean(record.breakout)));
    }

    const buttons = [edit, retake, toggle, breakout, remove];
    async function persist(patch) {
      for (const control of buttons) control.disabled = true;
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
        for (const control of buttons) control.disabled = false;
      }
    }

    async function editPanel(button, retaking = false) {
      if (startingEdit) return;
      const version = modalVersion;
      const active = () => manage.open && version === modalVersion && items.has(record.id);
      startingEdit = true;
      button.disabled = true;
      status.textContent = 'コマを開いています…';
      try {
        const opened = await openStage({
          ...record, editingRecord: record, retake: retaking, trigger: showModels,
          beforeShow() {
            if (!active()) return false;
            manage.close();
            return true;
          },
        });
        if (!opened && active()) status.textContent = 'コマを開けませんでした。元のネーム画像を確認してください。';
      } catch {
        if (active()) status.textContent = 'コマを開けませんでした。もう一度お試しください。';
      } finally {
        startingEdit = false;
        button.disabled = false;
      }
    }

    edit.addEventListener('click', () => { void editPanel(edit); });
    retake.addEventListener('click', () => { void editPanel(retake, true); });
    toggle.addEventListener('click', () => { void persist({ hidden: !record.hidden }); });
    breakout.addEventListener('click', () => { void persist({ breakout: !record.breakout }); });
    remove.addEventListener('click', () => {
      if (window.confirm(title + 'のモデルを削除しますか？')) void persist(null);
    });
    syncControls();
    return row;
  }

  actions.addEventListener('click', stopStage, { capture: true });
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
  mounted.set(root, { refresh, openStage });
  void refresh();
}
