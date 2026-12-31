import test from 'node:test';
import assert from 'node:assert/strict';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Writable } from 'node:stream';
import { crc32 } from 'node:zlib';
import { writeZip } from '../export.mjs';

const exec = promisify(execFile);
async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), 'walksite-zip-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('unzip verifies each entry and CRC across multiple chunks', async t => {
  const dir = await workspace(t);
  const path = join(dir, 'scene.ply'), zip = join(dir, 'site.zip');
  const body = Buffer.alloc(1024 * 1024 + 15, 0x42);
  body.write('ply\n');
  const index = Buffer.from('123456789');
  await writeFile(path, body);
  const out = createWriteStream(zip, { highWaterMark: 32 });
  await writeZip(out, [
    { name: 'index.html', bytes: index }, { name: 'assets/scene.ply', path },
    { name: 'empty.css', bytes: Buffer.alloc(0) },
  ]);
  assert.ok(out.writableFinished);
  const file = await readFile(zip);
  let offset = file.readUInt32LE(file.length - 6);
  for (const [name, sum] of [['index.html', 0xcbf43926], ['assets/scene.ply', crc32(body)], ['empty.css', 0]]) {
    assert.equal(file.readUInt32LE(offset), 0x02014b50);
    assert.equal(file.readUInt32LE(offset + 16), sum);
    const size = file.readUInt16LE(offset + 28);
    assert.equal(file.toString('utf8', offset + 46, offset + 46 + size), name);
    offset += 46 + size;
  }
  assert.equal(offset, file.length - 22);
  await exec('unzip', ['-tq', zip]);
  await exec('unzip', ['-q', zip, '-d', join(dir, 'site')]);
  assert.deepEqual(await readFile(join(dir, 'site/index.html')), index);
  assert.deepEqual(await readFile(join(dir, 'site/assets/scene.ply')), body);
});

test('rejects traversal, duplicate names and missing source files', async t => {
  const dir = await workspace(t);
  const sink = () => new Writable({ write(_chunk, _enc, done) { done(); } });
  const entry = { name: 'index.html', bytes: Buffer.alloc(0) };
  for (const name of ['../outside', '/root', 'a/../b', 'C:\\root']) {
    await assert.rejects(writeZip(sink(), [{ ...entry, name }]), /Unsafe/);
  }
  await assert.rejects(writeZip(sink(), [entry, entry]), /duplicate/);
  await assert.rejects(writeZip(sink(), [{ name: 'missing', path: join(dir, 'missing') }]), { code: 'ENOENT' });
});

test('client disconnect interrupts the file stream', async t => {
  const path = join(await workspace(t), 'large.bin');
  await writeFile(path, Buffer.alloc(2 * 1024 * 1024));
  let bytes = 0;
  const client = new Writable({
    highWaterMark: 1,
    write(chunk, _enc, done) {
      bytes += chunk.length;
      if (bytes > 100) this.destroy();
      done();
    },
  });
  await assert.rejects(writeZip(client, [{ name: 'large.bin', path }]));
  assert.ok(bytes < 1024 * 1024);
});
