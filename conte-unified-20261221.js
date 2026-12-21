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
      ...best,
      w: 0.23,
      h: 0.45,
      font: 0.044,
      spacing: 0,
      leading: 1.2,
      face: 0,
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
function drawBox(stage, line, b, active) {
  const shape = b.shape ?? (line.kind === "serif" ? 0 : 2);
  const node = el("div", "ct-box"),
    text = el("div", "ct-text"),
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  node.dataset.id = line.field.cid;
  node.append(svg, text);
  stage.append(node);
  const W = stage.clientWidth,
    H = stage.clientHeight;
  const font = W * b.font;
  Object.assign(text.style, {
    fontSize: font + "px",
    fontFamily: fonts[b.face],
    fontWeight: b.bold ? "bold" : "normal",
    lineHeight: String(b.leading),
    letterSpacing: b.spacing + "em",
    textAlign: b.center ? "center" : "start",
    writingMode: b.horizontal ? "horizontal-tb" : "vertical-rl",
    maxInlineSize: (b.horizontal ? W : H) * 0.73 + "px",
  });
  for (const s of line.text.split(/([!?！？]{2})/u)) {
    if (!b.horizontal && /^[!?！？]{2}$/u.test(s)) {
      let pair = el("span", "", s.replaceAll("！", "!").replaceAll("？", "?"));
      pair.style.textCombineUpright = "all";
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
      return {
        id: uid(),
        original: await dataUrl(file),
        thumb: await dataUrl(thumb),
        ratio,
      };
    return { id: uid(), original: file, thumb, ratio };
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function mountConte(api) {
  const root = el("dialog", "ct"),
    head = el("header"),
    tabs = el("nav", "script-pages"),
    main = el("section"),
    tools = el("footer"),
    status = el("small");
  const picker = el("input"),
    load = el("input");
  picker.type = load.type = "file";
  picker.accept = "image/*";
  load.accept = ".json,application/json";
  picker.hidden = load.hidden = true;
  root.append(head, tabs, main, tools, picker, load);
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
    upload,
    observer,
    scroll = 0;
  const page = () => api.work().pages[pageIndex];
  const image = () => current.anchor.conte;
  const chosen = () => current?.lines.find((l) => l.field.cid === target);
  const selected = () =>
    target === "image" ? image()?.pose : chosen()?.field.box;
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
    back();
  };
  let origin;
  root.onclose = () => {
    release();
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
    update(() => Object.assign(b, diff));
  }
  function select(id) {
    target = id;
    tab = "";
    render();
  }
  function enter(panel, id = null) {
    scroll = main.scrollTop;
    panelId = panel.anchor.cid;
    select(id);
    main.scrollTop = 0;
  }
  function chooseFile(p) {
    upload = {anchor:p.anchor, page:page(), work:api.work()};
    picker.click();
  }
  picker.onchange = async () => {
    const file = picker.files[0], destination = upload;
    picker.value = "";
    upload = null;
    if (!file || !destination) return;
    try {
      const asset = await assetFor(file);
      const {anchor, page: uploadPage, work} = destination;
      if (!root.open || api.work() !== work || !work.pages.includes(uploadPage) ||
          !api.panels(uploadPage).some((p) => p.anchor === anchor))
        return;
      const scrollTop = main.scrollTop;
      if (page() === uploadPage && panelId === anchor.cid) target = "image";
      update(() => {
        anchor.conte = {
          asset,
          ratio: anchor.conte?.ratio ?? asset.ratio,
          pose: basic(),
        };
      });
      main.scrollTop = scrollTop;
    } catch {
      alert("画像を開けません。JPEGまたはPNGをお試しください。");
    }
  };
  function render() {
    release();
    const pages = api.work().pages;
    pageIndex = clamp(pageIndex, 0, pages.length - 1);
    const panels = scene(page(), api);
    if (panels.map(arrange).some(Boolean)) api.save();
    current = panels.find((p) => p.anchor.cid === panelId);
    if (!current) panelId = target = null;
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
    main.replaceChildren();
    tools.replaceChildren();
    observer = new ResizeObserver((entries) => {
      for (const e of entries) if (e.target.isConnected) e.target.paint();
    });
    for (const panel of current ? [current] : panels) {
      const a = panel.anchor,
        data = a.conte,
        card = el("article"),
        bar = el("div", "ct-row"),
        frame = el("div", "ct-stage");
      const ratio = data?.ratio ?? 1.35;
      bar.append(
        el("strong", "", "コマ " + (panel.index + 1)),
        el("small", "", panel.lines.length + " 札"),
      );
      if (!current)
        bar.append(
          button(data?.asset ? "差し替え" : "＋ 画像", () => chooseFile(panel)),
        );
      else bar.append(button("原稿表示", () => select(null), !target));
      frame.style.aspectRatio = String(ratio);
      frame.style.maxWidth = ratio * (current ? 53 : 60) + "dvh";
      card.append(bar, frame);
      main.append(card);
      prepareFrame(frame, panel, !!current, url => urls.push(url), () => target);
      frame.paint();
      observer.observe(frame);
      if (current) {
        stage = frame;
        frame.classList.toggle("ct-photo", target === "image");
        gestures(frame);
      } else {
        frame.onclick = () => enter(panel);
        frame.tabIndex = 0;
        frame.role = "button";
        frame.onkeydown = (e) => {
          if (e.key === "Enter") enter(panel);
        };
      }
    }
    if (current) menu();
    else
      tools.append(
        button("脚本＋コンテ保存", () => exportBook(api)),
        button("新規に復元", () => load.click()),
      );
  }
  const feed = mountFeed(api, (p, anchor) => {
    if (root.open || !api.start()) return;
    const work = api.work();
    pageIndex = work.pages.indexOf(p);
    if (pageIndex < 0) return;
    origin = feed.capture(p);
    panelId = anchor.cid;
    scroll = 0;
    target = null;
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
      anchor.conte = {
        asset,
        ratio: anchor.conte?.ratio ?? asset.ratio,
        pose: basic(),
      };
    });
    feed.rebuild();
    api.reflow();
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
  function measure() {
    const n = stage.querySelector(".ct-active");
    return n
      ? {
          w: n.offsetWidth / stage.clientWidth,
          h: n.offsetHeight / stage.clientHeight,
        }
      : {};
  }
  function menu() {
    const rail = el("div", "ct-row");
    tools.append(rail);
    rail.append(
      button(
        image()?.asset ? "画像" : "＋ 画像",
        () => (image()?.asset ? select("image") : chooseFile(current)),
        target === "image",
      ),
    );
    current.lines.forEach((l, i) => {
      const b = button(
        (l.field.box.hidden ? "非表示 " : "") +
          (i + 1) +
          " " +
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
          button("差し替え", () => chooseFile(current)),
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
        range("倍率", "scale", 0.1, 8, 0.01);
        range("角度", "angle", -360, 360, 1);
      }
      return;
    }
    const line = chosen();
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
      if (!b.locked) options(toggle("自動サイズ", "auto", measure()));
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
      const zs = current.lines.map((l) => l.field.box.z);
      options(
        button("最前面", () => patch({ z: Math.max(...zs) + 1 })),
        button("最背面", () => patch({ z: Math.min(...zs) - 1 })),
        toggle("非表示", "hidden"),
      );
    } else {
      range("文字", "font", 0.018, 0.12, 0.001);
      if (tab === "文字") {
        options(
          toggle("横書き", "horizontal"),
          toggle("太字", "bold"),
          toggle("中央", "center"),
          button(["ゴシック", "明朝", "丸文字", "等幅"][b.face], () =>
            patch({ face: (b.face + 1) % fonts.length }),
          ),
        );
        range("字間", "spacing", -0.1, 0.8, 0.01);
        range("行間", "leading", 0.8, 2.5, 0.05);
      } else
        detail.append(
          el("small", "", "ダブルタップで本文編集 ・ 青い点でサイズ変更"),
        );
    }
  }
  let lastTap;
  function gestures(frame) {
    const points = new Map(),
      b = selected(),
      isImg = target === "image";
    let base,
      draft,
      origin,
      axis,
      changed = false;
    const sample = () => {
      const [a, c = a] = points.values();
      return {
        x: (a.x + c.x) / 2,
        y: (a.y + c.y) / 2,
        dist: Math.max(1, Math.hypot(a.x - c.x, a.y - c.y)),
        angle: Math.atan2(a.y - c.y, a.x - c.x),
      };
    };
    if (b && !b.locked && !b.hidden) frame.classList.add("ct-drag");
    frame.onpointerdown = (e) => {
      if (e.button || points.size >= 2) return;
      const id =
        e.target.closest(".ct-box")?.dataset.id ||
        (image()?.asset ? "image" : null);
      if (!points.size) {
        axis = e.target.dataset.axis;
        if (id && id !== "image") {
          const now = performance.now();
          if (lastTap?.id === id && now - lastTap.time < 350 && !axis) {
            lastTap = null;
            edit(current.lines.find((l) => l.field.cid === id));
            return;
          }
          lastTap = { time: now, id };
        }
        if (!b || (id !== target && !isImg) || b.locked || b.hidden) {
          const start = e;
          frame.onpointerup = (up) => {
            if (
              Math.hypot(
                up.clientX - start.clientX,
                up.clientY - start.clientY,
              ) < 8
            )
              select(id);
          };
          return;
        }
        draft = { ...b };
        if (!isImg) Object.assign(draft, measure());
      }
      frame.setPointerCapture(e.pointerId);
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      base = { ...draft };
      origin = sample();
      frame.onpointerup = (up) => {
        if (!points.delete(up.pointerId)) return;
        if (points.size) {
          base = { ...draft };
          origin = sample();
          return;
        }
        if (changed) patch(draft);
        else if (id !== target) select(id);
      };
    };
    frame.onpointercancel = () => {
      points.clear();
      frame.onpointerup = null;
      changed = false;
      lastTap = null;
      frame.paint();
    };
    frame.onpointermove = (e) => {
      if (!points.has(e.pointerId)) return;
      points.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const cur = sample(),
        dx = (cur.x - origin.x) / frame.clientWidth,
        dy = (cur.y - origin.y) / frame.clientHeight;
      if (!changed && Math.hypot(dx, dy) < 0.008 && points.size === 1) return;
      changed = true;
      lastTap = null;
      if (points.size === 2) {
        const scale = cur.dist / origin.dist;
        if (isImg) {
          draft.scale = clamp(base.scale * scale, 0.1, 8);
          draft.angle =
            (base.angle + ((cur.angle - origin.angle) * 180) / Math.PI) % 360;
        } else {
          draft.font = clamp(base.font * scale, 0.018, 0.12);
          if (!base.auto) {
            draft.w = clamp(base.w * scale, 0.05, 2);
            draft.h = clamp(base.h * scale, 0.05, 2);
          }
        }
      } else if (axis) {
        draft.auto = false;
        if (axis.includes("x")) draft.w = clamp(base.w + 2 * dx, 0.05, 2);
        if (axis.includes("y")) draft.h = clamp(base.h + 2 * dy, 0.05, 2);
      } else {
        draft.x = clamp(base.x + dx, isImg ? -3 : 0, isImg ? 4 : 1);
        draft.y = clamp(base.y + dy, isImg ? -3 : 0, isImg ? 4 : 1);
      }
      frame.paint(draft);
    };
  }
  return feed;
}

async function exportBook(api) {
  try {
    const work = api.work(),
      pages = structuredClone(work.pages);
    for (const page of pages) {
      delete page.nameImageId;
      delete page.balloons;
      for (const item of [page, ...page.entries]) {
        delete item.parsed;
        const asset = item.conte?.asset;
        if (!asset) continue;
        item.conte.asset = await dataUrl(asset.original);
      }
    }
    const a = el("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify({
            format: "conte/1",
            name: work.name,
            pages,
            characters: work.lineCharacters,
          }),
        ],
        { type: "application/json" },
      ),
    );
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
          if (obj.box) {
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
              ].every((k) => Number.isFinite(obj.box[k])),
            );
            out.box = obj.box;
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
      const c = obj.conte;
      if (c) {
        check(
          c.ratio > 0 &&
            Number.isFinite(c.ratio) &&
            ["x", "y", "angle", "scale"].every((k) =>
              Number.isFinite(c.pose[k]),
            ),
        );
        out.conte = { pose: c.pose, ratio: c.ratio };
        if (c.asset) {
          check(/^data:image\/[-+.\w]+;base64,/i.test(c.asset));
          out.conte.asset = await assetFor(await (await fetch(c.asset)).blob());
        }
      }
    }
    ensureIds(page);
  }
  return [data.name + "（復元）", pages, characters];
}


