import { execFile, spawn } from 'node:child_process';
import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdtemp, open, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { plyLayout } from './public/viewer.js';

const run = promisify(execFile);
const api = 'https://api.kiriengine.app/api/v1/open/';
export const modelLimit = 1024 ** 3;
const localVideo = ['-v', 'error', '-protocol_whitelist', 'file',
  '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts'];

async function command(binary, args, signal, message) {
  try {
    const { stdout } = await run(binary, args, { signal, killSignal: 'SIGKILL', maxBuffer: 512 * 1024 });
    return stdout;
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === 'ENOENT') throw new Error(`Install ${binary} before using cloud scans.`);
    throw new Error(message);
  }
}

async function normalize(input, movie, signal) {
  // Check all tools before starting a billable job. Preserve the full field of view.
  await command('unzip', ['-v'], signal, 'Cloud scans need Info-ZIP unzip.');
  const duration = Number(await command('ffprobe', [...localVideo, '-show_entries', 'format=duration',
    '-of', 'csv=p=0', resolve(input)], signal, 'Unable to read the walkthrough.'));
  if (duration > 180) throw new Error('KIRI scans need a walkthrough of three minutes or less.');
  await command('ffmpeg', [...localVideo, '-nostdin', '-i', resolve(input), '-map', '0:V:0',
    '-map_metadata', '-1', '-map_chapters', '-1', '-an', '-sn', '-dn',
    '-vf', "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
    '-t', '180', '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-crf', '18',
    '-pix_fmt', 'yuv420p', '-fpsmax', '30', '-movflags', '+faststart', movie],
  signal, 'Cannot prepare this video for KIRI. Try an MP4 with a readable video track.');
}

async function request(path, key, signal, body) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(body ? 900_000 : 30_000)]);
  const response = await fetch(api + path, {
    headers: { Authorization: 'Bearer ' + key }, signal: deadline, redirect: 'error',
    method: body ? 'POST' : 'GET', body,
  });
  const result = await response.json().catch(() => null);
  if (response.status === 401) throw new Error('KIRI rejected the API key. Check KIRI_API_KEY.');
  if (response.status === 403) throw new Error('Check your KIRI developer account credit.');
  // The result can still be packaging after getStatus returns success.
  if (!body && [2000, 2008].includes(result?.code)) return null;
  if (!response.ok || result?.code !== 0 || !result?.data) {
    const code = Number.isInteger(result?.code) ? result.code : response.status;
    const error = new Error(`KIRI request failed (code ${code}). Check the source video and your developer account.`);
    error.transient = [429, 502, 503, 504].includes(response.status) || code === 2003;
    throw error;
  }
  return result.data;
}

// Retry temporary read failures without ever resubmitting a paid upload.
async function poll(path, key, signal, report) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request(path, key, signal);
    } catch (error) {
      signal.throwIfAborted();
      const transient = error instanceof TypeError || error.name === 'TimeoutError' || error.transient;
      if (!transient || attempt >= 3) throw error;
      report('Reconnecting to the existing KIRI scan');
      await sleep(2000 * 2 ** attempt, undefined, { signal });
    }
  }
}

async function waitForModel(id, key, signal, report) {
  const query = '?serialize=' + encodeURIComponent(id);
  const messages = { '-1': 'Receiving walkthrough', 0: 'Reconstructing the scene', 3: 'Waiting in the KIRI queue' };
  for (;;) {
    const state = await poll('model/getStatus' + query, key, signal, report);
    if (state?.status === 2) {
      const result = await poll('model/getModelZip' + query, key, signal, report);
      if (result) {
        const url = URL.canParse(result.modelUrl) && new URL(result.modelUrl);
        if (url?.protocol !== 'https:' || url.username || url.password) {
          throw new Error('KIRI returned an invalid model link.');
        }
        return url;
      }
      report('Packaging the scene');
    } else if (state?.status === 1) {
      throw new Error('KIRI could not reconstruct the scene. Try a steady walk with more overlapping views.');
    } else if (state?.status === 4) {
      throw new Error('This KIRI scan has expired.');
    } else if (!state || Object.hasOwn(messages, state.status)) {
      report(messages[state?.status] ?? 'Processing the scan');
    } else {
      throw new Error('Unexpected KIRI scan status.');
    }
    await sleep(10_000, undefined, { signal });
  }
}

