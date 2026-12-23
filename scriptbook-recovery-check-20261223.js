(() => {
  const key = 'scriptbook:recovery-source', path = new URL('./',location.href).pathname;
  const valid = n => typeof n === 'string' && /^scriptbook:(editor|conte-trial):/.test(n);
  const canonical = 'scriptbook:editor:'+path;
  const selected = () => {try { const n=localStorage.getItem(key);return valid(n)?n:canonical; }catch{return canonical;}};
  const el = (tag, text) => {const e=document.createElement(tag);e.textContent=text;return e;};
  const button=el('button','保存データ確認');button.type='button';button.id='recovery-check';
  Object.assign(button.style,{fontSize:'12px',padding:'5px 9px',color:'#fff',border:'1px solid #999',borderRadius:'5px',background:'#4b4b4b',margin:'2px 0 4px'});
  const host=document.querySelector('.local-storage'); if(host)host.append(button);else document.body.append(button);
  const dialog=document.createElement('dialog');dialog.id='recovery-dialog';
  Object.assign(dialog.style,{width:'min(92vw, 420px)',maxHeight:'78vh',overflow:'auto',color:'#f5f5f5',background:'#282828',border:'1px solid #aaa',borderRadius:'10px',padding:'14px',fontSize:'14px'});
  const title=el('h2','端末の脚本データ確認');title.style.fontSize='18px';
  const description=el('p','確認は読み取り専用です。データを書き換えたり、外部に送信したりしません。');
  const details=el('p',''); const rows=el('div','');
  const close=el('button','閉じる');close.type='button';close.onclick=()=>dialog.close();
  dialog.append(title,description,details,rows,close);document.body.append(dialog);
  function read(n){
    return new Promise(resolve=>{
      let request, done=false, timer;
      const finish=v=>{if(done)return;done=true;clearTimeout(timer);resolve(v);};
      timer=setTimeout(()=>finish({name:n,status:'確認がタイムアウト'}),5000);
      try{request=indexedDB.open(n)}catch(e){finish({name:n,status:'開けない: '+e.name});return;}
      request.onupgradeneeded=()=>{try{request.transaction.abort()}catch{}finish({name:n,status:'保存先なし'});};
      request.onerror=()=>finish({name:n,status:'開けない: '+(request.error?.name||'不明')});
      request.onblocked=()=>finish({name:n,status:'他の画面で使用中'});
      request.onsuccess=()=>{
        const db=request.result;if(done){db.close();return;}
        try{
          if(!db.objectStoreNames.contains('editor')){db.close();finish({name:n,status:'作品保存領域なし'});return;}
          const tx=db.transaction('editor','readonly');
          const get=tx.objectStore('editor').get('state');
          get.onsuccess=()=>{
            const v=get.result,works=v?.works;
            if(!Array.isArray(works)){db.close();finish({name:n,status:v?'保存形式が異なる':'データなし'});return;}
            const info=works.map(w=>({title:typeof w?.name==='string'?w.name:'名称不明',pages:Array.isArray(w?.pages)?w.pages.length:0}));
            db.close();finish({name:n,status:info.length?'作品あり':'作品なし',works:info,revision:v.revision});
          };
          get.onerror=()=>{db.close();finish({name:n,status:'読み取りエラー'});};
          tx.onabort=()=>{db.close();finish({name:n,status:'読み取り中断'});};
        }catch(e){db.close();finish({name:n,status:'読み取りエラー: '+e.name});}
      };
    });
  }
  const choose=n=>{
    if(!confirm('この保存先を開きます。ほかの保存先のデータは削除しません。編集中の内容を保存してから切り替えてください。'))return;
    try{localStorage.setItem(key,n);location.reload();}catch{alert('保存先を切り替えられませんでした。');}
  };
  button.onclick=async()=>{
    rows.replaceChildren(el('p','確認中…'));details.textContent='復旧確認版 21:05｜'+(navigator.standalone||matchMedia('(display-mode: standalone)').matches?'ホーム画面':'ブラウザ')+'｜現在 '+selected();
    dialog.showModal();
    let names=new Set([canonical,'scriptbook:conte-trial:'+path,selected()]);
    for(const p of ['/','/-scriptbook-script-check/'])for(const prefix of ['scriptbook:editor:','scriptbook:conte-trial:'])names.add(prefix+p);
    try{if(typeof indexedDB.databases==='function')for(const d of await indexedDB.databases())if(valid(d.name))names.add(d.name);}catch{}
    const results=await Promise.all([...names].map(read));rows.replaceChildren();
    for(const result of results){
      const row=el('section','');row.style.cssText='padding:10px 0;border-top:1px solid #777;';
      row.append(el('strong',result.name===selected()?'現在の保存先':result.name.startsWith('scriptbook:editor:')?'通常保存先':'更新時の別保存先'),el('p',result.name),el('p',result.status+(result.works?'（'+result.works.length+'作品）':'')));
      if(result.works?.length){
        const list=el('ul','');for(const w of result.works)list.append(el('li',w.title+'／'+w.pages+'ページ'));
        row.append(list);
        if(result.name!==selected()){const open=el('button','この保存先を開く');open.type='button';open.onclick=()=>choose(result.name);row.append(open);}
      }
      rows.append(row);
    }
    const info=el('p','どちらにも作品が見つからない場合は、この画面のスクリーンショットを送ってください。');
    rows.append(info);
  };
})();
