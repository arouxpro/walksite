import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';

// Classic ZIP, method 0 (stored). The body streams once, while only the small
// central directory stays in memory. Use a fixed date instead of local file times.
async function* archive(entries, signal) {
  if (entries.length >= 0xffff) throw new Error('Too many ZIP entries.');
  const directory = [], names = new Set();
  let offset = 0, directorySize = 0;
  for (const { name, bytes, path } of entries) {
    signal.throwIfAborted();
    if (typeof name !== 'string' || /[\\:\x00-\x1f]/.test(name) ||
        name.split('/').some(part => !part || part === '.' || part === '..') ||
        Buffer.byteLength(name) > 65535 || names.has(name)) {
      throw new Error('Unsafe or duplicate ZIP filename.');
    }
    names.add(name);
    const memory = bytes instanceof Uint8Array;
    if (memory === (path !== undefined)) throw new Error('Specify either bytes or a path for each ZIP entry.');
    const file = memory ? null : await stat(path);
    if (file && !file.isFile()) throw new Error('Expected a regular file.');
    const size = memory ? bytes.byteLength : file.size;
    const filename = Buffer.from(name);
    const local = Buffer.alloc(30 + filename.length);
    const central = Buffer.alloc(46 + filename.length);
    const next = offset + local.length + size + (memory ? 0 : 16);
    directorySize += central.length;
    if (next + directorySize + 22 >= 0xffffffff) throw new Error('Export exceeds the 4 GiB ZIP limit.');

    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(memory ? 0x800 : 0x808, 6); // UTF-8, data descriptor for files
    local.writeUInt16LE(0x21, 12); // 1980-01-01
    if (memory) {
      local.writeUInt32LE(crc32(bytes), 14);
      local.writeUInt32LE(size, 18);
      local.writeUInt32LE(size, 22);
    }
    local.writeUInt16LE(filename.length, 26);
    filename.copy(local, 30);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    filename.copy(central, 46);
    yield local;
    if (memory) {
      yield bytes;
    } else {
      let sum = 0, written = 0;
      for await (const chunk of createReadStream(path, { signal, highWaterMark: 256 * 1024 })) {
        written += chunk.length;
        if (written > size) throw new Error('File grew during export.');
        sum = crc32(chunk, sum);
        yield chunk;
      }
      if (written !== size) throw new Error('File shrank during export.');
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50);
      descriptor.writeUInt32LE(sum, 4);
      descriptor.writeUInt32LE(size, 8);
      descriptor.writeUInt32LE(size, 12);
      descriptor.copy(central, 16, 4);
      yield descriptor;
    }
    directory.push(central);
    offset = next;
  }
  yield* directory;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  yield end;
}

export async function writeZip(writable, entries) {
  await pipeline(({ signal }) => archive(entries, signal), writable);
}
