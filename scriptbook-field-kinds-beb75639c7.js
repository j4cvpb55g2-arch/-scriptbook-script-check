export const pauseHeader = '【脚本帳・間 v1】';
export const pauseLine = '【間】';

export function isPause(entry) {
  return entry?.type === 'pause';
}

export function insertFieldPause(page, field, replaceEmpty, above) {
  const index = page.entries.indexOf(field);
  if (index === -1) return;
  const pause = { type: 'pause' };
  if (replaceEmpty) page.entries.splice(index, 1, pause);
  else page.entries.splice(index + (above ? 0 : 1), 0, pause);
  return pause;
}

export function escapePauseLines(text) {
  return text.replace(/^\x5c*【間】$/gmu, line => '\x5c' + line);
}

export function readPauseRecords(text, readRecords) {
  const [header, ...lines] = text.replace(/^\uFEFF/u, '').split(/\r\n|\n|\r/u);
  if (header !== pauseHeader) return readRecords(text);
  const entries = [];
  let block = [];
  for (const line of lines) {
    if (line === pauseLine) {
      entries.push(...readRecords(block.join('\n')), { type: 'pause' });
      block = [];
    } else {
      block.push(/^\x5c+【間】$/u.test(line) ? line.slice(1) : line);
    }
  }
  entries.push(...readRecords(block.join('\n')));
  return entries;
}

const fieldChoices = [
  ['serif', '↑ 台詞'],
  ['monologue', '↗ モノローグ'],
  ['pauseAbove', '↖ 上に間'],
  ['pauseBelow', '↙ 下に間'],
  ['narration', '↘ ナレーション'],
  ['divide', '↓ 区切る'],
];

function makeButton(className, text) {
  const button = document.createElement('button');
  button.className = className;
  button.type = 'button';
  button.textContent = text;
  return button;
}

function positionMenu(menu, contact) {
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + 4;
  const right = left + (viewport?.width ?? innerWidth) - 8;
  const top = (viewport?.offsetTop ?? 0) + 4;
  const bottom = top + (viewport?.height ?? innerHeight) - 8;
  const { width, height } = menu.getBoundingClientRect();
  const x = contact.clientX + 10;
  menu.style.left = Math.max(left, Math.min(x, right - width)) + 'px';
  menu.style.top = Math.max(top, Math.min(contact.clientY - height / 2, bottom - height)) + 'px';
}

export function createFieldKindControls({ bindFlick, fieldDirection, compassDirection, isTap, bindButton }) {
  const menu = document.createElement('div');
  menu.id = 'script-field-kind-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', '欄の種別');
  let current;

  function close(cancelGesture = true) {
    const selection = current;
    if (!selection) return;
    current = undefined;
    menu.hidden = true;
    selection.trigger.setAttribute('aria-expanded', 'false');
    if (cancelGesture) selection.cancelGesture();
    return selection;
  }

  function choose(action) {
    const selection = close();
    if (!selection?.canEdit()) return;
    selection.apply(action);
  }

  for (const [action, label] of fieldChoices) {
    const option = makeButton('script-field-kind-choice', label);
    option.dataset.action = action;
    option.addEventListener('pointerdown', event => event.preventDefault());
    bindButton(option, () => choose(action));
    menu.append(option);
  }
  document.body.append(menu);

  function show(selection, contact, focusChoice = false) {
    close();
    current = selection;
    menu.hidden = false;
    selection.trigger.setAttribute('aria-expanded', 'true');
    positionMenu(menu, contact);
    if (focusChoice) menu.querySelector('button').focus({ preventScroll: true });
  }

  document.addEventListener('pointerdown', event => {
    const target = event.target;
    if (current && target instanceof Node && !menu.contains(target) && !current.trigger.contains(target)) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !current) return;
    const inside = menu.contains(document.activeElement);
    const selection = close();
    if (inside) selection.trigger.focus({ preventScroll: true });
  });
  document.addEventListener('scroll', () => close(), { capture: true, passive: true });
  window.visualViewport?.addEventListener('resize', () => close());

  function bindRows(rows, resolve) {
    const findTrigger = target => target instanceof Element ? target.closest('.field-kind') : null;
    const cancelGesture = bindFlick(rows, {
      begin(event, contact) {
        const trigger = findTrigger(event.target);
        if (!trigger) return;
        event.preventDefault();
        const selection = resolve(trigger, contact);
        if (!selection?.canEdit()) return;
        show({ ...selection, cancelGesture }, contact);
        return choose;
      },
      direction(dx, dy, travel) {
        if (isTap(travel)) return;
        const direction = compassDirection(dx, dy);
        const pauseAction = dx < 0 && -dx >= Math.abs(dy)
          ? direction === 'upLeft' ? 'pauseAbove'
            : direction === 'downLeft' || direction === 'left' ? 'pauseBelow' : undefined
          : undefined;
        const action = pauseAction ?? fieldDirection(dx, dy);
        if (!action) close(false);
        return action;
      },
      hideGuide(cancelled) {
        if (cancelled && current?.cancelGesture === cancelGesture) close(false);
      },
    });
    rows.addEventListener('click', event => {
      const trigger = findTrigger(event.target);
      if (!trigger || event.detail !== 0 || (event instanceof PointerEvent && event.pointerType)) return;
      const selection = resolve(trigger);
      if (!selection?.canEdit()) return;
      const bounds = trigger.getBoundingClientRect();
      show({ ...selection, cancelGesture }, {
        clientX: bounds.right, clientY: bounds.top + bounds.height / 2,
      }, true);
    });
  }

  function appendPause(container, rows, pause, select) {
    let button = rows.get(pause);
    if (!button) {
      button = makeButton('script-pause-row', '間');
      button.setAttribute('aria-label', '間を選択');
      button.setAttribute('aria-pressed', 'false');
      bindButton(button, select);
      rows.set(pause, button);
    }
    container.append(button);
  }

  return { bindRows, appendPause, close };
}
