// Title preset record version (本地用户 confirmed, 2026-12-25).
//
// Version convention:
// - Newly saved title presets write `version: 1` on the record (API POST
//   body in SavePresetPlugin, only for kind === 'font-styles').
// - Stored presets without a `version` field are always read as v1; their
//   insertion behaviour and pixels stay unchanged. Existing records are not
//   rewritten in bulk.
// - Insertion dispatches on this record version in fontStyle.vue addPreset.
//   A record whose version is newer than TITLE_PRESET_VERSION is not
//   silently inserted: the user is told to update the editor so new field
//   semantics are never dropped.
// - Note: fabric objects inside `json` carry their own `version: '5.3.0'`
//   (fabric library version); that is unrelated to this record version.
//
// Migration discipline for future versions:
// 1. Back up the local library data.json before migrating.
// 2. Reuse the local server's saveData atomic write (temp file + fsync +
//    rename), never a plain in-place overwrite.
// 3. On any failure, roll back from the backup.
// 4. Add the new version's insertion branch at the dispatch point in
//    fontStyle.vue; bump TITLE_PRESET_VERSION here.
// 5. Stored records without `version` remain v1 forever.
//
// Pure data + pure functions, no DOM/window, importable directly in node.

export const TITLE_PRESET_VERSION = 1;

// Returns the record version. Missing item/version -> 1. A version that
// Number() turns into a finite number >= 1 is accepted and floored to an
// integer (e.g. 1.9 -> 1, '99' -> 99). NaN/0/negative/unparseable -> 1 so
// dirty legacy data never bricks old presets.
export function titlePresetVersionOf(item) {
  if (!item || item.version === undefined || item.version === null) return 1;
  const n = Number(item.version);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

export function isFutureTitlePreset(item) {
  return titlePresetVersionOf(item) > TITLE_PRESET_VERSION;
}
