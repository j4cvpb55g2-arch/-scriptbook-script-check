(() => {
  const path = new URL('./', location.href).pathname;
  const fallback = 'scriptbook:editor:' + path;
  const active = () => {try {const n=localStorage.getItem('scriptbook:recovery-source');return /^scriptbook:(editor|conte-trial):/.test(n||'')?n:fallback;}catch{return fallback;}};
  const status = () => document.getElementById('storage-indicator')?.dataset.state;
  const saved = () => ['saved', 'restored'].includes(status());
  const format = () => new Promise((resolve,reject)=>{
    let request;try{request=indexedDB.open(active())}catch(e){reject(e);return}
    request.onupgradeneeded=()=>{request.transaction.abort();reject(Error('保存先なし'))};
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('他の画面で使用中'));
    request.onsuccess=()=>{
      const d=request.result;
      try{const tx=d.transaction('editor','readonly'),s=tx.objectStore('editor'),state=s.get('state'),compat=s.get('conte-mode/v21');let value;
      tx.oncomplete=()=>{d.close();resolve(value)};
      tx.onabort=()=>{d.close();reject(tx.error||Error('読み取り失敗'))};
      compat.onsuccess=()=>{
        const works=state.result?.works;
        if(!Array.isArray(works)){value={hasState:false,ready:false};return}
        const assets=works.flatMap(w=>w.pages.flatMap(p=>[p,...p.entries].flatMap(a=>[a.conte?.asset,a.conte?.second?.asset].filter(Boolean))));
        value={hasState:true,ready:compat.result===true&&assets.every(a=>!a.fileKey&&!!a.original),hasRefs:assets.some(a=>!!a.fileKey)};
      };
      }catch(e){d.close();reject(e)}
    };
  });
  const button=(text,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.style.cssText='display:block;margin:5px 0;padding:7px';b.onclick=fn;return b};
  const route=mode=>{
    if(!saved()){alert('保存済みになるまで待ってから操作してください。');return}
    const u=new URL('./',location.href);if(mode)u.searchParams.set('conte-compat',mode);
    location.replace(u.href);
  };
  const legacy=location.pathname.endsWith('/scriptbook-v21-compat.html');
  if(legacy){
    const host=document.querySelector('.local-storage');
    const returnBtn=button('軽量版の画面へ戻る',()=>{if(status()==='restoring'||saved()){location.replace(new URL('./',location.href).href)}else alert('保存済みになるまで待ってください。')});
    returnBtn.id='compat-return';
    host.append(returnBtn);
    format().then(async f=>{
      if(!f.ready)throw Error('旧版用の保存形式ではありません。軽量版から変換してください。');
      const label=document.createElement('p');label.textContent='旧版 v21（互換保存）';host.append(label);
      await import('./script-editor-conte-edit-20261225-v21.js');
      await import('./page-image-conte-20261223-v8.js');
    }).catch(e=>{
      const label=document.createElement('p');label.setAttribute('role','alert');label.textContent='旧版を開けませんでした。軽量版に戻って保存形式を確認してください。';host.append(label);
    });
    return;
  }
  const dlg=document.getElementById('recovery-dialog'),check=document.getElementById('recovery-check');
  if(!dlg||!check)return;
  const section=document.createElement('section');section.style.cssText='border-top:1px solid #777;padding:8px 0';
  const title=document.createElement('strong');title.textContent='画像の保存形式（現在の保存先）';
  const hint=document.createElement('p');hint.textContent='旧版では軽量化前の形式で保存します。変換は元画像を保ちますが空き容量が必要です。';
  const old=button('旧版用の保存形式に変換',()=>route('v21'));old.id='compat-to-v21';
  const anew=button('画像の軽量化を再開',()=>route('v22'));anew.id='compat-to-v22';
  const open=button('旧版 v21 を開く',async()=>{
    if(!saved()){alert('保存済みになるまで待ってください。');return}
    try{const f=await format();if(!f.ready){alert('旧版用の保存形式へ先に変換してください。');return}location.replace(new URL('./scriptbook-v21-compat.html',location.href).href)}
    catch{alert('保存形式を確認できませんでした。軽量版のまま使用してください。')}
  });open.id='compat-open-v21';
  const refresh=async()=>{old.disabled=anew.disabled=open.disabled=true;try{const f=await format();hint.textContent=f.ready?'旧版用の保存形式です。旧版を開くか、軽量化を再開できます。':f.hasState?'軽量版の保存形式です。旧版への変換には空き容量が必要です。':'保存データが見つかりません。';old.disabled=!f.hasState||f.ready;anew.disabled=!f.ready;open.disabled=!f.ready;}catch{hint.textContent='保存形式を確認できません。'}};
  section.append(title,hint,old,anew,open);dlg.insertBefore(section,dlg.lastElementChild);
  check.addEventListener('click',refresh);
})();
