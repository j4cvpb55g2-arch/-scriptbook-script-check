import { cameraLimits, defaultCamera, limitNumber, pinchCamera } from './camera.js';
import { createPanelScene, fullPageFrame } from './panel-scene.js';
import { presets } from './scene.js';
import { createBlendControl, createPanelShelf } from './panel-controls.js';

const cameraFields = [
  ['azimuth', '方位°'], ['elevation', '高さ°'], ['distance', '距離m'],
  ['fov', '画角°'], ['shiftX', '横ずれ%'], ['shiftY', '縦ずれ%'],
];
const personFields = [['x', '床X'], ['z', '床Z'], ['yaw', '向き°']];
const positionLimit = { min: -5.5, max: 5.5, step: 0.01 };
const defaultPerson = index => ({ name: '人物' + (index + 1), body: 'adult', x: 0, z: 0, yaw: 0, pose: '立つ', poseEdits: {} });

function numericFields(fields, attribute) {
  return fields.map(([key, label]) => `<label>${label}<input type="number" inputmode="decimal" ${attribute}="${key}"></label>`).join('');
}

const controls = `
  <nav aria-label="コマ内の操作">
    <button type="button" data-inline-mode="camera" aria-pressed="true">カメラ</button>
    <button type="button" data-inline-mode="person" aria-pressed="false">人物</button>
    <button type="button" id="koma-inline-pose">ポーズ</button>
  </nav>
  <div class="koma-inline-numbers" id="koma-inline-camera">${numericFields(cameraFields, 'data-camera-number')}</div>
  <section id="koma-inline-people" hidden aria-label="人物">
    <div class="koma-inline-people-bar">
      <select id="koma-inline-subject" aria-label="操作する人物"></select>
      <button type="button" id="koma-inline-edit-person" aria-expanded="false">編集</button>
      <button type="button" id="koma-inline-add">追加</button>
    </div>
    <div class="koma-inline-person-fields" hidden>
      <div class="koma-inline-person-identity">
        <label>名前<input id="koma-inline-name" maxlength="40"></label>
        <label>体型<select id="koma-inline-body"><option value="adult">大人</option><option value="child">子ども</option></select></label>
      </div>
      <div class="koma-inline-numbers">${numericFields(personFields, 'data-person-number')}</div>
      <button type="button" id="koma-inline-reset" hidden>配置を戻す</button>
    </div>
  </section>
  <p id="koma-inline-status" role="status"></p>
`;

function geometry(pointers) {
  const [first, second] = pointers.values();
  if (!second) return first;
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2, span: Math.hypot(first.x - second.x, first.y - second.y) };
}

