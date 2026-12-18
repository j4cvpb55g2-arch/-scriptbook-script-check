export const pauseHeader = '【脚本帳・間 v1】';
export const pauseLine = '【間】';

export function isPause(entry) {
  return entry?.type === 'pause';
}

export function insertPause(page, field, direction) {
  const index = page.entries.indexOf(field);
  if (index === -1) return;
  const pause = { type: 'pause' };
  page.entries.splice(index + (direction === 'down' ? 1 : 0), 0, pause);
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

function makeButton(className, text, label) {
  const button = document.createElement('button');
  button.className = className;
  button.type = 'button';
  button.textContent = text;
  if (label) button.setAttribute('aria-label', label);
  return button;
}

function positionGuide(guide, contact) {
  const vp = window.visualViewport;
  const left = (vp?.offsetLeft ?? 0) + 4;
  const right = left + (vp?.width ?? innerWidth) - 8;
  const top = (vp?.offsetTop ?? 0) + 4;
  const bottom = top + (vp?.height ?? innerHeight) - 8;
  const { width, height } = guide.getBoundingClientRect();
  const x = contact.clientX + 8 + width <= right
    ? contact.clientX + 8 : contact.clientX - width - 8;
  guide.style.left = Math.max(left, Math.min(x, right - width)) + 'px';
  guide.style.top = Math.max(top, Math.min(contact.clientY - height / 2, bottom - height)) + 'px';
}

export function createPauseControls({ bindFlick, classifyDirection, isTap, bindButton }) {
  const guide = document.createElement('div');
  guide.id = 'script-pause-guide';
  guide.hidden = true;
  guide.setAttribute('role', 'group');
  guide.setAttribute('aria-label', '間を入れる位置');
  let current;

  function close(cancelGesture = true) {
    const selection = current;
    if (!selection) return;
    current = undefined;
    guide.hidden = true;
    selection.trigger.setAttribute('aria-expanded', 'false');
    if (cancelGesture) selection.cancelGesture();
    return selection;
  }

  function choose(direction) {
    const selection = close();
    if (selection?.allowed()) selection.insert(direction);
  }

  for (const [direction, text] of [['up', '上に間を入れる'], ['down', '下に間を入れる']]) {
    const option = makeButton('script-pause-choice', text);
    option.dataset.direction = direction;
    option.addEventListener('pointerdown', event => event.preventDefault());
    bindButton(option, () => choose(direction));
    guide.append(option);
  }
  document.body.append(guide);

  document.addEventListener('pointerdown', event => {
    const target = event.target;
    if (current && target instanceof Node && !guide.contains(target) && !current.trigger.contains(target)) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !current) return;
    const hasFocus = guide.contains(document.activeElement);
    const selection = close();
    if (hasFocus) selection.trigger.focus({ preventScroll: true });
  });
  window.visualViewport?.addEventListener('resize', () => close());

  function show(selection, contact, focusChoice = false) {
    current = selection;
    guide.hidden = false;
    selection.trigger.setAttribute('aria-expanded', 'true');
    positionGuide(guide, contact);
    if (focusChoice) guide.querySelector('button').focus({ preventScroll: true });
  }

  function bindField(bubble, input, allowed, insert) {
    const trigger = makeButton('script-pause-trigger', '', 'フキダシの前後に間を入れる');
    trigger.setAttribute('aria-controls', guide.id);
    trigger.setAttribute('aria-expanded', 'false');
    let origin;
    let ignoreClick = false;

    const cancelGesture = bindFlick(trigger, {
      begin(event, contact) {
        ignoreClick = false;
        close();
        if (!allowed()) return;
        origin = contact;
        return action => {
          if (action === 'tap') {
            ignoreClick = true;
            input.focus();
          } else {
            choose(action);
          }
        };
      },
      claimHeldTouch: true,
      hold() {
        if (!allowed()) return true;
        ignoreClick = true;
        show({ trigger, cancelGesture, allowed, insert }, origin);
        return false;
      },
      direction(dx, dy, travel) {
        if (isTap(travel)) return 'tap';
        ignoreClick = true;
        if (current?.trigger !== trigger) return;
        const direction = classifyDirection(dx, dy);
        if (direction === 'up' || direction === 'down') return direction;
        close(false);
      },
      hideGuide(cancelled) {
        if (cancelled) {
          ignoreClick = true;
          if (current?.trigger === trigger) close(false);
        }
      },
    });
    // Avoid taking the text field's focus. Touch scrolling stays native until a long press.
    trigger.addEventListener('pointerdown', event => event.preventDefault());
    trigger.addEventListener('contextmenu', event => event.preventDefault());
    trigger.addEventListener('click', event => {
      event.stopPropagation();
      if (!allowed()) return;
      if (event.detail === 0 && !(event instanceof PointerEvent && event.pointerType)) {
        close();
        const bounds = trigger.getBoundingClientRect();
        show({ trigger, cancelGesture, allowed, insert }, {
          clientX: bounds.right, clientY: bounds.top + bounds.height / 2,
        }, true);
      } else if (!ignoreClick) {
        input.focus();
      }
    });
    bubble.append(trigger);
  }

  function appendPause(container, rows, pause, select) {
    let button = rows.get(pause);
    if (!button) {
      button = makeButton('script-pause-row', '間', '間を選択');
      button.setAttribute('aria-pressed', 'false');
      bindButton(button, select);
      rows.set(pause, button);
    }
    container.append(button);
  }

  return { bindField, appendPause, close };
}
