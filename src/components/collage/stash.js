// Collage overflow stash: real frame images that do not fit the current
// layout (e.g. 6 -> 4 panels) wait here and come back when a layout with
// more panels is applied. Entries are serialised fabric objects (original
// photo dataURLs included), so they must ride the IndexedDB autosave
// record -- localStorage blew its ~5.24M-char quota on exactly this data.
// autoSave.vue reads/writes this singleton; collage runtime owns the logic.
let stash = [];
let busy = false;

const isEntry = (e) =>
  !!(
    e &&
    typeof e === 'object' &&
    e.object &&
    typeof e.object === 'object' &&
    typeof e.object.src === 'string' &&
    e.object.src
  );

export function getStash() {
  return stash;
}

export function setStash(next) {
  stash = Array.isArray(next) ? next.filter(isEntry).slice(0, 6) : [];
  return stash;
}

export function clearStash() {
  stash = [];
}

// While a layout switch is enlivening stashed images the canvas is in a
// half-built state; autosave defers until the switch settles.
export function setCollageBusy(value) {
  busy = !!value;
}

export function isCollageBusy() {
  return busy;
}
