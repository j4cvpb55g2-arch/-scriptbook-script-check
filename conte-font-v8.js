// One local font per browser. Only its name goes into boxes and conte/1.
// Keep bytes outside the works database, edit history, and site sources.
const alias = "ScriptbookLocalConte";
let current = null;
export let fontRevision = 0;
export const families = ["ゴシック", "明朝", "丸文字", "等幅"];

function storage(write, value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("scriptbook:conte-font:" + new URL("./", location.href).pathname, 1);
    open.onupgradeneeded = () => open.result.createObjectStore("fonts");
    open.onerror = open.onblocked = () => reject(Error("フォントの保存領域を開けません。"));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("fonts", write ? "readwrite" : "readonly");
        const fonts = tx.objectStore("fonts");
        const op = !write ? fonts.get("local") : value ? fonts.put(value, "local") : fonts.delete("local");
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(tx.error);
      } catch (err) { reject(err); }
      finally { db.close(); }
    };
  });
}

// Read the sfnt name table, never trust a renamed upload or put names into CSS.
function familyName(bytes) {
  const view = new DataView(bytes), u16 = n => view.getUint16(n), u32 = n => view.getUint32(n);
  if (![0x00010000, 0x4f54544f, 0x74727565].includes(u32(0))) throw Error();
  const names = [];
  for (let i = 0; i < u16(4); i++) {
    const record = 12 + 16*i;
    if (u32(record) !== 0x6e616d65) continue;
    const start = u32(record+8), end = start + u32(record+12);
    if (end > bytes.byteLength) throw Error();
    for (let j = 0; j < u16(start+2); j++) {
      const at = start+6+12*j;
      if (at+12 > end) throw Error();
      const platform = u16(at), language = u16(at+4), id = u16(at+6);
      if (![0,3].includes(platform) || ![1,16,4,6].includes(id)) continue;
      const offset = start+u16(start+4)+u16(at+10), length = u16(at+8);
      if (offset+length > end || length > 512 || length%2) continue;
      const name = new TextDecoder("utf-16be").decode(new Uint8Array(bytes,offset,length))
        .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,"").trim();
      if (name && name.length<=100) names.push({name, rank: [16,1,4,6].indexOf(id)+(language===0x411 ? -2 : 0)});
    }
    break;
  }
  if (!names.length) throw Error();
  names.sort((a,b)=>a.rank-b.rank);
  return names[0].name;
}

async function prepare(bytes) {
  const name = familyName(bytes);
  const face = await new FontFace(alias, bytes).load();
  return {face, name, bytes};
}
function setCurrent(font) {
  if (current) document.fonts.delete(current.face);
  current = font;
  if (font) document.fonts.add(font.face);
  fontRevision++;
}

// Wait for the registered face before automatic layout can measure any glyphs.
export const fontsReady = (async () => {
  const stored = await storage(false);
  if (stored) setCurrent({...await prepare(stored.bytes), standard: stored.standard});
})().catch(() => { /* A disabled store must not prevent opening scripts. */ });

export const newBoxFont = () => current?.standard ? current.name : null;
export const isLocal = box => !!current && current.name === box.localFont;
export const localFamily = alias + ", sans-serif";
export function fontLabel(box) {
  if (isLocal(box)) return current.name;
  return box.localFont ? "ゴシック（未登録）" : families[box.face] || families[0];
}

// SVG images have an isolated font set. Only the transient balloon layer
// receives this data URL. The exported PNG contains pixels, not font data.
export function snapshotFont() {
  if (!current) return "";
  const bytes = current.bytes;
  return new Promise((resolve,reject) => {
    const r = new FileReader();
    r.onload = () => resolve("@font-face{font-family:"+alias+";src:url("+r.result+")}");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(new Blob([bytes], {type:new DataView(bytes).getUint32(0)===0x4f54544f?"font/otf":"font/ttf"}));
  });
}

