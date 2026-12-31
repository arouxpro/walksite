import { createServer } from 'node:http';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat, readFile, mkdir, rename, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { editVideo } from './edit.mjs';
import { scanVideo, validateScene, modelLimit } from './scan.mjs';
import { writeZip } from './export.mjs';
import { renderSite } from './public/site.js';
import { normalize } from './public/config.js';

const web = join(import.meta.dirname, 'public');
const videos = ['1.jpg','2.jpg','3.jpg','poster.jpg','hero.mp4'];
const samples = ['1.jpg','2.jpg','3.jpg','4.jpg','poster.jpg','street.jpg','room.jpg','bar.jpg','surfaces.jpg','arrival.jpg','walk.mp4'];
const resources = ['index.html','app.js','app.css','brand.svg','site.css','site.js','viewer.js','trattoria.js','config.js'];
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css',
  '.svg':'image/svg+xml','.jpg':'image/jpeg','.mp4':'video/mp4','.ply':'application/octet-stream'};
const id = () => randomBytes(16).toString('hex');
const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const json = (res,status,data) => {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
};

async function sendFile(req,res,file) {
  const {size}=await stat(file);
  const headers={'Content-Type':mime[extname(file)],'Accept-Ranges':'bytes'};
  let start=0,end=size-1,partial=!!req.headers.range;
  if(partial){
    const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if(range?.[1]) start=Number(range[1]);
    if(range?.[2] && range[1]) end=Math.min(Number(range[2]),end);
    if(range?.[2] && !range[1]) start=Math.max(0,size-Number(range[2]));
    if(!range || (!range[1] && !range[2]) || start>end) {
      res.writeHead(416,{'Content-Range':`bytes */${size}`}); return res.end();
    }
    headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  res.writeHead(partial?206:200,{...headers,'Content-Length':end-start+1});
  if(req.method==='HEAD') return res.end();
  await pipeline(createReadStream(file,{start,end}),res);
}

export async function siteFiles(data,root) {
  const d=normalize(data);
  if(!d.name) fail(400,'Give your site a business name before exporting.');
  if(!d.sample && !d.video) fail(400,'Add a walkthrough before exporting.');
  const html=renderSite(d,await readFile(join(web,'site.css'),'utf8'),true);
  const entries=[{name:'index.html',bytes:Buffer.from(html)}];
  for(const asset of d.video?videos:samples) {
    const path=d.video?join(root,d.video,asset):join(web,'sample',asset);
    entries.push({name:'assets/'+asset,path});
  }
  if(d.scene) entries.push({name:'viewer.js',path:join(web,'viewer.js')},
    {name:'assets/scene.ply',path:join(root,d.scene,'scene.ply')});
  for(const e of entries) if(e.path) await stat(e.path);
  return entries;
}

export function createApp({root=join(import.meta.dirname,'.walksite'),key=process.env.KIRI_API_KEY?.trim()}={}) {
  const jobs=new Map();
  const previews=new Map();
  const controllers=new Map();
  const server=createServer({requestTimeout:900_000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','SAMEORIGIN');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Referrer-Policy','same-origin');
    try {
      const host=req.headers.host;
      if(!/^(127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(host||'')) fail(403,'Open Walksite on localhost.');
      if((req.headers.origin && req.headers.origin!=='http://'+host) ||
          req.headers['sec-fetch-site']==='cross-site') fail(403,'Use the Walksite editor on this computer.');
      const {pathname:path,searchParams:q}=new URL(req.url,'http://localhost');
      const method=req.method;
      const jobPath=path.match(/^\/api\/job\/([a-f0-9]{32})$/);
      if(method==='GET'||method==='HEAD'){
        if(path==='/api/config') return json(res,200,{scan:Boolean(key)});
        if(jobPath){
          const job=jobs.get(jobPath[1]);
          if(!job) fail(404,'Job no longer available. Try uploading again.');
          return json(res,200,job);
        }
        const preview=path.match(/^\/preview\/([a-f0-9]{32})$/);
        if(preview){
          const data=previews.get(preview[1]);
          if(!data) fail(404,'Reopen this preview from the editor.');
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
          return res.end(renderSite(data,await readFile(join(web,'site.css'),'utf8')));
        }
        const asset=path.match(/^\/media\/([a-f0-9]{32})\/([\w.]+)$/);
        if(asset && [...videos,'scene.ply'].includes(asset[2])) return await sendFile(req,res,join(root,asset[1],asset[2]));
        const name=path==='/'?'index.html':path.slice(1);
        if(resources.includes(name) || samples.some(f=>name==='sample/'+f)) return await sendFile(req,res,join(web,name));
        fail(404,'File not found.');
      }
      if(req.headers['x-walksite']!=='1' && !(path==='/api/export' && req.headers.origin==='http://'+host)) fail(403,'Use the editor.');
      if(method==='DELETE' && jobPath) {
        const job=jobPath[1];
        if(controllers.has(job)) controllers.get(job).abort();
        else { await rm(join(root,job),{force:true,recursive:true}); jobs.delete(job); }
        return json(res,200,{ok:true});
      }
      if(method!=='POST') fail(405,'Unsupported method.');
      if(path==='/api/upload') {
        if(controllers.size>=3) fail(429,'Finish an existing render before uploading another file.');
        const scene=q.get('kind')==='scene';
        const cloud=!scene && q.get('scan')==='yes';
        if(cloud && !key) fail(400,'Set KIRI_API_KEY in .env and restart to enable cloud scans.');
        const bytes=Number(req.headers['content-length']);
        if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>(scene?modelLimit:2**31)) fail(413,'Use a video under 2 GiB or a scene under 1 GiB.');
        const token=id(),dir=join(root,token),input=join(dir,'source');
        const ctrl=new AbortController(),signal=ctrl.signal;
        controllers.set(token,ctrl);
        try{
          await mkdir(dir,{recursive:true,mode:0o700});
          await pipeline(req,createWriteStream(input,{mode:0o600,flags:'wx'}),{signal});
        } catch(e) {
          controllers.delete(token);await rm(dir,{recursive:true,force:true});throw e;
        }
        const state={id:token,status:'working',message:'Checking upload',video:false,scene:false};
        jobs.set(token,state);
        json(res,202,state);
        const onProgress=msg=>{state.message=msg;};
        void (async()=>{
          try {
            const output=join(dir,'scene.ply');
            if(scene) {
              await validateScene(input);await rename(input,output);state.scene=true;
            } else {
              state.media=await editVideo({input,dir,signal,onProgress});
              state.video=true;
              if(cloud) {
                await scanVideo({input,output,key,signal,onProgress});state.scene=true;
              }
            }
            signal.throwIfAborted();
            state.message='Ready';state.status='ready';
          } catch(e) {
            state.message=signal.aborted?'Processing canceled.':(e.code?'Could not process this file. Check your disk space and format.':e.message);
            state.status='error';
            if(!state.video) await rm(dir,{recursive:true,force:true});
          } finally {
            await rm(input,{force:true});
            controllers.delete(token);
            setTimeout(()=>jobs.delete(token),21600000).unref();
          }
        })().catch(()=>{state.status='error';state.message='Could not finish local file cleanup.';controllers.delete(token);});
        return;
      }
      if(path==='/api/export'||path==='/api/preview') {
        let body='';
        req.setEncoding('utf8');
        for await(const part of req){
          body+=part;
          if(body.length>65536) fail(413,'Too much text.');
        }
        const text=req.headers['content-type']?.includes('urlencoded')?new URLSearchParams(body).get('data'):body;
        let data;
        try {data=normalize(JSON.parse(text));} catch {fail(400,'Enter valid site details.');}
        if(path==='/api/preview') {
          const code=id();
          if(previews.size>=100) previews.delete(previews.keys().next().value);
          previews.set(code,data);
          return json(res,201,{url:'/preview/'+code});
        }
        const entries=await siteFiles(data,root);
        const slug=data.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'restaurant';
        res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+slug+'.zip"'});
        await writeZip(res,entries);return;
      }
      fail(404,'Not found.');
    } catch(error) {
      if(res.headersSent || res.destroyed) {res.destroy();return;}
      const code=error.status || (error.code==='ENOENT'?404:500);
      json(res,code,{error:error.status?error.message:code===404?'Media unavailable. Upload the file again.':'Could not finish this request.'});
    }
  });
  return server;
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const port=Number(process.env.PORT||4173);
  createApp().listen(port,'127.0.0.1',()=>console.log(`Walksite is ready at http://127.0.0.1:${port}`));
}
