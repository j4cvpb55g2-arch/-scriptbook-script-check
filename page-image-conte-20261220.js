const list = document.getElementById('page-list');
const status = document.createElement('div');
status.className = 'page-copy-status';
status.setAttribute('role', 'status');
document.body.append(status);
let timer;
let busy = false;

function announce(message) {
  clearTimeout(timer);
  status.textContent = message;
  timer = setTimeout(() => { status.textContent = ''; }, 3000);
}

function snapshot(frame) {
  const copy = frame.cloneNode(true);
  const originals = frame.querySelectorAll('textarea');
  copy.querySelectorAll('textarea').forEach((input, index) => {
    const original = originals[index];
    input.textContent = original.value;
    if (original.matches(':focus') && original.matches('.field-input')) {
      input.parentElement.querySelector('.field-preview').textContent = original.value;
    }
  });
  copy.querySelectorAll('.ct-inline,.page-menu,.page-image,.line-empty-toggle,.add-field,.memo-scroll-rail,.visually-hidden').forEach(node => node.remove());
  const memos = frame.querySelectorAll('.panel-memo');
  copy.querySelectorAll('.panel-memo').forEach((memo, index) => {
    const { scrollLeft, scrollTop } = memos[index];
    if (scrollLeft || scrollTop) {
      for (const child of memo.children) child.style.translate = `${-scrollLeft}px ${-scrollTop}px`;
    }
  });
  const shell = document.getElementById('editor-shell');
  const wrapper = document.createElement('div');
  for (const key of Object.keys(shell.dataset)) wrapper.dataset[key] = shell.dataset[key];
  const style = document.createElement('style');
  style.textContent = [...document.styleSheets]
    .filter(sheet => sheet.href && new URL(sheet.href).origin === location.origin)
    .map(sheet => [...sheet.cssRules].map(rule => rule.cssText).join('\n')).join('\n');
  wrapper.append(style, copy);
  const bounds = frame.getBoundingClientRect();
  const top = Math.ceil(frame.querySelector('.page-summary').getBoundingClientRect().height / 2) + 3;
  wrapper.style.paddingTop = top + 'px';
  wrapper.style.width = bounds.width + 'px';
  const width = Math.ceil(bounds.width);
  const frameHeight = bounds.height - frame.querySelector('.page-image').offsetHeight;
  copy.style.height = frameHeight + 'px';
  const height = Math.ceil(frameHeight + top);
  const html = new XMLSerializer().serializeToString(wrapper);
  return { width, height, html };
}

