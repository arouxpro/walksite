import { sample, defaults, colors, fields, normalize } from './config.js';
import { renderSite } from './site.js';

const $=id=>document.getElementById(id);
const all=sel=>document.querySelectorAll(sel);
const paths={
  chevron:'M6 9l6 6 6-6', guide:'M12 6C8 3 5 3 2 4v15c3-1 6-1 10 2 4-3 7-3 10-2V4c-3-1-6-1-10 2v15',
  arrowUp:'M5 19 19 5M6 5h13v13',download:'M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5',
  sliders:'M3 7h5m4 0h9M3 17h11m4 0h3M8 5h4v4H8zM14 15h4v4h-4z',
  type:'M4 8V4h16v4M12 4v16m-4 0h8',palette:'M12 22a10 10 0 1 1 10-10c0 3-2 4-4 4h-2c-2 0-3 1-2 3 1 2 0 3-2 3M6 12h.6M9 7.5h.6M14 7h.6M17 10.5h.6',
  upload:'M12 16V3M7 8l5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
  cube:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
  plus:'M5 12h14M12 5v14',pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  cloud:'M6 19a5 5 0 0 1-1-10 7 7 0 0 1 14 1 4.5 4.5 0 0 1-1 9M9 15l2 2 5-5',
  desktop:'M4 4h16a2 2 0 0 1 2 2v10H2V6a2 2 0 0 1 2-2M12 16v4m-4 0h8',
  mobile:'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M11 18h2',
  reload:'M20 10A8 8 0 1 0 19 16M20 4v6h-6',expand:'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4',
  collapse:'M4 8h4V4m12 4h-4V4M8 20v-4H4m16 0h-4v4',down:'M12 3v18m-6-6 6 6 6-6',
  x:'M5 5l14 14M19 5 5 19',check:'M4 13l5 5L20 6',left:'M3 5h18M3 10h11M3 15h18M3 20h13',
  center:'M3 5h18M7 10h10M3 15h18M6 20h12',del:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
};
const icon=k=>`<i><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg></i>`;
all('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
const css=await fetch('/site.css').then(r=>r.text());
const config=await fetch('/api/config').then(r=>r.json());
const frame=document.querySelector('iframe');
const storage='walksite-v1';
let sites=[],active=0,job=null,request=null,renderTimer,toastTimer,saveTimer;
const current=()=>sites[active];
const pressed=(el,on)=>el.setAttribute('aria-pressed',String(on));
const dialogClose=()=>document.querySelector('dialog[open]')?.close();
const headers={'X-Walksite':'1'};

try{
  const prior=JSON.parse(localStorage.getItem(storage));
  if(prior?.sites?.length && prior.sites[prior.active]){
    sites=prior.sites.map(normalize);active=prior.active;
  }
}catch{}
if(!sites.length)sites.push({...sample});

function save(){
  $('projectTitle').textContent=current().name||'Untitled site';
  try{
    localStorage.setItem(storage,JSON.stringify({active,sites}));
    $('saved').textContent='Saving…';
    clearTimeout(saveTimer);
    saveTimer=setTimeout(()=>$('saved').textContent='Saved on this device',450);
  }catch{$('saved').textContent='Local save unavailable';}
}
function toast(msg) {
  $('toast').hidden=false;$('toast').textContent=msg;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('toast').hidden=true,4800);
}
function render(){
  clearTimeout(renderTimer);
  frame.srcdoc=renderSite(current(),css);
}
function update(refresh=true){
  save();
  if(refresh){clearTimeout(renderTimer);renderTimer=setTimeout(render,250);}
}
function panel(name){
  all('[data-panel]').forEach(b=>{
    const on=b.dataset.panel===name;
    pressed(b,on);$(b.dataset.panel).hidden=!on;
  });
  $('settings').scrollTop=0;
}
all('[data-panel]').forEach(b=>b.onclick=()=>panel(b.dataset.panel));
$('settings').onsubmit=e=>e.preventDefault();
for(const [field,length] of Object.entries(fields)){
  $(field).maxLength=length;
  $(field).oninput=()=>{current()[field]=$(field).value;update();};
}

