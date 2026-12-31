// Luma's architectural walkthrough. Camera coordinates are in meters, Y up,
// with the street at negative Z. This function is inlined into sample exports.
export function trattoria(host, base, {onReady,onError}={}) {
  const canvas=document.createElement('canvas');
  host.append(canvas);
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,depth:true});
  const clamp=t=>Math.max(0,Math.min(1,t));
  const ease=(a,b,x)=>{const q=clamp((x-a)/(b-a));return q*q*(3-2*q);};
  let ready=false,stopped=false,observer,progress=0,pan=0,tilt=0;
  const api={
    seek(t,y=0,p=0){
      if(progress===t && pan===y && tilt===p)return;
      progress=clamp(t);pan=y;tilt=p;
      if(ready)draw();
    },
    destroy(){stopped=true;ready=false;observer?.disconnect();canvas.remove();gl?.getExtension('WEBGL_lose_context')?.loseContext();}
  };
  function fail(err){if(!stopped){api.destroy();onError?.(err);}}
  if(!gl){queueMicrotask(()=>fail(new Error('WebGL2 unavailable')));return api;}
  canvas.addEventListener('webglcontextlost',()=>fail(new Error('Graphics interrupted')));
  const vertex=`#version 300 es
  in vec3 position;
  in vec3 texCoord;
  in vec3 tint;
  in vec3 surface;
  uniform vec3 eye;
  uniform vec4 lens;
  uniform vec3 angles;
  out vec3 uv;
  out vec3 point;
  out vec3 light;
  flat out vec2 mat;
  void main(){
    point=position;
    float hinge=surface.z;
    if(abs(hinge)>.5) {
      float a=angles.z*hinge;
      vec2 r=point.xz-vec2(.712*hinge,.09);
      point.xz=vec2(.712*hinge,.09)+mat2(cos(a),-sin(a),sin(a),cos(a))*r;
    }
    vec3 r=point-eye;
    float c=cos(angles.x),s=sin(angles.x);
    r.xz=mat2(c,s,-s,c)*r.xz;
    c=cos(angles.y);s=sin(angles.y);
    r.yz=mat2(c,s,-s,c)*r.yz;
    gl_Position=vec4(r.xy/lens.xy+lens.zw*r.z,r.z*1.0006-.024,r.z);
    uv=texCoord;light=tint;mat=surface.xy;
  }`;
  const fragment=`#version 300 es
  precision highp float;
  uniform sampler2D facade, dining, bar, atlas, logo;
  uniform vec3 eye;
  uniform float time;
  in vec3 uv;
  in vec3 point;
  in vec3 light;
  flat in vec2 mat;
  out vec4 frag;
  void main(){
    vec2 a=uv.xy/uv.z;
    vec3 rgb=vec3(1.);
    float alpha=1.;
    int id=int(mat.x+.5), type=int(mat.y+.5);
    if(id==1)rgb=texture(facade,a).rgb;
    if(id==2)rgb=texture(dining,a).rgb;
    if(id==3)rgb=texture(bar,a).rgb;
    if(id==4)rgb=texture(atlas,a).rgb;
    if(id==5){
      vec4 badge=texture(logo,a);
      float amount=smoothstep(.775,.945,time);
      rgb=badge.rgb;
      alpha=badge.a*amount;
    }
    rgb*=light;
    if(type==1){ // Light pools from sconces and a little reflected amber on the tiled aisle
      float x=point.x,z=point.z;
      float ao=smoothstep(.0,.65,min(abs(x+.94),abs(x-1.69)));
      float pool=.48+.14*cos(2.55*z-.4)+.14*ao;
      float glint=pow(max(0.,1.-abs(x+.62+.16*sin(5.*z))),6.)*.32;
      pool+=.38*smoothstep(3.5,7.8,z);
      pool+=.12*exp(-3.*z*z);
      rgb=rgb*pool+glint*vec3(.68,.36,.09)*(.6+.4*sin(z*7.));
    }
    if(type==2){
      vec3 ray=normalize(eye-point);
      float fresnel=pow(1.-abs(ray.z),1.6);
      rgb+=vec3(.26,.2,.1)*fresnel;
      alpha=(.26+.35*fresnel);
    }
    if(type==3){
      float spec=pow(max(.0,cos(a.x*6.283-.42*eye.z)),10.);
      rgb*=.66+.58*spec;
      rgb+=spec*vec3(.38,.32,.17);
    }
    if(type==4){
      float r=length(a-.5)*2.;
      alpha=.20*pow(max(0.,1.-r),2.);
    }
    if(type==6){
      alpha=.83*pow(max(0.,1.-length(a-.5)*2.),1.25);
    }
    if(type==5){
      float wall=smoothstep(.0,.26,point.y);
      rgb*=.68+.3*wall;
      rgb*=.97-.14*smoothstep(2.69,3.02,point.y);
    }
    float dist=length(point-eye);
    if(point.z>.05) rgb*=1.-.32*smoothstep(6.,15.,dist);
    frag=vec4(rgb,alpha);
  }`;
  const program=gl.createProgram();
  function compile(kind,source) {
    const shader=gl.createShader(kind);
    gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  const opaque=[],glass=[];
  const unit=[0,0,1,1], wood=[.527,.029,.979,.47], brass=[.75,.48,.19];
  const st=[1,0],rm=[2,0],ba=[3,0],tx=[4,0],plain=[0,0];
  const dim=(s,c=[1,1,1])=>c.map(v=>v*s);
  let hinge=0;
  function face(corners,material,rect=unit,tone=1) {
    const [u,v,r,b]=rect;
    const uv=Array.isArray(u)?rect:[[u,v,1],[r,v,1],[r,b,1],[u,b,1]];
    const buf=material[0]===5 || [2,4,6].includes(material[1])?glass:opaque;
    for(const i of [0,1,2,0,2,3]) {
      const tint=typeof tone==='number'?dim(tone):tone;
      buf.push(...corners[i],...uv[i],...tint,material[0],material[1],hinge);
    }
  }
  const front=(x0,x1,y0,y1,z,...args)=>face([[x0,y1,z],[x1,y1,z],[x1,y0,z],[x0,y0,z]],...args);
  const side=(x,z0,z1,y0,y1,...args)=>face([[x,y1,z0],[x,y1,z1],[x,y0,z1],[x,y0,z0]],...args);
  const flat=(x0,x1,z0,z1,y,...args)=>face([[x0,y,z1],[x1,y,z1],[x1,y,z0],[x0,y,z0]],...args);
  function box(x0,x1,y0,y1,z0,z1,tone,texture=tx,uv=wood){
    const c=typeof tone==='number'?dim(tone):tone;
    front(x0,x1,y0,y1,z0,texture,uv,c);
    front(x1,x0,y0,y1,z1,texture,uv,dim(.69,c));
    side(x0,z1,z0,y0,y1,texture,uv,dim(.85,c));side(x1,z0,z1,y0,y1,texture,uv,dim(.91,c));
    flat(x0,x1,z0,z1,y1,texture,uv,dim(1.13,c));
    flat(x0,x1,z0,z1,y0,texture,uv,dim(.61,c));
  }
  function turned(x,y,z,profile,tone,metal=false,count=18){
    for(let n=0;n<count;n++){
      const a=n*Math.PI*2/count,b=(n+1)*Math.PI*2/count;
      const pos=([dy,r],ang)=>[x+r*Math.cos(ang),y+dy,z+r*Math.sin(ang)];
      for(let j=1;j<profile.length;j++){
        const p=profile[j-1],q=profile[j],s=(p[1]-q[1])/Math.max(.001,q[0]-p[0]);
        const shading=tone[0]>1.9?.91+.055*Math.cos(a-1.4)-Math.atan(s)*.08:.71+.26*Math.cos(a-1.4)+Math.atan(s)*.2;
        face([pos(q,a),pos(q,b),pos(p,b),pos(p,a)],metal?[0,3]:plain,[n/count,0,(n+1)/count,1],dim(shading,tone));
      }
    }
  }
  function lamp(x,y,z,scale=1){
    const profile=(pairs)=>pairs.map(([h,r])=>[h*scale,r*scale]);
    turned(x,y,z,profile([[-.117,.002],[-.105,.07],[-.082,.131],[-.036,.16],[0,.17],[.02,.002]]),[1.95,1.115,.78]);
    turned(x,y,z,profile([[-.016,.175],[.012,.175],[.035,.14],[.069,.125],[.092,.06],[.15,.042],[.17,.018]]),brass,true);
    turned(x,y,z,[[.15*scale,.01],[3.04-y,.009]],[.19,.116,.059],true,8);
    front(x-.52,x+.52,y-.59,y+.45,z-.18, [0,4],unit,[1,.58,.18]);
  }

  // Each storefront panel has a return, leaving a clear opening all the
  // way through to the interior. Door leaves rotate around separate hinges.
  const X=u=>(u-837)/154,Y=v=>(789-v)/154;
  const streetUV=(l,t,r,b)=>[l/1672,t/941,r/1672,b/941];
  function facade(l,t,r,b,z=0,tone=1) {
    front(X(l),X(r),Y(b),Y(t),z,st,streetUV(l,t,r,b),tone);
  }
  facade(0,0,1672,435);
  facade(0,435,728,798);
  facade(946,435,1672,798);
  for(const [l,r] of [[213,586],[1096,1467]]){
    face([[X(l+12),Y(275),-.03],[X(r-13),Y(275),-.03],[X(r),Y(364),-.6],[X(l),Y(364),-.6]],st,streetUV(l,275,r,364));
    facade(l,362,r,402,-.6);
    flat(X(l),X(r),-.6,-.01,Y(402),plain,unit,[.061,.094,.066]);
    for(const x of [l,r])face([[X(x),Y(362),-.6],[X(x),Y(275),-.03],[X(x),Y(402),-.03],[X(x),Y(402),-.6]],plain,unit,[.067,.138,.092]);
  }
  for(const [u0,u1] of [[0,4],[1670,1672]]){
    const s=u0?1:-1;
    front(X(u0),X(u0)+12*s,0,9,.012,st,streetUV(u0?1671:0,0,u0?1374:302,796));
  }
  front(-15,15,5.10,10,0,st,streetUV(0,1,1670,90),.72);
  for(let i=-3;i<=3;i++)for(let j=0;j<3;j++)flat(i*3-1.5,i*3+1.5,-(j+1)*3,-j*3,0,tx,[.506,.506,.995,.995],.72);
  flat(-6,6,-.85,0,.014,st,streetUV(2,800,1670,826));
  front(-6,6,0,.014,-.85,plain,unit,[.19,.145,.12]);
  for(const s of [-1,1]){
    side(.712*s,-.006,.29,0,2.305,tx,wood,.29);
    box(.706*s,.743*s,0,2.303,-.015,.03,.32);
    hinge=s;
    const L=0,R=.712*s;
    for(const x of [L,s*.657])box(x,x+s*.056,.021,2.282,.063,.121,.28);
    for(const h of [.02,.35,2.21]) box(L,R,h,h+.074,.062,.12,.30);
    box(.05*s,.67*s,.092,.35,.08,.107,.4);
    box(.13*s,.59*s,.126,.314,.064,.08,.52);
    box(.052*s,.66*s,1.84,1.873,.065,.12,.25);
    for(const x of [.23,.47])box(x*s,(x+.017)*s,1.87,2.23,.068,.112,.33);
    front(.052*s,.66*s,.424,2.21,.098,[1,2],streetUV(337,430,546,680),1.3);
    for(const y of [.78,1.38])box(.031*s,.065*s,y,y+.029,-.027,.188,brass,[0,3],unit);
    for(const z of [-.027,.188])turned(.047*s,.772,z,[[0,.02],[.64,.02]],brass,true);
    hinge=0;
  }
  flat(-.715,.715,-.03,.31,2.30,tx,wood,.26);
  box(-.725,.725,.012,.035,-.083,.30,.55);

  // The entrance, service counter, side gallery and lights are solid geometry.
  for(let n=0;n<5;n++)for(let k=-1;k<=1;k++){
    flat(k*3.24-1.62,k*3.24+1.62,n*3.24,(n+1)*3.24,n<2?.008:-.017,[4,1],[.003,.003,.495,.495]);
    flat(k*3.24-1.62,k*3.24+1.62,n*3.24,(n+1)*3.24,3.012,tx,wood,.43);
  }
  for(let z=.32;z<8.6;z+=1.23)box(-3.1,3.38,2.873,3.012,z,z+.154,.52);
  for(const x of [-1.48,1.48])box(x,x+.1,2.82,3.01,.2,7.85,.43);
  for(const z of [1.12,3.54,5.98])lamp(.13,2.477,z,.87);
  side(1.72,.16,5.45,.0,3.05,[4,5],[.494,.502,.002,.997],.96);
  for(const [y,h] of [[.0,.105],[.937,.071],[2.822,.112]]) box(1.63,1.73,y,y+h,.14,5.51,.49);
  for(const z of [.23,5.31])box(1.59,1.74,0,3,z,z+.135,.5);
  side(-2.55,.2,5.7,.0,3.07,ba,[0,0,1,1]);
  front(-2.55,-1,0,2.83,5.58,tx,[.003,.501,.24,.997],.67);
  side(-.94,1.12,5.54,0,1.0,ba,[.001,.663,.998,.997],1.06);
  box(-2.56,-.93,2.385,2.85,1.02,5.57,.93,ba,[0,0,1,.15]);
  front(-2.52,-.93,.0,1.01,1.12,ba,[.228,.661,.42,1],.91);
  box(-1.59,-.881,1.005,1.09,1.061,5.581,1.03,ba,[.1,.631,.99,.662]);
  box(-2.54,-1.57,1.005,1.09,1.061,1.6,.97,ba,[.1,.631,.99,.662]);
  for(const z of [1.14,5.43])box(-1.114,-.986,1.08,2.43,z,z+.107,.61);
  box(-.982,-.93,0,.1,1.11,5.56,.36);
  for(const z of [1.74,2.77,3.80,4.83]){
    lamp(-1.30,2.008,z,.68);
    flat(-1.316,-.981,z-.136,z+.14,1.092,[0,6],unit,[.161,.084,.025]);
    flat(-1.274,-1.02,z+.056,z+.303,1.092,[0,6],unit,[.20,.09,.03]);
    turned(-1.156,1.09,z,[[0,.052],[.018,.055],[.23,.05],[.27,.021],[.343,.016],[.36,.019]],[.115,.154,.071]);
    turned(-1.156,1.09,z,[[.054,.056],[.178,.056]],[1.08,.9,.63]);
    turned(-1.156,1.09,z,[[.101,.057],[.125,.057]],[.44,.113,.03]);
    turned(-1.156,1.09,z,[[.29,.022],[.362,.021],[.364,0]],[.59,.13,.055]);
    turned(-1.14,1.09,z+.178,[[0,.049],[.078,.047],[.079,.004]],[1.4,1.02,.76]);
    turned(-1.14,1.09,z+.178,[[.079,.003],[.099,.009],[.122,0]],[2,1.3,.61]);
    front(-1.29,-.99,1.043,1.343,z,[0,4],unit,[1,.77,.332]);
  }
  // Fit the dining room to a calibrated vanishing point. Intersect each
  // surface ray with the back, sides, floor and beams. Bring the two groups
  // of tables forward in depth, keeping their footings on the floor.
  const f=894, ox=836, oy=445, cz=5.08, cy=1.44, end=6.78;
  const left=(470-ox)*end/f,right=(1257-ox)*end/f,top=cy+(oy-239)*end/f;
  const signZ=cz+end-.024;
  function sample(u,v){
    const x=(u-ox)/f,y=(oy-v)/f;
    const wall=Math.min(end,x<0?left/x:right/x);
    const furniture=Math.min(wall,Math.max(2.57,1.76/Math.max(.01,Math.abs(x))));
    const z=Math.min(furniture,y<0?-cy/y:(top-cy)/y);
    return [[x*z,cy+y*z,cz+z],[u*z/1672,v*z/941,z]];
  }
  const cols=96,rows=60;
  let prev;
  for(let j=0;j<=rows;j++){
    const line=[];
    for(let i=0;i<=cols;i++){
      line.push(sample(i*1672/cols,j*941/rows));
      if(i&&j){
        const pts=[prev[i-1],prev[i],line[i],line[i-1]];
        face(pts.map(a=>a[0]),rm,pts.map(a=>a[1]));
      }
    }
    prev=line;
  }
  // Beyond the main view frustum, extend the room with real side returns.
  for(const x of [left,right]) {
    side(x*1.04,5.36,11.9,0,3.03,tx,x>0?[.493,.503,.003,.997]:[.003,.503,.493,.997],.78);
  }
  front(1.69,3.26,0,3,5.51,tx,[.065,.504,.293,.997],.71);
  for(const x of [-2.38,2.25])box(x,x+.137,0,3,7.49,7.68,.56);
  box(-2.38,2.39,.0,.022,7.46,7.71,.74);
  box(-3.0,3.34,2.816,3.11,7.50,7.67,.55);
  front(-1.99,1.99,.995,2.45,signZ,[5,0]);
  const badge=document.createElement('canvas');
  badge.width=1400;badge.height=512;
  const ctx=badge.getContext('2d');
  ctx.textAlign='center';ctx.fillStyle='#641e0c';ctx.shadowColor='#3c1503a8';ctx.shadowBlur=9;ctx.shadowOffsetY=9;
  ctx.font='bold 316px Georgia,serif';
  function spaced(word,y,gap) {
    const widths=[...word].map(c=>ctx.measureText(c).width);
    let start=700-(widths.reduce((a,b)=>a+b)+gap*(widths.length-1))*.5;
    [...word].forEach((c,n)=>{ctx.fillText(c,start+widths[n]/2,y);start+=widths[n]+gap;});
  }
  spaced('LUMA',310,36);ctx.font='bold 66px Georgia,serif';spaced('TRATTORIA',427,37);
  let count=0,solid=0;
  const uniforms={};
  function setup(imgs) {
    if(stopped)return;
    compile(gl.VERTEX_SHADER,vertex);compile(gl.FRAGMENT_SHADER,fragment);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    const all=new Float32Array(opaque.length+glass.length);
    all.set(opaque);all.set(glass,opaque.length);
    count=all.length/12;solid=opaque.length/12;
    opaque.length=0;glass.length=0;
    gl.bufferData(gl.ARRAY_BUFFER,all,gl.STATIC_DRAW);
    ['position','texCoord','tint','surface'].forEach((name,i)=>{
      const a=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,48,i*12);
    });
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
    [...imgs,badge].forEach((img,i)=>{
      const tex=gl.createTexture();gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,4);
      gl.uniform1i(gl.getUniformLocation(program,['facade','dining','bar','atlas','logo'][i]),i);
    });
    for(const name of ['time','eye','lens','angles'])uniforms[name]=gl.getUniformLocation(program,name);
    gl.clearColor(.086,.045,.022,1);gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    ready=true;draw();
    let lastWidth=host.clientWidth,lastHeight=host.clientHeight;
    observer=new ResizeObserver(()=>{
      if(host.clientWidth===lastWidth && host.clientHeight===lastHeight)return;
      lastWidth=host.clientWidth;lastHeight=host.clientHeight;
      draw();
    });
    observer.observe(host);
    onReady?.();
  }
  function draw(){
    if(!ready)return;
    const w=host.clientWidth,h=host.clientHeight;
    if(!w||!h)return;
    const ratio=w/h, pixel=Math.min(devicePixelRatio||1,1.8,Math.sqrt(2330000/(w*h)));
    const width=Math.round(w*pixel),height=Math.round(h*pixel);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    // Ease the middle of the trip, where the doorway passes closest to the lens.
    // This re-times the door, camera and sign together and keeps both endpoints.
    const t=progress+.16*Math.sin(2*Math.PI*progress)/(2*Math.PI);
    const interior=ease(.17,.47,t), arrival=ease(.59,.985,t);
    const step=ease(.01,.925,t);
    const z=-5.26+step*10.42;
    const x=.19*(1-interior)+.105*Math.sin(step*9.32)*interior*(1-arrival);
    const y=1.44+.08*(1-step);
    const target=1.06-.13*arrival;
    const halfY=Math.min(.654,.873/ratio)*(1-interior)+Math.min(.872,target/ratio)*interior;
    const yaw=(-.087*(1-interior)-.38*Math.exp(-Math.pow((t-.587)/.099,2))+.064*Math.exp(-Math.pow((t-.765)/.094,2))+.021*arrival)+pan;
    const pitch=tilt-.021*interior*(1-arrival);
    gl.uniform3f(uniforms.eye,x,y,z);
    gl.uniform4f(uniforms.lens,halfY*ratio,halfY,0,-.18*(1-interior)-.036*arrival);
    gl.uniform1f(uniforms.time,t);
    gl.uniform3f(uniforms.angles,yaw,pitch,.16+1.43*ease(.135,.436,t));
    gl.disable(gl.BLEND);gl.depthMask(true);gl.drawArrays(gl.TRIANGLES,0,solid);
    gl.enable(gl.BLEND);gl.depthMask(false);gl.drawArrays(gl.TRIANGLES,solid,count-solid);gl.depthMask(true);
  }
  Promise.all(['street','room','bar','surfaces'].map(async name=>{
    const image=new Image();image.src=base+name+'.jpg';await image.decode();return image;
  })).then(setup).catch(fail);
  return api;
}