// The editor and the continuous preview share image transforms and lettering.
function prepareFrame(frame, panel, editing, track, getTarget = () => null) {
  const data = panel.anchor.conte, ratio = data?.ratio ?? 1.35;
  let img;
  if (data?.asset) {
    img = el("img");
    img.draggable = false;
    img.alt = "コンテ";
    img.loading = editing ? "eager" : "lazy";
    const src = editing ? data.asset.original : data.asset.thumb;
    if (typeof src === "string") img.src = src;
    else {
      img.src = URL.createObjectURL(src);
      track(img.src);
    }
  } else frame.classList.add("ct-empty");
  frame.paint = (draft) => {
    frame.replaceChildren();
    if (img) {
      const target = getTarget();
      const pose = (target === "image" && draft) || data.pose;
      Object.assign(img.style, {
        left: pct(pose.x),
        top: pct(pose.y),
        width: pct(Math.min(1, data.asset.ratio / ratio)),
        transform:
          "translate(-50%,-50%) rotate(" +
          pose.angle +
          "deg) scale(" +
          (pose.mirror ? -pose.scale : pose.scale) +
          "," +
          pose.scale +
          ")",
      });
      frame.append(img);
    }
    for (const l of panel.lines) {
      const active = l.field.cid === getTarget();
      const box = (active && draft) || l.field.box;
      if (!box.hidden) drawBox(frame, l, box, active);
    }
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
      await attachImage(file, target);
      if (pasteDialog.open && pasteTarget === target) pasteDialog.close();
      const row = api.views().get(target.page)?.panels.get(target.anchor)?.parentElement;
      row?.querySelector(".ct-stage")?.focus({preventScroll:true});
    } catch (error) {
      setPasteStatus(target, error?.message?.includes("してください")
        ? error.message : "画像を開けませんでした。PNGかJPEGをお試しください。");
    } finally {
      saving = false;
      pasteButton.disabled = fileButton.disabled = false;
    }
  }
  pasteDialog.addEventListener("cancel", e => { if (saving) e.preventDefault(); });
  function openPaste(page, anchor, index) {
    const work = api.work();
    if (!work || pasteDialog.open || saving) return;
    pasteTarget = {page, anchor, work};
    pasteTitle.textContent = (work.pages.indexOf(page)+1) + "ページ・" + (index+1) +
      "コマ目" + (anchor.conte?.asset ? "の画像を差し替え" : "にコンテを添付");
    pasteArea.textContent = "ここを長押ししてペースト / Ctrl+V / ⌘V";
    pasteStatus.textContent = "";
    pasteButton.hidden = typeof navigator.clipboard?.read !== "function";
    pasteDialog.showModal();
    pasteArea.focus({preventScroll:true});
  }
  let owner, reading = false;
  const inline = () => !!api.work()?.scriptDisplay?.conte;
  const resize = new ResizeObserver(entries => {
    for (const {target} of entries)
      if (target.isConnected && target.clientWidth) target.paint();
  });
  function discard(card) {
    const frame = card.querySelector(".ct-stage");
    if (frame) resize.unobserve(frame);
    if (card.objectURL) URL.revokeObjectURL(card.objectURL);
    active.delete(card);
    card.remove();
  }
  function clean() {
    for (const card of active) if (!card.isConnected) discard(card);
  }
  new MutationObserver(clean).observe($("page-list"), {childList:true,subtree:true});

  function refresh(p, view) {
    view.tab.hidden = reading && !api.panels(p).some(p => p.anchor.conte?.asset);
    if (!(inline() || reading) || !view.node.isConnected) return;
    const panels = scene(p, api);
    for (const panel of panels) {
      const {anchor, index} = panel, data = anchor.conte;
      const parent = view.panels.get(anchor)?.parentElement;
      if (!parent) continue;
      const old = parent.querySelector(".ct-inline");
      const key = JSON.stringify([reading, index, data?.pose, data?.ratio,
        panel.lines.map(l => [l.field.cid, l.kind, l.text, l.field.box])]);
      if (old && old.asset === data?.asset && old.key === key) continue;
      if (old) discard(old);
      const card = el("div","ct-inline");
      card.asset = data?.asset;
      card.key = key;
      parent.append(card);
      active.add(card);
      const label = (index + 1) + "コマ目";
      const open = e => {
        e.stopPropagation();
        edit(p, anchor);
      };
      if (!reading) {
        const replacing = !!data?.asset;
        const attach = button(replacing ? "コンテを差し替え" : "＋ コンテを添付", e => {
          e.stopPropagation();
          openPaste(p,anchor,index);
        });
        attach.className = "ct-attach" + (replacing ? " ct-replace" : "");
        attach.setAttribute("aria-label", label + (replacing ? "のコンテを差し替え" : "にコンテを添付"));
        card.append(attach);
      }
      if (!data?.asset) continue;
      // Unplaced balloons use a temporary layout until the user opens the editor.
      panel.lines = panel.lines.map(l => ({...l, field:{...l.field}}));
      arrange(panel);
      const frame = el("div","ct-stage");
      frame.style.aspectRatio = String(data.ratio);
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
      prepareFrame(frame, panel, false, url => card.objectURL = url);
      resize.observe(frame);
    }
  }
  function sync() {
    if (owner !== api.work()) {
      owner = api.work();
      reading = false;
    }
    shell.dataset.conteView = reading ? "only" : inline() ? "inline" : "off";
    toggle.textContent = inline() ? "コンテ ON" : "コンテ OFF";
    toggle.setAttribute("aria-pressed",String(inline()));
    only.setAttribute("aria-pressed",String(reading));
    if (!scroll.hidden) script.setAttribute("aria-pressed", String(!reading));
    $("conte-open").disabled = !owner;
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
  }
  function capture(page) {
    const frame = api.views().get(page)?.node;
    const edge = scroll.getBoundingClientRect().top + parseFloat(getComputedStyle(scroll).paddingTop);
    return {
      work: api.work(), page,
      inset: Math.max(0, edge - (frame?.getBoundingClientRect().top ?? edge)),
    };
  }
  function restore({page,inset}) {
    if (!api.views().has(page)) return;
    // Anchor to the page that owns the image, not whichever earlier page
    // became visible when the browser focused the attachment button.
    api.jump(page);
    scroll.scrollTop += inset;
    api.reflow();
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
          if (anchor.conte?.asset) attached.add(view.panels.get(anchor)?.parentElement);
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
  return {sync,refresh,rebuild,capture,restore};
}
