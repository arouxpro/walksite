import { normalize } from './config.js';
import { trattoria } from './trattoria.js';

const esc = text => String(text).replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

const icon = path => `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const arrow=icon('M5 12h14m-6-6 6 6-6 6');
const up=icon('M5 19 19 5M6 5h13v13');

export function renderSite(input, css, exporting=false) {
  const d=normalize(input);
  const prefix=exporting?'./assets/':d.video?`/media/${d.video}/`:'/sample/';
  const scene=!d.scene?'':exporting?'./assets/scene.ply':`/media/${d.scene}/scene.ply`;
  const viewer=exporting?'./viewer.js':'/viewer.js';
  const demo=!d.video;
  const luma=d.sample && d.name==='Luma Trattoria';
  const hasMenu=d.menu || d.menuLink;
  const tel=d.phone.replace(/[^\d+]/g,'');
  const name=d.name || 'Your restaurant';
  const title=name+(d.location?' · '+d.location:'');
  const visit=d.address || d.location;
  const primary=d.booking?'Reserve a table':tel?'Call us':visit?'Visit us':'Our story';
  const visitLink=visit?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(d.sample?visit:name+', '+visit):'';
  const href=d.booking || (tel?'tel:'+tel:visit?'#visit':'#story');
  const headline=d.headline || [d.category,d.location].filter(Boolean).join(' in ') || 'Come on in.';
  const target=url => /^https?:/.test(url)?'target="_blank" rel="noopener noreferrer"':'';
  const menuLink=d.menu?'#menu':d.menuLink;
  const hasVisit=visit || tel || d.hours || d.booking;
  const mainLink=hasMenu?menuLink:'#story';
  const mark=`<span class="brand">${esc(luma?'Luma':name)}</span><span class="category">${esc(luma?'Trattoria · Firenze':d.category || d.location)}</span>`;
  const cta=`<a class="topCta" href="${esc(href)}" ${target(href)}>${primary}</a>`;
  const gallery=[1,2,3].map(i=>`<img loading="lazy" alt="${esc(name)} — view ${i}" src="${prefix}${i}.jpg">`);
  const clip=prefix+(demo?'walk.mp4'+(exporting?'?v=14':''):'hero.mp4');
  const poster=prefix+(demo?'arrival.jpg':'poster.jpg');
  const sampleScene=demo && !scene?trattoria.toString():'null';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(headline)}">
<link rel="preload" as="image" href="${poster}">
${d.sample?'<meta name="robots" content="noindex">':''}
<style>${css}</style></head>
<body class="${d.font} ${d.align}" style="--paper:${d.color};--dim:${d.dark/100}">
<main>
<section id="home" aria-label="Walkthrough">
 <div class="cover">
  <div class="motion" aria-hidden="true">
    <video playsinline muted poster="${poster}" preload="none" data-src="${clip}"></video>
    <div id="world"></div>
  </div>
  <header>
    <a href="#home" class="mark" aria-label="${esc(name)}">${mark}</a>
    <nav id="nav">
      <a href="#story">${d.story?'Our story':'Gallery'}</a>
      ${hasMenu?`<a href="${esc(menuLink)}" ${target(menuLink)}>Menu</a>`:''}
      ${hasVisit?'<a href="#visit">Visit</a>':''}
    </nav>
    ${cta}
    <button id="hamburger" aria-controls="nav" aria-expanded="false" aria-label="Toggle navigation">${icon('M2 8h20M2 16h20')}</button>
  </header>
  <div class="intro">
    <h1 class="mark">${mark}</h1>
    <p class="tagline">${esc(luma?'A table worth crossing the Arno for.':headline)}</p>
    ${luma||d.location?`<p class="description">${esc(luma?headline:d.location)}</p>`:''}
    <div class="actions">
      <a class="solid" href="${esc(mainLink)}" ${target(mainLink)}>${hasMenu?'Explore the menu':'Step inside'}</a>
      ${scene?`<button id="tour">${icon('M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10')} Explore in 3D</button>`:mainLink!==href?cta:''}
    </div>
  </div>
  <div class="controls" role="group" aria-label="Walkthrough playback">
    <button id="pause" aria-label="Play">${icon('M7 4l12 8-12 8z')}${icon('M8 5v14M16 5v14')}${icon('M4 10a8 8 0 1 1 1 7M4 4v6h6')}</button>
    <input type="range" min="0" max="1000" value="0" id="position" aria-label="Walkthrough position">
    <a href="#story" class="scroll" aria-label="Scroll to explore">${icon('M12 2v20m-6-6 6 6 6-6')}</a>
  </div>
 </div>
</section>
<section id="story" class="split">
  <div><div class="kicker">${esc(d.story?'Our story':d.category || name)}</div>
  <h2>${luma?'From our kitchen<br> <em>to your table.</em>':d.story?esc(name):'A look inside'}</h2>
  ${d.story?`<p>${esc(d.story)}</p>`:gallery[0]}
  ${hasVisit?`<a class="line" href="#visit">Plan your visit ${arrow}</a>`:''}</div>
  ${gallery[2]}
</section>
<div class="band"><img loading="lazy" src="${prefix}poster.jpg" alt="${esc(name)}">
  <div><div class="kicker">${esc(d.location || d.category)}</div><h2>${esc(name)}</h2></div>
</div>
${d.menu?`<section id="menu" class="split"><div><div class="kicker">At the table</div><h2>Menu</h2>
  ${d.menu.split('\n').filter(l=>l.trim()).map(l=>{
    const [item,...price]=l.split('|');
    return `<div class="dish"><span>${esc(item.trim())}</span><span>${esc(price.join('|').trim())}</span></div>`;
  }).join('')}
  ${d.menuLink?`<a class="line" href="${esc(d.menuLink)}" ${target(d.menuLink)}>Full menu ${up}</a>`:''}</div>
  ${gallery[1]}</section>`:''}
${hasVisit?`<section id="visit">
  <div class="kicker">${esc(name)}</div><h2>Visit us</h2>
  <div class="detail">${visit?`<a href="${esc(visitLink)}" ${target(visitLink)}>${esc(visit)} ${up}</a>`:''}
    ${d.hours?`<p>${esc(d.hours)}</p>`:''}
    ${tel?`<a href="tel:${tel}">${esc(d.phone)}</a>`:''}
    ${d.booking?`<a class="solid" href="${esc(d.booking)}" ${target(d.booking)}>Reserve a table ${up}</a>`:''}
  </div></section>`:''}
</main>
<footer><span>${esc(name)}${d.sample?' · Sample site':''}</span><a href="#home">Back to top ↑</a></footer>
${scene?`<dialog id="scene"><button aria-label="Close tour">${icon('M6 6l12 12M18 6 6 18')}</button><div id="canvas"></div></dialog>`:''}
<script>(${siteBehavior.toString()})('${viewer}','${scene}','${prefix}',${sampleScene})</script>
</body></html>`;
}

