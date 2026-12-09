export function createPanelShelf(pageNumber, panel, ratio) {
  const shelf = document.createElement('section');
  shelf.id = 'koma-inline-stage';
  shelf.setAttribute('aria-labelledby', 'koma-inline-title');
  shelf.innerHTML = `
    <header><strong id="koma-inline-title"></strong><div class="koma-inline-actions">
      <button type="button" id="koma-inline-save">重ねて決定</button><button type="button" id="koma-inline-close">閉じる</button>
    </div></header>
  `;
  shelf.querySelector('strong').textContent = 'p' + pageNumber + '-' + panel + '　' + ratio.width + ':' + ratio.height;
  return shelf;
}

export function createBlendControl(appearance, preview) {
  const element = document.createElement('div');
  element.className = 'koma-inline-blend';
  element.innerHTML = `
    <output class="koma-model-opacity" for="koma-inline-blend"></output>
    <input id="koma-inline-blend" type="range" min="-100" max="100" step="1" aria-label="モデルとコマ絵の不透明度">
    <output class="koma-panel-opacity" for="koma-inline-blend"></output>
  `;
  const input = element.querySelector('input');
  const model = element.querySelector('.koma-model-opacity');
  const art = element.querySelector('.koma-panel-opacity');
  const initial = { opacity: appearance?.opacity ?? 100, panelOpacity: appearance?.panelOpacity ?? 100 };
  let value = initial;
  input.value = String(initial.panelOpacity < 100 ? 100 - initial.panelOpacity : initial.opacity - 100);

  function show() {
    model.textContent = 'モデル ' + value.opacity + '%';
    art.textContent = '絵 ' + value.panelOpacity + '%';
    input.setAttribute('aria-valuetext', model.textContent + '、' + art.textContent);
    preview(value);
  }
  input.addEventListener('input', () => {
    const position = input.valueAsNumber;
    value = { opacity: 100 + Math.min(0, position), panelOpacity: 100 - Math.max(0, position) };
    show();
  });
  show();
  return {
    element, input,
    get change() {
      if (value.opacity !== initial.opacity || value.panelOpacity !== initial.panelOpacity) return value;
    },
  };
}

export function openSavedAppearance({ pageNumber, panel, ratio, appearance, previewBlend, save, dismissed, isCurrent, trigger }) {
  const shelf = createPanelShelf(pageNumber, panel, ratio);
  const blend = createBlendControl(appearance, previewBlend);
  shelf.append(blend.element);
  shelf.insertAdjacentHTML('beforeend', `
    <p class="koma-inline-legacy">以前の保存からはポーズを復元できません。「表示・編集」の「撮り直す」から撮影できます。</p>
    <p id="koma-inline-status" role="status"></p>
  `);
  const saveButton = shelf.querySelector('#koma-inline-save');
  const status = shelf.querySelector('#koma-inline-status');
  const abort = new AbortController();
  const { signal } = abort;
  function close(refocus = false) {
    if (signal.aborted) return;
    const shouldFocus = refocus && isCurrent();
    abort.abort();
    shelf.remove();
    dismissed();
    if (shouldFocus) trigger?.focus({ preventScroll: true });
  }
  shelf.querySelector('#koma-inline-close').addEventListener('click', () => close(true));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(true); }, { signal });
  saveButton.addEventListener('click', async () => {
    saveButton.disabled = blend.input.disabled = true;
    try {
      if (await save({ blend: blend.change, signal })) close(true);
      else if (!signal.aborted) status.textContent = '元の画像やモデルが変わりました。開き直してください。';
    } catch {
      if (!signal.aborted) status.textContent = '保存できませんでした。元の保存は残っています。';
    } finally {
      saveButton.disabled = blend.input.disabled = false;
    }
  });
  document.body.append(shelf);
  return { close };
}