export function openPanelStage({ layer, frame, ratio, panel, pageNumber, pictureSize, previous, breakout,
  appearance, previewBlend, panelFrame, isCurrent, save, dismissed, trigger, canReuseRasters }) {
  const view = createPanelScene();
  const abort = new AbortController();
  const { signal } = abort;
  const listen = (node, name, fn) => node.addEventListener(name, fn, { signal });
  const state = previous ? structuredClone(previous) : {
    version: 2, ratio, camera: { ...defaultCamera }, anchor: { x: 0, z: 0, body: 'adult' }, people: [{ subject: defaultPerson(0) }],
  };
  state.ratio = ratio;
  for (const { subject } of state.people) {
    if (!Object.hasOwn(presets, subject.pose)) {
      subject.pose = '立つ';
      subject.poseEdits = {};
    }
  }
  const initial = JSON.stringify(state);
  const ground = document.createElement('canvas');
  ground.className = 'koma-inline-ground';
  ground.setAttribute('aria-hidden', 'true');
  panelFrame(ground, frame);
  const figures = document.createElement('canvas');
  figures.className = 'koma-inline-figures';
  figures.setAttribute('aria-hidden', 'true');
  panelFrame(figures, breakout ? fullPageFrame : frame);
  const surface = document.createElement('button');
  surface.type = 'button';
  surface.className = 'koma-inline-surface';
  surface.setAttribute('aria-label', 'コマ' + panel + 'の3D操作');
  panelFrame(surface, frame);

  const shelf = createPanelShelf(pageNumber, panel, ratio);
  shelf.insertAdjacentHTML('beforeend', controls);
  const blend = createBlendControl(appearance, value => {
    ground.style.opacity = String(value.opacity * 0.55 / 100);
    figures.style.opacity = String(value.opacity / 100);
    previewBlend(value);
  });
  shelf.querySelector('nav').after(blend.element);
  const field = id => shelf.querySelector('#koma-inline-' + id);
  const status = text => { field('status').textContent = text; };
  const personEditor = shelf.querySelector('.koma-inline-person-fields');
  const cameraNumbers = [...shelf.querySelectorAll('[data-camera-number]')];
  const personNumbers = [...shelf.querySelectorAll('[data-person-number]')];
  const who = field('subject');
  const saveButton = field('save');
  const pointers = new Map();
  let renderRequest = 0;
  let mode = 'camera';
  let selected = 0;
  let pinchOrigin;
  let saving = false;
  let openingPose = false;
  let contextLost = false;

  function draw() {
    if (renderRequest || signal.aborted || contextLost) return;
    renderRequest = requestAnimationFrame(() => {
      renderRequest = 0;
      if (!isCurrent()) return;
      const page = layer.getBoundingClientRect();
      const box = surface.getBoundingClientRect();
      const lowerSpace = window.innerHeight - box.bottom;
      shelf.classList.toggle('koma-inline-above', lowerSpace < shelf.offsetHeight + 8 && box.top > lowerSpace);
      if (page.width && page.height) view.preview(state, frame, ground, figures, page, breakout);
    });
  }

  const observer = new ResizeObserver(draw);
  function close(refocus = false) {
    if (signal.aborted) return;
    abort.abort();
    observer.disconnect();
    cancelAnimationFrame(renderRequest);
    for (const element of [ground, figures, surface, shelf]) element.remove();
    view.dispose();
    dismissed();
    if (refocus && isCurrent() && trigger?.isConnected) trigger.focus({ preventScroll: true });
  }

  function showCamera() {
    for (const input of cameraNumbers) input.value = String(state.camera[input.dataset.cameraNumber]);
  }

  function showPeople() {
    const { subject, placement } = state.people[selected];
    who.replaceChildren(...state.people.map(({ subject: model }, index) =>
      new Option(model.name || '人物' + (index + 1), String(index))));
    who.value = String(selected);
    field('add').disabled = state.people.length >= 2;
    field('name').value = subject.name;
    field('body').value = subject.body;
    field('reset').hidden = !(placement?.right || placement?.up);
    for (const input of personNumbers) input.value = String(subject[input.dataset.personNumber]);
  }

  function setMode(next) {
    mode = next;
    pointers.clear();
    pinchOrigin = undefined;
    field('camera').hidden = mode !== 'camera';
    field('people').hidden = mode !== 'person';
    for (const button of shelf.querySelectorAll('[data-inline-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.inlineMode === mode));
    }
    if (mode === 'person') showPeople();
  }

  function canChange() { return !saving && !contextLost && !openingPose; }

  for (const input of cameraNumbers) {
    const key = input.dataset.cameraNumber;
    const limits = cameraLimits[key];
    Object.assign(input, limits);
    listen(input, 'change', () => {
      if (!canChange()) return;
      if (Number.isFinite(input.valueAsNumber)) state.camera[key] = limitNumber(input.valueAsNumber, limits);
      showCamera();
      draw();
    });
  }
  for (const input of personNumbers) {
    const key = input.dataset.personNumber;
    const limits = key === 'yaw' ? cameraLimits.azimuth : positionLimit;
    Object.assign(input, limits);
    listen(input, 'change', () => {
      if (!canChange()) return;
      if (Number.isFinite(input.valueAsNumber)) state.people[selected].subject[key] = limitNumber(input.valueAsNumber, limits);
      showPeople();
      draw();
    });
  }
  for (const button of shelf.querySelectorAll('[data-inline-mode]')) {
    listen(button, 'click', () => { if (canChange()) setMode(button.dataset.inlineMode); });
  }
  listen(who, 'change', () => { selected = Number(who.value); showPeople(); });
  listen(field('edit-person'), 'click', () => {
    if (!canChange()) return;
    personEditor.hidden = !personEditor.hidden;
    field('edit-person').setAttribute('aria-expanded', String(!personEditor.hidden));
  });
  listen(field('name'), 'change', () => {
    if (!canChange()) return;
    state.people[selected].subject.name = field('name').value;
    showPeople();
  });
  listen(field('body'), 'change', () => {
    if (!canChange()) return;
    state.people[selected].subject.body = field('body').value;
    draw();
  });
  listen(field('reset'), 'click', () => {
    if (!canChange()) return;
    state.people[selected].placement = undefined;
    showPeople();
    draw();
  });
  listen(field('add'), 'click', () => {
    if (!canChange() || state.people.length >= 2) return;
    const first = state.people[0];
    const subject = { ...defaultPerson(1), x: first.subject.x, z: first.subject.z };
    const { distance, fov } = state.camera;
    const width = 2 * distance * Math.tan(fov * Math.PI / 360) * ratio.width / ratio.height;
    const current = first.placement?.right ?? 0;
    const side = current > width * 0.12 ? -1 : 1;
    state.people.push({ subject, placement: { right: current + side * width * 0.34, up: first.placement?.up ?? 0 } });
    selected = 1;
    personEditor.hidden = false;
    field('edit-person').setAttribute('aria-expanded', 'true');
    showPeople();
    draw();
  });

  listen(field('pose'), 'click', async () => {
    if (!canChange()) return;
    const person = state.people[selected];
    openingPose = true;
    try {
      const { openKomaCamera } = await import('./index.js');
      if (signal.aborted || !isCurrent()) return;
      await openKomaCamera({ pageNumber, trigger: field('pose'), isCurrent: () => isCurrent() && !signal.aborted,
        poseLayer: { subject: person.subject, signal, apply(pose) { Object.assign(person.subject, pose); draw(); } } });
    } catch {
      if (!signal.aborted) status('ポーズ画面を開けませんでした。');
    } finally {
      openingPose = false;
    }
  });

  listen(surface, 'pointerdown', event => {
    if (!canChange() || event.button !== 0 || pointers.size >= 2) return;
    const { clientX: x, clientY: y, pointerId } = event;
    const hit = mode === 'person' && !pointers.size ? view.hit(state, frame, surface.getBoundingClientRect(), x, y) : undefined;
    if (hit) {
      selected = hit.index;
      showPeople();
    }
    pointers.set(pointerId, { x, y, hit });
    surface.setPointerCapture(pointerId);
    if (pointers.size === 2) pinchOrigin = { ...geometry(pointers), camera: { ...state.camera } };
  });
  listen(surface, 'pointermove', event => {
    if (!pointers.has(event.pointerId) || !canChange()) return;
    const previous = pointers.get(event.pointerId);
    const { clientX: x, clientY: y } = event;
    pointers.set(event.pointerId, { ...previous, x, y });
    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = x - previous.x;
    const dy = y - previous.y;
    if (mode === 'camera' && pointers.size === 2 && pinchOrigin) {
      Object.assign(state.camera, pinchCamera(pinchOrigin, geometry(pointers), rect));
      showCamera();
    } else if (mode === 'camera' && pointers.size === 1) {
      const { azimuth, elevation } = state.camera;
      const wrapped = ((azimuth - dx * 0.48 + 180) % 360 + 360) % 360 - 180;
      state.camera.azimuth = limitNumber(wrapped, cameraLimits.azimuth);
      state.camera.elevation = limitNumber(elevation + dy * 0.42, cameraLimits.elevation);
      showCamera();
    } else if (mode === 'person' && pointers.size === 1 && previous.hit) {
      const person = state.people[previous.hit.index];
      const height = 2 * previous.hit.depth * Math.tan(state.camera.fov * Math.PI / 360);
      person.placement = {
        right: (person.placement?.right ?? 0) + height * ratio.width / ratio.height * dx / rect.width,
        up: (person.placement?.up ?? 0) - height * dy / rect.height,
      };
      field('reset').hidden = false;
    } else return;
    draw();
  });
  for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(surface, eventName, event => { if (pointers.delete(event.pointerId)) pinchOrigin = undefined; });
  }

  listen(saveButton, 'click', async () => {
    if (!canChange() || !isCurrent()) return;
    saving = true;
    saveButton.disabled = blend.input.disabled = true;
    status('保存中…');
    try {
      const reuse = canReuseRasters && JSON.stringify(state) === initial;
      const rasters = reuse ? undefined : await view.capture(state, frame, pictureSize);
      if (signal.aborted || !isCurrent()) return;
      if (await save({ rasters, state, blend: blend.change, signal })) close(true);
      else if (!signal.aborted) status('元の画像やモデルが変わりました。開き直してください。');
    } catch {
      if (!signal.aborted) status('保存できませんでした。元の保存は残っています。');
    } finally {
      saving = false;
      saveButton.disabled = blend.input.disabled = contextLost;
    }
  });
  listen(field('close'), 'click', () => close(true));
  listen(document, 'keydown', event => {
    if (event.key === 'Escape' && !document.querySelector('#koma-camera[open]')) close(true);
  });
  listen(view.surface, 'webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    saveButton.disabled = blend.input.disabled = true;
    status('3D表示が一時停止しました。');
  });
  listen(view.surface, 'webglcontextrestored', () => {
    contextLost = false;
    saveButton.disabled = blend.input.disabled = saving;
    status('');
    draw();
  });

  layer.append(ground, figures, surface);
  document.body.append(shelf);
  observer.observe(layer);
  observer.observe(shelf);
  setMode('camera');
  showCamera();
  showPeople();
  draw();
  return { close };
}
