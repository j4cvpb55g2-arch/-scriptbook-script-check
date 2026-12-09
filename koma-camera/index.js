import {
  cameraLimits, defaultCamera, defaultRatio, limitNumber, parseRatio, pinchCamera, pngSize, ratioText,
} from './camera.js';
import { changePoseAngles, layOutPosePoints, poseAxes, poseParts, poseTicket } from './pose.js';
import { createScene, presets } from './scene.js';
import { createRatioStore } from './storage.js';
import { snapshotShot } from './shot-state.js';

const personPosition = { min: -5.5, max: 5.5, step: 0.01 };
const wallPosition = { min: -5.8, max: -1.2, step: 0.1 };

const content = `
  <header class="koma-header">
    <div class="koma-title"><h1 id="koma-title">コマ撮影</h1><span id="koma-shot"></span></div>
    <div class="koma-header-actions">
      <button type="button" id="koma-apply-model" aria-describedby="koma-overlay-help" disabled>重ねて決定</button>
      <button type="button" id="koma-close" autofocus>閉じる</button>
    </div>
  </header>
  <form id="koma-frame-form" class="koma-frame-form">
    <label>コマ番号 <input id="koma-panel" value="1" type="number" inputmode="numeric" min="1" step="1" required></label>
    <label>比率（幅:高さ） <input id="koma-ratio" type="text" value="4:3" autocapitalize="off" spellcheck="false" required></label>
    <button type="submit">反映</button>
  </form>
  <div class="koma-modes" role="group" aria-label="操作の切り替え">
    <button type="button" data-mode="camera" aria-pressed="true" aria-controls="koma-camera-controls">カメラ</button>
    <button type="button" data-mode="person" aria-pressed="false" aria-controls="koma-person-controls">人物</button>
    <button type="button" data-mode="pose" aria-pressed="false" aria-controls="koma-pose-controls">ポーズ</button>
  </div>
  <div class="koma-monitor">
    <section id="koma-camera-controls" class="koma-camera-numbers" aria-label="撮影用カメラ">
      <label>方位 ° <input id="koma-azimuth" type="number" inputmode="text"></label>
      <label>高さ ° <input id="koma-elevation" type="number" inputmode="text"></label>
      <label>距離 m <input id="koma-distance" type="number" inputmode="decimal"></label>
      <label>画角 ° <input id="koma-fov" type="number" inputmode="decimal"></label>
      <label>横ずれ% <input id="koma-shift-x" type="number" inputmode="text" aria-label="横ずらし (%)"></label>
      <label>縦ずれ% <input id="koma-shift-y" type="number" inputmode="text" aria-label="縦ずらし (%)"></label>
    </section>
    <div class="koma-finder-space">
      <div class="koma-finder">
        <canvas aria-label="コマのファインダー"></canvas>
      </div>
      <div id="koma-pose-overlay" hidden></div>
      <p id="koma-graphics-error" hidden>このブラウザでは3Dを描画できません。</p>
    </div>
    <div class="koma-monitor-label"><span id="koma-mode-hint"></span><output id="koma-png-size"></output></div>
  </div>
  <div class="koma-controls" hidden>
    <section id="koma-person-controls" aria-label="人物" hidden>
      <div class="koma-person-identity">
        <label>名前 <input id="koma-person-name" value="人形" maxlength="40" type="text"></label>
        <label>体型 <select id="koma-person-body"><option value="adult">大人</option><option value="child">子ども</option></select></label>
      </div>
      <div class="koma-person-position">
        <label>床 X (m) <input id="koma-person-x" type="number" inputmode="decimal"></label>
        <label>床 Z (m) <input id="koma-person-z" type="number" inputmode="decimal"></label>
        <label>向き (°) <input id="koma-person-yaw" type="number" inputmode="decimal"></label>
      </div>
      <details>
        <summary>部屋</summary>
        <div class="koma-walls">
          <label>壁の数 <select id="koma-wall-count"><option value="1">1面</option><option value="2" selected>2面</option></select></label>
          <label>奥壁 Z (m) <input id="koma-wall-back" type="number" inputmode="decimal"></label>
          <label id="koma-side-wall-label">左壁 X (m) <input id="koma-wall-side" type="number" inputmode="decimal"></label>
        </div>
      </details>
    </section>
    <section id="koma-pose-controls" aria-label="ポーズ" hidden>
      <div class="koma-pose-choices">
        <label>プリセット <select id="koma-preset"></select></label>
        <label>調整する部位 <select id="koma-pose-part"><option value="">未選択</option></select></label>
      </div>
      <div id="koma-pose-angles" class="koma-pose-angles" role="group" aria-label="ポーズの角度調整">
        <label><span id="koma-pose-axis-first">前後 (°)</span><input id="koma-pose-angle-first" type="number" inputmode="text" disabled></label>
        <label><span id="koma-pose-axis-second">左右 (°)</span><input id="koma-pose-angle-second" type="number" inputmode="text" disabled></label>
        <label hidden><span id="koma-pose-axis-third">ひねり (°)</span><input id="koma-pose-angle-third" type="number" inputmode="text" disabled></label>
        <button type="button" id="koma-pose-reset" disabled>部位を戻す</button>
      </div>
    </section>
  </div>
  <footer class="koma-footer">
    <div class="koma-export">
      <button type="button" id="koma-copy">注文票をコピー</button>
      <button type="button" id="koma-prepare">PNGを作成</button>
      <button type="button" id="koma-share" disabled>共有</button>
      <a id="koma-download" class="koma-download" hidden>PNGを保存</a>
    </div>
    <textarea id="koma-manual-copy" aria-label="注文票" rows="5" readonly hidden></textarea>
    <div class="koma-footer-detail">
      <div class="koma-feedback">
        <p id="koma-status" role="status" aria-live="polite"></p>
        <p id="koma-overlay-help" hidden>重ねるにはコマ枠を選び直してください。</p>
      </div>
      <button type="button" id="koma-reset-placement" hidden>配置を戻す</button>
      <button type="button" id="koma-erase">コマ比率の記憶を消す</button>
    </div>
  </footer>
`;

