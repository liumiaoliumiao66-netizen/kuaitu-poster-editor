// Highest-quality image encoding for export (本地用户 2026-12-23): JPG goes
// through mozjpeg WASM (@jsquash/jpeg, Squoosh) with 4:4:4 chroma (no
// subsampling) at every quality level, matching Photoshop's high-quality
// JPEG; the browser canvas encoder forces 4:2:0 below quality 100, which
// halves chroma resolution on gold/red title edges. PNG stays lossless.
// Both formats get an sRGB ICC profile embedded (pixels unchanged).
// WASM failure falls back to the canvas encoder and says so (fallback flag)
// instead of silently pretending to be high quality.

// Minimal sRGB ICC profile (588 bytes, generated with LittleCMS, free use).
const SRGB_ICC_B64 =
  'AAACTGxjbXMEQAAAbW50clJHQiBYWVogB+oADAAXAAsAIwAvYWNzcEFQUEwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1sY21zAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALZGVzYwAAAQgAAAA2Y3BydAAAAUAAAABMd3RwdAAAAYwAAAAUY2hhZAAAAaAAAAAsclhZWgAAAcwAAAAUYlhZWgAAAeAAAAAUZ1hZWgAAAfQAAAAUclRSQwAAAggAAAAgZ1RSQwAAAggAAAAgYlRSQwAAAggAAAAgY2hybQAAAigAAAAkbWx1YwAAAAAAAAABAAAADGVuVVMAAAAaAAAAHABzAFIARwBCACAAYgB1AGkAbAB0AC0AaQBuAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAADAAAAAcAE4AbwAgAGMAbwBwAHkAcgBpAGcAaAB0ACwAIAB1AHMAZQAgAGYAcgBlAGUAbAB5WFlaIAAAAAAAAPbWAAEAAAAA0y1zZjMyAAAAAAABDEIAAAXe///zJQAAB5MAAP2Q///7of///aIAAAPcAADAblhZWiAAAAAAAABvoAAAOPUAAAOQWFlaIAAAAAAAACSfAAAPhAAAtsNYWVogAAAAAAAAYpcAALeHAAAY2XBhcmEAAAAAAAMAAAACZmYAAPKnAAANWQAAE9AAAApbY2hybQAAAAAAAwAAAACj1wAAVHsAAEzNAACZmgAAJmYAAA9c';

let iccCache: Uint8Array | null = null;
export function srgbIccBytes(): Uint8Array {
  if (!iccCache) {
    const bin = atob(SRGB_ICC_B64);
    iccCache = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) iccCache[i] = bin.charCodeAt(i);
  }
  return iccCache;
}

// Insert APP2 ICC_PROFILE segment right after JPEG SOI.
export function insertJpegIcc(jpeg: Uint8Array): Uint8Array {
  if (jpeg.length < 2 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return jpeg;
  const icc = srgbIccBytes();
  const header = 'ICC_PROFILE\0';
  const segLen = 2 + header.length + 2 + icc.length; // len field + header + seq/total + profile
  const out = new Uint8Array(jpeg.length + 2 + segLen);
  out.set(jpeg.subarray(0, 2), 0);
  let p = 2;
  out[p++] = 0xff;
  out[p++] = 0xe2;
  out[p++] = (segLen >> 8) & 0xff;
  out[p++] = segLen & 0xff;
  for (let i = 0; i < header.length; i++) out[p++] = header.charCodeAt(i);
  out[p++] = 1; // chunk sequence
  out[p++] = 1; // chunk total
  out.set(icc, p);
  p += icc.length;
  out.set(jpeg.subarray(2), p);
  return out;
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Insert iCCP chunk (uncompressed profile name + zlib stored blocks) after IHDR.
export function insertPngIcc(png: Uint8Array): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || sig.some((b, i) => png[i] !== b)) return png;
  // Skip if an iCCP already exists in the first chunks.
  const head = String.fromCharCode(...png.subarray(0, Math.min(png.length, 4096)));
  if (head.includes('iCCP')) return png;
  const icc = srgbIccBytes();
  // zlib stream with stored (uncompressed) blocks: header 0x78 0x01,
  // blocks of <=65535 bytes, Adler-32 trailer.
  const blocks: number[] = [0x78, 0x01];
  let off = 0;
  while (off < icc.length) {
    const n = Math.min(65535, icc.length - off);
    const last = off + n >= icc.length ? 1 : 0;
    blocks.push(last, n & 0xff, (n >> 8) & 0xff, ~n & 0xff, (~n >> 8) & 0xff);
    for (let i = 0; i < n; i++) blocks.push(icc[off + i]);
    off += n;
  }
  let a = 1;
  let b = 0;
  for (let i = 0; i < icc.length; i++) {
    a = (a + icc[i]) % 65521;
    b = (b + a) % 65521;
  }
  const adler = ((b << 16) | a) >>> 0;
  blocks.push((adler >> 24) & 0xff, (adler >> 16) & 0xff, (adler >> 8) & 0xff, adler & 0xff);
  const name = 'sRGB\0';
  const data = new Uint8Array(name.length + 1 + blocks.length);
  for (let i = 0; i < name.length; i++) data[i] = name.charCodeAt(i);
  data[name.length] = 0; // compression method: deflate
  data.set(blocks, name.length + 1);
  const type = new Uint8Array([0x69, 0x43, 0x43, 0x50]); // iCCP
  const chunk = new Uint8Array(12 + data.length);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, data.length);
  chunk.set(type, 4);
  chunk.set(data, 8);
  const crcInput = new Uint8Array(4 + data.length);
  crcInput.set(type, 0);
  crcInput.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcInput));
  const ihdrEnd = 8 + 4 + 4 + 13 + 4; // sig + IHDR chunk
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(png.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return out;
}

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

