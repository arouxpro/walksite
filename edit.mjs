import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, rename, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FPS = 30;
// Bound each scrub seek to one keyframe plus at most nine forward decodes.
const SEEK_GOP = Math.round(FPS / 3);
const STRIDE = 5;
const MAX_FRAMES = 16 * FPS;
const SAMPLE_W = 128;
const SAMPLE_H = 72;
const inputOptions = [
  '-protocol_whitelist', 'file',
  '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
];

// Small RGB grids make it possible to compare views without keeping full frames in RAM.
function analyze(pixels, frame) {
  const tile = new Float32Array(8 * 6 * 3);
  let previous = 0, edges = 0, clipped = 0, sum = 0;
  const above = new Float32Array(SAMPLE_W);
  for (let y = 0, i = 0; y < SAMPLE_H; y++) {
    for (let x = 0; x < SAMPLE_W; x++, i += 3) {
      const light = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
      if (light < 12 || light > 247) clipped++;
      sum += light;
      if (x && y) {
        edges += Math.min(100, Math.abs(light - previous) + Math.abs(light - above[x]));
      }
      above[x] = previous = light;
      const offset = 3 * (Math.floor(y / 12) * 8 + Math.floor(x / 16));
      for (let j = 0; j < 3; j++) tile[offset + j] += pixels[i + j] / (12 * 16);
    }
  }
  const count = SAMPLE_W * SAMPLE_H;
  const quality = Math.log1p(edges / count) - 2 * clipped / count - Math.abs(sum / count - 119) / 130;
  return { frame, tile, quality, visible: clipped < count * 0.975 };
}

function distance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.tile.length; i++) sum += Math.abs(a.tile[i] - b.tile[i]);
  return Math.min(1, sum / (a.tile.length * 38));
}

function selectViews(rgb) {
  const bytes = SAMPLE_W * SAMPLE_H * 3;
  const views = [];
  for (let i = 0; i + bytes <= rgb.length; i += bytes) {
    const view = analyze(rgb.subarray(i, i + bytes), (i / bytes) * STRIDE);
    if (view.visible) views.push(view);
  }
  if (views.length < 3) throw new Error('Too few clear frames. Try a longer, better-lit recording.');

  // Favor a clear arrival, entrance and interior. Penalize almost identical views.
  const start = views[0].frame;
  const end = views.at(-1).frame;
  const picks = [];
  for (const target of [0.12, 0.51, 0.86]) {
    let best, bestScore = -Infinity;
    for (const view of views) {
      if (picks.includes(view)) continue;
      const time = (view.frame - start) / (end - start);
      const variety = Math.min(1, ...picks.map(other => distance(view, other)));
      const score = view.quality + 1.3 * variety - 4 * Math.abs(time - target);
      if (score > bestScore) {
        best = view;
        bestScore = score;
      }
    }
    picks.push(best);
  }
  const frames = picks.map(pick => pick.frame - start).sort((a, b) => a - b);
  return { start, end: end + STRIDE, frames };
}

async function inspect(file, options, minDuration = 1) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error', ...inputOptions, '-i', file, '-select_streams', 'V:0',
    '-show_entries', 'stream=width,height,duration,color_transfer:format=duration', '-of', 'json',
  ], options);
  const { streams, format } = JSON.parse(stdout);
  const stream = streams[0];
  if (!stream) throw new Error('No video track in this recording.');
  let duration = Number(stream.duration) || Number(format.duration);
  // MediaRecorder WebM streams often lack duration metadata. Read timestamps
  // without decoding the video, stopping just past the longest accepted take.
  if (!duration) {
    const packets = await run('ffprobe', [
      '-v', 'error', ...inputOptions, '-i', file, '-select_streams', 'V:0', '-read_intervals', '%+181',
      '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0',
    ], options);
    let first = Infinity, last = -Infinity;
    for (const line of packets.stdout.toString().trim().split('\n')) {
      const [pts, length] = line.split(',').map(Number);
      if (!Number.isFinite(pts)) continue;
      first = Math.min(first, pts);
      last = Math.max(last, pts + (length || 0));
    }
    duration = last - first;
  }
  if (!(duration >= minDuration - 0.002 && duration <= 180.05)) throw new Error('Choose a recording between 1 second and 3 minutes.');
  const { width, height, color_transfer } = stream;
  if (Math.min(width, height) < 48 || Math.max(width, height) > 8192 || width * height > 35e6) {
    throw new Error('Choose a video up to 8K with at least 48 pixels on each side.');
  }
  return { width, height, duration, hdr: ['smpte2084', 'arib-std-b67'].includes(color_transfer) };
}

/**
 * Turn a single continuous recording into a muted loop, poster, and three stills.
 * All processing is local. FFmpeg auto-rotates camera footage before scaling.
 */
