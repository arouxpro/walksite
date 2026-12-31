import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanVideo, validateScene } from '../scan.mjs';

const api = 'https://api.kiriengine.app/api/v1/open/';
const modelUrl = 'https://storage.example/scene.zip?signature=opaque';
const properties = 'x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3'.split(' ');
const splat = Buffer.concat([
  Buffer.from(['ply', 'format binary_little_endian 1.0', 'element vertex 1',
    ...properties.map(p => 'property float ' + p), 'end_header', ''].join('\n')),
  Buffer.alloc(properties.length * 4),
]);

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'walksite-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = join(dir, 'test.mov');
  const output = join(dir, 'scene.ply');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:d=0.3',
    '-f', 'lavfi', '-i', 'sine=d=0.3', '-metadata', 'title=private', '-c:v', 'libx264', input]);
  const controller = new AbortController();
  const updates = [];
  const options = { input, output, key: 'test-key', signal: controller.signal, onProgress: m => updates.push(m) };
  return { dir, options, updates, output, controller };
}

async function archive(dir, content) {
  const filename = 'scan data.ply';
  await writeFile(join(dir, filename), content);
  return execFileSync('zip', ['-q', '-', filename], { cwd: dir });
}

function mockKiri(t, { zip, status = 2, url = modelUrl, denial, inspect } = {}) {
  return t.mock.method(globalThis, 'fetch', async (path, opts) => {
    const success = data => Response.json({ code: 0, ok: true, data });
    if (path instanceof URL) {
      assert.equal(path.href, modelUrl);
      assert.equal(opts.headers, undefined);
      return new Response(zip);
    }
    assert.equal(opts.headers.Authorization, 'Bearer test-key');
    assert.equal(opts.redirect, 'error');
    if (denial) return new Response('Permission denied', { status: denial });
    if (path === api + '3dgs/video') {
      await inspect?.(opts);
      return success({ serialize: 'a123' });
    }
    if (path === api + 'model/getStatus?serialize=a123') return success({ status });
    assert.equal(path, api + 'model/getModelZip?serialize=a123');
    return success({ modelUrl: url });
  });
}

test('transcodes a silent copy, submits 3DGS, polls and extracts a validated splat', async t => {
  const { dir, output, options, updates } = await fixture(t);
  const fetch = mockKiri(t, {
    zip: await archive(dir, splat),
    async inspect({ method, body }) {
      assert.equal(method, 'POST');
      assert.equal(body.get('isMesh'), '0');
      assert.equal(body.get('isMask'), '0');
      const video = body.get('videoFile');
      assert.equal(video.name, 'walkthrough.mp4');
      assert.equal(video.type, 'video/mp4');
      const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries',
        'stream=codec_name:format_tags=title', '-of', 'json', '-'], { input: Buffer.from(await video.arrayBuffer()) }));
      assert.deepEqual(probe.streams.map(v => v.codec_name), ['h264']);
      assert.equal(probe.format.tags?.title, undefined);
    },
  });
  await scanVideo(options);
  assert.equal(fetch.mock.callCount(), 4);
  assert.deepEqual(await readFile(output), splat);
  assert.ok(updates.includes('Checking the Gaussian splat'));
  assert.ok((await readdir(dir)).every(name => !name.startsWith('.scan-')));
});

test('refuses to send footage without a developer key or after cancellation', async t => {
  const fetch = mockKiri(t);
  await assert.rejects(scanVideo({}), /KIRI_API_KEY/);
  await assert.rejects(scanVideo({ key: 'test', signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(fetch.mock.callCount(), 0);
});

test('does not submit a second billable job on authorization failure', async t => {
  const { options } = await fixture(t);
  const fetch = mockKiri(t, { denial: 401 });
  await assert.rejects(scanVideo(options), /rejected the API key/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('stops polling a queued job when the caller aborts', async t => {
  const { options, controller } = await fixture(t);
  const fetch = mockKiri(t, { status: 3 });
  options.onProgress = m => { if (m.includes('queue')) controller.abort(); };
  await assert.rejects(scanVideo(options), { name: 'AbortError' });
  assert.equal(fetch.mock.callCount(), 2);
});

test('reports a failed scan without trying to download it', async t => {
  const { options } = await fixture(t);
  const fetch = mockKiri(t, { status: 1 });
  await assert.rejects(scanVideo(options), /could not reconstruct/);
  assert.equal(fetch.mock.callCount(), 2);
});

test('rejects non-HTTPS model downloads', async t => {
  const { options } = await fixture(t);
  const fetch = mockKiri(t, { url: 'file:///private' });
  await assert.rejects(scanVideo(options), /invalid model link/);
  assert.equal(fetch.mock.callCount(), 3);
});

test('leaves an existing export untouched when the archive contains a truncated PLY', async t => {
  const { dir, output, options } = await fixture(t);
  await writeFile(output, 'prior export');
  mockKiri(t, { zip: await archive(dir, splat.subarray(0, -1)) });
  await assert.rejects(scanVideo(options), /incomplete/);
  assert.equal(await readFile(output, 'utf8'), 'prior export');
  assert.ok((await readdir(dir)).every(name => !name.startsWith('.scan-')));
});

test('the upload validator accepts a splat and rejects plain point clouds and spoofed counts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'walksite-ply-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const target = join(dir, 'input.ply');
  await writeFile(target, splat);
  await validateScene(target);
  await writeFile(target, splat.toString('latin1').replace('opacity', 'density'));
  await assert.rejects(validateScene(target), /Gaussian/);
  await writeFile(target, splat.toString('latin1').replace('vertex 1', 'vertex 5000'));
  await assert.rejects(validateScene(target), /incomplete|count/);
});