export function downloadBytes(bytes: Uint8Array, mime: string, filename: string) {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function canvasImageData(canvasEl: HTMLCanvasElement): ImageData {
  const ctx = canvasEl.getContext('2d') as CanvasRenderingContext2D;
  return ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
}

async function canvasEncodeBytes(
  canvasEl: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvasEl.toBlob(resolve, mime, quality));
  if (!blob) throw new Error('图片编码失败（画布过大或内存不足）');
  return new Uint8Array(await blob.arrayBuffer());
}

export interface JpegEncodeResult {
  bytes: Uint8Array;
  encoder: 'mozjpeg' | 'canvas';
  fallback: boolean;
}

// mozjpeg 4:4:4 at every quality; canvas fallback is flagged, never silent.
export async function encodeJpegHighest(
  canvasEl: HTMLCanvasElement,
  quality: number
): Promise<JpegEncodeResult> {
  const q = Math.max(1, Math.min(100, Math.round(quality * 100)));
  try {
    const mod = await import('@jsquash/jpeg/encode');
    const encode = (mod as any).default || mod;
    const buf: ArrayBuffer = await encode(canvasImageData(canvasEl), {
      quality: q,
      baseline: false,
      arithmetic: false,
      progressive: true,
      optimize_coding: true,
      smoothing: 0,
      color_space: 3, // YCbCr
      quant_table: 3,
      trellis_multipass: false,
      trellis_opt_zero: false,
      trellis_opt_table: false,
      trellis_loops: 1,
      auto_subsample: false,
      chroma_subsample: 1, // 4:4:4, no chroma subsampling
    });
    return { bytes: insertJpegIcc(new Uint8Array(buf)), encoder: 'mozjpeg', fallback: false };
  } catch (e) {
    void e;
    const bytes = await canvasEncodeBytes(canvasEl, 'image/jpeg', quality);
    return { bytes: insertJpegIcc(bytes), encoder: 'canvas', fallback: true };
  }
}

export async function encodePngHighest(canvasEl: HTMLCanvasElement): Promise<Uint8Array> {
  const bytes = await canvasEncodeBytes(canvasEl, 'image/png', 1);
  return insertPngIcc(bytes);
}

// Async twin of searchTargetQuality for the WASM encoder: same bitmap,
// re-encode only, lowest quality still over target is flagged overTarget.
export async function searchTargetQualityAsync(
  render: (q: number) => Promise<{ sizeKB: number; quality: number }>,
  targetKB: number
) {
  const top = await render(1);
  if (top.sizeKB <= targetKB) return { ...top, overTarget: false };
  let lo = 0.05;
  let hi = 1;
  let best: any = await render(lo);
  if (best.sizeKB > targetKB) return { ...best, overTarget: true };
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    const cur = await render(mid);
    if (cur.sizeKB > targetKB) hi = mid;
    else {
      lo = mid;
      best = cur;
    }
  }
  return { ...best, overTarget: false };
}