async function writeLimited(stream, file, signal) {
  await pipeline(stream, async function* (source) {
    let size = 0;
    for await (const chunk of source) {
      size += chunk.length;
      if (size > modelLimit) throw new Error('KIRI scan exceeds the 1 GiB model limit.');
      yield chunk;
    }
  }, createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal });
}

// Never unpack paths from an archive. Read just the splat into a bounded stream.
async function extract(zip, ply, signal) {
  const failure = 'KIRI returned an unreadable model archive.';
  const entries = await command('unzip', ['-Z1', zip], signal, failure);
  const candidates = entries.split(/\r?\n/).filter(name => /\.ply$/i.test(name)
    && !name.startsWith('__MACOSX/') && !name.startsWith('-') && !name.startsWith('/')
    && !name.split('/').includes('..') && !/[\\*?\[\]\x00-\x1f]/.test(name));
  if (!candidates.length) throw new Error('No usable PLY file in the KIRI model archive.');
  candidates.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  const child = spawn('unzip', ['-p', zip, candidates[0]], { signal, stdio: ['ignore', 'pipe', 'ignore'] });
  const exit = new Promise((done, fail) => {
    child.once('error', fail);
    child.once('close', code => code === 0 ? done() : fail(new Error(failure)));
  });
  try {
    await Promise.all([exit, writeLimited(child.stdout, ply, signal)]);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}

export async function validateScene(file) {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    if (size > modelLimit) throw new Error('Scene exceeds the 1 GiB model limit.');
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(65536), 0, 65536, 0);
    const raw = buffer.toString('latin1', 0, bytesRead);
    const end = raw.match(/^end_header\r?\n/m);
    if (!end) throw new Error('Invalid Gaussian PLY header.');
    const { count, stride } = plyLayout(raw.slice(0, end.index));
    if (!Number.isSafeInteger(count) || count <= 0 || size < end.index + end[0].length + count * stride) {
      throw new Error('The PLY is incomplete or has an invalid point count.');
    }
  } finally {
    await handle.close();
  }
}

/** Submit a silent copy once and atomically install the returned splat.
 * The caller must opt in to cloud processing. Aborting stops local work only.
 */
export async function scanVideo({ input, output, signal, onProgress = () => {}, key }) {
  if (!key?.trim()) throw new Error('Set KIRI_API_KEY to enable cloud scans.');
  const timeout = AbortSignal.timeout(2 * 60 * 60 * 1000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  stop.throwIfAborted();
  const temp = await mkdtemp(join(dirname(resolve(output)), '.scan-'));
  const movie = join(temp, 'walkthrough.mp4');
  const zip = join(temp, 'scene.zip');
  const ply = join(temp, 'scene.ply');
  try {
    onProgress('Preparing a silent copy for KIRI');
    await normalize(input, movie, stop);
    const body = new FormData();
    body.append('isMesh', '0');
    body.append('isMask', '0');
    body.append('videoFile', await openAsBlob(movie, { type: 'video/mp4' }), 'walkthrough.mp4');
    onProgress('Uploading the walkthrough to KIRI');
    const job = await request('3dgs/video', key.trim(), stop, body);
    if (!job.serialize) throw new Error('KIRI did not return a scan ID.');
    const url = await waitForModel(job.serialize, key.trim(), stop, onProgress);
    onProgress('Downloading the 3D scene');
    // Never forward KIRI credentials to storage.
    const download = await fetch(url, { signal: stop, redirect: 'error' });
    if (!download.ok || !download.body) throw new Error('Could not download the KIRI scene.');
    await writeLimited(download.body, zip, stop);
    onProgress('Checking the Gaussian splat');
    await extract(zip, ply, stop);
    await validateScene(ply);
    stop.throwIfAborted();
    await rename(ply, output);
  } catch (error) {
    if (timeout.aborted) throw new Error('The KIRI scan exceeded the two-hour time limit.');
    if (error.name === 'TimeoutError') throw new Error('The KIRI request timed out.');
    if (error instanceof TypeError) throw new Error('Could not reach KIRI. Check your connection.');
    throw error;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
