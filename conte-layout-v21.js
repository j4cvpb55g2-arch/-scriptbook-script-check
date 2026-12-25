// All four coordinates are in page widths. The vertical axis has no fixed
// page height. Nothing here is part of a pose, a balloon or a candidate.
const NORMAL = .60;
const round = n => Math.round(n*1e6)/1e6;
const unit = n => round(100*n)+"%";
const clamp = (v,a,b) => Math.min(b,Math.max(a,v));
const make = (tag,cls,label) => {
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  if (label) node.textContent=label;
  return node;
};
const button = (label,action) => {
  const b=make('button','',label);
  b.type='button';
  b.onclick=action;
  return b;
};

// JSON import creates new script IDs. Resolve the old IDs to their own rows
// before discarding them. Old files without a layout remain unmodified.
export function importLayout(src,dst) {
  const layout=src.conteLayout;
  if (!layout) return;
  if (layout.version!==1 || !Array.isArray(layout.panels)) return;
  const anchors=[dst,...dst.entries], ids=new Map();
  [src,...src.entries].forEach((a,i)=>{
    if ((i===0 || a.type==='boundary') && a.cid) ids.set(a.cid,anchors[i].cid);
  });
  const panels=[];
  for(const rec of layout.panels) {
    if(!rec || !ids.has(rec.id)) continue;
    const {x,y,w,h,z}=rec;
    if(![x,y,w,h,z].every(Number.isFinite) || x<0 || x+w>1.00001 || y<0 ||
       w<=0 || h<=0 || y+h>10000) continue;
    panels.push({id:ids.get(rec.id),x,y,w,h,z,...(rec.free===true?{free:true}:{})});
    ids.delete(rec.id);
  }
  if (panels.length) dst.conteLayout={version:1,panels,
    height:Number.isFinite(layout.height)?clamp(layout.height,0,10000):0};
}

function fit(rect,ratio) {
  const w=Math.min(rect.w,rect.h*ratio), h=w/ratio;
  return {x:rect.x+(rect.w-w)/2, y:rect.y+(rect.h-h)/2, w,h};
}

// Display-only normalization. Raw rectangles stay unchanged for edits, undo
// and exports. Width is relative to the widest visible attached panel;
// horizontal anchoring uses the original fraction of available blank space.
export function alignedLayout(rows) {
  if (!rows.length) return {areas:new Map(),height:.6,maxWidth:1};
  const maxWidth=Math.max(...rows.map(r=>r.area.w));
  const scale=1/maxWidth;
  const top=Math.min(...rows.map(r=>r.area.y));
  const gap=.032;
  const ordered=[...rows].sort((a,b)=>a.area.y-b.area.y || a.index-b.index);
  const placed=[];
  for (const r of ordered) {
    const a=r.area, w=Math.min(1,a.w*scale), h=a.h*scale;
    const left=a.w>=.999999 ? .5 : clamp(a.x/(1-a.w),0,1);
    const x=clamp(left*(1-w),0,1-w);
    let y=Math.max(0,(a.y-top)*scale);
    // Keep the drawn vertical order. Only move downward to clear collisions
    // introduced by packing; side-by-side panels may share a row.
    if (placed.length) y=Math.max(y,placed.at(-1).area.y);
    for (const q of placed) {
      const b=q.area;
      if (x < b.x+b.w-1e-7 && x+w > b.x+1e-7 &&
          y < b.y+b.h+gap && y+h > b.y-gap)
        y=b.y+b.h+gap;
    }
    placed.push({id:r.id,area:{x,y,w,h}});
  }
  // Trim unused trailing workspace only in reading mode.
  // The stored page extent remains available when placing again.
  const height=Math.max(...placed.map(r=>r.area.y+r.area.h));
  return {areas:new Map(placed.map(r=>[r.id,r.area])),height,maxWidth};
}

