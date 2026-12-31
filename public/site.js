import { normalize } from './config.js';

const esc = text => String(text).replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

const icon = path => `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const arrow=icon('M5 12h14m-6-6 6 6-6 6');
const up=icon('M5 19 19 5M6 5h13v13');
const sun=`<svg viewBox="0 0 44 42" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">${
  Array.from({length:24},(_,i)=>`<path d="M22 13V${i%2?5:1}" transform="rotate(${i*15} 22 21)"/>`).join('')
}<circle cx="22" cy="21" r="5.5"/></svg>`;

export function renderSite(input, css, exporting=false) {
  const d=normalize(input);
  const prefix=exporting?'./assets/':d.video?`/media/${d.video}/`:'/sample/';
  const scene=exporting?'./assets/scene.ply':`/media/${d.scene}/scene.ply`;
  const viewer=exporting?'./viewer.js':'/viewer.js';
  const demo=!d.video;
  const hasMenu=d.menu || d.menuLink;
  const tel=d.phone.replace(/[^\d+]/g,'');
  const name=d.name || 'Your restaurant';
  const words=name.split(/\s+/);
  const last=words.length>1?words.pop():'';
  const navName=name.length>23?words[0]:name;
  const title=name+(d.location?' · '+d.location:'');
  const visit=d.address || d.location;
  const primary=d.booking?'Reserve a table':tel?'Call us':visit?'Get directions':'Explore';
  const visitLink=visit?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(d.sample?visit:name+', '+visit):'';
  const href=d.booking || (tel?'tel:'+tel:visitLink) || '#story';
  const headline=d.headline || [d.category,d.location].filter(Boolean).join(' in ') || 'Come on in.';
  const target=url => /^https?:/.test(url)?'target="_blank" rel="noopener noreferrer"':'';
  const menuLink=d.menu?'#menu':d.menuLink;
  const hasVisit=visit || tel || d.hours || d.booking;
  const cover=d.video?`<video playsinline muted loop poster="${prefix}poster.jpg" preload="metadata" src="${prefix}hero.mp4"></video>`:
    ['poster',1,2,3,4].map((key,i)=>`<img class="slide${i===0?' current':''}" alt="" src="${prefix}${key}.jpg">`).join('');
  const mainLink=hasMenu?menuLink:'#story';
  const storyTitle=d.story?'Our story':'A look inside';
  const gallery=[1,2,3].map((i)=>`<img loading="lazy" alt="${esc(name)} — view ${i}" src="${prefix}${i}.jpg">`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(headline)}">
${d.sample?'<meta name="robots" content="noindex">':''}
<style>${css}</style></head>
<body class="${d.font} ${d.align}" style="--paper:${d.color};--dim:${d.dark/100}">
<main>
<section id="home" class="cover">
  <div class="motion" aria-hidden="true">${cover}</div>
  <header>
    <a href="#home" class="mark">${sun}<span>${esc(navName)}</span></a>
    <nav id="nav">
      <a href="#story">${d.story?'Our story':'Gallery'}</a>
      ${hasMenu?`<a href="${esc(menuLink)}" ${target(menuLink)}>Menu</a>`:''}
      ${hasVisit?'<a href="#visit">Visit</a>':''}
    </nav>
    <a class="topCta" href="${esc(href)}" ${target(href)}>${primary} ${up}</a>
    <button id="hamburger" aria-controls="nav" aria-expanded="false" aria-label="Toggle navigation">${icon('M2 8h20M2 16h20')}</button>
  </header>
  <div class="intro">
    <div class="kicker">${esc(d.location||d.category||'Welcome')}</div>
    <h1 style="--size:${Math.min(9.6,106/Math.max(...name.split(/\s+/).map(w=>w.length)))}vw">${esc(words.join(' '))}${last?` <em>${esc(last)}</em>`:''}</h1>
    <p>${esc(headline)}</p>
    <div class="actions"><a class="solid" href="${esc(mainLink)}" ${target(mainLink)}>${hasMenu?'View menu':'Step inside'} ${arrow}</a>
    ${d.scene?`<button id="tour">${icon('M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10')} Explore in 3D</button>`:''}</div>
  </div>
  <div class="controls">
    <a href="#story" class="scroll">${icon('M12 2v20m-6-6 6 6 6-6')} Scroll to explore</a>
    <div class="playback">
      ${demo?`<button id="prev" aria-label="Previous photo">${icon('M14 5l-7 7 7 7')}</button>`:''}
      <span id="counter">${demo?'01 / 05':'0:00'}</span>
      <div class="track"><b></b></div>
      ${demo?`<button id="next" aria-label="Next photo">${icon('M10 5l7 7-7 7')}</button>`:''}
      <button id="pause" aria-label="Play">${icon('M7 4l12 8-12 8z')}${icon('M8 5v14M16 5v14')}</button>
    </div>
  </div>
</section>
<section id="story" class="split">
  <div><div class="kicker">${esc(d.category || name)}</div><h2>${storyTitle}</h2>
  ${d.story?`<p>${esc(d.story)}</p>`:gallery[0]}
  ${hasVisit?`<a class="line" href="#visit">Plan your visit ${arrow}</a>`:''}</div>
  ${gallery[2]}
</section>
${d.menu?`<section id="menu" class="split"><div><div class="kicker">At the table</div><h2>Menu</h2>
  ${d.menu.split('\n').filter(l=>l.trim()).map(l=>{
    const [item,...price]=l.split('|');
    return `<div class="dish"><span>${esc(item.trim())}</span><span>${esc(price.join('|').trim())}</span></div>`;
  }).join('')}
  ${d.menuLink?`<a class="line" href="${esc(d.menuLink)}" ${target(d.menuLink)}>Full menu ${up}</a>`:''}</div>
  ${gallery[1]}</section>`:`<div class="band">${gallery[1]}</div>`}
${hasVisit?`<section id="visit">
  <div class="kicker">${esc(name)}</div><h2>Visit us</h2>
  <div class="detail">${visit?`<a href="${esc(visitLink)}" ${target(visitLink)}>${esc(visit)} ${up}</a>`:''}
    ${d.hours?`<p>${esc(d.hours)}</p>`:''}
    ${tel?`<a href="tel:${tel}">${esc(d.phone)}</a>`:''}
    ${d.booking?`<a class="solid" href="${esc(d.booking)}" ${target(d.booking)}>Reserve a table ${up}</a>`:''}
  </div></section>`:''}
</main>
<footer>${sun}<span>${esc(name)}${d.sample?' · Sample site':''}</span><a href="#home">Back to top ↑</a></footer>
${d.scene?`<dialog id="scene"><button aria-label="Close tour">${icon('M6 6l12 12M18 6 6 18')}</button><div id="canvas"></div></dialog>`:''}
<script>(${siteBehavior.toString()})('${viewer}','${scene}')</script>
</body></html>`;
}

