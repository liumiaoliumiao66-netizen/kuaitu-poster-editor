// Export-to-folder (本地用户 2026-12-23): browser downloads cannot write an
// arbitrary path, so exports POST to the local library service
// (localhost:1337 /api/export-file), which validates and writes the file,
// auto-numbering on name clash instead of overwriting. If the service is
// unreachable the export falls back to a normal browser download and the
// caller must say so (fallback flag), never silently.
import { downloadBytes } from './imageEncode';

export const DEFAULT_EXPORT_DIR = '';
const DIR_KEY = 'kuaitu-export-dir';
const EXPORT_API = 'http://localhost:1337/api/export-file';

export function getExportDir(): string {
  try {
    return localStorage.getItem(DIR_KEY) || DEFAULT_EXPORT_DIR;
  } catch (e) {
    void e;
    return DEFAULT_EXPORT_DIR;
  }
}

export function setExportDir(dir: string) {
  try {
    if (dir && dir.trim()) localStorage.setItem(DIR_KEY, dir.trim());
  } catch (e) {
    void e;
  }
}

// Default export name: 封面-20261223-214700 (rename in the dialog).
export function defaultExportName(prefix = '封面'): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(
    d.getMinutes()
  )}${p(d.getSeconds())}`;
}

export interface ExportTarget {
  dir?: string;
  filename?: string;
}

export interface ExportSaveResult {
  filename: string;
  path?: string;
  renamed?: boolean;
  size?: number;
  fallback: boolean;
  fallbackReason?: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export async function saveExportBytes(
  bytes: Uint8Array,
  mime: string,
  filename: string,
  target?: ExportTarget
): Promise<ExportSaveResult> {
  const dir = (target?.dir ?? getExportDir()).trim();
  const name = (target?.filename || filename).trim() || filename;
  if (dir) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 60000);
      let resp: Response;
      try {
        resp = await fetch(EXPORT_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-kuaitu-export': '1' },
          body: JSON.stringify({ dir, filename: name, dataBase64: bytesToBase64(bytes) }),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.data?.path) {
        throw new Error(json?.error || `本地库写入失败（HTTP ${resp.status}）`);
      }
      setExportDir(dir);
      return {
        filename: json.data.filename,
        path: json.data.path,
        renamed: !!json.data.renamed,
        size: json.data.size,
        fallback: false,
      };
    } catch (e: any) {
      downloadBytes(bytes, mime, name);
      return { filename: name, fallback: true, fallbackReason: e?.message || String(e) };
    }
  }
  downloadBytes(bytes, mime, name);
  return { filename: name, fallback: true, fallbackReason: '未设置导出路径' };
}
