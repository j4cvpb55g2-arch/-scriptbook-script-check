import {storeAsset,imagePart,original} from "./conte-assets-v22.js";
import {mountLayout,importLayout} from "./conte-layout-v21.js";
import {fontsReady, fontRevision, newBoxFont, localFamily, isLocal, fontLabel, chooseFont} from './conte-font-v8.js';
await fontsReady;

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  pct = (x) => x * 100 + "%";
export const uid = () =>
  crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
export function ensureIds(page) {
  let changed = false;
  for (const item of [page, ...page.entries])
    if (!item.cid) {
      item.cid = uid();
      changed = true;
    }
  return changed;
}
const el = (tag, cls = "", text = "") => {
  let e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};
function button(label, fn, active = false) {
  const b = el("button", active ? "ct-on" : "", label);
  b.type = "button";
  b.onclick = fn;
  return b;
}
const basic = () => ({
  x: 0.5,
  y: 0.5,
  scale: 1,
  angle: 0,
  mirror: false,
  locked: false,
});
function scene(page, api) {
  const panels = api
    .panels(page)
    .map(({ anchor }, index) => ({ anchor, index, lines: [] }));
  for (const { field, balloon } of api.lines(page))
    panels[balloon.panel - 1].lines.push({ field, ...balloon });
  return panels;
}
function arrange(panel) {
  let dirty = false;
  const lines = panel.lines,
    cols = Math.ceil(Math.sqrt(lines.length * 1.6)),
    rows = Math.ceil(lines.length / cols);
  const taken = lines.flatMap((l) => (l.field.box ? [l.field.box] : []));
  for (const line of lines) {
    if (line.field.box) continue;
    let best,
      min = -Infinity;
    for (let i = 0; i < cols * rows; i++) {
      const x = 1 - ((i % cols) + 0.5) / cols,
        y =
          (Math.floor(i / cols) +
            0.42 +
            (0.16 * (i % cols)) / Math.max(1, cols - 1)) /
          rows;
      const score = Math.min(
        1,
        ...taken.map((b) => Math.hypot((b.x - x) * cols, (b.y - y) * rows)),
      );
      if (score > min) {
        min = score;
        best = { x, y };
      }
    }
    const box = (line.field.box = {
      breakThrough: false,
      ...best,
      w: 0.23,
      h: 0.45,
      font: 0.044,
      spacing: 0,
      leading: 1.2,
      face: 0,
      localFont: newBoxFont(),
      bold: false,
      horizontal: false,
      center: true,
      stroke: 0.004,
      z: 0,
      auto: true,
      locked: false,
      hidden: false,
      tail: false,
      direction: 60,
      length: 0.21,
      base: 65,
    });
    taken.push(box);
    dirty = true;
  }
  return dirty;
}
const fonts = [
  "sans-serif",
  '"Hiragino Mincho ProN","Yu Mincho",serif',
  '"Hiragino Maru Gothic ProN",rounded,sans-serif',
  "monospace",
];
const shapes = ["楕円", "角丸", "四角", "枠なし", "叫び"];
function bodyPath(shape, w, h) {
  let x = w / 2,
    y = h / 2;
  if (shape === 0)
    return (
      "M0 " +
      y +
      "a" +
      x +
      " " +
      y +
      " 0 1 0 " +
      w +
      " 0a" +
      x +
      " " +
      y +
      " 0 1 0 " +
      -w +
      " 0Z"
    );
  if (shape === 4)
    return (
      Array.from({ length: 40 }, (_, i) => {
        const a = (i * Math.PI) / 20,
          r = i % 2 ? 0.77 : 1;
        return (
          (i ? "L" : "M") +
          x * (1 + r * Math.cos(a)) +
          " " +
          y * (1 + r * Math.sin(a))
        );
      }).join("") + "Z"
    );
  let r = shape === 1 ? Math.min(x, y) * 0.38 : 0;
  return (
    "M" +
    r +
    " 0 H" +
    (w - r) +
    " Q" +
    w +
    " 0 " +
    w +
    " " +
    r +
    " V" +
    (h - r) +
    " Q" +
    w +
    " " +
    h +
    " " +
    (w - r) +
    " " +
    h +
    " H" +
    r +
    " Q0 " +
    h +
    " 0 " +
    (h - r) +
    " V" +
    r +
    " Q0 0 " +
    r +
    " 0Z"
  );
}
function ink(svg, path, d, b, stroke) {
  path.setAttribute("d", d);
  path.setAttribute("fill", "white");
  path.setAttribute("stroke", "black");
  path.setAttribute("stroke-width", stroke);
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
}
// Stored in screen axes, independent of writing mode. An old manual box
// may have arbitrary padding, so never infer a stretch from its aspect ratio.
function textScale(box, key) {
  const value = box[key];
  return !box.auto && Number.isFinite(value) && value > 0 ? value : 1;
}
function resizeBox(draft, base, axis, dx, dy, textSize, W, H) {
  draft.auto = false;
  if (axis.includes("x") && base.w > 0)
    draft.w = clamp(base.w + 2 * dx, 0.05, 2);
  if (axis.includes("y") && base.h > 0)
    draft.h = clamp(base.h + 2 * dy, 0.05, 2);
  // Scale both glyph axes together; area change gives natural sizing for
  // one-axis handles as well as corners. Fit within the resized balloon.
  const sx = textScale(base, "textScaleX"), sy = textScale(base, "textScaleY");
  const previous = Math.sqrt(sx * sy);
  const factor = Math.sqrt((draft.w / base.w) * (draft.h / base.h));
  const maxFit = Math.min(
    W * draft.w / Math.max(1, textSize.w),
    H * draft.h / Math.max(1, textSize.h)
  ) * 0.94;
  const size = Math.min(previous * factor, maxFit);
  draft.textScaleX = draft.textScaleY = size;
}

// Composite ink on its own transparent layer. White hides black only where
// the actual painted paths meet. No bounding-box tests or model mutation.
// Original SVGs remain transparent hit targets, including the tails.
function joinContours(stage) {
  const page = stage.closest('[data-conte-view="only"] .page-entries');
  const joint = stage.closest(".ct-joint");
  const root = page || joint || stage;
  const boxes = [...stage.querySelectorAll(":scope > .ct-box")];
  const bodies = boxes.filter(box => box.firstChild.childElementCount);
  if (root === stage && bodies.length < 2) return;

  let ink = root.querySelector(":scope > .ct-contours");
  if (!ink) {
    ink = el("div", "ct-contours");
    ink.setAttribute("aria-hidden", "true");
    ink.style.cssText = "position:absolute;inset:0;pointer-events:none;isolation:isolate;z-index:1";
    root.append(ink);
  }
  // A page or a two-panel editor shares the contour layer across the seam.
  // Keep each stage's text in its original node above that layer. Clip each
  // stamp to the same region as v9 so nothing reaches another page.
  const layer = el("div");
  layer.style.cssText = "position:absolute;inset:0;pointer-events:none";
  if (root !== stage) {
    stage.style.isolation = "auto";
    const r = stage.getBoundingClientRect(), origin = root.getBoundingClientRect();
    if (page) stage.style.clipPath = "none";
    // DOMRects include editor zoom. SVG positions are in pre-transform CSS pixels.
    const zoom = joint?.closest(".ct-board")?.zoomFactor || 1;
    Object.assign(layer.style,{top:(r.top-origin.top)/zoom+"px",left:(r.left-origin.left)/zoom+"px",
      width:r.width/zoom+"px",height:r.height/zoom+"px"});
    for (const box of boxes) {
      const b = box.getBoundingClientRect();
      const {up,down} = stage.spanArea;
      const top = r.top - (box.span?.enabled && up ? r.height*up + 8*zoom : 0);
      const bottom = r.bottom + (box.span?.enabled && down ? r.height*down + 8*zoom : 0);
      box.style.clipPath = "inset(" + [top-b.top,b.right-r.right,b.bottom-bottom,r.left-b.left].map(v=>v/zoom+"px").join(" ") + ")";
    }
  }
  for (const box of bodies) {
    const {left,top,width,height,clipPath} = box.style;
    const svg = box.firstChild;
    const copy = svg.cloneNode(true);
    Object.assign(copy.style, {
      position:"absolute", left, top, width, height, clipPath,
      transform:"translate(-50%,-50%)", overflow:"visible",
      mixBlendMode:"lighten", pointerEvents:"none",
    });
    layer.append(copy);
    svg.style.opacity = "0";
  }
  stage.contourLayer?.remove();
  stage.contourLayer = layer;
  ink.append(layer);
}


// Ratios refer to adjacent source panels, never the next visible image.
// Leave v11 records untouched. Its only possible overflow was upwards,
// including a tail or text above an otherwise in-frame balloon.
function projectBox(stage, node, b, svg, text, height, scale) {
  if (!stage.spanArea || !stage.clientHeight) return;
  const H = stage.clientHeight, {up, down} = stage.spanArea;
  const ink = svg.childElementCount ? svg.getBBox() : null;
  const stroke = stage.clientWidth * b.stroke / 2;
  const halfText = text.offsetHeight * scale / 2;
  const head = Math.max(halfText, ink ? height/2 - ink.y + stroke : 0) / H;
  const foot = Math.max(halfText, ink ? ink.y + ink.height - height/2 + stroke : 0) / H;
  const enabled = b.breakThrough ?? (up > 0 && b.y < head);
  const min = enabled && up ? -up : Math.min(.5, head);
  const max = enabled && down ? 1 + down : Math.max(.5, 1 - foot);
  // Only the visual center changes on OFF. Re-enabling restores the saved y.
  // Oversized lettering/tails are finally clipped by the owner-specific mask.
  const y = b.breakThrough == null ? b.y : clamp(b.y, min, max);
  node.style.top = pct(y);
  node.span = {enabled, min, max, y, head, foot};
  node.dataset.breakThrough = String(enabled);
}