export function mountLayout(api,{shell,scroll,rebuild}) {
  const pages=document.getElementById('script-pages');
  const open=button('コマ配置',toggle);
  open.id='ct-layout-open';
  pages.after(open);
  const bar=make('aside','cl-tools');
  bar.setAttribute('aria-label','コマ配置');
  bar.hidden=true;
  shell.append(bar);
  let active=false, selected=null, armed=false, drag=null, owner, message='';
  const picker=make('select');
  picker.setAttribute('aria-label','配置するコマ');
  const mode=button('変形する',()=>{
    armed=!armed;
    message='';
    controls();
  });
  const hint=make('div','cl-hint');
  hint.setAttribute('role','status');
  const undo=button('戻す',()=>travel('undo')), redo=button('やり直す',()=>travel('redo'));
  const more=button('下に余白',extend);
  const reset=button('縦並びに戻す',clear);
  const band=make('div','cl-row'), actions=make('div','cl-row');
  band.append(picker,mode);
  actions.append(undo,redo,more,reset);
  bar.append(hint,band,actions);

  const sheets=()=>[...scroll.querySelectorAll('.cl-page')].filter(n=>n.sheet?.rows.length);
  const lookup=id=>sheets().find(n=>n.sheet.rows.some(r=>r.id===id));
  function current() {
    const top=scroll.getBoundingClientRect().top;
    const all=sheets();
    return lookup(selected) || all.find(n=>n.getBoundingClientRect().bottom>top+20) || all.at(-1);
  }
  function controls() {
    open.setAttribute('aria-pressed',String(active));
    open.textContent=active?'配置完了':'コマ配置';
    bar.hidden=!active;
    if(!active) {
      for (const node of sheets()) {
        node.classList.remove('cl-armed');
        for (const row of node.sheet.rows) {
          row.element.classList.remove('cl-selected','cl-transform');
          row.element.querySelector(':scope > .cl-handles')?.remove();
          row.element.style.removeProperty('--cl-drag-stack');
        }
      }
      return;
    }
    const list=sheets(), sheet=current();
    if(!lookup(selected)) {selected=null;armed=false;}
    const opts=[new Option('コマを選択','')];
    for (const node of list) {
      const {page,rows}=node.sheet;
      const n=api.work().pages.indexOf(page)+1;
      for (const r of rows) opts.push(new Option('P'+n+'　コマ '+(r.index+1),r.id));
      node.classList.toggle('cl-armed',armed && node===sheet);
      for(const row of rows) {
        row.element.classList.toggle('cl-selected',selected===row.id);
        row.element.classList.toggle('cl-transform',armed && selected===row.id);
        if(armed && selected===row.id) addHandles(row); else row.element.querySelector(':scope > .cl-handles')?.remove();
        row.frame?.setAttribute('aria-label',(row.index+1)+'コマ目を配置');
      }
    }
    picker.replaceChildren(...opts);
    picker.value=selected || '';
    undo.disabled=!api.history().canUndo;
    redo.disabled=!api.history().canRedo;
    mode.disabled=!selected;
    mode.setAttribute("aria-pressed",String(armed));
    mode.textContent=armed?'スクロールへ':'変形する';
    pageHint(sheet);
  }
  function pageHint(sheet) {
    reset.disabled=!sheet?.sheet.page.conteLayout;
    more.disabled=!sheet;
    const label=sheet?'P'+(api.work().pages.indexOf(sheet.sheet.page)+1)+'　':'';
    const tip=message || (!sheet?'脚本面でコンテを添付してください':
      armed?'画像をドラッグで移動、四隅・辺で変形（角90°固定）':
      '配置するコマをタップ。上下にスワイプでスクロール');
    if(hint.textContent!==label+tip) hint.textContent=label+tip;
  }

  function select(id,jump=false) {
    const node=lookup(id);
    selected=node?id:null;
    armed=!!node;
    message='';
    controls();
    if(jump && node) {
      const row=node.sheet.rows.find(r=>r.id===id);
      const a=row.element.getBoundingClientRect(), b=scroll.getBoundingClientRect();
      if(a.bottom<b.top || a.top>b.bottom) scroll.scrollTop+=a.top-b.top-55;
    }
  }
  picker.onchange=()=>select(picker.value,true);
  pages.addEventListener('click',()=>{
    if (!active) return;
    stop();
    select(null);
    requestAnimationFrame(controls);
  },true);
  let scrollTick=0;
  scroll.addEventListener('scroll',()=>{
    if(!active || selected || scrollTick) return;
    scrollTick=requestAnimationFrame(()=>{
      scrollTick=0;
      if(active && !selected) pageHint(current());
    });
  },{passive:true});
  function toggle(){
    if(!api.work() || api.isComposing()) return;
    const frame=[...scroll.querySelectorAll('.page-frame')].find(n=>n.querySelector('.ct-stage') &&
      n.getBoundingClientRect().bottom>scroll.getBoundingClientRect().top+20);
    const anchor=frame && [...api.views()].find(([,v])=>v.node===frame)?.[0];
    const before=frame?.getBoundingClientRect().top;
    const row=active ? lookup(selected)?.sheet.rows.find(r=>r.id===selected)?.element : null;
    const bounds=row?.getBoundingClientRect(), viewport=scroll.getBoundingClientRect();
    const keepRow=bounds && bounds.bottom>viewport.top && bounds.top<viewport.bottom;
    const rowOffset=keepRow?bounds.top-viewport.top:0;
    stop();
    active=!active;
    armed=false;
    selected=null;
    message='';
    rebuild(); api.reflow();
    if (keepRow && row.isConnected) {
      const current=row.getBoundingClientRect();
      scroll.scrollTop += current.top-scroll.getBoundingClientRect().top-rowOffset;
      // Compression can move the former selected row outside the viewport.
      row.scrollIntoView({block:'nearest',inline:'nearest'});
    } else if(frame && anchor && frame.isConnected) scroll.scrollTop+=frame.getBoundingClientRect().top-before;
    controls();
  }
  function sync(reading) {
    if(!reading || owner!==api.work()) {
      stop();
      for (const node of scroll.querySelectorAll('.cl-page')) {
        if (node.sheet) refresh(node.sheet.page,{node:node.parentNode},[],false);
      }
      active=armed=false; selected=null; message='';
    }
    owner=api.work();
    open.hidden=!reading;
    shell.classList.toggle('cl-editing',active);
    controls();
  }
  function refresh(page,view,panels,reading,info) {
    const node=view.node.querySelector('.page-entries');
    if(!node) return '';
    const use=reading && (active || page.conteLayout?.version===1);
    node.classList.toggle('cl-page',!!use);
    if(!use) {
      if(node.sheet){
        node.classList.remove('cl-armed');
        node.style.removeProperty('aspect-ratio');
        for(const el of node.querySelectorAll('.cl-item')) {
          el.classList.remove('cl-item','cl-selected','cl-transform');
          el.querySelector(':scope > .cl-handles')?.remove();
          delete el.dataset.panelNumber;
          delete el.layoutPose;
          for(const key of ['--cl-x','--cl-y','--cl-w','--cl-stack']) el.style.removeProperty(key);
        }
        delete node.sheet;
      }
      return '';
    }
    const saved=new Map((page.conteLayout?.panels || []).map(r=>[r.id,r]));
    const rows=[];
    let end=.14;
    for (const {anchor,index} of panels) {
      const element=view.panels.get(anchor)?.parentElement;
      if(!element) continue;
      const ratio=info(anchor);
      if(!ratio) { element.classList.remove('cl-item','cl-selected','cl-transform');element.querySelector(':scope > .cl-handles')?.remove();delete element.layoutPose;continue; }
      const id=anchor.cid;
      const rect=saved.get(id) || {id,x:(1-NORMAL)/2,y:end,w:NORMAL,h:NORMAL/ratio,z:index};
      end=Math.max(end,rect.y+rect.h+.032);
      rows.push({id,index,element,ratio,rect,area:rect.free===true?{x:rect.x,y:rect.y,w:rect.w,h:rect.h}:fit(rect,ratio)});
    }
    const normalized=alignedLayout(rows);
    const height=active ? Math.max(.6,end+.07,page.conteLayout?.height || 0) : normalized.height;
    const extent=active ? Math.max(1.65,height+.52) : height;
    node.style.aspectRatio='1 / '+extent;
    const sorted=[...rows].sort((a,b)=>a.rect.z-b.rect.z || a.index-b.index);
    sorted.forEach(({element,area:rawArea,id,index},pos)=>{
      const area=active ? rawArea : normalized.areas.get(id);
      element.classList.add('cl-item');
      element.dataset.panelNumber=String(index+1)+'・'+Math.round(rawArea.w/normalized.maxWidth*100)+'%';
      element.layoutPose=[area.x,area.y,area.w,area.h];
      element.classList.toggle('cl-selected',active && selected===id);
      element.classList.toggle('cl-transform',active && armed && selected===id);
      element.style.setProperty('--cl-x',unit(area.x));
      element.style.setProperty('--cl-y',unit(area.y));
      element.style.setProperty('--cl-w',unit(area.w));
      element.style.setProperty('--cl-stack',String(Math.min(890,pos+1)));
    });
    node.sheet={page,rows,height,extent};
    return active?'placing':'placed';
  }
  function finishPage(view){
    const node=view.node.querySelector('.cl-page');
    if(!node?.sheet) return;
    for(const r of node.sheet.rows) r.frame=r.element.querySelector('.ct-stage');
  }
  function write(node,record,height) {
    const {page,rows}=node.sheet;
    const map=new Map((page.conteLayout?.panels||[]).map(r=>[r.id,r]));
    for(const {rect} of rows) map.set(rect.id,rect);
    if(record) map.set(record.id,record);
    const action={version:1,panels:[...map.values()],height:height ?? page.conteLayout?.height ?? 0};
    api.change(()=>{page.conteLayout=action});
    rebuild();api.reflow();controls();
  }
  function clear() {
    const node=current();
    if(!node?.sheet.page.conteLayout) return;
    const {page}=node.sheet;
    stop(); selected=null; armed=false;
    api.change(()=>{delete page.conteLayout});
    message='このページを縦並びに戻しました';
    rebuild(); api.reflow(); api.jump(page); controls();
  }
  function travel(dir){
    stop();
    const y=scroll.scrollTop;
    armed=false;
    api.travel(dir);
    message=dir==='undo'?'元に戻しました':'やり直しました';
    rebuild();api.reflow();scroll.scrollTop=y;controls();
  }
  function extend(){
    const node=current();
    if(!node) return;
    stop();
    message='ページの下に余白を追加しました';
    write(node,null,node.sheet.extent+.4);
  }

  function clicked(e){
    if(!active) return;
    const item=e.target.closest('.cl-item');
    if(!item) return;
    e.preventDefault();e.stopPropagation();
    const id=item.querySelector('.ct-inline')?.dataset.cid;
    if(id && id!==selected) select(id);
  }
  scroll.addEventListener('click',clicked,true);
  scroll.addEventListener('keydown',e=>{
    if(active && e.target.closest('.cl-item') && ['Enter',' '].includes(e.key)) clicked(e);
  },true);
  function addHandles(row) {
    if(row.element.querySelector(':scope > .cl-handles')) return;
    const handles=make('div','cl-handles');
    for (const [axis,label] of [['nw','左上'],['n','上辺'],['ne','右上'],['w','左辺'],['e','右辺'],['sw','左下'],['s','下辺'],['se','右下']]) {
      const handle=make('div','cl-handle cl-'+axis);
      handle.dataset.axis=axis;
      handle.setAttribute('aria-label',label+'を変形');
      handles.append(handle);
    }
    row.element.append(handles);
  }
  function point(d) {
    const r=d.node.getBoundingClientRect();
    return {x:(d.x-r.left)/r.width,y:(d.y-r.top)/r.width};
  }
  // Keep the opposite edge anchored, never allow an inversion or skew.
  function geometry(d) {
    const p=point(d), a=d.base, dx=p.x-d.start.x,dy=p.y-d.start.y;
    const min=Math.min(.25,36/d.node.clientWidth);
    if(d.axis==='move')return {x:clamp(a.x+dx,0,1-a.w),y:clamp(a.y+dy,0,Math.max(0,d.extent-a.h)),w:a.w,h:a.h};
    let l=a.x,t=a.y,r=a.x+a.w,b=a.y+a.h;
    if(d.axis.includes('w')) l=clamp(l+dx,0,r-Math.min(min,a.w));
    if(d.axis.includes('e')) r=clamp(r+dx,l+Math.min(min,a.w),1);
    if(d.axis.includes('n')) t=clamp(t+dy,0,b-Math.min(min,a.h));
    if(d.axis.includes('s')) b=clamp(b+dy,t+Math.min(min,a.h),d.extent);
    return {x:l,y:t,w:r-l,h:b-t};
  }
  function showArea(row,area) {
    const el=row.element, frame=row.frame;
    el.style.setProperty('--cl-x',unit(area.x));
    el.style.setProperty('--cl-y',unit(area.y));
    el.style.setProperty('--cl-w',unit(area.w));
    if(frame) {
      frame.style.aspectRatio=String(area.w/area.h);
      frame.layoutStretch=row.ratio*area.h/area.w;
      frame.paint?.();
    }
  }
  function draw(d) {
    const rect=geometry(d);
    d.rect=rect;
    showArea(d.row,rect);
    const reference=Math.max(rect.w,...d.node.sheet.rows.filter(r=>r.id!==d.row.id).map(r=>r.area.w));
    d.row.element.dataset.panelNumber=String(d.row.index+1)+'・'+Math.round(rect.w/reference*100)+'%';
  }
  function autoScroll(){
    if(!drag) return;
    const d=drag, r=scroll.getBoundingClientRect();
    let speed=clamp((d.y-r.bottom+52)/3,0,15)-clamp((r.top+52-d.y)/3,0,15);
    if(!speed || !d.moved) d.edgeAt=0;
    else if(!d.edgeAt) d.edgeAt=performance.now();
    else if(performance.now()-d.edgeAt>170) {
      if(speed>0 && d.node.getBoundingClientRect().bottom<r.bottom+55){
        d.extent=Math.min(10000,d.extent+.55);
        d.node.style.aspectRatio='1 / '+d.extent;
      }
      if(speed<0 && d.node.getBoundingClientRect().top>=r.top-1) speed=0;
      scroll.scrollTop+=speed;
      draw(d);
    }
    d.tick=requestAnimationFrame(autoScroll);
  }
  function stop() {
    if(!drag) return;
    const d=drag; drag=null;
    cancelAnimationFrame(d.tick);
    showArea(d.row,d.base);
    d.row.element.dataset.panelNumber=d.label;
    d.row.element.style.removeProperty('--cl-drag-stack');
    d.node.style.aspectRatio='1 / '+d.node.sheet.extent;
    if(scroll.hasPointerCapture(d.id)) scroll.releasePointerCapture(d.id);
  }
  scroll.addEventListener('pointerdown',e=>{
    if(drag && e.pointerId!==drag.id){stop();return;}
    if(!active || !armed || e.button || !e.isPrimary) return;
    const node=lookup(selected), item=e.target.closest('.cl-item');
    const row=node?.sheet.rows.find(r=>r.id===selected);
    if(!row || item!==row.element) return;
    const axis=e.target.closest('.cl-handle')?.dataset.axis || 'move';
    e.preventDefault();
    const d=drag={node,row,axis,id:e.pointerId,x:e.clientX,y:e.clientY,extent:node.sheet.extent,base:{...row.area},label:row.element.dataset.panelNumber};
    d.start=point(d);
    d.rect=d.base;
    row.element.style.setProperty('--cl-drag-stack','899');
    scroll.setPointerCapture(d.id);
    d.tick=requestAnimationFrame(autoScroll);
  },true);
  scroll.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId) return;
    Object.assign(drag,{x:e.clientX,y:e.clientY});
    const p=point(drag);
    if(!drag.moved && Math.hypot(p.x-drag.start.x,p.y-drag.start.y)*drag.node.clientWidth<3)return;
    drag.moved=true;
    draw(drag);
  },true);
  scroll.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId) return;
    const d=drag;
    d.x=e.clientX; d.y=e.clientY;
    if(!d.moved){stop();return;}
    draw(d);
    const {rect,node,row}=d;
    const y=scroll.scrollTop;
    stop();
    const z=Math.max(...node.sheet.rows.map(r=>r.rect.z))+1;
    message='配置しました。続けて移動・変形できます';
    write(node,{id:row.id,...rect,z,...(d.axis!=='move'||row.rect.free===true?{free:true}:{})});
    scroll.scrollTop=y;
  },true);
  for(const type of ['pointercancel','lostpointercapture'])
    scroll.addEventListener(type,e=>{if(drag?.id===e.pointerId) stop()});
  return {sync,refresh,finishPage,controls};
}

