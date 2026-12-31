import test from 'node:test';
import assert from 'node:assert/strict';
import { depthSorter, readScene, cameraPath } from '../public/viewer.js';

const fields = 'x y z nx f_dc_0 f_dc_1 f_dc_2 f_rest_0 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3'.split(' ');

function scene(count) {
  const header = ['ply', 'format binary_little_endian 1.0', 'element vertex ' + count,
    ...fields.map(k => 'property float ' + k), 'end_header', ''].join('\r\n');
  const rows = new Float32Array(count * fields.length);
  for (let n = 0; n < count; n++) {
    // Rotate the long axis from X onto Y. Hidden harmonics and normal exercise field offsets.
    rows.set([n, 0, 20 - n, 0, 2, -2, -2, 0, 0, Math.log(2), 0, 0, 1, 0, 0, 1], n * fields.length);
  }
  return Buffer.concat([Buffer.from(header), Buffer.from(rows.buffer)]);
}

function fragmented(bytes) {
  return new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 37) controller.enqueue(bytes.subarray(i,i+37));
      controller.close();
    }
  }));
}

test('streams split PLY rows and decodes rotation, log scales, SH color and opacity', async () => {
  const { data, used } = await readScene(fragmented(scene(10)), false, 10, 8);
  assert.equal(used, 10);
  assert.deepEqual(Array.from(data.slice(0,4)), [0,0,20,255]);
  assert.equal(data[4], 1);
  assert.equal(data[7], 4);
  assert.equal(data[10], .5);
  assert.equal(data[9 * 12], 9);
});

test('downsamples across the scan and reverses draw order with the camera', async () => {
  const s = await readScene(fragmented(scene(17)), false, 5, 4);
  assert.equal(s.used, 5);
  assert.ok(s.reduced);
  assert.equal(s.data[4 * 12], 13);
  const sort = depthSorter(s, { center: [7,0,13], radius: 10 });
  assert.deepEqual([...sort([0,0,-1])], [4,3,2,1,0]);
  assert.deepEqual([...sort([0,0,1])], [0,1,2,3,4]);
  assert.deepEqual([...sort([0,1,0])], [0,1,2,3,4]);
});

test('reads raw .splat records with linear scales and byte quaternions', async () => {
  const bytes = Buffer.alloc(32);
  bytes.writeFloatLE(.25, 12);
  bytes.set([80,160,255,255,255,128,128,128],24);
  const { data } = await readScene(new Response(bytes, { headers:{'content-length':'32'} }), true, 8, 8);
  assert.equal(data[3], 0xffa050);
  assert.equal(data[4], .25 ** 2);
  assert.equal(data[10], 1);
});

test('rejects short, oversized and incompatible scans before rendering', async () => {
  const load = bytes => readScene(new Response(bytes), false, 50, 8);
  await assert.rejects(load(scene(1).subarray(0,-1)), /Incomplete/);
  await assert.rejects(load(scene(1).toString('latin1').replace('vertex 1','vertex 999999999')), /under 2 GB/);
  await assert.rejects(load(scene(1).toString('latin1').replace('f_dc_0','red')), /standard 3D Gaussian/);
});

const dot = (a,b) => a.reduce((sum,v,i)=>sum+v*b[i],0);
function room(transform = p=>p) {
  const data = [];
  const point=(x,y,z)=>data.push(...transform([x,y,z]),0,0,0,0,0,0,0,1,0);
  for(let x=-10;x<=10;x++){
    for(let y=0;y<=10;y++) point(x/5,y/4,-5);
    for(let z=-25;z<=25;z++) point(x/5,0,z/5);
  }
  for(let z=-25;z<=25;z++){
    for(let y=0;y<=10;y++){
      point(-2,y/4,z/5);
      point(2,y/4,z/5);
    }
  }
  // A few stray points must not set the travel distance.
  point(1000,3000,8000);
  point(-4000,-500,-800);
  return {data:new Float32Array(data),used:data.length/12};
}

test('walkthrough starts inside the open end and eases towards the room center',()=>{
  const path=cameraPath(room());
  const a=path(0),b=path(.5),c=path(1);
  assert.ok(a.eye[2]>2 && a.eye[2]<5);
  assert.ok(c.eye[2]>0 && c.eye[2]<1.5);
  assert.ok(a.forward[2]<-.95);
  assert.ok(Math.abs(a.eye[0])<1.5);
  assert.ok(a.eye[1]>1 && a.eye[1]<1.7);
  assert.deepEqual(a,path(-1));
  assert.deepEqual(c,path(3));
  assert.ok(a.eye[2]>b.eye[2] && b.eye[2]>c.eye[2]);
  assert.ok(a.eye[2]-path(.02).eye[2]<.01);
  assert.deepEqual(a.forward,c.forward);
});

test('camera follows a rotated room, supports scan axes and keeps a level basis',()=>{
  for(const [transform,axis,sign] of [
    [([x,y,z])=>[z,y,-x],1,1],
    [([x,y,z])=>[x,-y,-z],1,-1],
    [([x,y,z])=>[x,-z,y],2,1],
  ]){
    const path=cameraPath(room(transform));
    assert.equal(path(0).up[axis],sign);
    const {eye,forward,right,up}=path(.6,.3,-.15);
    assert.deepEqual(eye,path(.6).eye);
    for(const [a,b] of [[forward,right],[right,up],[up,forward]]){
      assert.ok(Math.abs(dot(a,b))<1e-8);
      assert.ok(Math.abs(dot(a,a)-1)<1e-8);
    }
  }
});

test('a planar capture keeps the camera in front of the scan',()=>{
  const r=room(([x,y])=>[x,y,0]);
  const path=cameraPath(r);
  assert.ok(path(0).eye[2]>path(1).eye[2]);
  assert.ok(path(1).eye[2]>1);
  assert.equal(path(.5).forward[2],-1);
});
