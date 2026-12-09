import { detectPanelFrames, panelRatio, refinePanelFrame } from './panel-frames.js';

const content = [
  '<header class="picker-header">',
  '  <div><h1 id="picker-title">コマを選ぶ</h1><p id="picker-page"></p></div>',
  '  <button type="button" id="picker-close" autofocus>閉じる</button>',
  '</header>',
  '<div class="picker-stage">',
  '  <div class="picker-image-box" hidden>',
  '    <img alt="">',
  '    <div class="picker-candidates"></div>',
  '    <div class="picker-manual-frame" aria-hidden="true" hidden>',
  '      <span data-corner="nw"></span><span data-corner="ne"></span>',
  '      <span data-corner="sw"></span><span data-corner="se"></span>',
  '    </div>',
  '  </div>',
  '  <p id="picker-status" role="status">画像を読み込み中…</p>',
  '</div>',
  '<footer class="picker-controls">',
  '  <div class="picker-details">',
  '    <output id="picker-selection" aria-live="polite">コマを選択</output>',
  '    <label>コマ番号 <input id="picker-number" type="number" inputmode="numeric" min="1" max="9007199254740991" step="1" required disabled></label>',
  '  </div>',
  '  <div class="picker-guide">',
  '    <p id="picker-hint" hidden></p>',
  '    <button type="button" id="picker-redraw" hidden>枠を描き直す</button>',
  '  </div>',
  '  <div class="picker-actions">',
  '    <button type="button" id="picker-manual" aria-pressed="false" disabled>手で枠を合わせる</button>',
  '    <button type="button" id="picker-confirm" disabled>コマ内で調整</button>',
  '  </div>',
  '  <button type="button" id="picker-skip">番号・比率を手入力</button>',
  '</footer>',
].join('\n');