const hints = {
  camera: '1本指で回転・2本指で移動／ズーム',
  person: 'ファインダーをドラッグして足元を動かす',
  pose: '作業ビュー・出力は撮影用',
};

function loadStyles() {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('./camera.css', import.meta.url).href;
  return new Promise((resolve, reject) => {
    style.addEventListener('load', () => resolve(style), { once: true });
    style.addEventListener('error', () => {
      style.remove();
      reject(new Error('Could not load camera stylesheet'));
    }, { once: true });
    document.head.append(style);
  });
}

function ticket(pageNumber, { panel, ratio, camera, subject, placement }) {
  const body = subject.body === 'child' ? '子ども' : '大人';
  const name = subject.name.trim().replace(/\s+/g, ' ') || '人形';
  const adjustment = poseTicket(subject.poseEdits, presets[subject.pose]);
  const lines = [
    '【コマ撮影】p' + pageNumber + '-' + panel,
    'コマの比率：' + ratioText(ratio),
    'カメラ：方位' + camera.azimuth.toFixed(1) + '°／高さ' + camera.elevation.toFixed(1)
      + '°／距離' + camera.distance.toFixed(2) + 'm／画角' + camera.fov.toFixed(1)
      + '°／ずらし 横' + camera.shiftX.toFixed(1) + '%・縦' + camera.shiftY.toFixed(1) + '%',
    '人物：' + name + '（' + body + '）、位置 X' + subject.x.toFixed(2) + 'm・Z' + subject.z.toFixed(2)
      + 'm、向き' + subject.yaw.toFixed(1) + '°、ポーズ ' + subject.pose,
  ];
  if (adjustment) lines.push('ポーズ調整（曲げは実角・ほかは差分）：' + adjustment);
  if (placement?.right || placement?.up) {
    lines.push('モデルの配置：右 ' + placement.right.toFixed(5) + 'm・上 ' + placement.up.toFixed(5) + 'm');
  }
  return lines.join('\n');
}