export async function editVideo({ input, dir, signal, onProgress = () => {} }) {
  signal?.throwIfAborted();
  const work = await mkdtemp(join(dir, '.edit-'));
  const options = {
    signal, cwd: work, encoding: 'buffer', maxBuffer: 4 * 1024 * 1024, timeout: 15 * 60_000,
    env: { ...process.env, OMP_NUM_THREADS: '2' },
  };
  const ffmpeg = (...args) => run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-filter_threads', '3', ...args,
  ], options);
  try {
    onProgress('Checking your recording');
    const path = resolve(input);
    const { duration, width, height, hdr } = await inspect(path, options);
    const filters = (await ffmpeg('-filters')).stdout.toString();
    if (hdr && (!filters.includes(' zscale ') || !filters.includes(' tonemap '))) {
      throw new Error('HDR footage requires FFmpeg with zscale and tonemap. Try an SDR recording.');
    }

    const read = [
      ...inputOptions, '-threads', '4', '-i', path, '-map', '0:V:0', '-an', '-sn', '-dn',
      '-map_metadata', '-1', '-map_chapters', '-1',
    ];
    const side = Math.min(Math.max(width, height), 1920);
    const shortSide = Math.min(width, height) * side / Math.max(width, height);
    // Keep the two passes on exactly the same timeline, even with variable frame rates.
    const base = [
      'settb=AVTB', 'setpts=(PTS-STARTPTS)*' + Math.min(1, 16 / duration),
      'fps=' + FPS, 'trim=end_frame=' + MAX_FRAMES,
      'scale=' + side + ':' + side + ':force_original_aspect_ratio=decrease:force_divisible_by=2',
      'setsar=1',
      ...(hdr ? [
        'zscale=transfer=linear:npl=100', 'format=gbrpf32le', 'zscale=primaries=bt709',
        'tonemap=tonemap=mobius:desat=1.5', 'zscale=transfer=bt709:matrix=bt709:range=limited',
        'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709',
      ] : []),
      'format=yuv420p',
    ];

    const stabilize = shortSide >= 240 && filters.includes(' vidstabdetect ') && filters.includes(' vidstabtransform ');
    onProgress(stabilize ? 'Tracking camera motion' : 'Finding clear views');
    const { stdout } = await ffmpeg(...read, '-vf', [
      ...base,
      ...(stabilize ? ['vidstabdetect=shakiness=4:accuracy=9:result=motion.trf'] : []),
      "select='not(mod(n," + STRIDE + "))'", 'scale=' + SAMPLE_W + ':' + SAMPLE_H + ':flags=area', 'format=rgb24',
    ].join(','), '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1');
    const { start, end, frames } = selectViews(stdout);

    onProgress(stabilize ? 'Smoothing and color grading' : 'Color grading the walkthrough');
    // Limit the correction and use a small, fixed overscan to avoid zoom breathing.
    const correction = 'vidstabtransform=input=motion.trf:smoothing=7:optalgo=gauss:maxangle=0.009:maxshift=' +
      Math.floor(shortSide * 0.012) + ':optzoom=0:zoom=5';
    await ffmpeg(...read, '-vf', [
      ...base, ...(stabilize ? [correction] : []),
      'trim=start_frame=' + start + ':end_frame=' + end, 'setpts=PTS-STARTPTS',
      'eq=contrast=1.035:saturation=1.055:gamma=1.025', 'unsharp=5:5:0.25:5:5:0',
    ].join(','), '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-crf', '20',
    '-maxrate', '6M', '-bufsize', '12M', '-pix_fmt', 'yuv420p',
    // Closed groups can start independently. No B-frames means no reorder delay.
    '-flags', '+cgop', '-g', String(SEEK_GOP), '-bf', '0',
    ...(hdr ? ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'] : []),
    '-movflags', '+faststart', 'hero.mp4');

    onProgress('Preparing the gallery and cover');
    const select = frames.map(n => 'eq(n,' + n + ')').join('+');
    await ffmpeg('-i', 'hero.mp4', '-vf', "select='" + select + "'", '-fps_mode', 'passthrough',
      '-q:v', '2', '-threads', '1', '%d.jpg');
    await copyFile(join(work, '1.jpg'), join(work, 'poster.jpg'));
    const result = await inspect('hero.mp4', options, 0);
    signal?.throwIfAborted();
    for (const file of ['1.jpg', '2.jpg', '3.jpg', 'poster.jpg', 'hero.mp4']) {
      await rename(join(work, file), join(dir, file));
    }
    return { width: result.width, height: result.height, duration: result.duration };
  } catch (error) {
    signal?.throwIfAborted();
    if (error.code === 'ENOENT' && error.syscall?.startsWith('spawn')) {
      throw new Error('Install FFmpeg and ffprobe to process a video.');
    }
    if (error.cmd) {
      throw new Error('Could not process this video. Use a playable MP4, MOV or WebM recording.', { cause: error });
    }
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