async function render(frame) {
  // Preserve the original, script-only PNG even if previews are visible.
  const cards = [...frame.querySelectorAll(".ct-inline")];
  const top = document.getElementById("script-scroll").scrollTop;
  let capture;
  try {
    for (const card of cards) card.hidden = true;
    capture = snapshot(frame);
  } finally {
    for (const card of cards) card.hidden = false;
    document.getElementById("script-scroll").scrollTop = top;
  }
  const { width, height, html } = capture;
  const scale = Math.min(3, 16000 / height, Math.sqrt(12000000 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}">
    <foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="transform-origin:0 0;transform:scale(${scale})">${html}</div></foreignObject></svg>`;
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();
  const context = canvas.getContext('2d');
  context.fillStyle = getComputedStyle(document.documentElement).backgroundColor;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  try {
    return await new Promise((resolve, reject) => canvas.toBlob(blob =>
      blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'));
  } finally {
    canvas.width = canvas.height = 0;
  }
}

function offerDownload(blob, name) {
  const dialog = document.createElement('dialog');
  dialog.className = 'page-copy-dialog';
  const message = document.createElement('p');
  message.textContent = 'コピーできませんでした。画像を保存できます。';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name + '.png';
  link.textContent = 'PNGを保存';
  const close = document.createElement('button');
  close.textContent = '閉じる';
  close.onclick = () => dialog.close();
  dialog.append(message, link, close);
  dialog.onclose = () => {
    URL.revokeObjectURL(link.href);
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
}

async function copyImage(name, makePNG) {
  if (busy) return;
  busy = true;
  status.textContent = '';
  // Safari needs the write request during the activating click.
  const png = Promise.resolve().then(makePNG);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    announce(name + ' の画像をコピーしました');
  } catch {
    try {
      offerDownload(await png, name);
    } catch {
      announce('画像を作成できませんでした');
    }
  } finally {
    busy = false;
  }
}

function copyPage(frame) {
  return copyImage(frame.querySelector('.page-number').textContent, () => render(frame));
}

function pagePNG(paper, preview, area) {
  const bounds = paper.getBoundingClientRect();
  if (!bounds.width || !bounds.height || preview.hidden || !preview.naturalWidth) {
    throw new Error('No visible name page image');
  }
  const imageBox = preview.getBoundingClientRect();
  const scale = Math.min(
    Math.max(2, preview.naturalWidth / imageBox.width),
    16000 / Math.max(bounds.width, bounds.height),
    Math.sqrt(12000000 / (bounds.width * bounds.height))
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bounds.width * scale));
  canvas.height = Math.max(1, Math.round(bounds.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / bounds.width, canvas.height / bounds.height);

  function box(el) {
    const { left, top, width, height } = el.getBoundingClientRect();
    return [left - bounds.left, top - bounds.top, width, height];
  }
  function fill(el) {
    ctx.fillStyle = getComputedStyle(el).backgroundColor;
    ctx.fillRect(...box(el));
  }

  fill(paper);
  fill(area);
  fill(preview);
  const [x, y, w, h] = box(preview);
  const contain = Math.min(w / preview.naturalWidth, h / preview.naturalHeight);
  const iw = preview.naturalWidth * contain, ih = preview.naturalHeight * contain;
  ctx.drawImage(preview, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);

  // Use the name view's visible layers, excluding edit controls and temporary guides.
  const layer = document.getElementById('koma-name-model-layer');
  if (layer && !layer.hidden) {
    const nodes = [...layer.querySelectorAll(
      '.koma-panel-backing, img.koma-panel-ground, img.koma-panel-figure, img.koma-panel-outside'
    )];
    const z = el => Number.parseInt(getComputedStyle(el).zIndex, 10) || 0;
    nodes.sort((a, b) => z(a) - z(b));
    ctx.save();
    ctx.beginPath();
    ctx.rect(...box(layer));
    ctx.clip();
    for (const node of nodes) {
      if (node.hidden || (node instanceof HTMLImageElement && !node.naturalWidth)) continue;
      ctx.globalAlpha = Number(getComputedStyle(node).opacity);
      if (node instanceof HTMLImageElement) ctx.drawImage(node, ...box(node));
      else fill(node);
    }
    ctx.restore();
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      canvas.width = canvas.height = 0;
      blob ? resolve(blob) : reject(new Error('PNG encoding failed'));
    }, 'image/png');
  });
}

const nameCopy = document.getElementById('name-page-copy');
if (nameCopy) {
  const paper = document.getElementById('name-paper');
  const preview = document.getElementById('name-image-preview');
  const area = preview.closest('.name-image-area');
  const refresh = () => {
    nameCopy.hidden = preview.hidden || !preview.complete || !preview.naturalWidth;
  };
  new MutationObserver(refresh).observe(preview, { attributes: true, attributeFilter: ['src', 'hidden'] });
  preview.addEventListener('load', refresh);
  preview.addEventListener('error', refresh);
  refresh();
  nameCopy.addEventListener('click', () => {
    if (nameCopy.hidden) return;
    const label = document.querySelector('#name-pages [aria-current="page"]')?.textContent?.trim() || 'ページ';
    copyImage(label, () => pagePNG(paper, preview, area));
  });
}

function addButton(frame) {
  if (!frame.matches?.('.page-frame') || frame.querySelector('.page-image')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'page-image';
  button.textContent = '画像をコピー';
  let touch;
  let handled = false;
  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary) return;
    handled = false;
    touch = event.pointerType === 'touch' ? event : undefined;
    event.preventDefault();
  });
  button.addEventListener('pointercancel', () => { touch = undefined; });
  button.addEventListener('pointerup', event => {
    if (touch?.pointerId !== event.pointerId) return;
    handled = true;
    const travel = Math.hypot(event.clientX - touch.clientX, event.clientY - touch.clientY);
    touch = undefined;
    if (travel <= 12 && button.contains(document.elementFromPoint(event.clientX, event.clientY))) copyPage(frame);
  });
  button.addEventListener('click', event => {
    if (!handled || !event.detail) copyPage(frame);
    handled = false;
  });
  frame.append(button);
}

new MutationObserver(records => {
  for (const record of records) record.addedNodes.forEach(addButton);
}).observe(list, { childList: true });
list.querySelectorAll('.page-frame').forEach(addButton);
