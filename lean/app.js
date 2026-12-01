(() => {
  'use strict';
  const {modules,folderLabels,search:declarations,exampleSearch=[],report}=window.LEAN_SITE;
  const search=[...declarations,...exampleSearch];
  const $=selector=>document.querySelector(selector);
  const main=$('#main'),dialog=$('#search-dialog'),input=$('#search-input');
  const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const route=(id,anchor='')=>'#/'+id+(anchor?'/'+encodeURIComponent(anchor):'');
  const format=n=>n.toLocaleString('zh-TW');
  let selectedResult=0,results=[],activeModule=null,activeChapter=null,renderVersion=0,toastTimer;
  const loads=new Map();
  const readingHistory=new Map();
  let entryCounter=0,displayedEntry=null;
  // Native fragment restoration cannot restore a module that the router has
  // removed. Restore only after rebuilding its content and expanding its proofs.
  history.scrollRestoration='manual';
  function ensureHistoryEntry(){
    if(history.state?.leanNotesEntry)return history.state.leanNotesEntry;
    const key=Date.now().toString(36)+'-'+(++entryCounter);
    const previous=history.state&&typeof history.state==='object'?history.state:{};
    history.replaceState({...previous,leanNotesEntry:key},'',location.href);
    return key;
  }
  let currentEntry=ensureHistoryEntry(),currentHash=location.hash;
  const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  function saveReadingPosition(){
    if(displayedEntry!==currentEntry)return;
    readingHistory.set(currentEntry,{
      x:scrollX,y:scrollY,
      proofs:[...document.querySelectorAll('.proof')].flatMap((d,i)=>d.open?[i]:[]),
      tocGroups:[...document.querySelectorAll('.toc-group[open]')].map(d=>d.querySelector('summary').dataset.chapter),
      folders:[...document.querySelectorAll('.nav-folder[open]')].map(d=>d.dataset.folder),
      tocScroll:$('.toc')?.scrollTop||0,sidebarScroll:$('#sidebar').scrollTop,
      chapter:activeChapter?.id,
      activeAnchors:[...document.querySelectorAll('.toc-entry.active')].map(a=>a.dataset.anchor),
    });
  }
  function go(hash){
    if(hash===location.hash){navigate();return;}
    saveReadingPosition();
    const key=Date.now().toString(36)+'-'+(++entryCounter);
    history.pushState({leanNotesEntry:key},'',hash);
    currentEntry=key;currentHash=location.hash;
    navigate();
  }
  function visitHistoryEntry(){
    const key=ensureHistoryEntry();
    if(key===currentEntry&&location.hash===currentHash)return;
    saveReadingPosition();
    currentEntry=key;currentHash=location.hash;
    navigate(readingHistory.get(key)||null);
  }
  async function positionView(anchor,saved,version){
    if(saved){
      const proofs=new Set(saved.proofs),tocGroups=new Set(saved.tocGroups),folders=new Set(saved.folders);
      document.querySelectorAll('.proof').forEach((d,i)=>d.open=proofs.has(i));
      document.querySelectorAll('.toc-group').forEach(d=>d.open=tocGroups.has(d.querySelector('summary').dataset.chapter));
      document.querySelectorAll('.nav-folder').forEach(d=>d.open=folders.has(d.dataset.folder));
      const chapter=activeModule?.chapters.find(c=>c.id===saved.chapter);
      if(chapter)setChapter(chapter);
      document.querySelectorAll('.toc-entry').forEach(a=>a.classList.toggle('active',saved.activeAnchors.includes(a.dataset.anchor)));
    }
    await document.fonts.ready;
    await nextFrame();
    if(version!==renderVersion)return;
    if(saved){
      window.scrollTo({left:saved.x,top:saved.y,behavior:'instant'});
      if($('.toc'))$('.toc').scrollTop=saved.tocScroll;
      $('#sidebar').scrollTop=saved.sidebarScroll;
    }else jump(anchor);
    await nextFrame();
  }

  function nav(){
    const tree={folders:new Map(),modules:[]};
    for(const m of modules){
      const folders=m.id.split('.').slice(0,-1);let node=tree,prefix=[];
      for(const name of folders){
        prefix.push(name);
        if(!node.folders.has(name))node.folders.set(name,{name,path:prefix.join('.'),folders:new Map(),modules:[]});
        node=node.folders.get(name);
      }
      node.modules.push(m);
    }
    function render(node){
      const folders=[...node.folders.values()].sort((a,b)=>a.name.localeCompare(b.name,'en')).map(f=>`<details class="nav-folder" data-folder="${escape(f.path)}"><summary><span>${escape(folderLabels[f.name]||f.name)}</span><small>${escape(f.name)}</small></summary><div class="nav-folder-items">${render(f)}</div></details>`).join('');
      const leaves=[...node.modules].sort((a,b)=>a.id.localeCompare(b.id,'en')).map(m=>`<a class="module-link" data-module="${escape(m.id)}" href="${route(m.id)}"><span class="nav-title">${escape(m.title)}</span><span class="nav-code">${escape(m.id)}</span></a>`).join('');
      return folders+leaves;
    }
    $('#module-nav').innerHTML=render(tree);
    $('#search-module').insertAdjacentHTML('beforeend',modules.map(m=>`<option value="${escape(m.id)}">${escape(m.title)}</option>`).join(''));
  }
  function setActive(id){
    document.querySelectorAll('.module-link').forEach(a=>{
      const active=a.dataset.module===id;a.classList.toggle('active',active);
      if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
      if(active&&activeModule?.id!==id){
        let parent=a.parentElement;
        while(parent){if(parent.matches('details.nav-folder'))parent.open=true;parent=parent.parentElement;}
      }
    });
    $('.overview-link').classList.toggle('active',!id);
  }
  function home(){
    activeModule=activeChapter=null;setActive(null);
    document.title='Lean 數學筆記';$('#breadcrumb').textContent='數學文件';
    const cards=group=>modules.filter(m=>m.id.split('.').slice(0,-1).join('.')===group).map(m=>`<a class="module-card" href="${route(m.id)}"><div class="card-module">${escape(m.id)}</div><h3>${escape(m.title)}</h3><p>${escape(m.description)}</p><div class="card-meta"><span>${m.entryCount} 個定義與定理</span><span>${m.proofCount} 段證明</span></div></a>`).join('');
    const categories=[...new Set(modules.map(m=>m.id.split('.').slice(0,-1).join('.')))].sort((a,b)=>a.localeCompare(b,'en'));
    const catalog=categories.map(path=>`<div class="group-label"><h2>${escape(path.split('.').map(p=>folderLabels[p]||p).join('／'))}</h2><span>${escape(path)}</span></div><div class="module-grid">${cards(path)}</div>`).join('');
    main.innerHTML=`<div class="home"><p class="eyebrow">LEAN / MATHLIB · 閱讀筆記</p><h1>從定義出發，<br>一步步讀懂證明。</h1><p class="home-intro">用熟悉的數學語言閱讀 Lean。遇到新的概念，沿著連結查閱；想知道為什麼，就展開證明。</p><div class="stats"><div class="stat"><strong>${report.modules}</strong> 個模組</div><div class="stat"><strong>${format(report.entries)}</strong> 個定義與定理</div><div class="stat"><strong>${format(report.proofs)}</strong> 段證明</div></div><div class="reading-note"><span class="note-symbol">∵</span><div><h2>依模組整理，按理解的順序閱讀</h2><p>先介紹主要對象，再沿連結查閱前置定義。每個小節保留對應的 Lean 名稱。</p></div></div>${catalog}<p class="home-footer">自然語言內容依 Lean 原始碼整理。網站中的解說與證明尚未經 Lean 驗證。</p></div>`;
    window.scrollTo(0,0);
  }
  function loadModule(id){
    if(window.LEAN_MODULES?.[id])return Promise.resolve(window.LEAN_MODULES[id]);
    if(loads.has(id))return loads.get(id);
    const loading=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='data/'+id+'.js';
      script.onload=()=>resolve(window.LEAN_MODULES[id]);
      script.onerror=()=>{loads.delete(id);script.remove();reject(new Error('無法載入文章，請確認 data 資料夾與網頁放在一起。'));};
      document.head.append(script);
    });
    loads.set(id,loading);return loading;
  }
  function chapterLink(m,c){return route(m.id,c.id);}
  // One shared, non-interactive tooltip; target modules use the existing offline loader.
  const preview=document.createElement('div');
  preview.id='link-preview';preview.setAttribute('role','tooltip');preview.hidden=true;
  document.body.append(preview);
  let previewLink=null,previewVersion=0;
  function hidePreview(){
    previewVersion++;preview.hidden=true;
    previewLink?.removeAttribute('aria-describedby');previewLink=null;
  }
  async function showPreview(link){
    if(link===previewLink)return;
    hidePreview();
    const [module,encoded]=link.getAttribute('href').slice(2).split('/');
    if(!encoded||!modules.some(m=>m.id===module))return;
    let anchor;try{anchor=decodeURIComponent(encoded);}catch{return;}
    previewLink=link;const version=previewVersion;
    try{
      const data=await loadModule(module);
      if(version!==previewVersion||!link.isConnected)return;
      const html=data.previews?.[anchor];if(!html)return;
      preview.innerHTML=html;preview.hidden=false;
      link.setAttribute('aria-describedby',preview.id);
      const r=link.getBoundingClientRect(),box=preview.getBoundingClientRect();
      preview.style.left=Math.max(12,Math.min(r.left,innerWidth-box.width-12))+'px';
      preview.style.top=Math.max(12,r.bottom+10+box.height<=innerHeight-12?r.bottom+10:r.top-box.height-10)+'px';
    }catch{hidePreview();}
  }
  const previewTarget=target=>target.closest?.('.doc-body a[href^="#/"]');
  document.addEventListener('mouseover',e=>{
    if(!matchMedia('(hover:hover)').matches)return;
    const link=previewTarget(e.target);if(link)showPreview(link);else hidePreview();
  });
  document.addEventListener('mouseout',e=>{if(previewLink&&!previewLink.contains(e.relatedTarget))hidePreview();});
  document.addEventListener('focusin',e=>{const link=previewTarget(e.target);if(link)showPreview(link);});
  document.addEventListener('focusout',hidePreview);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hidePreview();});
  document.addEventListener('click',hidePreview);
  window.addEventListener('scroll',hidePreview,{passive:true});
  window.addEventListener('resize',hidePreview);
  async function navigate(saved=null){
    hidePreview();
    const version=++renderVersion;
    closeSidebar();
    const hash=location.hash;
    if(hash==='#main'){main.focus();return;}
    const parts=hash.replace(/^#\/?/,'').split('/');
    const m=modules.find(x=>x.id===parts[0]);
    if(!parts[0]){home();displayedEntry=currentEntry;await positionView('',saved,version);return;}
    if(!m){main.innerHTML='<div class="loading">找不到這個模組。<a href="#/">回閱讀首頁</a></div>';return;}
    let anchor='';try{anchor=decodeURIComponent(parts.slice(1).join('/'));}catch{anchor='';}
    const chapter=m.chapters.find(c=>c.id===anchor||c.anchors.includes(anchor))||m.chapters[0];
    if(anchor&&!m.chapters.some(c=>c.id===anchor||c.anchors.includes(anchor))){toast('找不到這個小節，先開啟模組內容。');}
    setActive(m.id);
    if(activeModule?.id===m.id){displayedEntry=currentEntry;await positionView(anchor,saved,version);return;}
    if(!activeModule)main.innerHTML='<div class="loading">正在開啟文章…</div>';
    try{
      const content=await loadModule(m.id);if(version!==renderVersion)return;
      activeModule=m;activeChapter=chapter;
      document.title=m.title+' · Lean 數學筆記';
      $('#breadcrumb').innerHTML=`<a href="#/">數學文件</a><span class="separator">/</span><span class="crumb-module">${escape(m.id)}</span>`;
      const toc=m.chapters.map(c=>{
        const category=`class="toc-category ${c.id===chapter.id?'active':''}" data-chapter="${escape(c.id)}"`;
        if(!c.entries.length)return `<a ${category} href="${chapterLink(m,c)}">${escape(c.title)}</a>`;
        const entries=c.entries.map(e=>`<a class="toc-entry" data-anchor="${escape(e.id)}" href="${route(m.id,e.id)}">${escape(e.title)}</a>`).join('');
        return `<details class="toc-group"><summary ${category}>${escape(c.title)}</summary><div class="toc-entries">${entries}</div></details>`;
      }).join('');
      const chapters=content.chapters.map(c=>`<section class="module-chapter" data-chapter="${escape(c.id)}"><h2 class="chapter-title" id="${escape(c.id)}">${escape(c.title)}</h2><div class="doc-body">${c.html}</div></section>`).join('');
      main.innerHTML=`<div class="document-shell"><header class="doc-header"><div class="module-name">${escape(m.id)}</div><h1>${escape(m.title)}</h1><p class="doc-summary">${escape(m.introduction||m.description)}</p><div class="doc-meta"><span>${m.entryCount} 個定義與定理</span><span>·</span><span>${m.proofCount} 段證明</span></div></header><div class="doc-grid"><div class="reading-column"><div class="chapter-bar"><div class="chapter-select-wrap"><label for="chapter-select">跳至</label><select id="chapter-select">${m.chapters.map(c=>`<option value="${escape(c.id)}"${c.id===chapter.id?' selected':''}>${escape(c.title)}</option>`).join('')}</select></div><div class="proof-controls"><button class="text-button" id="expand-proofs">展開全部證明</button><button class="text-button" id="collapse-proofs">收合全部證明</button></div></div><article class="module-article">${chapters}</article></div><aside class="toc" aria-label="本模組目錄"><p class="toc-label">本模組目錄</p>${toc}</aside></div></div>`;
      $('#chapter-select').addEventListener('change',e=>{go(route(m.id,e.target.value));});
      $('#expand-proofs').onclick=()=>document.querySelectorAll('.proof').forEach(d=>d.open=true);
      $('#collapse-proofs').onclick=()=>document.querySelectorAll('.proof').forEach(d=>d.open=false);
      const hasProofs=!!document.querySelector('.proof');$('#expand-proofs').disabled=$('#collapse-proofs').disabled=!hasProofs;
      displayedEntry=currentEntry;
      await positionView(anchor,saved,version);
    }catch(error){main.innerHTML=`<div class="loading">${escape(error.message)}</div>`;}
  }
  function jump(anchor){
    if(!anchor){window.scrollTo(0,0);return;}
    const node=document.getElementById(anchor);
    if(!node)return;
    const chapter=activeModule?.chapters.find(c=>c.id===anchor||c.anchors.includes(anchor));
    if(chapter)setChapter(chapter);
    // A direct link to a definition field or a proof must reveal its container.
    let parent=node.parentElement;while(parent){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement;}
    requestAnimationFrame(()=>{
      node.scrollIntoView({block:'start',behavior:'instant'});
      let highlight=node;
      while(highlight?.matches('a[id]'))highlight=highlight.nextElementSibling;
      if(highlight){highlight.classList.remove('focus-anchor');void highlight.offsetWidth;highlight.classList.add('focus-anchor');}
      document.querySelectorAll('.toc-entry').forEach(a=>a.classList.toggle('active',a.dataset.anchor===anchor));
    });
  }
  function setChapter(chapter){
    activeChapter=chapter;
    if($('#chapter-select'))$('#chapter-select').value=chapter.id;
    document.querySelectorAll('.toc-category').forEach(a=>a.classList.toggle('active',a.dataset.chapter===chapter.id));
  }
  let scrollPending=false;
  window.addEventListener('scroll',()=>{
    if(scrollPending||!activeModule)return;
    scrollPending=true;
    requestAnimationFrame(()=>{
      scrollPending=false;
      if(!activeModule)return;
      let chapter=activeModule.chapters[0];
      for(const c of activeModule.chapters){
        const node=document.getElementById(c.id);
        if(node&&node.getBoundingClientRect().top<=150)chapter=c;
        else break;
      }
      if(chapter.id!==activeChapter?.id)setChapter(chapter);
    });
  },{passive:true});
  function toast(text){$('#toast').textContent=text;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),2200);}
  async function copyLink(hash){
    const url=new URL(location.href);url.hash=hash;
    try{await navigator.clipboard.writeText(url.href);toast('已複製小節連結');}
    catch{
      const field=document.createElement('textarea');field.value=url.href;field.style.position='fixed';field.style.opacity='0';document.body.append(field);field.select();
      const done=document.execCommand('copy');field.remove();toast(done?'已複製小節連結':'目前無法複製，請複製網址列的連結');
    }
  }
  function closeSidebar(){$('#sidebar').classList.remove('is-open');$('#sidebar-shade').classList.remove('visible');}
  function openSearch(){if(!dialog.open)dialog.showModal();input.focus();runSearch();}
  function normalized(s){return s.toLocaleLowerCase().normalize('NFKC').replace(/\s+/g,' ').trim();}
  function mark(text,tokens){
    let value=escape(text);
    for(const token of tokens.filter(Boolean)){
      const pattern=escape(token).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      value=value.replace(new RegExp(pattern,'gi'),m=>'<mark>'+m+'</mark>');
    }
    return value;
  }
  function runSearch(){
    const query=normalized(input.value),tokens=query.split(' ').filter(Boolean),filter=$('#search-module').value;
    if(!tokens.length){results=[];$('#search-count').textContent='';$('#search-results').innerHTML='<div class="search-empty">想查哪個定義或定理？<small>例如：群、自然數、mul_inv_cancel、Injective</small></div>';return;}
    const ranked=search.filter(x=>(!filter||x.module===filter)&&tokens.every(t=>normalized(x.name+' '+x.aliases.join(' ')+' '+x.title+' '+x.module+' '+x.text).includes(t))).map(x=>{
      const name=normalized(x.name),title=normalized(x.title);
      let score=name===query?100:title===query?90:name.startsWith(query)?65:title.startsWith(query)?60:name.includes(query)?45:title.includes(query)?40:10;
      return {...x,score};
    }).sort((a,b)=>b.score-a.score||a.name.length-b.name.length);
    results=ranked.slice(0,60);selectedResult=0;
    $('#search-count').textContent=ranked.length+' 個結果'+(ranked.length>60?' · 顯示前 60 個':'');
    $('#search-results').innerHTML=results.length?results.map((r,i)=>`<a class="search-result ${i===0?'selected':''}" href="${r.route}" data-result="${i}"><div class="result-heading"><span>${mark(r.title,tokens)}</span><span class="result-module">${escape(r.moduleTitle)}</span></div><div class="result-code">${mark(r.name,tokens)}</div><div class="result-excerpt">${escape(r.excerpt)}</div></a>`).join(''):'<div class="search-empty">沒有找到符合的內容<small>試試較短的名稱，或切換為全部模組。</small></div>';
    $('#search-results').scrollTop=0;
  }
  nav();
  $('#open-search').onclick=$('#top-search').onclick=openSearch;
  $('#close-search').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  input.addEventListener('input',runSearch);$('#search-module').addEventListener('change',runSearch);
  $('#search-results').addEventListener('click',e=>{if(e.target.closest('a'))dialog.close();});
  dialog.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();dialog.close();return;}
    if(!['ArrowDown','ArrowUp','Enter'].includes(e.key)||!results.length||e.target.tagName==='SELECT')return;
    e.preventDefault();
    if(e.key==='Enter'){dialog.close();go(results[selectedResult].route);return;}
    selectedResult=(selectedResult+(e.key==='ArrowDown'?1:-1)+results.length)%results.length;
    dialog.querySelectorAll('.search-result').forEach((a,i)=>a.classList.toggle('selected',i===selectedResult));
    dialog.querySelector(`[data-result="${selectedResult}"]`)?.scrollIntoView({block:'nearest'});
  });
  document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openSearch();}if(e.key==='Escape')closeSidebar();});
  document.addEventListener('click',e=>{
    const copy=e.target.closest('[data-copy]');if(copy)copyLink(copy.dataset.copy);
    const a=e.target.closest('a[href^="#/"]');
    if(a&&!e.defaultPrevented&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
      e.preventDefault();if(dialog.open)dialog.close();go(a.getAttribute('href'));
    }
  });
  $('#mobile-menu').onclick=()=>{$('#sidebar').classList.toggle('is-open');$('#sidebar-shade').classList.toggle('visible');};
  $('#sidebar-shade').onclick=closeSidebar;
  window.addEventListener('popstate',visitHistoryEntry);
  window.addEventListener('hashchange',visitHistoryEntry);
  navigate();
})();
