import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, mkdir, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { editVideo } from '../edit.mjs';

const exec = promisify(execFile);
async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'walksite test-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const dir = join(cwd, 'web');
  await mkdir(dir);
  return {
    input: join(cwd, 'camera.mov'),
    dir,
    ffmpeg: async (...args) => (await exec('ffmpeg', [
      '-loglevel', 'error', '-nostdin', '-filter_threads', '2', ...args,
    ], { cwd, encoding: 'buffer' })).stdout,
  };
}

test('a long walkthrough keeps scene order, trims darkness, removes audio and metadata', async t => {
  const { input, dir, ffmpeg } = await fixture(t);
  const colors = ['black', 'red', 'lime', 'blue', 'black'];
  const sources = colors.flatMap(color => ['-f', 'lavfi', '-i', 'color=' + color + ':s=256x144:r=12:d=5']);
  await ffmpeg(...sources, '-f', 'lavfi', '-i', 'sine=d=25',
    '-filter_complex', '[0:v][1:v][2:v][3:v][4:v]concat=n=5:v=1:a=0[v]',
    '-map', '[v]', '-map', '5:a', '-metadata', 'title=Private metadata',
    '-c:v', 'libx264', '-c:a', 'aac', input);
  const progress = [];
  const result = await editVideo({ input, dir, onProgress: message => progress.push(message) });
  assert.equal(result.width, 256);
  assert.equal(result.height, 144);
  assert.ok(result.duration > 9 && result.duration < 10.1);
  assert.ok(progress.length >= 3);
  assert.deepEqual((await readdir(dir)).sort(), ['1.jpg', '2.jpg', '3.jpg', 'hero.mp4', 'poster.jpg']);

  const video = join(dir, 'hero.mp4');
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video]);
  const { streams } = JSON.parse(stdout);
  assert.equal(streams.length, 1);
  assert.equal(streams[0].codec_name, 'h264');
  assert.equal(streams[0].pix_fmt, 'yuv420p');
  assert.doesNotMatch(stdout, /Private metadata/);
  const bytes = await readFile(video);
  assert.ok(bytes.indexOf('moov') < bytes.indexOf('mdat'));
  for (const [file, channel] of [['1.jpg', 0], ['2.jpg', 1], ['3.jpg', 2], ['poster.jpg', 0]]) {
    const rgb = await ffmpeg('-i', join(dir, file), '-vf', 'scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');
    assert.ok(rgb[channel] > 210, file + ' expected color channel ' + channel + ', got ' + [...rgb]);
  }
});

test('phone display rotation is baked into the picture and gallery', async t => {
  const { input, dir, ffmpeg } = await fixture(t);
  await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=426x240:rate=24:duration=2', '-c:v', 'libx264', 'in.mp4');
  await ffmpeg('-display_rotation:v:0', '90', '-i', 'in.mp4', '-c', 'copy', input);
  const result = await editVideo({ input, dir });
  assert.equal(result.width, 240);
  assert.equal(result.height, 426);
  assert.ok(result.duration > 1.9 && result.duration <= 2.1);
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', join(dir, 'poster.jpg')]);
  const [cover] = JSON.parse(stdout).streams;
  assert.equal(cover.width, result.width);
  assert.equal(cover.height, result.height);
});

test('a 10-bit HLG clip is mapped to SDR when FFmpeg supports tone mapping', async t => {
  const { input, dir, ffmpeg } = await fixture(t);
  const filters = (await ffmpeg('-filters')).toString();
  if (!filters.includes(' zscale ') || !filters.includes(' tonemap ')) return t.skip('zscale and tonemap unavailable');
  await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=192x108:r=30:d=2', '-c:v', 'libx264',
    '-vf', 'format=yuv420p10le,setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=arib-std-b67',
    '-movflags', '+write_colr', '-f', 'mp4', input);
  await editVideo({ input, dir });
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', join(dir, 'hero.mp4')]);
  assert.equal(JSON.parse(stdout).streams[0].color_transfer, 'bt709');
});

test('corrupt, blank and canceled recordings leave no partial assets', async t => {
  const { input, dir, ffmpeg } = await fixture(t);
  await writeFile(input, 'unreadable');
  await assert.rejects(editVideo({ input, dir }), /Could not process/);
  await ffmpeg('-y', '-f', 'lavfi', '-i', 'color=black:s=160x96:r=30:d=2', input);
  await assert.rejects(editVideo({ input, dir }), /Too few clear frames/);
  const controller = new AbortController();
  await assert.rejects(editVideo({
    input, dir, signal: controller.signal, onProgress: () => controller.abort(),
  }), { name: 'AbortError' });
  assert.deepEqual(await readdir(dir), []);
});

test('duration-less WebM from a streamed recording still produces a capped loop', async t => {
  const { input, dir, ffmpeg } = await fixture(t);
  const encoders = (await ffmpeg('-encoders')).toString();
  if (!encoders.includes(' libvpx-vp9 ')) return t.skip('WebM encoder unavailable');
  const movie = await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=160x96:r=12:d=18',
    '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-f', 'webm', 'pipe:1');
  await writeFile(input, movie);
  const { duration } = await editVideo({ input, dir });
  assert.ok(duration > 15.8 && duration <= 16);
});
