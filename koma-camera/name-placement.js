import { readShot, snapshotShot } from './shot-state.js';

function touchSpan(contacts) {
  const [first, second] = contacts.values();
  return Math.hypot(first.x - second.x, first.y - second.y);
}

function changed(selection) {
  const { original, draft } = selection;
  return draft.camera.fov !== original.camera.fov
    || (draft.placement?.right ?? 0) !== (original.placement?.right ?? 0)
    || (draft.placement?.up ?? 0) !== (original.placement?.up ?? 0);
}

export function mountNamePlacement({ actions, layer, items, panelFrame, getTarget, commit }) {
  const toolbar = document.createElement('div');
  toolbar.className = 'koma-placement-toolbar';
  toolbar.hidden = true;
  toolbar.innerHTML = `
    <p role="status" class="koma-placement-status"></p>
    <button type="button" id="koma-placement-cancel" hidden>キャンセル</button>
  `;
  actions.before(toolbar);
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'koma-name-placement';
  button.textContent = '配置調整';
  button.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  actions.prepend(button);
  const cancel = toolbar.querySelector('#koma-placement-cancel');
  const status = toolbar.querySelector('[role=status]');
  let session;

  function inform(message) {
    status.textContent = message;
    toolbar.hidden = !message && cancel.hidden;
  }

  function unmountSelection(active) {
    cancelAnimationFrame(active.frameRequest);
    active.frameRequest = 0;
    active.resize.disconnect();
    active.contacts.clear();
    active.pinch = undefined;
    if (active.selection) {
      const { item, frame } = active.selection;
      item.node.hidden = item.record.hidden;
      frame.setAttribute('aria-pressed', 'false');
    }
    active.canvas.remove();
    active.selection = undefined;
  }

  function stop(message = '') {
    const active = session;
    session = undefined;
    if (active) {
      active.abort.abort();
      unmountSelection(active);
      for (const frame of active.frames.values()) frame.remove();
      active.view?.dispose();
      layer.setAttribute('aria-hidden', 'true');
    }
    button.textContent = '配置調整';
    button.setAttribute('aria-expanded', 'false');
    button.disabled = false;
    cancel.hidden = true;
    inform(message);
  }

  function queueRender(active) {
    if (active.frameRequest) return;
    active.frameRequest = requestAnimationFrame(() => {
      active.frameRequest = 0;
      if (active !== session || !active.selection?.target?.isCurrent()) return;
      const { frame, draft } = active.selection;
      active.view.resize(frame.clientWidth, frame.clientHeight);
      active.view.render(draft);
    });
  }

  async function select(active, item) {
    if (active !== session || active.saving || active.contacts.size || active.selection?.item === item) return;
    if (active.selection && changed(active.selection)) {
      inform('このコマを決定またはキャンセルしてから、別のコマを選んでください。');
      return;
    }
    const original = readShot(item.record.snapshot);
    if (!original) {
      inform('以前のモデルです。「モデル表示」の「撮り直す」から撮影してください。');
      return;
    }
    unmountSelection(active);
    const frame = active.frames.get(item);
    const selection = { item, frame, original, draft: structuredClone(original) };
    active.selection = selection;
    frame.setAttribute('aria-pressed', 'true');
    button.disabled = true;
    inform('コマ' + item.record.panel + 'を読み込み中…');
    try {
      const target = await getTarget(item);
      if (active !== session || selection !== active.selection) return;
      if (!target) {
        stop('元のネーム画像を確認して、配置調整を開き直してください。');
        return;
      }
      if (!active.view) {
        const [{ createScene, presets }, { pinchFov }] = await Promise.all([import('./scene.js'), import('./camera.js')]);
        if (active !== session || selection !== active.selection) return;
        if (!target.isCurrent()) {
          stop('元のネーム画像が変わりました。');
          return;
        }
        active.view = createScene(active.canvas, { modelOnly: true });
        active.presets = presets;
        active.pinchFov = pinchFov;
      }
      if (!Object.hasOwn(active.presets, original.subject.pose)) {
        stop('ポーズを読み込めません。「モデル表示」から撮り直してください。');
        return;
      }
      selection.target = target;
      active.canvas.style.opacity = String(item.record.opacity / 100);
      frame.prepend(active.canvas);
      active.resize.observe(frame);
      active.view.resize(frame.clientWidth, frame.clientHeight);
      active.view.render(selection.draft);
      item.node.hidden = true;
      button.disabled = false;
      inform('コマ' + item.record.panel + '　モデルをドラッグ・2本指でズーム');
    } catch {
      if (active === session && selection === active.selection) stop('配置調整を開けませんでした。');
    }
  }

  function beginContact(active, item, event) {
    const { selection, view, contacts } = active;
    if (active.saving || event.button !== 0 || contacts.size >= 2 || selection?.item !== item
      || !selection.target?.isCurrent() || !view) return;
    const { clientX: x, clientY: y, pointerId } = event;
    const rect = selection.frame.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom || !rect.width || !rect.height) return;
    const depth = view.modelDepthAt(selection.draft, x, y, rect);
    contacts.set(pointerId, { x, y, depth });
    selection.frame.setPointerCapture(pointerId);
    if (contacts.size === 2) active.pinch = { span: touchSpan(contacts), fov: selection.draft.camera.fov };
  }

  function moveContact(active, event) {
    const { selection, contacts, pinch } = active;
    const previous = contacts.get(event.pointerId);
    if (!previous || active.saving || !selection.target.isCurrent()) return;
    const { clientX: x, clientY: y } = event;
    contacts.set(event.pointerId, { ...previous, x, y });
    const { draft, frame } = selection;
    if (pinch && contacts.size === 2) {
      const fov = active.pinchFov(pinch.fov, pinch.span, touchSpan(contacts));
      if (fov === draft.camera.fov) return;
      draft.camera.fov = fov;
    } else if (previous.depth && (x !== previous.x || y !== previous.y)) {
      const rect = frame.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      draft.placement = active.view.placementDelta(draft, previous.depth,
        (x - previous.x) / rect.width, (y - previous.y) / rect.height);
    } else {
      return;
    }
    queueRender(active);
  }

  function begin() {
    const visible = items().filter(({ record }) => !record.hidden && record.opacity > 0);
    const first = visible.find(({ record }) => readShot(record.snapshot));
    if (!first) {
      inform(visible.length
        ? '以前のモデルです。「モデル表示」の「撮り直す」から撮影してください。'
        : '「モデル表示」で再表示するか、モデルの不透明度を上げてください。');
      return;
    }
    const active = {
      abort: new AbortController(), canvas: document.createElement('canvas'), contacts: new Map(), frames: new Map(),
      frameRequest: 0, resize: new ResizeObserver(() => queueRender(active)),
    };
    session = active;
    const { signal } = active.abort;
    active.canvas.setAttribute('aria-hidden', 'true');
    active.canvas.addEventListener('webglcontextlost', () => {
      if (active === session) stop('3D表示が中断されました。元の配置を表示しています。');
    }, { signal });
    button.textContent = '決定';
    button.setAttribute('aria-expanded', 'true');
    cancel.hidden = false;
    layer.removeAttribute('aria-hidden');
    for (const item of visible) {
      const frame = document.createElement('button');
      const label = document.createElement('span');
      frame.type = 'button';
      frame.className = 'koma-placement-frame';
      frame.dataset.panel = String(item.record.panel);
      frame.setAttribute('aria-pressed', 'false');
      label.textContent = 'コマ' + item.record.panel;
      frame.append(label);
      panelFrame(frame, item.record.frame);
      active.frames.set(item, frame);
      layer.append(frame);
      frame.addEventListener('click', () => { void select(active, item); }, { signal });
      frame.addEventListener('pointerdown', event => beginContact(active, item, event), { signal });
      frame.addEventListener('pointermove', event => moveContact(active, event), { signal });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        frame.addEventListener(type, event => {
          if (active.contacts.delete(event.pointerId)) active.pinch = undefined;
        }, { signal });
      }
    }
    void select(active, first);
  }

  async function finish(active) {
    const { selection, contacts, abort } = active;
    if (!selection?.target || active.saving || contacts.size) return;
    if (!changed(selection)) {
      stop();
      return;
    }
    active.saving = true;
    button.disabled = true;
    inform('配置を保存中…');
    const { item, target, draft } = selection;
    const stillCurrent = () => session === active && target.isCurrent() && !abort.signal.aborted;
    try {
      const png = await active.view.captureModel(draft);
      if (!stillCurrent()) return;
      const saved = await commit(item, png, snapshotShot(draft), stillCurrent, abort.signal);
      if (saved && target.isCurrent() && (!session || session === active)) {
        stop('コマ' + item.record.panel + 'の配置を保存しました。');
      } else if (session === active) {
        stop('元の画像やモデルが変わりました。配置調整を開き直してください。');
      }
    } catch {
      if (session === active) stop('配置を保存できませんでした。元の配置を表示しています。');
    }
  }

  button.addEventListener('click', () => {
    if (session) void finish(session);
    else begin();
  });
  cancel.addEventListener('click', () => {
    stop();
    button.focus({ preventScroll: true });
  });
  actions.addEventListener('click', event => {
    if (session && !button.contains(event.target)) stop();
  }, { capture: true });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && session) {
      stop();
      button.focus({ preventScroll: true });
    }
  });
  document.addEventListener('focusin', event => {
    if (session && event.target instanceof Element && event.target.closest('dialog[open]')) stop();
  });
  document.addEventListener('visibilitychange', () => { if (session && document.hidden) stop(); });
  window.addEventListener('pagehide', () => { if (session) stop(); });
  return {
    stop,
    setAvailable(available) {
      button.hidden = !available;
      actions.classList.toggle('koma-name-actions', available);
    },
  };
}