function style(){
  const d=current(),body=frame.contentDocument?.body;
  if(body){
    body.className=d.font+' '+d.align;
    body.style.setProperty('--paper',d.color);
    body.style.setProperty('--dim',d.dark/100);
  }
  for(const k of ['color','font','align']) all('[data-'+k+']').forEach(b=>pressed(b,b.dataset[k]===d[k]));
  $('dark').value=d.dark;$('shade').value=d.dark+'%';
}
for(const [i,font] of ['editorial','classic','modern'].entries()){
  const b=document.createElement('button');
  b.type='button';b.dataset.font=font;
  b.innerHTML=`<span>${i===1?'AA':'Aa'}</span>${['Editorial','Classic','Modern'][i]}${icon('check')}`;
  $('fonts').append(b);
}
colors.forEach((color,i)=>{
  const b=document.createElement('button');
  b.type='button';b.dataset.color=color;b.style.background=color;
  b.title=['Ivory','Apricot','Sage','Rose','Sky','White'][i];b.setAttribute('aria-label',b.title);
  $('swatches').append(b);
});
for(const k of ['color','font','align']) all('[data-'+k+']').forEach(b=>b.onclick=()=>{
  current()[k]=b.dataset[k];style();update(false);
});
$('dark').oninput=()=>{current().dark=Number($('dark').value);style();update(false);};
function media(){
  const d=current();
  $('demoLabel').hidden=!!d.video;
  $('demoLabel').textContent=d.sample?'Sample':'Sample photos';
  $('movieInfo').hidden=!d.video;
  $('movieInfo').replaceChildren();
  if(d.video){
    const image=new Image();image.alt='Walkthrough cover';image.src='/media/'+d.video+'/poster.jpg';
    image.onerror=()=>{$('notice').textContent='Video unavailable. Upload it again.';$('notice').hidden=false;};
    $('movieInfo').append(image);
  }
  $('dropText').textContent=d.video?'Replace walkthrough':'Upload walkthrough';
  $('add3d').innerHTML=d.scene?'Manage':icon('plus')+'Add';
  $('footnote').textContent=d.video?(d.scene?'Video + interactive 3D tour':'Walkthrough video · 3 gallery stills'):
    (d.sample?'Sample site · 5 photos':'Sample photos · Upload a walkthrough to export');
}
function switchTo(index){
  active=index;
  for(const k of Object.keys(fields)) $(k).value=current()[k];
  $('notice').hidden=true;menu(false);panel('setup');style();media();render();save();
}
function newSite(d={...defaults}){
  sites.push(d);switchTo(sites.length-1);
  if(!d.name)$('name').focus();
}
function menu(open){
  $('projects').setAttribute('aria-expanded',open);
  const list=$('list');list.hidden=!open;
  if(!open)return;
  list.replaceChildren();
  const add=(text,fn,i)=>{
    const b=document.createElement('button');
    if(i)b.innerHTML=icon(i);
    b.append(document.createTextNode(text));
    b.onclick=()=>{menu(false);fn();};list.append(b);return b;
  };
  sites.forEach((s,i)=>pressed(add(s.name||'Untitled site',()=>switchTo(i),i===active?'check':null),i===active));
  add('New site',()=>newSite(),'plus');
  add('Load fresh sample',()=>newSite({...sample}),'reload');
  add('Delete current site',()=>$('deleteDialog').showModal(),'del').className='danger';
}
$('new').onclick=()=>newSite();
$('projects').onclick=()=>menu($('list').hidden);
document.addEventListener('click',e=>{if(!e.target.closest('.picker'))menu(false);});
$('delete').onclick=async()=>{
  dialogClose();
  const old=current();sites.splice(active,1);
  if(!sites.length)sites.push({...defaults});
  switchTo(0);
  await release(old);
};
async function release(old){
  for(const id of new Set([old.video,old.scene])){
    if(id && !sites.some(s=>s.video===id||s.scene===id)){
      try{await fetch('/api/job/'+id,{method:'DELETE',headers});}catch{toast('Check local storage for remaining media.');}
    }
  }
}
$('guide').onclick=()=>$('help').showModal();
all('[data-close]').forEach(b=>b.onclick=dialogClose);
$('add3d').onclick=()=>{
  $('remove3d').hidden=!current().scene;
  $('enable').hidden=!config.scan;
  $('kiriNote').textContent=config.scan
   ?'Choosing a recording below sends a silent copy to KIRI Engine and can cost credits. Stopping here won’t cancel a submitted cloud job.'
   :'To build a new scan, set KIRI_API_KEY in .env and restart Walksite. Cloud scans send a silent video to KIRI Engine and can cost credits.';
  $('scanDialog').showModal();
};
$('remove3d').onclick=()=>{
  const scene=current().scene;
  current().scene='';dialogClose();media();render();save();release({scene});
};
$('import').onclick=()=>{$('ply').click();};
$('enable').onclick=()=>pick(true);
let cloud=false;
function pick(scan=false){cloud=scan;$('movie').click();}
$('drop').onclick=()=>pick();
$('movie').onchange=e=>upload(e.target.files[0],cloud?'scan':'movie');
$('ply').onchange=e=>upload(e.target.files[0],'scene');
for(const event of ['dragover','dragleave','drop'])$('drop').addEventListener(event,e=>{
  e.preventDefault();
  $('drop').classList.toggle('drag',event==='dragover');
  if(event==='drop')upload(e.dataTransfer.files[0],'movie');
});
function busy(flag){
  for(const k of ['add3d','new','projects','export']) $(k).disabled=flag;
  $('drop').hidden=flag;$('progress').hidden=!flag;
}
function status(msg,value){
  $('step').textContent=msg;
  if(value==null)$('meter').removeAttribute('value');else $('meter').value=value;
}
function send(file,kind) {
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();request=xhr;
    xhr.open('POST','/api/upload'+(kind==='scan'?'?scan=yes':kind==='scene'?'?kind=scene':''));
    xhr.setRequestHeader('X-Walksite','1');xhr.responseType='json';
    xhr.upload.onprogress=e=>{if(e.lengthComputable)status('Uploading to this computer',e.loaded/e.total*100);};
    xhr.onload=()=>xhr.status===202?resolve(xhr.response):reject(new Error(xhr.response?.error||'Could not receive this file.'));
    xhr.onerror=()=>reject(new Error('Lost connection to Walksite.'));
    xhr.onabort=()=>reject(new Error('Upload canceled.'));
    xhr.send(file);
  });
}
async function upload(file,kind){
  if(!file||job)return;
  dialogClose();
  $('movie').value='';$('ply').value='';
  const ply=kind==='scene';
  if(!(ply?/\.ply$/i:/\.(mov|mp4|webm)$/i).test(file.name))return toast(ply?'Choose a binary Gaussian .ply file.':'Choose an MP4, MOV or WebM recording.');
  if(file.size>(ply?1:2)*2**30)return toast('That file exceeds the upload size limit.');
  const run={};job=run;busy(true);status('Starting upload',0);$('notice').hidden=true;
  let videoApplied=false;
  try{
    const first=await send(file,kind);request=null;run.id=first.id;
    status(first.message);
    while(job===run) {
      await new Promise(r=>setTimeout(r,650));
      const response=await fetch('/api/job/'+run.id);
      const state=await response.json();
      if(!response.ok)throw new Error(state.error);
      if(state.video && !videoApplied){
        videoApplied=true;
        const prior={...current()};
        // Keep the example's fictional details out of a new client's site.
        if(prior.sample){
          for(const field of Object.keys(fields)) if(prior[field]===sample[field])current()[field]=defaults[field];
        }
        Object.assign(current(),{video:run.id,sample:false,scene:prior.video || kind==='scan'?'':prior.scene});
        switchTo(active);release(prior);
      }
      if(state.scene){
        const old=current().scene;current().scene=run.id;
        media();render();save();release({scene:old});
      }
      if(state.status==='error')throw new Error((state.video?'Video ready. ':'')+state.message);
      if(state.status==='ready'){
        toast(state.scene?'Interactive tour ready':current().name?'Your walkthrough is ready':'Walkthrough ready. Add your business name.');
        if(!current().name)$('name').focus();
        return;
      }
      status(state.message);
    }
  }catch(error){
    $('notice').textContent=error.message;$('notice').hidden=false;
  }finally{request=null;job=null;busy(false);}
}
$('cancel').onclick=async()=>{
  if(request){request.abort();return;}
  if(job?.id){
    status('Stopping…');
    await fetch('/api/job/'+job.id,{method:'DELETE',headers}).catch(()=>toast('Could not reach Walksite.'));
  }
};
function device(phone){
  $('frame').classList.toggle('phone',phone);
  pressed($('desktop'),!phone);pressed($('mobile'),phone);
}
$('desktop').onclick=()=>device(false);$('mobile').onclick=()=>device(true);
$('reload').onclick=render;
$('down').onclick=()=>frame.contentDocument.querySelector('#story').scrollIntoView({behavior:'smooth'});
function expand(){
  const on=document.body.classList.toggle('expanded');
  $('expand').innerHTML=icon(on?'collapse':'expand');
  $('expand').title=on?'Exit expanded view':'Expand preview';
  $('expand').setAttribute('aria-label',$('expand').title);
}
$('expand').onclick=expand;
function escape(e){
  if(e.key!=='Escape')return;
  if(document.body.classList.contains('expanded')&&!frame.contentDocument.querySelector('dialog[open]'))expand();
  menu(false);
}
document.addEventListener('keydown',escape);
frame.onload=()=>frame.contentDocument?.addEventListener('keydown',escape);
$('preview').onclick=async()=>{
  const output=window.open('about:blank','_blank');
  if(!output)return toast('Allow pop-ups to open a separate preview.');
  output.opener=null;
  try{
    const res=await fetch('/api/preview',{method:'POST',headers,body:JSON.stringify(current())});
    if(!res.ok)throw new Error();
    output.location.replace((await res.json()).url);
  }catch{output.close();toast('Could not open the preview. Check the local server.');}
};
$('export').onclick=async()=>{
  for(const id of ['name','booking','menuLink']){
    if(!$(id).checkValidity() || (id==='name'&&!current().name.trim()) ||
      (current()[id]&&!normalize(current())[id])){
      panel(id==='menuLink'?'copy':'setup');$(id).focus();
      return toast(id==='name'?'Enter your business name.':'Enter an http or https URL, or leave it blank.');
    }
  }
  const d=normalize(current());
  if(!d.video&&!d.sample){panel('setup');$('drop').focus();return toast('Upload your walkthrough before exporting.');}
  try{
    for(const url of [d.video&&'/media/'+d.video+'/hero.mp4',d.scene&&'/media/'+d.scene+'/scene.ply'].filter(Boolean)){
      if(!(await fetch(url,{method:'HEAD'})).ok)throw new Error();
    }
  }catch{return toast('Media unavailable. Upload it again before exporting.');}
  $('summary').textContent=d.name+' · '+(d.sample?'Sample photos and editable example content':'Video cover and three gallery stills')+
    (d.scene?' · Interactive tour included. Serve over HTTP or HTTPS to use 3D.':'');
  $('download').elements.data.value=JSON.stringify(d);$('package').showModal();
};
$('download').onsubmit=()=>setTimeout(dialogClose,120);
switchTo(active);