// The site runs in the editor's iframe, on Pages and in a standalone ZIP.
function siteBehavior(viewer,scene,base,makeRoom) {
  const $=selector=>document.querySelector(selector);
  if(location.href==='about:srcdoc'){
    document.querySelectorAll('a[href^="#"]').forEach(link=>link.addEventListener('click',e=>{
      e.preventDefault();document.getElementById(link.hash.slice(1))?.scrollIntoView();
    }));
  }
  const toggle=$('#hamburger');
  function setNav(show) {
    toggle.setAttribute('aria-expanded',show);
    $('#nav').classList.toggle('open',show);
  }
  toggle.onclick=()=>setNav(!$('#nav').classList.contains('open'));
  $('#nav').onclick=()=>setNav(false);
  document.addEventListener('keydown',e=>{if(e.key==='Escape') setNav(false)});

  const home=$('#home'), cover=$('.cover'), world=$('#world'), video=$('video');
  const button=$('#pause'), slider=$('#position');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp=t=>Math.max(0,Math.min(1,t));
  let camera, live=false, playing=!reduced, frame=0, last=0;
  let time=0, yaw=0, pitch=0, slow=0, switching=false;
  let tourDuration=14000;
  let scrolling=false;
  function controls() {
    slider.value=Math.round(time*1000);
    slider.style.setProperty('--percent',time*100+'%');
    const mode=playing?'Pause':time>=1?'Replay':'Play';
    if(button.getAttribute('aria-label')!==mode) button.setAttribute('aria-label',mode);
  }
  function seek(t) {
    time=clamp(t);
    if(live) camera.seek(time,yaw,pitch);
    else if(Number.isFinite(video.duration))video.currentTime=time*video.duration;
    controls();
  }
  function play(run) {
    cancelAnimationFrame(frame);
    playing=run;
    if(run && time===1) {
      seek(0);
      if(scrollY===0) {scrolling=false;home.classList.remove('arrived');}
    }
    controls();
    if(!run){video.pause();return;}
    if(!live && !video.getAttribute('src'))return;
    if(!live)video.play().catch(err=>{
      if(!live && err.name!=='AbortError')play(false);
    });
    last=performance.now();
    frame=requestAnimationFrame(advance);
  }
  function finish(){
    time=1;
    play(false);
    if(scrollY===0)home.classList.add('arrived');
  }
  function advance(now) {
    if(!playing)return;
    if(live){
      const delta=Math.max(0,now-last);
      last=now;
      seek(time+Math.min(delta,135)/tourDuration);
      // Keep the same camera move on machines that rasterize WebGL in software.
      if(makeRoom && !switching && video.canPlayType('video/mp4; codecs="avc1.42E01E"')){
        slow=delta>85?slow+1:Math.max(0,slow-.5);
        if(slow>=3)startMovie(true);
      }
    }else if(video.duration) {
      time=clamp(video.currentTime/video.duration);
      controls();
    }
    if(time>=1)finish();
    else frame=requestAnimationFrame(advance);
  }
  function startMovie(replace=false){
    switching=replace;
    if(replace){
      video.addEventListener('loadeddata',()=>{
        if(!playing||!live)return;
        video.currentTime=time*video.duration;
        video.addEventListener('seeked',()=>{
          if(!playing || !live)return;
          live=false;
          world.classList.remove('ready');
          camera.destroy();
          play(true);
        },{once:true});
      },{once:true});
    }
    if(!video.hasAttribute('src')){
      video.preload='auto';
      video.src=video.dataset.src;
      video.onloadedmetadata=()=>{
        if(Number.isFinite(video.duration)){
          // Keep a cached sample movie in sync with the 3D camera.
          // Customer recordings play at the speed chosen by the editor.
          if(makeRoom)video.playbackRate=video.duration*1000/tourDuration;
          if(scene)tourDuration=Math.max(tourDuration,video.duration*1000);
          if(!live && time>0)video.currentTime=time*video.duration;
        }
      };
      video.onended=()=>{if(!live)finish();};
      video.onerror=()=>{if(!live)play(false);};
    }
    if(!replace){
      if(Number.isFinite(video.duration))video.currentTime=video.duration*time;
      play(playing);
    }
  }
  function showCamera(){
    if(scene && time===1 && !reduced && scrollY===0 && !scrolling && video.ended){
      time=0;playing=true;home.classList.remove('arrived');
    }
    live=true;
    video.pause();
    camera.seek(time,yaw,pitch);
    world.classList.add('ready');
    play(playing);
  }
  function fallback(){
    live=false;
    world.classList.remove('ready');
    startMovie();
  }
  button.onclick=()=>play(!playing);
  slider.oninput=()=>{
    const value=Number(slider.value)/1000;
    play(false);seek(value);anchor=previous;origin=time;
    if(scrollY===0)home.classList.toggle('arrived',value===1);
  };
  controls();
  if(makeRoom){
    try{camera=makeRoom(world,base,{onReady:showCamera,onError:fallback});}
    catch{fallback();}
  }else{
    startMovie();
    if(scene)import(viewer).then(({mountWalkthrough})=>{
      camera=mountWalkthrough(world,scene,{onReady:showCamera,onError:fallback});
    }).catch(fallback);
  }

  // Normal page scrolling takes over at the current camera position.
  // Capture the starting point so a late first scroll never jumps backwards.
  let anchor=0, origin=0, previous=0;
  addEventListener('scroll',()=>{
    const span=home.offsetHeight-cover.offsetHeight;
    if(span<1 || reduced)return;
    const fraction=clamp(scrollY/span);
    if(fraction===previous)return;
    if(!scrolling || playing){
      scrolling=true;
      anchor=previous;origin=time;
    }
    if(playing)play(false);
    if(fraction===0)seek(0);
    else if(fraction===1)seek(1);
    else if(fraction>=anchor)seek(origin+(1-origin)*(fraction-anchor)/(1-anchor));
    else seek(origin*fraction/anchor);
    previous=fraction;
  },{passive:true});

  let drag=null,look=0;
  cover.addEventListener('pointerdown',e=>{
    if(e.button!==0 || !e.isPrimary || e.target.closest('a,button,input,nav'))return;
    drag={x:e.clientX,y:e.clientY,t:time,id:e.pointerId,active:false};
  });
  cover.addEventListener('pointermove',e=>{
    if(drag && drag.id===e.pointerId){
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!drag.active){
        if(Math.abs(dy)>Math.abs(dx) && Math.abs(dy)>6){drag=null;return;}
        if(Math.abs(dx)<6)return;
        cover.setPointerCapture(e.pointerId);
        drag.active=true;play(false);
        cover.classList.add('dragging');
      }
      seek(drag.t+dx/(cover.clientWidth*1.1));
      return;
    }
    if(!live || reduced || e.pointerType!=='mouse' || e.buttons)return;
    const rect=cover.getBoundingClientRect();
    yaw=((e.clientX-rect.left)/rect.width-.5)*.114;
    pitch=(.5-(e.clientY-rect.top)/rect.height)*.065;
    if(!playing && !look)look=requestAnimationFrame(()=>{
      look=0;if(live)camera.seek(time,yaw,pitch);
    });
  });
  function endDrag(){
    if(drag?.active){
      anchor=previous;origin=time;
      if(scrollY===0)home.classList.toggle('arrived',time===1);
    }
    drag=null;
    cover.classList.remove('dragging');
  }
  addEventListener('pointerup',endDrag);
  addEventListener('pointercancel',endDrag);

  if($('#tour')){
    const dialog=$('#scene'), container=$('#canvas');
    let cleanup, resume;
    $('#tour').onclick=async()=>{
      resume=playing;play(false);dialog.showModal();
      container.textContent='Opening tour…';
      try{
        const {mountScene}=await import(viewer);
        if(!dialog.open)return;
        container.replaceChildren();
        cleanup=mountScene(container,scene);
      }catch{container.textContent='Open this site through a web server to load the 3D tour.';}
    };
    $('#scene button').onclick=()=>dialog.close();
    dialog.onclose=()=>{cleanup?.();cleanup=null;container.replaceChildren();play(resume);};
  }
}