function loadStyles() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./panel-picker.css', import.meta.url).href;
  return new Promise((resolve, reject) => {
    link.onload = () => resolve(link);
    link.onerror = () => {
      link.remove();
      reject(new Error('Could not load panel picker stylesheet'));
    };
    document.head.append(link);
  });
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export async function selectPanel({ image: original, readFailed, pageNumber, isCurrent }) {
  const style = await loadStyles();
  if (!isCurrent() || document.getElementById('koma-panel-picker')) {
    style.remove();
    return null;
  }

  const dialog = document.createElement('dialog');
  dialog.id = 'koma-panel-picker';
  dialog.setAttribute('aria-labelledby', 'picker-title');
  dialog.innerHTML = content;
  const field = id => dialog.querySelector('#picker-' + id);
  const stage = dialog.querySelector('.picker-stage');
  const imageBox = stage.querySelector('.picker-image-box');
  const image = imageBox.querySelector('img');
  const candidates = imageBox.querySelector('.picker-candidates');
  const manualFrame = imageBox.querySelector('.picker-manual-frame');
  const number = field('number');
  const manualButton = field('manual');
  const confirm = field('confirm');
  const hint = field('hint');
  const status = field('status');
  const pageLabel = field('page');
  const source = original ? URL.createObjectURL(original) : undefined;
  const abort = new AbortController();
  const listen = (element, event, callback) => element.addEventListener(event, callback, { signal: abort.signal });

  let result = null;
  let frames = [];
  let activeFrame;
  let manual = false;
  let manualBox;
  let manualNumber = 1;
  let drag;
  let loaded = false;
  let selectionHint = '';

  function setHint(text) {
    hint.textContent = text;
    hint.hidden = !text;
  }

  function setBox(element, box) {
    const { naturalWidth: width, naturalHeight: height } = image;
    Object.assign(element.style, {
      left: box.left / width * 100 + '%',
      top: box.top / height * 100 + '%',
      width: (box.right - box.left) / width * 100 + '%',
      height: (box.bottom - box.top) / height * 100 + '%',
    });
  }

  function currentBox() {
    return manual ? manualBox : activeFrame?.box;
  }

  function currentNumber() {
    return manual ? manualNumber : activeFrame?.number ?? 1;
  }

  function updateSelection() {
    const box = currentBox();
    const selectedNumber = currentNumber();
    number.disabled = !box && !manual;
    confirm.disabled = !box;

    for (const frame of frames) {
      frame.button.textContent = frame.number;
      frame.button.setAttribute('aria-label', 'コマ' + frame.number);
      frame.button.setAttribute('aria-pressed', String(frame === activeFrame));
    }
    manualFrame.hidden = !manual || !box;
    field('redraw').hidden = manualFrame.hidden;
    if (manual && box) setBox(manualFrame, box);
    if (manual) setHint(box ? '枠を動かすか、角で調整できます。' : '画像をドラッグして枠を作ります。');
    if (box) {
      const { ratio, approximate } = panelRatio(box);
      field('selection').textContent = 'コマ' + selectedNumber + ' ・ '
        + (approximate ? '約 ' : '') + ratio.width + ':' + ratio.height;
    } else {
      field('selection').textContent = manual ? '枠をドラッグして作る' : 'コマを選択';
    }
  }

  function acceptNumber() {
    if (number.disabled) return false;
    const value = number.valueAsNumber;
    if (!Number.isSafeInteger(value) || value < 1) return false;
    if (manual) {
      manualNumber = value;
    } else if (activeFrame) {
      const existing = frames.find(frame => frame !== activeFrame && frame.number === value);
      if (existing) existing.number = activeFrame.number;
      activeFrame.number = value;
    }
    updateSelection();
    return true;
  }

  function toggleManual(next) {
    if (!loaded) return;
    manual = next;
    drag = undefined;
    candidates.hidden = manual;
    dialog.classList.toggle('picker-manual-mode', manual);
    imageBox.classList.toggle('picker-fitting', manual);
    manualButton.setAttribute('aria-pressed', String(manual));
    manualButton.textContent = manual ? '枠合わせを終了' : '手で枠を合わせる';
    if (manual) {
      manualBox = activeFrame?.box;
      manualNumber = activeFrame?.number ?? frames.length + 1;
    } else {
      setHint(selectionHint);
    }
    number.value = String(currentNumber());
    updateSelection();
  }

  function drawCandidates(boxes) {
    frames = boxes.map((box, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'picker-candidate';
      setBox(button, box);
      const frame = { box, number: index + 1, button, refined: false };
      listen(button, 'click', () => {
        if (!frame.refined) {
          frame.box = refinePanelFrame(image, frame.box);
          frame.refined = true;
          setBox(button, frame.box);
        }
        activeFrame = frame;
        number.value = String(frame.number);
        updateSelection();
      });
      candidates.append(button);
      return frame;
    });
    updateSelection();
  }

  function imagePoint(event) {
    const rect = imageBox.getBoundingClientRect();
    const { naturalWidth: width, naturalHeight: height } = image;
    return {
      x: Math.round(clamp((event.clientX - rect.left) / rect.width, 0, 1) * width),
      y: Math.round(clamp((event.clientY - rect.top) / rect.height, 0, 1) * height),
    };
  }

  function dragBox(point) {
    const { naturalWidth: width, naturalHeight: height } = image;
    const { anchor, start, corner, move } = drag;
    const minW = Math.min(6, width);
    const minH = Math.min(6, height);
    if (corner) {
      const box = { ...anchor };
      const dx = point.x - start.x;
      const dy = point.y - start.y;
      if (corner.endsWith('w')) box.left = clamp(anchor.left + dx, 0, anchor.right - minW);
      else box.right = clamp(anchor.right + dx, anchor.left + minW, width);
      if (corner.startsWith('n')) box.top = clamp(anchor.top + dy, 0, anchor.bottom - minH);
      else box.bottom = clamp(anchor.bottom + dy, anchor.top + minH, height);
      return box;
    }
    if (move) {
      const dx = clamp(point.x - start.x, -anchor.left, width - anchor.right);
      const dy = clamp(point.y - start.y, -anchor.top, height - anchor.bottom);
      return { left: anchor.left + dx, right: anchor.right + dx, top: anchor.top + dy, bottom: anchor.bottom + dy };
    }
    const box = {
      left: Math.min(start.x, point.x), right: Math.max(start.x, point.x),
      top: Math.min(start.y, point.y), bottom: Math.max(start.y, point.y),
    };
    if (box.right - box.left >= minW && box.bottom - box.top >= minH) return box;
  }

  function resizeImage() {
    if (!loaded) return;
    const scale = Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight);
    if (scale > 0) {
      imageBox.style.width = image.naturalWidth * scale + 'px';
      imageBox.style.height = image.naturalHeight * scale + 'px';
    }
  }

  async function showImage() {
    if (readFailed || !source) {
      pageLabel.textContent = 'p' + pageNumber;
      status.textContent = '保存した画像を読み込めませんでした。';
      return;
    }

    image.alt = 'p' + pageNumber + 'のネーム画像';
    image.src = source;
    try {
      await image.decode();
    } catch {
      if (!abort.signal.aborted) {
        pageLabel.textContent = 'p' + pageNumber;
        status.textContent = '画像を表示できませんでした。';
      }
      return;
    }
    if (abort.signal.aborted) return;
    loaded = true;
    imageBox.hidden = false;
    status.hidden = true;
    resizeImage();

    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (abort.signal.aborted) return;
    manualButton.disabled = false;
    try {
      const { boxes, ambiguousOrder } = detectPanelFrames(image);
      drawCandidates(boxes);
      pageLabel.textContent = 'p' + pageNumber + ' ｜ 検出' + boxes.length + 'コマ';
      if (boxes.length) {
        selectionHint = ambiguousOrder ? '読み順を確認し、必要なら番号を直してください。' : '枠をタップして選択できます。';
      } else {
        selectionHint = '手で枠を合わせるか手入力で進めます。';
      }
    } catch {
      pageLabel.textContent = 'p' + pageNumber + ' ｜ 画像を解析できませんでした';
      selectionHint = '手で枠を合わせるか手入力で進めます。';
    }
    setHint(selectionHint);
  }

  pageLabel.textContent = 'p' + pageNumber + ' ｜ 検出中…';
  listen(field('close'), 'click', () => dialog.close());
  listen(field('skip'), 'click', () => {
    result = undefined;
    dialog.close();
  });
  listen(manualButton, 'click', () => toggleManual(!manual));
  listen(field('redraw'), 'click', () => {
    manualBox = undefined;
    drag = undefined;
    updateSelection();
    manualButton.focus({ preventScroll: true });
  });
  listen(number, 'change', acceptNumber);
  listen(confirm, 'click', () => {
    const box = currentBox();
    if (!box) return;
    if (!acceptNumber()) {
      number.reportValidity();
      return;
    }
    const { naturalWidth: width, naturalHeight: height } = image;
    result = {
      panel: currentNumber(),
      ratio: panelRatio(box).ratio,
      frame: {
        left: box.left / width,
        top: box.top / height,
        width: (box.right - box.left) / width,
        height: (box.bottom - box.top) / height,
      },
    };
    dialog.close();
  });

  listen(imageBox, 'pointerdown', event => {
    if (!manual || drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const corner = event.target.dataset.corner;
    drag = {
      pointer: event.pointerId, start: imagePoint(event), anchor: manualBox,
      corner, move: event.target === manualFrame,
    };
    imageBox.setPointerCapture(event.pointerId);
  });
  listen(imageBox, 'pointermove', event => {
    if (event.pointerId !== drag?.pointer) return;
    const next = dragBox(imagePoint(event));
    if (next) {
      manualBox = next;
      updateSelection();
    }
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(imageBox, event, pointer => {
      if (pointer.pointerId === drag?.pointer) drag = undefined;
    });
  }

  const observer = new ResizeObserver(resizeImage);
  observer.observe(stage);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      abort.abort();
      observer.disconnect();
      if (source) URL.revokeObjectURL(source);
      dialog.remove();
      style.remove();
      resolve(result);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    void showImage();
  });
}
