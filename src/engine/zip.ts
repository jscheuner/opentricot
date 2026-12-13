/**
 * Lecture et écriture de conteneurs ZIP, sans dépendance.
 *
 * Le format `.tricot` est un ZIP ; le cœur d'OpenTricot ne doit dépendre
 * d'aucune bibliothèque externe pour l'ouvrir ou l'enregistrer.
 * La compression utilise `CompressionStream('deflate-raw')` quand le moteur
 * JavaScript la propose, sinon les fichiers sont simplement stockés.
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  /** Compresser (défaut : oui si l'entrée dépasse 256 octets). */
  compress?: boolean;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

class Writer {
  private chunks: Uint8Array[] = [];
  length = 0;

  bytes(data: Uint8Array): void {
    this.chunks.push(data);
    this.length += data.length;
  }

  u16(value: number): void {
    this.bytes(new Uint8Array([value & 0xff, (value >>> 8) & 0xff]));
  }

  u32(value: number): void {
    this.bytes(new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]));
  }

  finish(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array | undefined> {
  const CS = (globalThis as { CompressionStream?: typeof CompressionStream }).CompressionStream;
  if (!CS) return undefined;
  const stream = new CS('deflate-raw');
  const blob = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await blob.arrayBuffer());
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const DS = (globalThis as { DecompressionStream?: typeof DecompressionStream }).DecompressionStream;
  if (!DS) throw new Error('Décompression indisponible dans cet environnement.');
  const stream = new DS('deflate-raw');
  const blob = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await blob.arrayBuffer());
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, date: day };
}

/** Construit une archive ZIP. */
export async function createZip(entries: ZipEntry[], now = new Date()): Promise<Uint8Array> {
  const { time, date } = dosDateTime(now);
  const encoder = new TextEncoder();
  const local = new Writer();
  const central = new Writer();
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const wantCompress = entry.compress ?? entry.data.length > 256;
    const deflated = wantCompress ? await deflateRaw(entry.data) : undefined;
    const useDeflate = deflated !== undefined && deflated.length < entry.data.length;
    const payload = useDeflate ? deflated : entry.data;
    const method = useDeflate ? 8 : 0;

    local.u32(0x04034b50);
    local.u16(20);
    local.u16(0x0800); // noms en UTF-8
    local.u16(method);
    local.u16(time);
    local.u16(date);
    local.u32(crc);
    local.u32(payload.length);
    local.u32(entry.data.length);
    local.u16(name.length);
    local.u16(0);
    local.bytes(name);
    local.bytes(payload);

    central.u32(0x02014b50);
    central.u16(20);
    central.u16(20);
    central.u16(0x0800);
    central.u16(method);
    central.u16(time);
    central.u16(date);
    central.u32(crc);
    central.u32(payload.length);
    central.u32(entry.data.length);
    central.u16(name.length);
    central.u16(0);
    central.u16(0);
    central.u16(0);
    central.u16(0);
    central.u32(0);
    central.u32(offset);
    central.bytes(name);

    offset = local.length;
  }

  const body = local.finish();
  const directory = central.finish();
  const end = new Writer();
  end.u32(0x06054b50);
  end.u16(0);
  end.u16(0);
  end.u16(entries.length);
  end.u16(entries.length);
  end.u32(directory.length);
  end.u32(body.length);
  end.u16(0);

  const out = new Uint8Array(body.length + directory.length + end.length);
  out.set(body, 0);
  out.set(directory, body.length);
  out.set(end.finish(), body.length + directory.length);
  return out;
}

/** Lit une archive ZIP et renvoie ses fichiers. */
export async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 0xffff; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Archive illisible : fin de répertoire ZIP introuvable.');

  const count = view.getUint16(eocd + 10, true);
  let pointer = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const files = new Map<string, Uint8Array>();

  for (let i = 0; i < count; i++) {
    if (view.getUint32(pointer, true) !== 0x02014b50) {
      throw new Error('Archive illisible : entrée de répertoire invalide.');
    }
    const method = view.getUint16(pointer + 10, true);
    const compSize = view.getUint32(pointer + 20, true);
    const nameLen = view.getUint16(pointer + 28, true);
    const extraLen = view.getUint16(pointer + 30, true);
    const commentLen = view.getUint16(pointer + 32, true);
    const localOffset = view.getUint32(pointer + 42, true);
    const name = decoder.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLen));

    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const payload = bytes.subarray(start, start + compSize);

    if (!name.endsWith('/')) {
      files.set(name, method === 8 ? await inflateRaw(payload) : new Uint8Array(payload));
    }
    pointer += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}