export async function openKomaCamera({ pageId, pageNumber, trigger, isCurrent, selection, saveModel, resume, poseLayer }) {
  if (document.getElementById('koma-camera')) return;
  const style = await loadStyles();
  if (!isCurrent() || document.getElementById('koma-camera') || (resume && !resume.beforeShow())) {
    style.remove();
    return;
  }

  const dialog = document.createElement('dialog');
  dialog.id = 'koma-camera';
  dialog.setAttribute('aria-labelledby', 'koma-title');
  dialog.innerHTML = content;
  const byId = id => dialog.querySelector('#koma-' + id);
  const abort = new AbortController();
  const listen = (element, name, handler) => element.addEventListener(name, handler, { signal: abort.signal });
  const form = byId('frame-form');
  const panelField = byId('panel');
  const ratioField = byId('ratio');
  const finderSpace = dialog.querySelector('.koma-finder-space');
  const finder = dialog.querySelector('.koma-finder');
  const canvas = finder.querySelector('canvas');
  const controls = dialog.querySelector('.koma-controls');
  const poseOverlay = byId('pose-overlay');
  const posePicker = byId('preset');
  const posePartPicker = byId('pose-part');
  const poseReset = byId('pose-reset');
  const poseAngles = byId('pose-angles');
  const poseFields = ['first', 'second', 'third'].map(suffix => ({
    input: byId('pose-angle-' + suffix),
    label: byId('pose-axis-' + suffix),
  }));
  const posePoints = new Map();
  const shareButton = byId('share');
  const prepareButton = byId('prepare');
  const applyButton = byId('apply-model');
  const overlayHelp = byId('overlay-help');
  const download = byId('download');
  const eraseButton = byId('erase');
  const placementReset = byId('reset-placement');
  const manualCopy = byId('manual-copy');
  const message = text => { byId('status').textContent = text; };

  const snapshot = poseLayer ? { subject: poseLayer.subject, camera: defaultCamera } : resume?.snapshot;
  const restored = snapshot && Object.hasOwn(presets, snapshot.subject.pose) ? snapshot : undefined;
  const state = {
    panel: 1,
    ratio: defaultRatio,
    camera: { ...(restored?.camera ?? defaultCamera) },
    subject: restored
      ? structuredClone(restored.subject)
      : { name: '人形', body: 'adult', x: 0, z: 0, yaw: 0, pose: '立つ', poseEdits: {} },
    room: { wallCount: 2, back: -3.6, side: -3.6 },
    placement: restored?.placement ? { ...restored.placement } : undefined,
  };
  if (resume) {
    byId('title').textContent = restored ? 'モデル編集' : '撮り直し';
    panelField.readOnly = true;
    ratioField.readOnly = true;
    form.querySelector('button').hidden = true;
    eraseButton.hidden = true;
  }
  if (poseLayer) {
    dialog.classList.add('koma-pose-layer');
    byId('title').textContent = 'ポーズ';
    applyButton.textContent = '反映';
    applyButton.removeAttribute('aria-describedby');
    form.hidden = true;
    dialog.querySelector('.koma-modes').hidden = true;
    dialog.querySelector('.koma-export').hidden = true;
    byId('png-size').hidden = true;
    eraseButton.hidden = true;
    listen(poseLayer.signal, 'abort', () => dialog.close());
  }
  const ratios = createRatioStore(new URL('./', document.baseURI).pathname);
  const pendingSaves = new Set();
  const pointers = new Map();
  let readVersion = 0;
  let exportVersion = 0;
  let mode = 'camera';
  let poseCamera;
  let selectedPart = '';
  let poseDrag;
  let preparing = false;
  let applyingModel = false;
  let contextLost = false;
  let erasing = false;
  let prepared;
  let blobUrl;
  let gesture;
  let pinchOrigin;
  let view;
  let observer;
  let frameRequest = 0;

  function removeDownload() {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = undefined;
    download.removeAttribute('href');
    download.hidden = true;
  }

  function markChanged() {
    exportVersion += 1;
    prepared = undefined;
    shareButton.disabled = true;
    shareButton.hidden = false;
    removeDownload();
    queueRender();
  }

  function previewCamera() {
    return poseCamera ?? state.camera;
  }

  function queueRender() {
    if (!view || frameRequest || abort.signal.aborted) return;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = 0;
      view.render(state, mode === 'pose' ? selectedPart : undefined, previewCamera());
      if (mode === 'pose') updatePosePoints();
    });
  }

  function updatePosePoints() {
    const canvasRect = canvas.getBoundingClientRect();
    const box = finderSpace.getBoundingClientRect();
    const anchors = {};
    for (const [name, point] of Object.entries(view.posePoints())) {
      anchors[name] = {
        x: canvasRect.left - box.left + point.x * canvasRect.width,
        y: canvasRect.top - box.top + point.y * canvasRect.height,
      };
    }
    const positions = layOutPosePoints(anchors, box.width, box.height);
    for (const [name, { button, line }] of posePoints) {
      const position = positions[name];
      button.hidden = !position;
      line.hidden = true;
      if (!position) continue;
      button.style.left = position.x + 'px';
      button.style.top = position.y + 'px';
      const anchor = anchors[name];
      const dx = position.x - anchor.x;
      const dy = position.y - anchor.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 11) {
        line.hidden = false;
        line.style.left = anchor.x + 'px';
        line.style.top = anchor.y + 'px';
        line.style.width = distance + 'px';
        line.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
      }
    }
  }

  function updatePoseFields() {
    const axes = selectedPart ? poseAxes(selectedPart, presets[state.subject.pose]) : [];
    const angles = state.subject.poseEdits[selectedPart];
    poseAngles.classList.toggle('koma-pose-angles-with-twist', axes.length === 3);
    poseFields.forEach(({ label, input }, index) => {
      const axis = axes[index];
      label.textContent = (axis?.label ?? (index === 0 ? '前後' : '左右')) + ' (°)';
      input.disabled = !axis;
      input.parentElement.hidden = index === 2 && !axis;
      input.parentElement.style.visibility = selectedPart && !axis ? 'hidden' : '';
      input.value = axis ? (angles?.[axis.key] ?? axis.rest).toFixed(1) : '';
      if (axis) {
        input.min = axis.min;
        input.max = axis.max;
        input.step = axis.step;
      }
    });
    poseReset.disabled = !angles;
  }

  function selectPosePart(part) {
    selectedPart = part;
    posePartPicker.value = part;
    updatePoseFields();
    for (const [name, { button }] of posePoints) {
      button.setAttribute('aria-pressed', String(name === selectedPart));
    }
    queueRender();
  }

  function setPoseEdits(edits) {
    if (edits === state.subject.poseEdits) return;
    state.subject.poseEdits = edits;
    updatePoseFields();
    if (prepared) message('');
    markChanged();
  }

  function posePointAt(x, y) {
    for (const [part, { button }] of posePoints) {
      if (button.hidden) continue;
      const box = button.getBoundingClientRect();
      const distance = Math.hypot(x - box.left - box.width / 2, y - box.top - box.height / 2);
      if (distance <= 22) return { part, onSymbol: distance <= 14 };
    }
  }

  function startPoseDrag(event) {
    const { clientX, clientY } = event;
    const point = posePointAt(clientX, clientY);
    // A marker's padding should not intercept a touch on a visible limb.
    const part = point?.onSymbol
      ? point.part
      : view.limbAt(clientX, clientY, !point) ?? point?.part;
    if (!part) return;
    poseDrag = { id: event.pointerId, part, startEdits: state.subject.poseEdits };
  }

  function sizeFinder() {
    const scale = Math.min(finderSpace.clientWidth / state.ratio.width, finderSpace.clientHeight / state.ratio.height);
    if (scale <= 0) return;
    const width = state.ratio.width * scale;
    const height = state.ratio.height * scale;
    finder.style.width = width + 'px';
    finder.style.height = height + 'px';
    view.resize(width, height);
    queueRender();
  }

  function updateRatio(ratio) {
    state.ratio = ratio;
    ratioField.value = ratioText(ratio);
    byId('shot').textContent = 'p' + pageNumber + '-' + state.panel;
    const size = pngSize(ratio, view.limits);
    byId('png-size').textContent = size ? size.width + ' × ' + size.height + ' px' : 'PNGを書き出せません';
    markChanged();
    sizeFinder();
    syncApplyButton();
  }

  function hasSelectedFrame() {
    if (!saveModel || state.panel !== selection?.panel || panelField.valueAsNumber !== state.panel) return false;
    const entered = parseRatio(ratioField.value);
    const selectedAspect = selection.ratio.width / selection.ratio.height;
    return entered && entered.width / entered.height === selectedAspect
      && state.ratio.width / state.ratio.height === selectedAspect && pngSize(state.ratio, view.limits);
  }

  function syncApplyButton() {
    const hasFrame = poseLayer || hasSelectedFrame();
    applyButton.disabled = !hasFrame || applyingModel || contextLost;
    overlayHelp.hidden = Boolean(hasFrame);
  }

  async function openPanel(panel, selectedRatio) {
    const version = ++readVersion;
    state.panel = panel;
    panelField.value = String(panel);
    ratioField.setCustomValidity('');
    const selectedSize = selectedRatio && pngSize(selectedRatio, view.limits);
    updateRatio(selectedSize || resume ? selectedRatio : defaultRatio);
    if (resume && !selectedSize) {
      prepareButton.disabled = true;
      message('この端末では保存時のコマ比率を書き出せません。');
      return;
    }
    if (selectedSize) return;
    if (selectedRatio) message('この端末で選んだ比率を書き出せません。比率を手入力してください。');
    try {
      const saved = await ratios.read(pageId, panel);
      if (version !== readVersion || abort.signal.aborted) return;
      if (saved && pngSize(saved, view.limits)) updateRatio(saved);
    } catch {
      if (version === readVersion && !abort.signal.aborted) message('記憶したコマ比率を読み込めませんでした。');
    }
  }

  function panelNumber() {
    const panel = panelField.valueAsNumber;
    if (Number.isSafeInteger(panel) && panel > 0) return panel;
    panelField.reportValidity();
    message('コマ番号は1以上の整数で入力してください。');
  }

  function configureNumeric(id, target, key, limits) {
    const field = byId(id);
    field.min = limits.min;
    field.max = limits.max;
    field.step = limits.step;
    field.value = String(target[key]);
    listen(field, 'change', () => {
      const proposed = field.valueAsNumber;
      if (Number.isFinite(proposed)) target[key] = limitNumber(proposed, limits);
      field.value = String(target[key]);
      updateNumbers();
      markChanged();
    });
  }

  function updateNumbers() {
    const { camera, subject } = state;
    byId('azimuth').value = String(camera.azimuth);
    byId('elevation').value = String(camera.elevation);
    byId('distance').value = String(camera.distance);
    byId('fov').value = String(camera.fov);
    byId('shift-x').value = String(camera.shiftX);
    byId('shift-y').value = String(camera.shiftY);
    byId('person-x').value = subject.x.toFixed(2);
    byId('person-z').value = subject.z.toFixed(2);
    byId('person-yaw').value = subject.yaw.toFixed(1);
  }

  function setMode(next) {
    if (mode !== next) {
      mode = next;
      poseCamera = mode === 'pose' ? { ...state.camera } : undefined;
      poseDrag = undefined;
      pointers.clear();
      resetGesture();
    }
    controls.hidden = mode === 'camera';
    poseOverlay.hidden = mode !== 'pose';
    for (const button of dialog.querySelectorAll('[data-mode]')) {
      const active = button.dataset.mode === mode;
      button.setAttribute('aria-pressed', String(active));
      byId(button.dataset.mode + '-controls').hidden = !active;
    }
    byId('mode-hint').textContent = hints[mode];
    queueRender();
  }

  function touchGeometry() {
    const [first, second] = pointers.values();
    if (pointers.size === 1) return first;
    if (pointers.size === 2) {
      return {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
        span: Math.hypot(first.x - second.x, first.y - second.y),
      };
    }
  }

  function resetGesture() {
    gesture = touchGeometry();
    const { fov, shiftX, shiftY } = previewCamera();
    pinchOrigin = mode !== 'person' && gesture?.span !== undefined
      ? { ...gesture, camera: { fov, shiftX, shiftY } }
      : undefined;
  }

  function releasePointer(event) {
    if (poseDrag?.id === event.pointerId) {
      if (event.type === 'pointerup' && selectedPart !== poseDrag.part) selectPosePart(poseDrag.part);
      poseDrag = undefined;
    }
    if (pointers.delete(event.pointerId)) resetGesture();
  }

  function movePointer(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const previous = gesture;
    gesture = touchGeometry();
    if (!previous || !gesture) return;

    const dx = gesture.x - previous.x;
    const dy = gesture.y - previous.y;
    const camera = previewCamera();
    const { subject } = state;
    if (poseDrag?.id === event.pointerId && pointers.size === 1) {
      if (dx || dy) {
        if (selectedPart !== poseDrag.part) selectPosePart(poseDrag.part);
        setPoseEdits(view.dragPose(state, poseDrag, dx, dy, camera));
      }
      return;
    }
    if (mode !== 'person' && pointers.size === 1) {
      const azimuth = ((camera.azimuth - dx * 0.48 + 180) % 360 + 360) % 360 - 180;
      camera.azimuth = limitNumber(azimuth, cameraLimits.azimuth);
      camera.elevation = limitNumber(camera.elevation + dy * 0.42, cameraLimits.elevation);
    } else if (pinchOrigin) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const next = pinchCamera(pinchOrigin, gesture, rect);
      if (next.fov === camera.fov && next.shiftX === camera.shiftX && next.shiftY === camera.shiftY) return;
      Object.assign(camera, next);
    } else if (mode === 'person' && pointers.size === 1) {
      const from = view.pointOnFloor(previous.x, previous.y);
      const to = view.pointOnFloor(gesture.x, gesture.y);
      if (!from || !to) return;
      subject.x = limitNumber(subject.x + to.x - from.x, personPosition);
      subject.z = limitNumber(subject.z + to.z - from.z, personPosition);
    } else {
      return;
    }
    if (poseCamera) {
      queueRender();
    } else {
      updateNumbers();
      markChanged();
    }
  }

  function showDownload() {
    if (!prepared) return;
    if (!blobUrl) blobUrl = URL.createObjectURL(prepared);
    download.href = blobUrl;
    download.download = prepared.name;
    shareButton.hidden = true;
    download.hidden = false;
  }

  async function preparePng() {
    if (preparing) return;
    const version = exportVersion;
    preparing = true;
    prepareButton.disabled = true;
    message(poseCamera ? '撮影用のPNGを作成中…' : 'PNGを作成中…');
    try {
      const blob = await view.capture(state, mode === 'pose' ? selectedPart : undefined, previewCamera());
      if (abort.signal.aborted) return;
      if (version !== exportVersion) {
        message('表示が変わりました。PNGを作り直してください。');
        return;
      }
      removeDownload();
      prepared = new File([blob], 'koma-p' + pageNumber + '-' + state.panel + '.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [prepared] })) {
        shareButton.disabled = false;
        shareButton.hidden = false;
        message('PNGを共有できます。');
      } else {
        showDownload();
        message('PNGを保存できます。');
      }
    } catch {
      if (!abort.signal.aborted) message('PNGを作成できませんでした。');
    } finally {
      preparing = false;
      prepareButton.disabled = false;
    }
  }

  async function applyModel() {
    if (poseLayer) {
      if (isCurrent() && !contextLost) {
        const { pose, poseEdits } = state.subject;
        poseLayer.apply({ pose, poseEdits: structuredClone(poseEdits) });
        dialog.close();
      }
      return;
    }
    if (!hasSelectedFrame() || applyingModel || contextLost) return;
    const version = exportVersion;
    const settings = snapshotShot(state);
    const current = () => dialog.open && !abort.signal.aborted && isCurrent()
      && version === exportVersion && hasSelectedFrame();
    applyingModel = true;
    syncApplyButton();
    message('人形の画像を作成中…');
    try {
      const blob = await view.captureModel(state, mode === 'pose' ? selectedPart : undefined, previewCamera());
      if (abort.signal.aborted) return;
      if (!current()) {
        message('表示が変わりました。もう一度決定してください。');
      } else if (!blob) {
        message('モデルがファインダーに入るよう調整してください。');
      } else if (await saveModel(blob, settings, current)) {
        if (!abort.signal.aborted) dialog.close();
      } else if (!abort.signal.aborted) {
        message(resume ? '元の画像やモデルが変わりました。編集画面を開き直してください。'
          : '画像や表示が変わりました。コマ枠を選び直してください。');
      }
    } catch {
      if (!abort.signal.aborted) message('モデルを保存できませんでした。もう一度お試しください。');
    } finally {
      applyingModel = false;
      if (!abort.signal.aborted) syncApplyButton();
    }
  }

  placementReset.hidden = !(state.placement?.right || state.placement?.up);
  listen(placementReset, 'click', () => {
    state.placement = undefined;
    placementReset.hidden = true;
    markChanged();
    message('モデルの配置を戻しました。');
  });
  listen(applyButton, 'click', applyModel);
  listen(byId('close'), 'click', () => dialog.close());
  dialog.addEventListener('close', () => {
    abort.abort();
    observer?.disconnect();
    cancelAnimationFrame(frameRequest);
    view?.dispose();
    removeDownload();
    void ratios.close();
    dialog.remove();
    style.remove();
    if (isCurrent()) trigger.focus({ preventScroll: true });
  }, { once: true });

  document.body.append(dialog);
  dialog.showModal();
  try {
    view = createScene(canvas, { modelOnly: Boolean(poseLayer) });
  } catch {
    finder.hidden = true;
    byId('graphics-error').hidden = false;
    controls.hidden = true;
    byId('camera-controls').hidden = true;
    dialog.querySelector('.koma-modes').hidden = true;
    form.hidden = true;
    dialog.querySelector('.koma-export').hidden = true;
    eraseButton.hidden = true;
    applyButton.hidden = true;
    return true;
  }

  for (const button of dialog.querySelectorAll('[data-mode]')) {
    listen(button, 'click', () => setMode(button.dataset.mode));
  }
  const camera = state.camera;
  configureNumeric('azimuth', camera, 'azimuth', cameraLimits.azimuth);
  configureNumeric('elevation', camera, 'elevation', cameraLimits.elevation);
  configureNumeric('shift-x', camera, 'shiftX', cameraLimits.shiftX);
  configureNumeric('shift-y', camera, 'shiftY', cameraLimits.shiftY);
  configureNumeric('distance', camera, 'distance', cameraLimits.distance);
  configureNumeric('fov', camera, 'fov', cameraLimits.fov);
  configureNumeric('person-x', state.subject, 'x', personPosition);
  configureNumeric('person-z', state.subject, 'z', personPosition);
  configureNumeric('person-yaw', state.subject, 'yaw', cameraLimits.azimuth);
  configureNumeric('wall-back', state.room, 'back', wallPosition);
  configureNumeric('wall-side', state.room, 'side', wallPosition);

  listen(byId('person-name'), 'input', event => { state.subject.name = event.target.value; });
  listen(byId('person-body'), 'change', event => {
    state.subject.body = event.target.value;
    markChanged();
  });
  listen(byId('wall-count'), 'change', event => {
    state.room.wallCount = Number(event.target.value);
    byId('side-wall-label').hidden = state.room.wallCount !== 2;
    markChanged();
  });
  for (const pose of Object.keys(presets)) posePicker.add(new Option(pose, pose));
  posePicker.value = state.subject.pose;
  byId('person-name').value = state.subject.name;
  byId('person-body').value = state.subject.body;
  for (const [part, definition] of Object.entries(poseParts)) {
    posePartPicker.add(new Option(definition.label, part));
    if (!definition.point) continue;
    const line = document.createElement('span');
    line.className = 'koma-pose-leader';
    line.hidden = true;
    line.setAttribute('aria-hidden', 'true');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'koma-pose-point';
    button.dataset.posePoint = part;
    button.setAttribute('aria-label', part === 'face' ? '鼻先・顔の向き' : definition.label);
    button.setAttribute('aria-pressed', 'false');
    button.hidden = true;
    const symbol = document.createElement('span');
    symbol.textContent = definition.point;
    button.append(symbol);
    poseOverlay.append(line, button);
    posePoints.set(part, { line, button });
    listen(button, 'click', event => {
      if (event.detail === 0) selectPosePart(part);
    });
  }
  listen(posePicker, 'change', () => {
    poseDrag = undefined;
    state.subject.pose = posePicker.value;
    state.subject.poseEdits = {};
    selectPosePart('');
    markChanged();
  });
  listen(posePartPicker, 'change', () => {
    poseDrag = undefined;
    selectPosePart(posePartPicker.value);
  });
  poseFields.forEach(({ input }, index) => {
    listen(input, 'change', () => {
      const preset = presets[state.subject.pose];
      const axis = selectedPart ? poseAxes(selectedPart, preset)[index] : undefined;
      if (axis && Number.isFinite(input.valueAsNumber)) {
        poseDrag = undefined;
        const edits = state.subject.poseEdits;
        const next = changePoseAngles(edits, selectedPart, { [axis.key]: input.valueAsNumber }, preset);
        if (next !== edits) {
          setPoseEdits(next);
          return;
        }
      }
      updatePoseFields();
    });
  });
  listen(poseReset, 'click', () => {
    poseDrag = undefined;
    const { pose, poseEdits } = state.subject;
    setPoseEdits(changePoseAngles(poseEdits, selectedPart, null, presets[pose]));
  });

  listen(finderSpace, 'pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (mode === 'person' && event.target !== canvas) return;
    finderSpace.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (mode === 'pose') {
      if (pointers.size === 1) startPoseDrag(event);
      // Only a single-finger tap or drag selects a part. Two fingers start a camera gesture.
      else poseDrag = undefined;
    }
    resetGesture();
  });
  listen(finderSpace, 'pointermove', movePointer);
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(finderSpace, event, releasePointer);

  listen(panelField, 'input', syncApplyButton);
  listen(panelField, 'change', () => {
    const next = panelNumber();
    if (!resume && !erasing && next && next !== state.panel) {
      message('');
      void openPanel(next);
    }
  });
  listen(ratioField, 'input', () => {
    ratioField.setCustomValidity('');
    syncApplyButton();
  });
  listen(form, 'submit', event => {
    event.preventDefault();
    if (resume) return;
    const next = panelNumber();
    if (!next || erasing) return;
    const ratio = parseRatio(ratioField.value);
    if (!ratio || !pngSize(ratio, view.limits)) {
      ratioField.setCustomValidity(ratio
        ? 'この端末でPNGにできる比率を入力してください。'
        : '235:711 のように、幅と高さを1以上の整数で入力してください。');
      ratioField.reportValidity();
      return;
    }
    readVersion += 1;
    state.panel = next;
    updateRatio(ratio);
    const version = readVersion;
    const saving = ratios.write(pageId, next, ratio);
    pendingSaves.add(saving);
    void saving.then(() => {
      if (version === readVersion && !abort.signal.aborted) message('コマ比率を記憶しました。');
    }, () => {
      if (version === readVersion && !abort.signal.aborted) message('コマ比率を記憶できませんでした。');
    }).finally(() => pendingSaves.delete(saving));
  });

  listen(eraseButton, 'click', async () => {
    if (resume || erasing || !window.confirm('この試用先に記憶したコマ比率をすべて消しますか？')) return;
    erasing = true;
    eraseButton.disabled = true;
    readVersion += 1;
    try {
      await Promise.allSettled(pendingSaves);
      await ratios.erase();
      if (abort.signal.aborted) return;
      updateRatio(defaultRatio);
      message('コマ比率の記憶を消しました。');
    } catch {
      if (!abort.signal.aborted) message('別の試用画面を閉じてから、もう一度お試しください。');
    } finally {
      erasing = false;
      eraseButton.disabled = false;
    }
  });

  listen(byId('copy'), 'click', async () => {
    const text = ticket(pageNumber, state);
    try {
      await navigator.clipboard.writeText(text);
      manualCopy.hidden = true;
      message('注文票をコピーしました。');
    } catch {
      manualCopy.hidden = false;
      manualCopy.value = text;
      manualCopy.focus();
      manualCopy.select();
      message('選択した注文票をコピーしてください。');
    }
  });

  listen(prepareButton, 'click', preparePng);
  listen(shareButton, 'click', () => {
    if (!prepared) return;
    try {
      void navigator.share({ files: [prepared] }).catch(error => {
        if (error.name === 'AbortError' || abort.signal.aborted) return;
        showDownload();
        message('共有できませんでした。PNGを保存できます。');
      });
    } catch {
      showDownload();
      message('PNGを保存できます。');
    }
  });
  listen(canvas, 'webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    prepareButton.disabled = true;
    syncApplyButton();
    markChanged();
    message('3D表示が一時停止しました。');
  });
  listen(canvas, 'webglcontextrestored', () => {
    contextLost = false;
    prepareButton.disabled = !pngSize(state.ratio, view.limits);
    syncApplyButton();
    sizeFinder();
    message('');
  });

  observer = new ResizeObserver(sizeFinder);
  observer.observe(finderSpace);
  updateNumbers();
  setMode(poseLayer ? 'pose' : 'camera');
  if (poseLayer) {
    updateRatio({ width: 3, height: 4 });
    byId('shot').textContent = state.subject.name || '人物';
    byId('mode-hint').textContent = 'ポーズを調整';
  } else {
    if (resume && !restored) message('元のポーズは復元できません。このコマで撮り直せます。');
    void openPanel(selection?.panel ?? 1, selection?.ratio);
  }
  return true;
}
