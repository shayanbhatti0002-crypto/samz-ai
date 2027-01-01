/** A tiny ZIP writer (stored, no compression): all that Word, Excel and PowerPoint files need. */
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (d: Uint8Array) => {
  let c = 0xffffffff;
  for (const b of d) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const record = (size: number, fields: Array<[number, number, 2 | 4]>) => {
  const b = new Uint8Array(size), v = new DataView(b.buffer);
  for (const [at, value, n] of fields) n === 2 ? v.setUint16(at, value, true) : v.setUint32(at, value, true);
  return b;
};

export function zip(files: Array<[string, string | Uint8Array]>): Uint8Array {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [path, text] of files) {
    const name = enc.encode(path), data = typeof text === "string" ? enc.encode(text) : text, crc = crc32(data);
    const head = record(30, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [12, 0x21, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length, 2]]);
    central.push(record(46, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [14, 0x21, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length, 2], [42, offset, 4]]), name);
    local.push(head, name, data);
    offset += head.length + name.length + data.length;
  }
  const dir = concat(central);
  return concat([...local, dir, record(22, [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, dir.length, 4], [16, offset, 4]])]);
}