// If candidate two is new, it inherits the layout but starts with its own
// switch off. An older implicit copy must still render its v11 overflow.
function secondaryBox(b) {
  return b.breakThrough == null ? b : {...b, breakThrough:false};
}

function drawBox(stage, line, b, active) {
  const shape = b.shape ?? (line.kind === "serif" ? 0 : 2);
  const node = el("div", "ct-box"),
    text = el("div", "ct-text"),
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  node.dataset.id = line.field.cid;
  if (isLocal(b)) text.dataset.conteFont = "local";
  node.append(svg, text);
  const W = stage.clientWidth, H = stage.clientHeight;
  stage.append(node);
  const font = W * b.font;
  Object.assign(text.style, {
    fontSize: font + "px",
    fontFamily: isLocal(b) ? localFamily : fonts[b.face] || fonts[0],
    fontWeight: b.bold ? "bold" : "normal",
    lineHeight: String(b.leading),
    letterSpacing: b.spacing + "em",
    textAlign: b.center ? "center" : "start",
    writingMode: b.horizontal ? "horizontal-tb" : "vertical-rl",
    maxInlineSize: (b.horizontal ? W : H) * 0.73 + "px",
  });
  // WebKit may leave CJK punctuation in horizontal forms for file-backed faces.
  if (!b.horizontal && isLocal(b)) text.style.fontFeatureSettings = '"vert" 1';
  const sx = Math.sqrt(textScale(b, "textScaleX") * textScale(b, "textScaleY")), sy = sx;
  if (sx !== 1 || sy !== 1) {
    // Transform the laid-out text as a unit, keeping its center and line breaks.
    text.style.transform = `translate(-50%, -50%) scale(${sx}, ${sy})`;
  }
  for (const s of line.text.split(/([!?！？]{2})/u)) {
    if (!b.horizontal && /^[!?！？]{2}$/u.test(s)) {
      let pair = el("span", "", s.replaceAll("！", "!").replaceAll("？", "?"));
      pair.style.textCombineUpright = "all";
      if (isLocal(b)) pair.style.fontFeatureSettings = "normal";
      text.append(pair);
    } else text.append(s);
  }
  const pad = shape === 0 || shape === 4 ? 1.32 : 1.05;
  let w = b.auto ? Math.max(font * 2, text.offsetWidth * pad + font) : W * b.w;
  let h = b.auto ? Math.max(font * 2, text.offsetHeight * pad + font) : H * b.h;
  Object.assign(node.style, {
    width: w + "px",
    height: h + "px",
    left: pct(b.x),
    top: pct(b.y),
    zIndex: String(1000 + b.z),
  });
  const path = () => document.createElementNS(svg.namespaceURI, "path");
  if (shape !== 3) {
    const stroke = W * b.stroke;
    ink(svg, path(), bodyPath(shape, w, h), b, stroke);
    if (b.tail) {
      const a = (b.base * Math.PI) / 180,
        d = (b.direction * Math.PI) / 180;
      const c = Math.cos(a),
        s = Math.sin(a),
        r =
          shape === 0
            ? 1
            : shape === 4
              ? 0.8
              : 1 / Math.max(Math.abs(c), Math.abs(s));
      const x = (w / 2) * (1 + c * r),
        y = (h / 2) * (1 + s * r),
        tip = [x + W * b.length * Math.cos(d), y + W * b.length * Math.sin(d)];
      const base = (sign) => [
        x - font * (0.48 * c + sign * 0.4 * s),
        y - font * (0.48 * s - sign * 0.4 * c),
      ];
      ink(svg, path(), "M" + base(1) + " L" + tip + " L" + base(-1), b, stroke);
    }
  }
  projectBox(stage,node,b,svg,text,h,sy);
  if (active) {
    node.classList.add("ct-active");
    if (!b.locked)
      for (const axis of ["x", "y", "xy"]) {
        const grip = el("i", "ct-grip ct-" + axis);
        grip.dataset.axis = axis;
        node.append(grip);
      }
  }
}
function dataUrl(blob) {
  if (typeof blob === "string") return Promise.resolve(blob);
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
async function assetFor(file) {
  const img = new Image(),
    url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    const ratio = img.naturalWidth / img.naturalHeight;
    const canvas = el("canvas"),
      scale = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const thumb = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.8),
    );
    if (!thumb || !Number.isFinite(ratio)) throw Error();
    // WebKit can lose file-backed Blob references when the state record is replaced.
    if (
      /AppleWebKit/.test(navigator.userAgent) &&
      !/Chrome|Chromium/.test(navigator.userAgent)
    )
      return storeAsset({
        id: uid(),
        original: await dataUrl(file),
        thumb: await dataUrl(thumb),
        ratio,
      });
    return storeAsset({ id: uid(), original: file, thumb, ratio });
  } finally {
    URL.revokeObjectURL(url);
  }
}
// The original slot remains the root of conte/1. A second image owns its
// pose and layout, but both use the same script field and speaker.
const slotData = (anchor, slot) => slot ? anchor.conte?.second : anchor.conte;
const cover = anchor => !anchor.conte?.asset && anchor.conte?.second?.asset ? 1 : 0;
const hasImage = anchor => !!(anchor.conte?.asset || anchor.conte?.second?.asset);
// A reduced image no longer needs its full editing canvas in the reading view.
// The original crop ratio and pose remain saved, and enlargement above 100%
// still uses the original frame as a crop (not an increasingly tall page).
const compactHeight = data => data?.asset && Number.isFinite(data.pose?.scale)
  ? clamp(data.pose.scale, .1, 1) : 1;