// Embedded into each standalone page so it has no dependency on the editor.
function siteBehavior(viewer,scene) {
  const $=s=>document.querySelector(s);
  if (location.href==='about:srcdoc') {
    document.querySelectorAll('a[href^="#"]').forEach(link=>link.addEventListener('click',e=>{
      e.preventDefault();document.getElementById(link.getAttribute('href').slice(1))?.scrollIntoView();
    }));
  }
  const toggle=$('#hamburger');
  const setNav=show=>{
    toggle.setAttribute('aria-expanded',show);
    $('#nav').classList.toggle('open',show);
  };
  toggle.onclick=()=>setNav(!$('#nav').classList.contains('open'));
  $('#nav').onclick=()=>setNav(false);
  document.addEventListener('keydown',e=>{if(e.key==='Escape') setNav(false)});
  const video=$('video'), slides=[...document.querySelectorAll('.slide')];
  const pause=$('#pause'), bar=$('.track b');
  let playing=false,index=0,dt=0,last=performance.now(),raf;
  const period=9000;
  function change(n) {
    slides[index].classList.remove('current');
    index=(n+slides.length)%slides.length;
    slides[index].classList.add('current');
    $('#counter').textContent='0'+(index+1)+' / 05';
    dt=0;
    bar.style.transform='scaleX(0)';
  }
  if(slides.length) {
    $('#prev').onclick=()=>change(index-1);
    $('#next').onclick=()=>change(index+1);
  }
  function frame(now) {
    if (!playing) return;
    dt+=Math.min(100,now-last); last=now;
    if(video) {
      bar.style.transform='scaleX('+(video.currentTime/video.duration||0)+')';
      $('#counter').textContent='0:'+String(Math.floor(video.currentTime)).padStart(2,'0');
    } else {
      if(dt>=period) change(index+1);
      bar.style.transform='scaleX('+dt/period+')';
    }
    raf=requestAnimationFrame(frame);
  }
  function play(run) {
    cancelAnimationFrame(raf);
    playing=run;
    pause.classList.toggle('on',run);
    pause.setAttribute('aria-label',run?'Pause':'Play');
    if(run){
      last=performance.now();
      if(video) video.play().catch(()=>play(false));
      raf=requestAnimationFrame(frame);
    }else video?.pause();
  }
  pause.onclick=()=>play(!playing);
  play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
  if($('#tour')) {
    const dialog=$('#scene'), container=$('#canvas');
    let cleanup, resume;
    $('#tour').onclick=async()=>{
      resume=playing; play(false); dialog.showModal();
      container.textContent='Opening tour…';
      try {
        const {mountScene}=await import(viewer);
        if(!dialog.open) return;
        container.replaceChildren();
        cleanup=mountScene(container,scene);
      } catch { container.textContent='Open this site through a web server to load the 3D tour.'; }
    };
    $('#scene button').onclick=()=>dialog.close();
    dialog.onclose=()=>{ cleanup?.(); cleanup=null; container.replaceChildren(); play(resume); };
  }
}