export function chooseFont(box, apply, redraw) {
  const d = document.createElement("dialog");
  d.className = "ct-edit ct-font";
  d.innerHTML = '<header><strong>コンテの書体</strong><button type="button">閉じる</button></header>'+
    '<div class="ct-faces"></div><p class="ct-missing"></p>'+
    '<section><strong>端末のフォント</strong>'+
    '<p>配布元の利用条件を確認し、ZIPを解凍して OTF または TTF を選んでください。</p>'+
    '<a href="https://booth.pm/ja/items/7195303" target="_blank" rel="noopener noreferrer">やさしさアンチックの配布ページ ↗</a>'+
    '<input type="file" hidden><button type="button" class="ct-register">フォントを選ぶ</button>'+
    '<p role="status"></p><div class="ct-sample"></div><label><input type="checkbox">新しいフキダシの標準にする</label>'+
    '<small>登録はこのブラウザに1書体だけ。フォント本体は送信せず、脚本のJSONにも含めません。</small>'+
    '<div class="ct-font-actions"><button class="ct-unregister">登録解除</button><button class="ct-use ct-on">この書体を使う</button></div></section>';
  const q = s => d.querySelector(s);
  let preview = current, busy = false;
  const status = q('[role="status"]'), standard = q('input[type=checkbox]');
  const file = q('input[type=file]'), sample = q('.ct-sample');
  const old = q('.ct-missing');
  if (box.localFont && !isLocal(box)) old.textContent = "「"+box.localFont+"」は未登録です。ゴシックで表示中です。";
  function lock(v) {
    busy=v;
    d.querySelectorAll("button,input").forEach(e=>e.disabled=v);
  }
  function dispose() {
    if (preview && preview!==current) document.fonts.delete(preview.face);
  }
  function show() {
    sample.hidden = standard.parentNode.hidden = q('.ct-use').hidden = !preview;
    q('.ct-unregister').hidden = !current;
    q('.ct-register').textContent = current ? "別のファイルを選ぶ" : "フォントを選ぶ";
    if (!preview) return;
    sample.textContent = "「明日、晴れるかな？」";
    sample.style.fontFamily = preview.face.family + ", sans-serif";
    status.textContent = preview.name + (preview===current ? "（登録済み）" : current ? "（適用すると登録書体を入れ替えます）" : "（適用時に登録）");
    standard.checked = !!current?.standard;
  }
  q('header button').onclick=()=>d.close();
  families.forEach((name, face) => {
    const btn = document.createElement('button');
    btn.textContent = name;
    if (!box.localFont && face===box.face) btn.className="ct-on";
    btn.onclick=()=>{d.close();apply({face,localFont:null});};
    q('.ct-faces').append(btn);
  });
  q('.ct-register').onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0];
    file.value="";
    if (!f) return;
    lock(true);status.textContent="書体を確認中…";
    try {
      if (f.size>40*1024*1024 || !/\.(otf|ttf)$/i.test(f.name)) throw Error();
      const bytes=await f.arrayBuffer(), name=familyName(bytes);
      const face=await new FontFace("ScriptbookFontPreview",bytes).load();
      dispose();
      preview={name,bytes,face};
      document.fonts.add(face);
      show();
    } catch {
      status.textContent="読み込めません。解凍した OTF または TTF を選んでください。";
      dispose();preview=null;show();
    } finally {lock(false);}
  };
  q('.ct-use').onclick=async()=>{
    if (!preview) return;
    lock(true);status.textContent="登録中…";
    try {
      const prepared=preview===current?current:await prepare(preview.bytes);
      await storage(true,{bytes:prepared.bytes,standard:standard.checked});
      dispose();
      setCurrent({...prepared,standard:standard.checked});
      d.close();
      apply({face:0,localFont:current.name});
    } catch {
      status.textContent="登録できません。ブラウザの空き容量を確認してください。";
    } finally {lock(false);}
  };
  q('.ct-unregister').onclick=async()=>{
    if (!confirm("このブラウザの登録を解除しますか？ 使用中の文字はゴシックで表示されます。")) return;
    lock(true);
    try {await storage(true,null);setCurrent(null);d.close();redraw();}
    catch {status.textContent="登録を解除できませんでした。";}
    finally {lock(false);}
  };
  d.oncancel=e=>{if(busy)e.preventDefault();};
  d.onclose=()=>{dispose();d.remove();};
  show();
  document.body.append(d);
  d.showModal();
}