const previewRatio = data => (data?.ratio ?? 1.35) / compactHeight(data);
// Crop the empty vertical strip rather than scaling the art a second time.
// Preserve a top-aligned image (and its horizontal offset), and shift the
// viewport to the subject when a reduced image was placed lower in the canvas.
function compactTop(pose, factor) {
  const offset = clamp(pose.y - factor / 2, 0, 1 - factor);
  return (pose.y - offset) / factor;
}
function swipe(surface, change) {
  let start, blocked = false, swiped=false;
  surface.addEventListener("click",e=>{
    if(swiped && e.detail){e.stopImmediatePropagation();e.preventDefault()}
  },true);
  const down = new Set();
  surface.addEventListener("pointerdown", e => {
    if (e.button) return;
    down.add(e.pointerId);
    if (down.size !== 1 || !e.isPrimary) { blocked = true; return; }
    start = e; swiped=false;
    (e.target.closest("button, [role=button]") ?? surface).setPointerCapture(e.pointerId);
  }, true);
  surface.addEventListener("pointermove", e => {
    if (!start) return;
    const dx=Math.abs(e.clientX-start.clientX), dy=Math.abs(e.clientY-start.clientY);
    if (Math.hypot(dx,dy)>9) swiped=true;
    if (dy>30 || (dy>12 && dy>=dx)) blocked=true;
  }, true);
  function finish(e) {
    if (!down.delete(e.pointerId)) return;
    const first=start;
    const valid=first && !blocked && e.type==="pointerup" && e.pointerId===first.pointerId;
    start=null;
    if (!down.size) blocked=false;
    if (!valid) {swiped=true; return;}
    const dx=e.clientX-first.clientX, dy=e.clientY-first.clientY;
    if(Math.hypot(dx,dy)>9) swiped=true;
    if (Math.abs(dx)<44 || Math.abs(dx)<1.8*Math.abs(dy)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    swiped=true;
    change(dx<0?1:0);
  }
  surface.addEventListener("pointerup",finish,true);
  surface.addEventListener("pointercancel",finish,true);
}
export function mountConte(api) {
  const root = el("dialog", "ct"),
    head = el("header"),
    tabs = el("nav", "script-pages"),
    main = el("section"),
    tools = el("footer"),
    status = el("small");
  const load = el("input");
  load.type = "file";
  load.accept = ".json,application/json";
  load.hidden = true;
  root.append(head, tabs, main, tools, load);
  document.body.append(root);
  const restore = button("コンテJSONを新規に復元", () => load.click());
  document.getElementById("script-import").after(restore);
  const state = document.getElementById("storage-state");
  function syncStatus() {
    const failed = /失敗|できません|別の画面/.test(state.textContent);
    status.textContent = failed ? "保存エラー" : state.textContent;
    status.style.color = failed ? "#ffab91" : "";
    status.title = state.textContent;
    status.onclick = () => alert(state.textContent);
  }
  new MutationObserver(syncStatus).observe(state, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  syncStatus();
  let pageIndex = 0,
    panelId = null,
    target = null,
    tab = "",
    urls = [],
    current,
    stage,
    observer,
    scroll = 0;
  const page = () => api.work().pages[pageIndex];
  let slot = 0;
  const image = () => current && slotData(current.anchor,slot);
  const boxOf = line => slot ? line.field.box2 : line.field.box;
  function switchSlot(next) {
    if (!current || next===slot) return;
    slot=next;
    if (origin?.anchorId===current.anchor.cid && (!origin.reading || image()?.asset))
      feed.remember(current.anchor,next);
    lastTap=null;
    select(null);
    main.scrollTop=0;
    if (!stage.closest(".ct-joint") && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      stage.animate([{transform:"translateX("+(next?18:-18)+"%)",opacity:.45},{transform:"none",opacity:1}],{duration:180,easing:"ease-out"});
  }
  function pager(card,frame) {
    const strip=el("div","ct-pager");
    strip.setAttribute("role","group");
    strip.setAttribute("aria-label","コンテ画像の切り替え");
    strip.append(el("span","", (slot+1)+" / 2"));
    for (const i of [0,1]) {
      const dot=button("",()=>switchSlot(i));
      dot.setAttribute("aria-label","コンテ "+(i+1)+" 枚目");
      dot.setAttribute("aria-pressed",String(i===slot));
      strip.append(dot);
    }
    strip.append(el("span","","左右にスワイプ"));
    main.after(strip);
    swipe(strip,switchSlot);
    if (!slot || image()?.asset) canvas(card,frame,strip);
  }
  const chosen = () => current?.lines.find((l) => l.field.cid === target);
  const selected = () =>
    target === "image" ? image()?.pose : chosen() && boxOf(chosen());
  function release() {
    observer?.disconnect();
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
  }
  function back() {
    if (panelId) {
      panelId = null;
      target = null;
      render();
      main.scrollTop = scroll;
    } else root.close();
  }
  root.oncancel = (e) => {
    e.preventDefault();
    if (origin) root.close();
    else back();
  };
  let origin;
  root.onclose = () => {
    view = lastTap = null;
    release();
    root.querySelector(".ct-pager")?.remove();
    main.replaceChildren();
    tools.replaceChildren();
    const location = origin;
    origin = null;
    if (location?.work === api.work()) {
      feed.rebuild();
      feed.restore(location);
    } else if (!location && api.work()) {
      api.jump(page());
    }
  };
  document.getElementById("conte-open").onclick = () => {
    document.getElementById("work-dialog").close();
    const p = api.start();
    if (!p) return;
    pageIndex = api.work().pages.indexOf(p);
    panelId = target = null;
    scroll = 0;
    root.showModal();
    render();
    main.scrollTop = 0;
  };
  function update(fn) {
    api.change(fn);
    render();
  }
  function patch(diff) {
    const b = selected();
    update(() => {
      // Freeze a pre-existing implicit second layout before changing the first.
      const field = chosen()?.field;
      if (field && !slot && !field.box2 && b.breakThrough == null &&
          diff.breakThrough != null && slotData(current.anchor,1)?.asset)
        field.box2 = structuredClone(secondaryBox(b));
      Object.assign(b, diff);
    });
  }
  function select(id) {
    target = id;
    tab = "";
    render();
  }
  function enter(panel, id = null) {
    slot=cover(panel.anchor);
    scroll = main.scrollTop;
    panelId = panel.anchor.cid;
    select(id);
    main.scrollTop = 0;
  }
  // Measure the same drawn body, text and tail as the editor, including
  // legacy implicit overflow. No saved coordinates or flags are changed.
  function overflowOf(row, panels) {
    const other = i => {
      const p = panels[i];
      return p && slotData(p.anchor,feed.coverFor(p.anchor));
    };
    const above=other(row.panel.index-1), below=other(row.panel.index+1);
    const probe=el("div","ct-stage");
    Object.assign(probe.style,{position:"fixed",left:"-10000px",top:"0",
      width:"400px",height:(400/row.ratio)+"px",maxWidth:"none",
      visibility:"hidden",pointerEvents:"none"});
    probe.spanArea={up:above?.asset ? row.ratio/above.ratio : 0,
      down:below?.asset ? row.ratio/below.ratio : 0};
    main.append(probe);
    const result={up:false,down:false,selected:false};
    try {
      for(const line of row.panel.lines) {
        const b=row.candidate ? line.field.box2 || secondaryBox(line.field.box) : line.field.box;
        if(!b || b.hidden || b.breakThrough===false) continue;
        drawBox(probe,line,b,false);
        const node=probe.lastElementChild, span=node.span;
        if(span?.enabled) {
          result.up ||= probe.spanArea.up>0 && span.y-span.head<0;
          result.down ||= probe.spanArea.down>0 && span.y+span.foot>1;
          result.selected ||= line.field.cid===target;
        }
      }
      return result;
    } finally {probe.remove();}
  }
  // Show only connected adjacent panels. When an enabled balloon is selected,
  // make both available sides visible temporarily so a new crossing can be
  // positioned; after deselection, only actual crossings remain.
  function joinEditor(frame, panel, panels, ratio) {
    const adjacent = index => {
      const p = panels[index];
      if (!p || !hasImage(p.anchor)) return;
      const candidate = feed.coverFor(p.anchor), data=slotData(p.anchor,candidate);
      if (!data?.asset) return;
      return {panel:p, candidate, ratio:data.ratio};
    };
    const up=adjacent(panel.index-1), down=adjacent(panel.index+1);
    if (!up && !down) return;
    const own=overflowOf({panel,candidate:slot,ratio},panels);
    const upper=up && (own.up || own.selected || overflowOf(up,panels).down) ? up : null;
    const lower=down && (own.down || own.selected || overflowOf(down,panels).up) ? down : null;
    if (!upper && !lower) return;
    const joint = el("div", "ct-joint");
    const rows = [upper, {frame,ratio}, lower].filter(Boolean);
    const fullRatio = 1 / rows.reduce((h,row) => h + 1/row.ratio,0);
    const reserve = 72 + 8*(rows.length-1);
    joint.style.maxWidth = CSS.supports("width","1cqh")
      ? "max(96px, calc(" + fullRatio + " * (100cqh - " + reserve + "px)))"
      : fullRatio * 48 + "dvh";
    frame.style.maxWidth = "none";
    frame.classList.add("ct-bridge");
    frame.before(joint);
    for (const [i,row] of rows.entries()) {
      const stage = row.frame || el("div","ct-stage ct-neighbor");
      stage.spanArea = {
        up: i ? row.ratio/rows[i-1].ratio : 0,
        down: i+1<rows.length ? row.ratio/rows[i+1].ratio : 0,
      };
      joint.append(stage);
      if (stage===frame) continue;
      stage.inert = true;
      stage.setAttribute("aria-hidden","true");
      stage.style.aspectRatio = String(row.ratio);
      prepareFrame(stage,row.panel,false,url => urls.push(url),undefined,row.candidate);
      observer.observe(stage);
    }
    for (const ref of joint.querySelectorAll(".ct-neighbor")) ref.paint();
  }
  function render() {
    release();
    const pages = api.work().pages;
    pageIndex = clamp(pageIndex, 0, pages.length - 1);
    const panels = scene(page(), api);
    if (panels.map(arrange).some(Boolean)) api.save();
    current = panels.find((p) => p.anchor.cid === panelId);
    if (!current) {panelId = target = view = lastTap = null; slot=0;}
    if (current && slot && image()?.asset) {
      let changed=false;
      for (const {field} of current.lines) if (!field.box2) {
        field.box2=structuredClone(secondaryBox(field.box));changed=true;
      }
      if (changed) api.save();
    }
    if (current && !image()?.asset && (slot || target==="image")) target=null;
    if (!selected()) target = null;
    const undo = button("戻す", () => {
        api.travel("undo");
        render();
      }),
      redo = button("やり直す", () => {
        api.travel("redo");
        render();
      });
    undo.disabled = !api.history().canUndo;
    redo.disabled = !api.history().canRedo;
    head.replaceChildren(
      button(origin ? "閉じる" : "脚本面", () => root.close()),
      current ? button("‹ 一覧", back) : el("strong", "", "コンテ"),
      status,
      undo,
      redo,
    );
    tabs.replaceChildren(
      ...pages.map((p, i) => {
        const t = button("P" + (i + 1), () => {
          pageIndex = i;
          panelId = target = null;
          render();
          main.scrollTop = scroll = 0;
        });
        if (i === pageIndex) t.setAttribute("aria-current", "page");
        return t;
      }),
    );
    const activeTab = tabs.children[pageIndex];
    if (activeTab) {
      const strip = tabs.getBoundingClientRect(), item = activeTab.getBoundingClientRect();
      // Scroll the page strip horizontally without moving the script behind the dialog.
      tabs.scrollLeft += Math.min(0, item.left - strip.left) +
        Math.max(0, item.right - strip.right);
    }
    root.querySelector(".ct-pager")?.remove();
    main.replaceChildren();
    tools.replaceChildren();
    observer = new ResizeObserver((entries) => {
      for (const e of entries) if (e.target.isConnected) e.target.paint();
    });
    for (const panel of current ? [current] : panels) {
      const a = panel.anchor,
        index = current ? slot : cover(a),
        data = slotData(a,index),
        card = el("article"),
        bar = el("div", "ct-row"),
        frame = el("div", "ct-stage");
      const fitRatio = data?.ratio ?? 1.35;
      const ratio = current ? fitRatio : previewRatio(data);
      bar.append(
        el("strong", "", "コマ " + (panel.index + 1)),
        el("small", "", panel.lines.length + " 札"),
      );
      if (current && (!slot || data?.asset)) {
        const attach = button(data?.asset ? "コンテを差し替え" : "＋ コンテを添付",
          () => feed.openAttach(page(), a, panel.index, index));
        attach.className = "ct-editor-attach";
        bar.append(button("原稿表示", () => select(null), !target), attach);
      }
      frame.style.aspectRatio = String(ratio);
      frame.style.maxWidth = current && CSS.supports("width","1cqh") ? "max(110px, calc(" + ratio + " * (100cqh - 72px)))" : fitRatio * (current ? 48 : 60) + "dvh";
      card.append(bar, frame);
      main.append(card);
      if (current) {
        frame.spanArea = {up:0,down:0};
        if (data?.asset) joinEditor(frame, panel, panels, ratio);
      }
      if (current && slot && !data?.asset) {
        frame.classList.add("ct-vacant");
        const attach=button("＋ コンテを添付",()=>feed.openAttach(page(),a,panel.index,index));
        attach.className="ct-editor-attach";
        frame.append(el("strong","","2枚目"),attach);
        frame.paint=()=>{};
      } else prepareFrame(frame, panel, !!current, url => urls.push(url), () => target,index,!current);
      frame.paint();
      observer.observe(frame);
      if (current) {
        stage = frame;
        frame.classList.toggle("ct-photo", target === "image");
        pager(card,frame);

      } else {
        frame.onclick = () => enter(panel);
        frame.tabIndex = 0;
        frame.role = "button";
        frame.onkeydown = (e) => {
          if (e.key === "Enter") enter(panel);
        };
      }
    }
    if (current) {
      if (!slot || image()?.asset) menu();
      main.querySelector(".ct-window")?.paint();
    }
    else
      tools.append(
        button("脚本＋コンテ保存", () => exportBook(api)),
        button("新規に復元", () => load.click()),
      );
  }
  const feed = mountFeed(api, (p, anchor, candidate, fieldId) => {
    if (root.open || !api.start()) return;
    const work = api.work();
    pageIndex = work.pages.indexOf(p);
    if (pageIndex < 0) return;
    origin = feed.capture(p,anchor);
    panelId = anchor.cid;
    scroll = 0;
    slot=candidate;
    target=fieldId ?? null;
    lastTap=null;
    tab = "";
    root.showModal();
    render();
    main.scrollTop = 0;
  }, async (file, destination) => {
    const {anchor, page: uploadPage, work} = destination;
    const asset = await assetFor(file);
    if (api.work() !== work || !work.pages.includes(uploadPage) ||
        !api.panels(uploadPage).some((p) => p.anchor === anchor))
      throw new Error("添付先のコマが見つかりません。選び直してください。");
    if (api.isComposing())
      throw new Error("入力中の文字を確定してから添付してください。");
    api.change(() => {
      const prev=slotData(anchor,destination.slot);
      const next={asset,ratio:prev?.asset ? prev.ratio : asset.ratio,pose:basic()};
      if (destination.slot) {
        anchor.conte ??= {pose:basic(),ratio:1.35};
        anchor.conte.second=next;
      } else anchor.conte={...anchor.conte,...next};
    });
    if (origin?.reading && origin.anchorId === anchor.cid && slot === destination.slot)
      feed.remember(anchor,slot);
    feed.rebuild();
    api.reflow();
    if (root.open && page() === uploadPage && panelId === anchor.cid && slot===destination.slot) {
      const previousScroll = main.scrollTop;
      target = null;
      tab = "";
      render();
      main.scrollTop = previousScroll;
      return main.querySelector(".ct-editor-attach");
    }
  });
  load.onchange = async () => {
    const f = load.files[0];
    load.value = "";
    if (!f) return;
    try {
      const args = await importBook(api, f);
      document.getElementById("work-dialog").close();
      root.close();
      api.add(...args);
    } catch {
      alert("復元できません。脚本帳で保存したコンテJSONを選んでください。");
    }
  };

  function edit(line) {
    const d = el("dialog", "ct-edit"),
      input = el("textarea"),
      p = page();
    input.value = line.text;
    input.rows = 5;
    d.append(
      el("h2", "", (line.who || "本文") + " の編集"),
      input,
      button("キャンセル", () => d.close()),
      button(
        "反映",
        () => {
          if (api.edit(p, line.field, input.value)) {
            d.close();
            render();
          }
        },
        true,
      ),
    );
    document.body.append(d);
    d.onclose = () => d.remove();
    d.showModal();
    input.focus();
  }
  function measure(n = stage.querySelector(".ct-active")) {
    if (!n) return {};
    // Keep fractional sizes, especially when starting from an auto-sized box.
    return {
      w: parseFloat(n.style.width) / stage.clientWidth,
      h: parseFloat(n.style.height) / stage.clientHeight,
    };
  }
  function menu() {
    const rail = el("div", "ct-row");
    tools.append(rail);
    rail.append(button("手のひら", () => select(null), !target));
    if (image()?.asset) {
      rail.append(button("画像編集", () => select("image"), target === "image"));
    }
    current.lines.forEach((l, i) => {
      const b = button(
        (boxOf(l).hidden ? "非表示 " : "") +
          "フキダシ " + (i + 1) +
          " · " +
          (l.who ||
            ["台詞", "独白", "語り"][
              ["serif", "monologue", "narration"].indexOf(l.kind)
            ]),
        () => select(l.field.cid),
        target === l.field.cid,
      );
      api.speaker(b, l.who);
      rail.append(b);
      if (target === l.field.cid)
        requestAnimationFrame(() => {
          rail.scrollLeft = b.offsetLeft - rail.offsetLeft - 80;
        });
    });
    const b = selected();
    if (!b) return;
    const row = el("div", "ct-row"),
      detail = el("div", "ct-options");
    tools.append(row, detail);
    const toggle = (label, key, extra = {}) =>
      button(label, () => patch({ [key]: !b[key], ...extra }), b[key]);
    function range(label, key, min, max, step, obj = b) {
      const wrap = el("label", "", label),
        r = el("input"),
        out = el("output");
      r.type = "range";
      r.min = min;
      r.max = max;
      r.step = step;
      r.value = obj[key];
      out.value = r.value;
      r.oninput = () => {
        out.value = r.value;
        if (obj === b) stage.paint({ ...b, [key]: +r.value });
        else stage.style.aspectRatio = r.value;
      };
      r.onchange = () =>
        update(() => {
          obj[key] = +r.value;
        });
      wrap.append(r, out);
      detail.append(wrap);
    }
    function section(name) {
      row.append(
        button(
          name,
          () => {
            tab = tab === name ? "" : name;
            menuReset();
          },
          tab === name,
        ),
      );
    }
    function menuReset() {
      tools.replaceChildren();
      menu();
    }
    function options(...list) {
      let r = el("div", "ct-row");
      r.append(...list);
      detail.append(r);
    }
    row.append(
      toggle(
        b.locked ? "固定中" : "固定",
        "locked",
        !b.locked && b.auto ? { auto: false, ...measure() } : {},
      ),
    );
    if (target === "image") {
      if (b.locked) return;
      row.append(
        toggle("左右反転", "mirror"),
        button("↻ 90°", () => patch({ angle: (b.angle + 90) % 360 })),
      );
      section("切り抜き");
      section("画像管理");
      if (tab === "画像管理") {
        options(
          button("初期化", () =>
            update(() => {
              image().pose = basic();
              image().ratio = image().asset.ratio;
            }),
          ),
          button("削除", () => {
            if (confirm("コンテ画像を削除しますか？"))
              update(() => {
                delete image().asset;
                target = null;
              });
          }),
        );
      } else if (tab === "切り抜き") {
        range("枠の比率", "ratio", 0.2, 4, 0.01, image());
        options(
          ...[1, 4 / 3, 3 / 4, 16 / 9, 9 / 16].map((v, i) =>
            button(["正方形", "4:3", "3:4", "16:9", "9:16"][i], () =>
              update(() => (image().ratio = v)),
            ),
          ),
        );
        detail.append(
          el("small", "", "画像を移動・拡縮して、枠内に残す範囲を調整"),
        );
      } else {
        detail.append(el("small", "ct-image-hint", "画像をドラッグして位置を調整"));
        range("倍率", "scale", 0.1, 8, 0.01);
        range("角度", "angle", -360, 360, 1);
      }
      return;
    }
    const line = chosen();
    const allowed = stage.querySelector(".ct-active")?.span?.enabled ?? !!b.breakThrough;
    const bridge = button("ぶち抜き " + (allowed ? "ON" : "OFF"),
      () => patch({breakThrough:!allowed}), allowed);
    bridge.setAttribute("aria-pressed",String(allowed));
    bridge.classList.add("ct-break");
    bridge.title = "コンテのみで同じページの上下のコマに重ねる";
    row.append(bridge);
    if (b.hidden) {
      row.append(toggle("表示する", "hidden"));
      return;
    }
    row.append(button("本文", () => edit(line)));
    for (const t of ["文字", "形", "しっぽ", "重ね順"]) section(t);
    if (tab === "形") {
      options(
        ...shapes.map((s, i) =>
          button(
            s,
            () => patch({ shape: i }),
            i === (b.shape ?? (line.kind === "serif" ? 0 : 2)),
          ),
        ),
      );
      range("線幅", "stroke", 0, 0.025, 0.001);
      if (!b.locked) {
        options(toggle("自動サイズ", "auto", b.auto ? measure() : {
          textScaleX: 1, textScaleY: 1,
        }));
      }
    } else if (tab === "しっぽ") {
      options(
        toggle(
          b.tail ? "削除" : "追加",
          "tail",
          b.shape === 3 ? { shape: 0 } : {},
        ),
      );
      if (b.tail) {
        range("付け根", "base", 0, 360, 1);
        range("向き", "direction", 0, 360, 1);
        range("長さ", "length", 0, 1, 0.01);
      }
    } else if (tab === "重ね順") {
      const index = current.lines.indexOf(line);
      const reorder = (offset) => {
        const other = current.lines[index + offset];
        if (other) update(() => api.swap(page(), line.field, other.field));
      };
      options(
        ...(index ? [button("札を前へ", () => reorder(-1))] : []),
        ...(index < current.lines.length - 1
          ? [button("札を後へ", () => reorder(1))]
          : []),
      );
      const zs = current.lines.map((l) => boxOf(l).z);
      options(
        button("最前面", () => patch({ z: Math.max(...zs) + 1 })),
        button("最背面", () => patch({ z: Math.min(...zs) - 1 })),
        toggle("非表示", "hidden"),
      );
    } else {
      range("文字", "font", 0.018, 0.12, 0.001);
      if (tab === "文字") {
        const picker = button("書体 · " + fontLabel(b), () => chooseFont(b, patch, render));
        picker.className = "ct-font-button";
        options(
          picker,
          toggle("横書き", "horizontal"),
          toggle("太字", "bold"),
          toggle("中央", "center"),
        );
        range("字間", "spacing", -0.1, 0.8, 0.01);
        range("行間", "leading", 0.8, 2.5, 0.05);
      } else
        detail.append(
          el("small", "", b.locked ? "位置とサイズは固定中です" :
            !allowed ? "ぶち抜きを ON にすると上下のコマに重ねられます" :
            !stage.spanArea.up && !stage.spanArea.down ? "隣のコマに画像があるときに重ねられます" :
            (stage.spanArea.up && stage.spanArea.down ? "上下" : stage.spanArea.up ? "上" : "下") +
              "のコマまでドラッグできます ・ 青い点でサイズ変更"),
        );
    }
  }
  // Per-open view only. Never put this on an anchor, pose or history entry.
  let view = null;
  function canvas(card, frame, strip) {
    const owner = panelId + "/" + slot;
    if (view?.owner !== owner) view = {owner, scale:1, x:0, y:0};
    const v = view, surface = el("div","ct-window"), board = el("div","ct-board");
    card.classList.add("ct-single");
    board.append(frame.closest(".ct-joint") || frame);
    surface.append(board);
    card.append(surface);
    const region = board.firstElementChild, fitRule = region.style.maxWidth;
    const zoom = el("div","ct-zoom");
    const percent = el("output");
    const reset = button("全体", () => { Object.assign(v,{scale:1,x:0,y:0,fitKey:null}); show(); });
    reset.title = "表示の倍率と位置を戻す";
    const step = (factor,label,tip) => {
      const b = button(label, () => focus({...v}, v.scale * factor, 0,0,0,0));
      b.setAttribute("aria-label",tip);
      return b;
    };
    zoom.append(step(1/1.25,"−","表示を縮小"),percent,step(1.25,"＋","表示を拡大"),reset);
    strip.append(zoom);
    // Translation is in screen pixels, relative to the center of the viewport.
    function show() {
      // The bottom toolbar can change height mid-selection. Anchor the canvas
      // in screen space so a second tap hits the same balloon.
      const bounds = surface.getBoundingClientRect();
      const center = bounds.top + bounds.height/2;
      if (v.center != null && v.viewport === innerHeight) v.y += v.center - center;
      v.center = center;
      v.viewport = innerHeight;
      // Freeze the fitted width across tool/selection changes. Refit only on
      // request or when the screen or image aspect ratio actually changes.
      const fitKey = [fitRule,innerWidth,innerHeight].join("/");
      if (v.fitKey !== fitKey) {
        region.style.maxWidth = fitRule;
        // Leave room for the balloon toolbar before the first selection, so
        // selecting a balloon cannot hide the lower panel or move the target.
        if (!target && region.classList.contains("ct-joint")) {
          const reserve = Math.min(134,bounds.height*.36);
          const free = Math.max(0,bounds.height-region.offsetHeight);
          if (free < reserve) {
            const h = Math.max(1,region.offsetHeight);
            const width = Math.max(96,region.offsetWidth*(bounds.height-reserve-10)/h);
            region.style.maxWidth = width + "px";
          }
          v.y = Math.min(0,(bounds.height-region.offsetHeight)/2-reserve);
        }
        v.width = getComputedStyle(region).width;
        v.fitKey = fitKey;
      }
      if (region.style.maxWidth !== v.width) region.style.maxWidth = v.width;
      const limit = (viewport, size) => Math.max(0,(viewport + size*v.scale)/2 - Math.min(48,size*v.scale/2,viewport/2));
      const x = limit(surface.clientWidth,region.offsetWidth);
      const y = limit(surface.clientHeight,region.offsetHeight);
      v.x = clamp(v.x,-x,x);
      v.y = clamp(v.y,-y,y);
      board.style.transform = "translate("+v.x+"px,"+v.y+"px) scale("+v.scale+")";
      board.style.setProperty("--ct-inverse",1/v.scale);
      board.zoomFactor = v.scale;
      const label = Math.round(v.scale*100)+"%";
      if (percent.value !== label) percent.value = label;
    }
    // Keep the point originally under the fingers under their moving midpoint.
    function focus(from,scale,ax,ay,bx,by) {
      v.scale = clamp(scale,0.5,6);
      const k = v.scale / from.scale;
      v.x = bx + (from.x - ax)*k;
      v.y = by + (from.y - ay)*k;
      show();
    }
    surface.paint = show;
    observer.observe(surface);
    surface.addEventListener("wheel", e => {
      e.preventDefault();
      if (surface.classList.contains("ct-moving")) return;
      const r = surface.getBoundingClientRect();
      const x = e.clientX-r.left-r.width/2, y = e.clientY-r.top-r.height/2;
      focus({...v},v.scale*Math.exp(-clamp(e.deltaY*(e.deltaMode ? 18 : 1),-150,150)*.002),x,y,x,y);
    },{passive:false});
    gestures(frame,surface,v,focus);
  }
  let lastTap;
  function gestures(frame,surface,v,focus) {
    const points = new Map();
    let kind, id, axis, line, box, base, draft, start, from, textSize, minY, maxY, moved, multiple;
    const sample = () => {
      const [a, b=a] = points.values(), r=surface.getBoundingClientRect();
      return { x:(a.x+b.x-r.width)/2-r.left, y:(a.y+b.y-r.height)/2-r.top,
        dist:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)), angle:Math.atan2(a.y-b.y,a.x-b.x) };
    };
    function rebase() {
      start = sample();
      from = {...v};
      if (draft) base = {...draft};
    }
    const hit = e => {
      const n = e.target.closest(".ct-box");
      return frame.contains(n) ? n : null;
    };
    surface.onpointerdown = e => {
      if (e.button || points.size>=2 || e.target.closest("button")) return;
      const node=hit(e);
      if (!points.size) {
        id=node?.dataset.id;
        line=current.lines.find(l=>l.field.cid===id);
        axis=e.target.closest(".ct-grip")?.dataset.axis;
        moved=multiple=false;
        const photo=target==="image" && frame.contains(e.target);
        box=line ? boxOf(line) : photo ? image()?.pose : null;
        kind=box && !box.locked ? (line ? "box" : "image") : "pan";
        draft=kind==="pan" ? null : {...box};
        if (kind==="box") {
          const size=measure(node);
          if (box.auto) Object.assign(draft,size);
          const span = node.span;
          minY=span.min;
          maxY=span.max;
          draft.breakThrough=span.enabled;
          if (!axis) draft.y=span.y;
          const text=node.querySelector(".ct-text");
          textSize={w:text.offsetWidth,h:text.offsetHeight};
        }
      } else {
        multiple=true;
        lastTap=null;
        // A pinch straddling a balloon and the background is a view gesture.
        // Keep intentional two-finger edits on a selected balloon or photo.
        if (kind==="box" && (id!==target || node?.dataset.id!==id || axis)) {
          if (moved) frame.paint();
          kind="pan"; draft=null;
        }
      }
      surface.setPointerCapture(e.pointerId);
      surface.classList.add("ct-moving");
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      rebase();
    };
    surface.onpointermove = e => {
      if (!points.has(e.pointerId)) return;
      points.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const cur=sample(), two=points.size===2;
      if (!moved && !two && Math.hypot(cur.x-start.x,cur.y-start.y)<4) return;
      moved=true;
      lastTap=null;
      const scale=two ? cur.dist/start.dist : 1;
      if (kind==="pan") {
        focus(from,from.scale*scale,start.x,start.y,cur.x,cur.y);
        return;
      }
      const bounds=frame.getBoundingClientRect();
      const dx=(cur.x-start.x)/bounds.width, dy=(cur.y-start.y)/bounds.height;
      if (two) {
        if (kind==="image") {
          draft.scale=clamp(base.scale*scale,.1,8);
          draft.angle=(base.angle+(cur.angle-start.angle)*180/Math.PI)%360;
        } else {
          draft.font=clamp(base.font*scale,.018,.12);
          if (!base.auto) {
            draft.w=clamp(base.w*scale,.05,2);
            draft.h=clamp(base.h*scale,.05,2);
          }
        }
      } else if (axis) {
        resizeBox(draft,base,axis,dx,dy,textSize,frame.clientWidth,frame.clientHeight);
      } else {
        const photo=kind==="image";
        draft.x=clamp(base.x+dx,photo?-3:0,photo?4:1);
        draft.y=clamp(base.y+dy,photo?-3:minY,photo?4:maxY);
      }
      frame.paint(draft,kind==="image" ? "image" : id);
    };
    surface.onpointerup = e => {
      if (!points.delete(e.pointerId)) return;
      if (points.size) { rebase(); return; }
      surface.classList.remove("ct-moving");
      if (moved || multiple) {
        if (moved && draft) {
          if (kind==="box" && target!==id) { target=id; tab=""; }
          patch(draft);
        }
        return;
      }
      if (line && !axis) {
        const now=performance.now();
        if (lastTap?.id===id && now-lastTap.time<350) {
          lastTap=null;
          edit(line);
        } else {
          lastTap={id,time:now};
          if (target!==id) select(id);
        }
      } else {
        lastTap=null;
        if (!axis && target && target!=="image") select(null);
      }
    };
    surface.onlostpointercapture = surface.onpointercancel = e => {
      if (!points.has(e.pointerId)) return;
      points.clear();
      surface.classList.remove("ct-moving");
      lastTap=null;
      if (draft) frame.paint();
    };
  }
  return feed;
}

async function exportBook(api) {
  try {
    // Keep a metadata snapshot from the click, then encode one page at a time.
    // Avoid one large base64 string followed by a second book-sized JSON string.
    const work=api.work(), pages=structuredClone(work.pages);
    const head=JSON.stringify({format:"conte/1",name:work.name,characters:work.lineCharacters});
    const parts=[head.slice(0,-1)+',"pages":['];
    for (let i=0;i<pages.length;i++) {
      const page=pages[i];
      delete page.nameImageId;
      delete page.balloons;
      for(const item of [page,...page.entries]){
        delete item.parsed;
        for(const view of [item.conte,item.conte?.second])
          if(view?.asset) view.asset=await dataUrl(await original(view.asset));
      }
      if(i) parts.push(",");
      parts.push(new Blob([JSON.stringify(page)]));
      pages[i]=null;
    }
    parts.push("]}");
    const a=el("a");
    a.href=URL.createObjectURL(new Blob(parts,{type:"application/json"}));
    a.download =
      "conte-" + new Date().toISOString().replaceAll(":", "-") + ".json";
    const d = el("dialog", "ct-save");
    a.textContent = "JSONをダウンロード";
    d.append(
      el("h2", "", "脚本＋コンテの保存"),
      el("p", "", "ネーム面の画像は含まれません。"),
      a,
      button("閉じる", () => d.close()),
    );
    document.body.append(d);
    d.showModal();
    d.onclose = () => {
      d.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    };
  } catch (e) {
    alert("保存に失敗しました。" + e.message);
  }
}
async function importBook(api, file) {
  const data = JSON.parse(await file.text());
  function check(v) {
    if (!v) throw Error();
  }
  check(
    data.format === "conte/1" &&
      typeof data.name === "string" &&
      Array.isArray(data.pages) &&
      data.pages.length,
  );
  const characters = data.characters ?? [];
  check(
    Array.isArray(characters) &&
      characters.every(
        (c) =>
          typeof c.name === "string" &&
          typeof c.abbreviation === "string" &&
          ["left", "right", "neutral"].includes(c.side),
      ),
  );
  const pages = [];
  for (const p of data.pages) {
    const page = { entries: [], balloons: [] };
    pages.push(page);
    for (const obj of [p, ...p.entries]) {
      let out = page;
      if (obj !== p) {
        check(["field", "boundary", "pause"].includes(obj.type));
        if (obj.type === "field") {
          check(typeof obj.raw === "string");
          out = api.make(obj.raw);
          if (obj.chosenKind) {
            check(["serif", "monologue", "narration"].includes(obj.chosenKind));
            out.chosenKind = obj.chosenKind;
          }
          for (const key of ["box","box2"]) if (obj[key]) {
            check(
              [
                "x",
                "y",
                "font",
                "w",
                "h",
                "stroke",
                "spacing",
                "leading",
                "face",
                "z",
                "length",
                "base",
                "direction",
              ].every((k) => Number.isFinite(obj[key][k])),
            );
            check(obj[key].breakThrough == null || typeof obj[key].breakThrough === "boolean");
            const name = obj[key].localFont;
            check(name == null || (typeof name === "string" && name.length <= 100));
            out[key] = obj[key];
          }
        } else out = { type: obj.type };
        page.entries.push(out);
      }
      if (obj.memo) {
        check(
          typeof obj.memo.text === "string" &&
            typeof obj.memo.size === "string",
        );
        out.memo = obj.memo;
      }
      for (const [i,c] of [obj.conte,obj.conte?.second].entries()) if (c) {
        check(
          c.ratio > 0 &&
            Number.isFinite(c.ratio) &&
            ["x", "y", "angle", "scale"].every((k) =>
              Number.isFinite(c.pose[k]),
            ),
        );
        const view = { pose:c.pose,ratio:c.ratio };
        if(i)out.conte.second=view; else out.conte=view;
        if (c.asset) {
          check(/^data:image\/[-+.\w]+;base64,/i.test(c.asset));
          view.asset = await assetFor(await (await fetch(c.asset)).blob());
        }
      }
    }
    ensureIds(page);
    importLayout(p,page);
  }
  return [data.name + "（復元）", pages, characters];
}


// The editor and the continuous preview share image transforms and lettering.
function prepareFrame(frame, panel, editing, track, getTarget = () => null, index=cover(panel.anchor), compact=false, copyOnly=false) {
  const data = slotData(panel.anchor,index), ratio = data?.ratio ?? 1.35;
  let img, imageLayer, crop, stretchLayer, objectURL;
  if (data?.asset) {
    img = el("img");
    img.draggable = false;
    img.alt = "コンテ";
    const asset=data.asset;
    img.loading = "eager";
    if(!editing) img.decoding="async";
    let usedOriginal=false;
    const alive=()=>frame.isConnected && frame.contains(img);
    async function load(full) {
      if(full) usedOriginal=true;
      try {
        const src=await (full ? original(asset) : imagePart(asset,"thumb"));
        if(!alive()) return;
        if(!src || (src instanceof Blob && !src.size)) throw Error("missing image");
        if(objectURL) URL.revokeObjectURL(objectURL);
        objectURL=undefined;
        if(typeof src==="string") img.src=src;
        else {
          objectURL=URL.createObjectURL(src);
          track(objectURL);
          img.src=objectURL;
        }
      } catch {
        if(!alive()) return;
        if(!full) return load(true);
        img.alt="元画像を読み込めません";
      }
    }
    // A corrupt v21 thumbnail also falls back on decode errors.
    img.onerror=()=>{
      if(!alive()) return;
      if(!usedOriginal) load(true);
      else img.alt="元画像を読み込めません";
    };
    if(!copyOnly) load(editing);
    if (frame.classList.contains("ct-bridge") || frame.classList.contains("ct-neighbor")) {
      crop = el("div","ct-image-clip");
      stretchLayer = el("div","ct-image-transform");
      stretchLayer.style.cssText = "position:absolute;inset:0;transform-origin:top left";
      stretchLayer.append(img);
      crop.append(stretchLayer);
      imageLayer = crop;
    } else imageLayer = img;
  } else frame.classList.add("ct-empty");
  function paintImage(draft, activeId) {
    if (!img) return;
    const pose = (activeId === "image" && draft) || data.pose;
    Object.assign(img.style, {
      left: pct(pose.x),
      top: pct(compact ? compactTop(pose, compactHeight(data)) : pose.y),
      width: pct(Math.min(1, data.asset.ratio / ratio)),
      transform:
        "translate(-50%,-50%) rotate(" + pose.angle + "deg) scale(" +
        (pose.mirror ? -pose.scale : pose.scale) + "," + pose.scale + ")",
    });
    if (stretchLayer) {
      // Keep the clipping rectangle fixed. Only its inner layer is scaled.
      // WebKit need not re-composite a transformed overflow:hidden element.
      const value = frame.layoutStretch;
      const stretch = Number.isFinite(value) && value>0 ? value : 1;
      Object.assign(stretchLayer.style,{
        bottom:"auto",height:100/stretch+"%",transform:Math.abs(stretch-1)>1e-6?"scaleY("+stretch+")":"none"
      });
    }
    if (imageLayer.parentNode !== frame) frame.prepend(imageLayer);
  }
  // The image must exist even if a resize callback is deferred by the browser.
  // Keep that same node attached when only the balloon or frame size is repainted.
  paintImage(undefined, getTarget());
  frame.paint = (draft, activeId = getTarget()) => {
    for (const child of [...frame.children]) if (child !== imageLayer) child.remove();
    paintImage(draft, activeId);
    for (const l of panel.lines) {
      const active = l.field.cid === activeId;
      const box = (active && draft) || (index ? l.field.box2 || secondaryBox(l.field.box) : l.field.box);
      if (!box.hidden) drawBox(frame, l, box, active);
    }
    joinContours(frame);
  };
}

// Leave script entries untouched when projecting a page into the reading view.
export function clipboardImage(data) {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (file) return file;
  }
  return Array.from(data.files ?? []).find(file => file.type.startsWith("image/")) ?? null;
}
function mountFeed(api, edit, attachImage) {
  const $ = id => document.getElementById(id);
  const shell = $("editor-shell"), scroll = $("script-scroll");
  const toggle = $("display-conte"), only = $("conte-only"), script = $("script-face-button");
  const active = new Set();
  const pasteDialog = el("dialog", "ct-save ct-paste-dialog");
  const pasteTitle = el("h2"), pasteArea = el("div","ct-paste-input"),
    pasteStatus = el("p","ct-paste-status");
  pasteTitle.id = "conte-paste-title";
  pasteDialog.setAttribute("aria-labelledby",pasteTitle.id);
  pasteArea.contentEditable = "true";
  pasteArea.tabIndex = 0;
  pasteArea.setAttribute("role","textbox");
  pasteArea.setAttribute("aria-label","コンテ画像の貼り付け先");
  pasteArea.setAttribute("inputmode","none");
  pasteArea.spellcheck = false;
  pasteStatus.setAttribute("role","status");
  const pasteButton = button("コピーした画像を貼り付け", async () => {
    const target = pasteTarget;
    if (!target || saving) return;
    saving = true;
    pasteButton.disabled = fileButton.disabled = true;
    let file;
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(type => type.startsWith("image/"));
        if (type) { file = await item.getType(type); break; }
      }
      if (!file) setPasteStatus(target, "コピーした画像が見つかりません。画像をコピーし直してください。");
    } catch {
      setPasteStatus(target, "下の欄を長押しして「ペースト」、PCでは Ctrl+V / ⌘V をお試しください。");
    } finally {
      saving = false;
      pasteButton.disabled = fileButton.disabled = false;
    }
    if (file) await savePaste(file, target);
  });
  function setPasteStatus(target, text) {
    if (pasteDialog.open && pasteTarget === target) pasteStatus.textContent = text;
  }
  let pasteTarget = null, saving = false;
  const fileInput = el("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.hidden = true;
  const fileButton = button("写真・ファイルから選ぶ", () => {
    if (!saving) fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (file) void savePaste(file, pasteTarget);
  });
  const actions = el("div", "ct-attach-actions");
  actions.append(fileButton, pasteButton);
  pasteDialog.append(pasteTitle,actions,pasteArea,pasteStatus,fileInput,
    button("閉じる",() => { if (!saving) pasteDialog.close(); }));
  document.body.append(pasteDialog);
  pasteArea.addEventListener("beforeinput", e => e.preventDefault());
  pasteDialog.addEventListener("paste", e => {
    e.preventDefault();
    if (saving) return;
    const image = clipboardImage(e.clipboardData);
    if (image) void savePaste(image, pasteTarget);
    else setPasteStatus(pasteTarget, "画像が見つかりません。リンクではなく、画像そのものをコピーしてください。");
  });
  async function savePaste(file, target) {
    if (!target || pasteTarget !== target || !pasteDialog.open || saving) return;
    saving = true;
    pasteButton.disabled = fileButton.disabled = true;
    setPasteStatus(target, "画像を取り込み中…");
    try {
      const editButton = await attachImage(file, target);
      if (pasteDialog.open && pasteTarget === target) pasteDialog.close();
      const row = api.views().get(target.page)?.panels.get(target.anchor)?.parentElement;
      (editButton ?? row?.querySelector(".ct-stage"))?.focus({preventScroll:true});
    } catch (error) {
      setPasteStatus(target, error?.message?.includes("してください")
        ? error.message : "画像を開けませんでした。PNGかJPEGをお試しください。");
    } finally {
      saving = false;
      pasteButton.disabled = fileButton.disabled = false;
    }
  }
  pasteDialog.addEventListener("cancel", e => { if (saving) e.preventDefault(); });
  function openPaste(page, anchor, index, slot=0) {
    const work = api.work();
    if (!work || pasteDialog.open || saving) return;
    pasteTarget = {page, anchor, work, slot};
    pasteTitle.textContent = (work.pages.indexOf(page)+1) + "ページ・" + (index+1) +
      "コマ目・"+(slot+1)+"枚目" + (slotData(anchor,slot)?.asset ? "の画像を差し替え" : "にコンテを添付");
    pasteArea.textContent = "ここを長押ししてペースト / Ctrl+V / ⌘V";
    pasteStatus.textContent = "";
    pasteButton.hidden = typeof navigator.clipboard?.read !== "function";
    pasteDialog.showModal();
    pasteArea.focus({preventScroll:true});
  }
  let owner, reading = false;
  const layout=mountLayout(api,{shell,scroll,rebuild});
  const inline = () => !!api.work()?.scriptDisplay?.conte;
  // Only keep ink and image nodes near the viewport. The measured stage,
  // focus target, candidate selector and aspect ratio never leave the page.
  const shown=new Set(), closeBy=new Set();
  const resize = new ResizeObserver(entries => {
    for (const {target} of entries) {
      if (!shown.has(target) || !target.isConnected || !target.clientWidth) continue;
      if (target.lastWidth!==target.clientWidth || target.lastHeight!==target.clientHeight) {
        target.paint();
        target.lastWidth=target.clientWidth;target.lastHeight=target.clientHeight;
      }
    }
  });
  function release(frame) {
    resize.unobserve(frame);
    const ink=frame.contourLayer?.parentNode;
    frame.contourLayer?.remove();
    if (ink && !ink.childElementCount) ink.remove();
    frame.contourLayer=null;
    const card=frame.parentElement;
    if(card?.objectURL) {
      URL.revokeObjectURL(card.objectURL);
      card.objectURL=null;
    }
    frame.querySelector("img")?.removeAttribute("src");
    frame.replaceChildren();
    frame.paint=null;
    shown.delete(frame);
  }
  function display(frame) {
    if(!frame?.isConnected || shown.has(frame) || !frame.clientWidth) return;
    frame.mount(false);
    frame.lastWidth=frame.clientWidth;frame.lastHeight=frame.clientHeight;
    shown.add(frame);
    resize.observe(frame);
  }
  function reconcile() {
    const required=new Set(closeBy);
    // A balloon can belong to the adjacent source, even over a large gutter.
    for(const f of closeBy) if(f.spanArea) {
      for(const n of f.related || []) if(n) required.add(n);
    }
    for(const f of shown) if(!required.has(f)) release(f);
    for(const f of required) display(f);
  }
  const near = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      if (target.mount && target.isConnected && isIntersecting) closeBy.add(target);
      else closeBy.delete(target);
    }
    reconcile();
  }, {root:scroll,rootMargin:"420px 0px"});
  function discard(card) {
    const frame = card.querySelector(".ct-stage");
    if (frame) {
      closeBy.delete(frame);
      near.unobserve(frame);
      if(frame.paint) release(frame);
      frame.mount=frame.forCopy=frame.related=null;
    }
    active.delete(card);
    card.remove();
  }
  function clean() {
    for (const card of active) if (!card.isConnected) discard(card);
  }
  new MutationObserver(events=>{
    if(events.some(e=>e.removedNodes.length && !e.target.closest(".ct-inline,.ct-contours"))) clean();
  }).observe($("page-list"), {childList:true,subtree:true});

  // UI preference only. Never use a panel number or an adjacent panel as fallback.
  const choices = new Map();
  const prefKey = id => "scriptbook:conte-candidate:"+location.pathname+":"+id;
  function remember(anchor,n) {
    choices.set(anchor.cid,n);
    try {localStorage.setItem(prefKey(anchor.cid),String(n));} catch {}
  }
  function choice(anchor) {
    if (!choices.has(anchor.cid)) {
      let value;
      try { value=localStorage.getItem(prefKey(anchor.cid)); } catch {}
      choices.set(anchor.cid,value==="1"?1:value==="0"?0:cover(anchor));
    }
    return reading ? coverFor(anchor) : choices.get(anchor.cid);
  }
  // Keep the selected candidate if it has artwork. Do not borrow an image
  // from another panel or change the remembered choice for an empty slot.
  function coverFor(anchor) {
    const n = choices.get(anchor.cid);
    return n != null && slotData(anchor,n)?.asset ? n : cover(anchor);
  }
  function controls(card, page, anchor, index, candidate) {
    const dots=el("div","ct-candidates");
    dots.setAttribute("role","group");
    dots.setAttribute("aria-label",(index+1)+"コマ目のコンテ候補");
    function choose(n) {
      if (n===candidate || !card.isConnected || reading) return;
      const view=api.views().get(page);
      const row=view?.panels.get(anchor)?.parentElement;
      if (!row || !row.contains(card)) return;
      const top=row.getBoundingClientRect().top;
      remember(anchor,n);
      refresh(page,view);
      api.reflow(page);
      scroll.scrollTop+=row.getBoundingClientRect().top-top;
    }
    for(const i of [0,1]) {
      const dot=button("",e=>{e.stopPropagation();choose(i)});
      dot.setAttribute("aria-label","第"+(i+1)+"候補");
      dot.setAttribute("aria-pressed",String(candidate===i));
      dots.append(dot);
    }
    card.append(dots);
    swipe(card,choose);
  }
  function refresh(p, view) {
    view.tab.hidden = reading && !api.panels(p).some(p => hasImage(p.anchor));
    if (!(inline() || reading) || !view.node.isConnected) return;
    const panels = scene(p, api);
    const layoutKey = layout.refresh(p,view,panels,reading,anchor=>{
      const data=slotData(anchor,choice(anchor));
      return data?.asset ? previewRatio(data) : 0;
    });
    let preceding = "";
    for (const panel of panels) {
      const {anchor, index} = panel, candidate=choice(anchor), data=slotData(anchor,candidate);
      const parent = view.panels.get(anchor)?.parentElement;
      if (!parent) continue;
      const old = parent.querySelector(".ct-inline");
      const prev = reading && panels[index - 1]?.anchor;
      const above = prev && slotData(prev,choice(prev));
      const upperRatio = above?.asset ? previewRatio(above) : 0;
      const next = reading && panels[index + 1]?.anchor;
      const below = next && slotData(next,choice(next));
      const lowerRatio = below?.asset ? previewRatio(below) : 0;
      const ratio = previewRatio(data);
      const key = JSON.stringify([fontRevision, layoutKey, parent.layoutPose, prev && view.panels.get(prev)?.parentElement?.layoutPose, next && view.panels.get(next)?.parentElement?.layoutPose, reading, index, candidate, preceding, upperRatio, lowerRatio, data?.pose, data?.ratio]);
      const textKey=JSON.stringify(panel.lines.map(l => [l.field.cid,l.kind,l.text,l.field.box,l.field.box2]));
      // A change of height above moves every following stamp on the page.
      if (reading && data?.asset) preceding += "/" + ratio;
      if (old && old.asset === data?.asset && old.key === key && old.dataset.cid===anchor.cid) {
        if(old.textKey!==textKey) {
          old.textKey=textKey;
          old.updateText?.(panel.lines);
        }
        continue;
      }
      if (old) discard(old);
      const card = el("div","ct-inline");
      card.asset = data?.asset;
      card.dataset.cid=anchor.cid;
      card.dataset.candidate=String(candidate+1);
      card.key = key;card.textKey=textKey;
      parent.append(card);
      active.add(card);
      const label = (index + 1) + "コマ目";
      const open = e => {
        e.stopPropagation();
        const hit = reading ? e.target.closest(".ct-box") : null;
        edit(p, anchor, candidate, hit?.dataset.id);
      };
      if (!reading && !data?.asset) {
        const attach = button("＋ コンテを添付", e => {
          e.stopPropagation();
          openPaste(p,anchor,index,candidate);
        });
        attach.className = "ct-attach";
        attach.setAttribute("aria-label", label + "の第"+(candidate+1)+"候補にコンテを添付");
        if (hasImage(anchor)) attach.style.aspectRatio=String(previewRatio(slotData(anchor,1-candidate)));
        card.append(attach);
        controls(card,p,anchor,index,candidate);
      }
      if (!data?.asset) continue;
      const frame = el("div","ct-stage");
      const placed=reading && parent.layoutPose;
      frame.style.aspectRatio = String(placed ? placed[2]/placed[3] : ratio);
      if(placed) frame.layoutStretch=ratio*placed[3]/placed[2];
      if (reading) {
        const abovePose=prev && view.panels.get(prev)?.parentElement?.layoutPose;
        const belowPose=next && view.panels.get(next)?.parentElement?.layoutPose;
        frame.spanArea = {
          up: placed ? (abovePose ? Math.max(0,(placed[1]-abovePose[1])/placed[3]) : 0) : upperRatio ? ratio/upperRatio : 0,
          down: placed ? (belowPose ? Math.max(0,(belowPose[1]+belowPose[3]-placed[1]-placed[3])/placed[3]) : 0) : lowerRatio ? ratio/lowerRatio : 0,
        };
        if (upperRatio || lowerRatio || layoutKey) frame.classList.add("ct-bridge");
      }
      frame.tabIndex = 0;
      frame.role = "button";
      frame.setAttribute("aria-label", label + "のコンテを編集");
      frame.onclick = open;
      frame.onkeydown = e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open(e);
        }
      };
      card.append(frame);
      if(!reading) frame.style.contain='layout paint';
      card.updateText=lines=>{
        panel.lines=lines;
        if(!frame.paint) return;
        panel.lines=lines.map(l=>({...l,field:{...l.field}}));
        arrange(panel);
        frame.paint();
      };
      frame.mount=copyOnly=>{
        if(!frame.paint) {
          panel.lines=panel.lines.map(l=>({...l,field:{...l.field}}));
          arrange(panel);
          prepareFrame(frame, panel, false, url=>card.objectURL=url, undefined,candidate,true,copyOnly);
          frame.paint();
        }
      };
      frame.forCopy=()=>{
        if(frame.paint) return;
        frame.mount(true);
        return ()=>release(frame);
      };
      near.observe(frame);
      if (!reading) controls(card,p,anchor,index,candidate);
    }
    if(reading) {
      const stages=panels.map(({anchor})=>view.panels.get(anchor)?.parentElement.querySelector(".ct-stage"));
      stages.forEach((f,i)=>{if(f) f.related=[stages[i-1],stages[i+1]]});
      if(closeBy.size) reconcile();
    }
    layout.finishPage(view);
  }
  function sync() {
    if (owner !== api.work()) {
      owner = api.work();
      reading = false;
    }
    shell.dataset.conteView = reading ? "only" : inline() ? "inline" : "off";
    toggle.disabled = only.disabled = !owner;
    toggle.textContent = inline() ? "コンテ ON" : "コンテ OFF";
    toggle.setAttribute("aria-pressed",String(inline()));
    only.setAttribute("aria-pressed",String(reading));
    if (!scroll.hidden) script.setAttribute("aria-pressed", String(!reading));
    $("conte-open").disabled = !owner;
    layout.sync(reading);
  }
  function rebuild() {
    sync();
    if (reading || inline()) {
      for (const [p,view] of api.views()) refresh(p,view);
    } else {
      for (const view of api.views().values()) view.tab.hidden = false;
      for (const card of active) discard(card);
    }
    clean();
    layout.controls();
  }
  function capture(page,anchor) {
    const frame = api.views().get(page)?.node;
    const row = api.views().get(page)?.panels.get(anchor)?.parentElement;
    const rowOffset = row && row.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
    const edge = scroll.getBoundingClientRect().top + parseFloat(getComputedStyle(scroll).paddingTop);
    return {
      work: api.work(), page, reading, anchorId:anchor.cid, pageId:page.nameImageId, rowOffset,
      inset: Math.max(0, edge - (frame?.getBoundingClientRect().top ?? edge)),
    };
  }
  function restore({page,inset,pageId,anchorId,rowOffset}) {
    if (!api.views().has(page)) page=api.work()?.pages.find(p=>p.nameImageId===pageId);
    if (!api.views().has(page)) return;
    // Anchor to the page that owns the image, not whichever earlier page
    // became visible when the browser focused the attachment button.
    api.jump(page);
    api.reflow();
    const anchor=api.panels(page).find(item=>item.anchor.cid===anchorId)?.anchor;
    const row=api.views().get(page)?.panels.get(anchor)?.parentElement;
    if(row && row.getClientRects().length && Number.isFinite(rowOffset))
      scroll.scrollTop+=row.getBoundingClientRect().top-scroll.getBoundingClientRect().top-rowOffset;
    else scroll.scrollTop+=inset;
  }
  function switchView(action) {
    if (!api.work() || api.isComposing()) return;
    const fromName = scroll.hidden;
    if (!api.start()) return;
    const top = scroll.getBoundingClientRect().top;
    const rows = [...scroll.querySelectorAll(".script-panel")];
    let row = rows.find(n => n.getBoundingClientRect().bottom > top+2);
    if (action === "only" && !reading && row) {
      const attached = new Set();
      for (const [page, view] of api.views())
        for (const {anchor} of api.panels(page))
          if (hasImage(anchor)) attached.add(view.panels.get(anchor)?.parentElement);
      row = rows.slice(rows.indexOf(row)).find(r => attached.has(r)) ??
        rows.findLast(r => attached.has(r)) ?? row;
    }
    const before = row?.getBoundingClientRect();
    if (action === "toggle") {
      const w = api.work();
      w.scriptDisplay = {...(w.scriptDisplay ?? {mode:"line",memos:true}), conte:!inline()};
      api.save();
    } else reading = action === "only" && (fromName || !reading);
    rebuild();
    api.reflow();
    if (row) {
      const after = row.getBoundingClientRect();
      const y = before.top >= scroll.getBoundingClientRect().bottom ? top : before.top;
      scroll.scrollTop += after.top - Math.max(y,top - Math.max(0,after.height-64));
    }
  }
  toggle.onclick = () => switchView("toggle");
  only.onclick = () => switchView("only");
  script.addEventListener("click", () => { if (reading) switchView("script"); });
  $("name-face-button").addEventListener("click", () => {
    if (scroll.hidden && reading) {
      reading = false;
      rebuild();
    }
  });
  rebuild();
  return {sync,refresh,rebuild,capture,restore,remember,coverFor,openAttach:openPaste};
}
