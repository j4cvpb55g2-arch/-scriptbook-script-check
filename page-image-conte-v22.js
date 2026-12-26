import {original as readOriginal} from "./conte-assets-v22.js";
import {fontsReady, snapshotFont} from './conte-font-v8.js';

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

async function snapshot(frame) {
  // Prepare the selected page's offscreen lettering synchronously. The
  // snapshot reads its originals one by one, without mounting distant photos.
  const release=[];
  let copy;
  try {
    for(const f of frame.querySelectorAll(".ct-inline .ct-stage")) {
      const done=f.forCopy?.(); if(done) release.push(done);
    }
    copy=frame.cloneNode(true);
  } finally {for(const done of release) done();}
  const originals = frame.querySelectorAll('textarea');
  copy.querySelectorAll('textarea').forEach((input, index) => {
    const original = originals[index];
    input.textContent = original.value;
    if (original.matches(':focus') && original.matches('.field-input')) {
      input.parentElement.querySelector('.field-preview').textContent = original.value;
    }
  });
  const cards = [...frame.querySelectorAll('.ct-inline')];
  const pictures = [];
  const inline = document.getElementById('editor-shell').dataset.conteView === 'inline';
  copy.querySelectorAll('.ct-inline').forEach((card, i) => {
    const stage = card.querySelector('.ct-stage');
    const img = stage?.querySelector('img');
    if (!inline || !img) { card.remove(); return; }
    // Capture the currently displayed candidate before any asynchronous work.
    const asset=cards[i].asset;
    if (!asset) throw Error('Missing storyboard');
    pictures.push({stage,asset,style:img.style});
    img.remove();
    card.querySelectorAll('.ct-candidates,.ct-attach').forEach(node => node.remove());
  });
  copy.querySelectorAll('.page-menu,.page-image,.line-empty-toggle,.add-field,.memo-scroll-rail,.visually-hidden').forEach(node => node.remove());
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
  if (inline) style.textContent += document.querySelector("head style")?.textContent ?? "";
  wrapper.append(copy);
  const bounds = frame.getBoundingClientRect();
  const top = Math.ceil(frame.querySelector('.page-summary').getBoundingClientRect().height / 2) + 3;
  wrapper.style.paddingTop = top + 'px';
  wrapper.style.width = bounds.width + 'px';
  const width = Math.ceil(bounds.width);
  let frameHeight = bounds.height - frame.querySelector('.page-image').offsetHeight;
  const lettering = document.createElement('div');
  lettering.style.cssText = 'position:relative;overflow:hidden';
  if (inline && cards.length) {
    // Lay out an inert clone with the same available width. This excludes
    // empty attachment rows and dots without touching focus or scroll position.
    const measure = document.createElement('div');
    measure.inert = true;
    measure.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;contain:layout paint';
    measure.append(wrapper);
    document.body.append(measure);
    try {
      const origin = wrapper.getBoundingClientRect();
      frameHeight = copy.getBoundingClientRect().height;
      for (const picture of pictures) {
        const rect = picture.stage.getBoundingClientRect();
        Object.assign(picture, {x:rect.left-origin.left, y:rect.top-origin.top, w:rect.width, h:rect.height});
      }
    } finally {
      measure.remove();
    }
    for (const {stage,x,y,w,h} of pictures) {
      // The script layer keeps the footprint. The balloon layer is transparent.
      const layer = stage.cloneNode(true);
      stage.replaceChildren();
      Object.assign(layer.style, {position:'absolute', left:x+'px', top:y+'px',
        width:w+'px', height:h+'px', background:'transparent', outline:'none'});
      lettering.append(layer);
    }
  }
  wrapper.prepend(style);
  copy.style.height = frameHeight + 'px';
  const height = Math.ceil(frameHeight + top);
  const serializer = new XMLSerializer();
  const html = serializer.serializeToString(wrapper);
  let balloons = '';
  if (lettering.querySelector('.ct-box')) {
    const css = style.cloneNode(true);
    css.textContent += '\n:root { background:transparent !important }';
    if (lettering.querySelector('[data-conte-font="local"]')) {
      css.textContent += await snapshotFont();
    }
    lettering.prepend(css);
    lettering.style.width = bounds.width+'px';
    lettering.style.height = height+'px';
    balloons = serializer.serializeToString(lettering);
  }
  return {width,height,html,pictures,balloons};
}

// Nested blob URLs in SVG foreignObject are unreliable on Safari. Decode
// each local preview separately, then reproduce its centered CSS transform.
async function drawPicture(ctx, scale, {asset,style,x,y,w,h}) {
  const thumb=await readOriginal(asset);
  const image = new Image();
  const url = typeof thumb === 'string' ? null : URL.createObjectURL(thumb);
  ctx.save();
  try {
    image.src = url ?? thumb;
    await image.decode();
    ctx.scale(scale,scale);
    ctx.translate(x,y);
    ctx.beginPath();
    ctx.rect(0,0,w,h);
    ctx.clip();
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,w,h);
    const iw = w*parseFloat(style.width)/100;
    const ih = iw*image.naturalHeight/image.naturalWidth;
    ctx.translate(w*parseFloat(style.left)/100,h*parseFloat(style.top)/100);
    // prepareFrame uses translate(-50%,-50%) rotate(...) scale(...).
    const m = new DOMMatrix(style.transform.replace(/^translate\([^)]*\)\s*/, ''));
    ctx.transform(m.a,m.b,m.c,m.d,0,0);
    ctx.drawImage(image,-iw/2,-ih/2,iw,ih);
  } finally {
    ctx.restore();
    image.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
  }
}

async function render(frame) {
  await fontsReady;
  const {width,height,html,pictures,balloons} = await snapshot(frame);
  const scale = Math.min(3, 16000 / height, Math.sqrt(12000000 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  const context = canvas.getContext('2d');
  async function drawLayer(markup) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}">
      <foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="transform-origin:0 0;transform:scale(${scale})">${markup}</div></foreignObject></svg>`;
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    context.drawImage(image,0,0);
  }
  try {
    context.fillStyle = getComputedStyle(document.documentElement).backgroundColor;
    context.fillRect(0,0,canvas.width,canvas.height);
    await drawLayer(html);
    for (const picture of pictures) await drawPicture(context,scale,picture);
    if (balloons) await drawLayer(balloons);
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
