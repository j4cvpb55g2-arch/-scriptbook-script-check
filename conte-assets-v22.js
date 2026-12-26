// Shared by the editor, the feed, and the page PNG renderer.
// The caller owns selection of the database, the store, and the state revision.
const prefix = "conte-image/v22/";
const backup = "conte-backup/before-v22";
const compat = "conte-mode/v21";
const partKey = (id, name) => prefix + id + "/" + name;
let db, inline = false;

export function asURL(value) {
  if (typeof value === "string") return Promise.resolve(value);
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => fail(r.error);
    r.onabort = () => fail(new Error("画像の読み込みを中断しました"));
    r.readAsDataURL(value);
  });
}
function transaction(mode, start) {
  return new Promise((ok,fail) => {
    const tx = db.transaction("editor",mode);
    let output, error;
    tx.oncomplete = () => ok(output);
    tx.onabort = () => fail(error || tx.error || Error("保存を中断しました"));
    const abort = e => { error=e; tx.abort(); };
    try { start(tx.objectStore("editor"),v => {output=v},abort); }
    catch(e) { abort(e); }
  });
}
function read(key,onlyKey=false) {
  return transaction("readonly",(s,ok) => {
    const req = onlyKey ? s.getKey(key) : s.get(key);
    req.onsuccess = () => ok(req.result);
  });
}
const loading = new Map();
export function imagePart(asset,part) {
  if (!asset?.fileKey) return Promise.resolve(asset?.[part]);
  const key=partKey(asset.fileKey,part);
  if(!loading.has(key)) loading.set(key,read(key).finally(()=>loading.delete(key)));
  return loading.get(key);
}
export async function original(asset) {
  const value=await imagePart(asset,"original");
  if(!value || (value instanceof Blob && !value.size)) throw Error("コンテの元画像を読み込めません");
  return value;
}
const randomKey=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");

// Immutable, separate keys. Never overwrite even if an old duplicate reused
// an ID. Reuse staged parts after a crash only on exact read-back equality.
async function stage(asset,legacy) {
  const {original:src,thumb,...meta}=asset;
  if (!src || (src instanceof Blob && !src.size)) throw Error("元画像がありません");
  let id=/^[a-zA-Z0-9_-]{1,128}$/.test(meta.id || "") ? meta.id : randomKey();
  const parts=[["original",src]];
  if(thumb) parts.push(["thumb",thumb]);
  for (let attempt=0;attempt<3;attempt++) {
    const values=parts.map(([name,val])=>[partKey(id,name),val]);
    const exists=legacy && await read(values[0][0],true);
    if(!exists) {
      try {
        await transaction("readwrite",s=>{for(const [k,v] of values) s.add(v,k);});
      } catch(e) {
        if(e.name!=="ConstraintError") throw e;
      }
    }
    let same=true;
    for(const [key,value] of values) {
      const saved=await read(key);
      if(saved===value) continue;
      if(saved instanceof Blob && value instanceof Blob && saved.size===value.size &&
         await asURL(saved)===await asURL(value)) continue;
      same=false;break;
    }
    if(same) return {...meta,fileKey:id};
    if(!exists) throw Error("元画像の照合に失敗しました");
    id=randomKey();
  }
  throw Error("画像の保存先が競合しました");
}
export function storeAsset(asset) {
  if(!db) throw Error("端末の保存領域を開けません");
  return inline ? asset : stage(asset,false);
}
function views(state) {
  const found=[];
  for(const work of state.works) for(const page of work.pages) {
    for(const a of [page,...page.entries]) {
      for(const v of [a.conte,a.conte?.second]) if(v?.asset) found.push(v);
    }
  }
  return found;
}
function replaceState(state, rollback) {
  return transaction("readwrite",(s,ok,abort)=>{
    const check=s.get("state"), saved=s.getKey(backup);
    saved.onsuccess=()=>{
      try {
        if(check.result?.revision!==state.revision) return abort(Error("別の画面で保存が更新されました"));
        if(rollback) s.put(true,compat);
        else {
          if(!saved.result) s.add(check.result,backup);
          s.delete(compat);
        }
        s.put({...state,revision:state.revision+1},"state");
      } catch(e) { abort(e); }
    };
  });
}
function notice(msg) {
  const n=document.createElement("div");
  n.textContent=msg;
  n.setAttribute("role","alert");
  n.style.cssText="color:#ffd699;font-size:13px;padding:6px";
  document.querySelector(".local-storage")?.append(n);
}
export async function openImages(database,state) {
  db=database;
  if(!state) {
    if(await read(backup,true) || await transaction("readonly",(s,ok)=>{
      const count=s.count();count.onsuccess=()=>ok(count.result>0);
    })) throw Error("作品の保存記録を確認してください");
    return state;
  }
  const mode=new URL(location.href).searchParams.get("conte-compat");
  inline=!!(await read(compat,true));
  let restoring=false;
  if(mode==="v21" && !inline)
    restoring=confirm("この端末の選択中の保存先を旧版用に戻します。ほかの脚本帳を閉じ、十分な空き容量を確認してください。全作品の画像を本文と一緒に保存しますか？");
  if(inline) {
    if(mode!=="v22" || !confirm("画像の分離保存を再開しますか？")) {
      notice("旧版互換モードで保存中です。");return state;
    }
  } else if(mode==="v21" && !restoring) return state;
  const changes=[];
  try {
    const slots=views(state);
    const todo=slots.filter(v=>restoring ? v.asset.fileKey : !v.asset.fileKey);
    if(!todo.length && !inline && !restoring) return state;
    const report = todo.length>=16 ? document.createElement("div") : null;
    if(report){
      report.id="conte-image-progress";
      report.setAttribute("role","status");
      report.style.cssText="padding:5px 0;font-size:13px;color:#d5e9ff";
      document.querySelector(".local-storage")?.append(report);
    }
    for(const v of todo) {
      if(report && changes.length%8===0)
        report.textContent="コンテ画像を照合中… "+changes.length+" / "+todo.length;
      const a=v.asset;
      let next;
      if(restoring) {
        const {fileKey,...meta}=a;
        next={...meta,original:await original(a),thumb:await imagePart(a,"thumb")};
      } else next=await stage(a,true);
      changes.push([v,a,next]);
    }
    // Only the small root record changes after all immutable parts are verified.
    // The first conversion also protects the intact pre-conversion record.
    for(const [v,,next] of changes) v.asset=next;
    await replaceState(state,restoring);
    state.revision++;
    inline=restoring;
    if(restoring) notice("旧版用に戻しました。画像は脚本と一緒に保存されます。");
  } catch(e) {
    for(const [v,old] of changes) v.asset=old;
    console.warn("コンテ保存形式の切り替えを中止",e);
    notice("画像の保存形式を切り替えられませんでした。従来の保存を維持します。空き容量と別の画面を確認して開き直してください。");
  } finally {
    document.getElementById("conte-image-progress")?.remove();
  }
  return state;
}
