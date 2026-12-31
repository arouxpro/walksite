import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, writeFile, rm, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server.mjs';
import {normalize, sample} from '../public/config.js';
import {renderSite} from '../public/site.js';

async function local(t) {
  const root=await mkdtemp(join(tmpdir(),'walksite-app-'));
  const app=createApp({root,key:''});
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{app.closeAllConnections();app.close();await rm(root,{recursive:true,force:true});});
  const url='http://127.0.0.1:'+app.address().port;
  return {root,url,call:(path,options)=>fetch(url+path,options)};
}
const post=body=>({method:'POST',headers:{'X-Walksite':'1'},body});

test('escapes content, rejects unsafe links and unknown asset identifiers',()=>{
  const d=normalize({...sample,name:'</h1><script>alert("x")</script>',menuLink:'javascript:alert(1)',
    booking:'data:text/html,bad',color:'red;background:url(bad)',video:'../etc',scene:'../../file'});
  assert.equal(d.video+d.scene+d.booking+d.menuLink,'');
  const page=renderSite(d,'',true);
  assert.ok(!page.includes('<script>alert'));
  assert.match(page,/&lt;script&gt;/);
  assert.ok(!page.includes('url(bad)'));
  assert.ok(!page.includes('/sample/'));
  assert.equal((page.match(/<script>/g)||[]).length,1);
});

test('blocks cross-origin edits, local secrets, and cloud work without a key',async t=>{
  const {call}=await local(t);
  assert.equal((await call('/.env')).status,404);
  assert.equal((await call('/server.mjs')).status,404);
  assert.equal((await call('/api/upload',{method:'POST',body:'x'})).status,403);
  assert.equal((await call('/api/export',{method:'POST',headers:{Origin:'https://example.com'},body:'x'})).status,403);
  assert.equal((await call('/api/upload?scan=yes',post('x'))).status,400);
  assert.equal((await call('/api/export',post('{"name":"Unfinished"}'))).status,400);
});

test('sample works through preview, range requests and native browser form export',async t=>{
  const {call,url,root}=await local(t);
  assert.equal((await call('/')).status,200);
  const preview=await (await call('/api/preview',post(JSON.stringify(sample)))).json();
  assert.match(await (await call(preview.url)).text(),/Luma Trattoria/);
  const range=await call('/sample/1.jpg',{headers:{Range:'bytes=0-5'}});
  assert.equal(range.status,206);assert.equal((await range.arrayBuffer()).byteLength,6);
  assert.equal((await call('/sample/1.jpg',{headers:{Range:'bytes=999999999-'}})).status,416);
  const res=await call('/api/export',{method:'POST',headers:{Origin:url},body:new URLSearchParams({data:JSON.stringify(sample)})});
  assert.equal(res.status,200);
  const out=join(root,'sample.zip');await writeFile(out,Buffer.from(await res.arrayBuffer()));
  const html=execFileSync('unzip',['-p',out,'index.html'],{encoding:'utf8'});
  assert.match(html,/\.\/assets\/poster.jpg/);assert.doesNotMatch(html,/127\.0\.0\.1|\/media\/|KIRI_API_KEY/);
});

test('upload to silent website export preserves the video, omits originals and supports deletion',async t=>{
  const {call,root}=await local(t);
  const input=join(root,'exercise.mp4');
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=s=160x90:d=2','-c:v','libx264',input]);
  const submitted=await call('/api/upload',post(await readFile(input)));
  assert.equal(submitted.status,202);
  let job=await submitted.json();
  for(let i=0;i<300&&job.status==='working';i++){
    await new Promise(r=>setTimeout(r,100));
    job=await (await call('/api/job/'+job.id)).json();
  }
  assert.equal(job.status,'ready',job.message);
  const path='/media/'+job.id+'/hero.mp4';
  assert.equal((await call(path,{method:'HEAD'})).status,200);
  const archive=await call('/api/export',post(JSON.stringify({name:'Nova',video:job.id})));
  assert.equal(archive.status,200);
  const output=join(root,'nova.zip');await writeFile(output,Buffer.from(await archive.arrayBuffer()));
  const listing=execFileSync('unzip',['-Z1',output],{encoding:'utf8'}).trim().split('\n');
  assert.deepEqual(listing.sort(),['assets/1.jpg','assets/2.jpg','assets/3.jpg','assets/hero.mp4','assets/poster.jpg','index.html']);
  assert.ok(!(await readdir(join(root,job.id))).includes('source'));
  await call('/api/job/'+job.id,{method:'DELETE',headers:{'X-Walksite':'1'}});
  assert.equal((await call(path)).status,404);
});

test('the demo launches the 3D room inline and includes the same trip as a fallback',async t=>{
  const {call,root}=await local(t);
  const preview=renderSite(sample,'');
  assert.match(preview,/id="world"/);
  assert.match(preview,/function trattoria\(/);
  assert.match(preview,/id="position"/);
  assert.match(preview,/data-src="\/sample\/walk\.mp4"/);
  assert.doesNotMatch(preview,/class="slide/);
  const file=await call('/sample/walk.mp4',{headers:{Range:'bytes=0-15'}});
  assert.equal(file.status,206);
  assert.equal(file.headers.get('content-type'),'video/mp4');
  assert.equal(Buffer.from(await file.arrayBuffer()).toString('ascii',4,8),'ftyp');
  const archive=await call('/api/export',post(JSON.stringify(sample)));
  const path=join(root,'tour.zip');
  await writeFile(path,Buffer.from(await archive.arrayBuffer()));
  const names=execFileSync('unzip',['-Z1',path],{encoding:'utf8'}).trim().split('\n');
  for(const asset of ['arrival.jpg','walk.mp4','bar.jpg','room.jpg','street.jpg','surfaces.jpg'])
    assert.ok(names.includes('assets/'+asset),asset);
});

test('a client scan starts on the page with a local video fallback and free navigation',()=>{
  const detail={...sample,name:'Example',video:'a'.repeat(32),scene:'b'.repeat(32)};
  for(const exporting of [false,true]){
    const html=renderSite(detail,'',exporting);
    assert.ok(html.includes(exporting?'./assets/scene.ply':'/media/'+detail.scene+'/scene.ply'));
    assert.ok(html.includes(exporting?'./assets/hero.mp4':'/media/'+detail.video+'/hero.mp4'));
    assert.match(html,/mountWalkthrough\(world,scene/);
    assert.match(html,/id="tour"/);
    assert.doesNotMatch(html,/function trattoria\(|LUMA|walk\.mp4/);
  }
});
