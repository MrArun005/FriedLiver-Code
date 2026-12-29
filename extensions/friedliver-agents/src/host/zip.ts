// Zip files for system_files, on every system alike: written with node's own deflate, read back with the checks an
// archive from anywhere needs (names that leave the folder, links, bombs, damaged data). No zip64, no passwords.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export const ZIP_LIMITS = { entries: 5000, bytes: 512 * 1024 * 1024 };

export interface ZipItem {
  /** Path inside the zip, with "/" between folders; a folder's ends with "/". */
  name: string;
  data?: Buffer;
  mtime?: Date;
}

const dosTime = (d: Date): [number, number] => {
  const y = Math.min(2107, Math.max(1980, d.getFullYear()));
  return [(d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()];
};

/** The bytes of a zip holding these items. */
export function zipOf(items: readonly ZipItem[]): Buffer {
  if (items.length > ZIP_LIMITS.entries) throw new Error(`That is more than ${ZIP_LIMITS.entries} files for one zip.`);
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const item of items) {
    const name = Buffer.from(item.name, 'utf8');
    const data = item.data ?? Buffer.alloc(0);
    const packed = data.length ? deflateRawSync(data) : data;
    // Kept as it is when packing makes it no smaller (photos, films).
    const store = packed.length >= data.length;
    const body = store ? data : packed;
    const [time, date] = dosTime(item.mtime ?? new Date());
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); // version needed
    head.writeUInt16LE(0x800, 2); // names are UTF-8
    head.writeUInt16LE(store ? 0 : 8, 4);
    head.writeUInt16LE(time, 6);
    head.writeUInt16LE(date, 8);
    head.writeUInt32LE(crc32(data), 10);
    head.writeUInt32LE(body.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, name, body);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(item.name.endsWith('/') ? 0x10 : 0, 6); // external attributes: a folder
    tail.writeUInt32LE(at, 10);
    central.push(Buffer.from('PK\x01\x02', 'latin1'), Buffer.from([20, 0]), head, tail, name);
    at += 30 + name.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

const DAMAGED = 'That zip is damaged, or of a kind FriedLiver does not read.';

/** The files and folders in a zip, all of it checked before any is written. */
export function unzipped(zip: Buffer): ZipItem[] {
  try {
    return read(zip);
  } catch (err) {
    throw err instanceof RangeError || (err as { code?: string }).code?.startsWith('Z_') || (err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? new Error(DAMAGED, { cause: err }) : err;
  }
}

function read(zip: Buffer): ZipItem[] {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) throw new Error(DAMAGED);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error(DAMAGED);
  if (count > ZIP_LIMITS.entries) throw new Error(`That zip holds more than ${ZIP_LIMITS.entries} files.`);
  const items: ZipItem[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error(DAMAGED);
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const mode = zip.readUInt16LE(at + 40);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString(flags & 0x800 ? 'utf8' : 'latin1', at + 46, at + 46 + nameLength).replace(/\\/g, '/');
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (flags & 1) throw new Error('That zip has a password: ask the person to open it themselves.');
    // eslint-disable-next-line no-control-regex
    if (!name || name.startsWith('/') || /[\u0000-\u001f:]/.test(name) || name.split('/').includes('..')) throw new Error('That zip has a file that would land outside its folder, so nothing was taken out of it.');
    if ((mode & 0xf000) === 0xa000) throw new Error('That zip holds links to other places, so nothing was taken out of it.');
    total += size;
    if (total > ZIP_LIMITS.bytes) throw new Error(`That zip holds more than ${ZIP_LIMITS.bytes / 1024 / 1024} MB.`);
    if (name.endsWith('/')) {
      items.push({ name });
      continue;
    }
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error(DAMAGED);
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const body = zip.subarray(from, from + packed);
    if (body.length !== packed || (method !== 0 && method !== 8)) throw new Error(DAMAGED);
    const data = method === 0 ? body : size ? inflateRawSync(body, { maxOutputLength: size }) : Buffer.alloc(0);
    if (data.length !== size || crc32(data) !== crc) throw new Error(DAMAGED);
    items.push({ name, data });
  }
  return items;
}
