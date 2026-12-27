import { ref } from 'vue';
// Global shared gradient favorites: one localStorage key for effect panel,
// quickBar and right panel (本地用户 2026-12-22).
function loadFavs() {
  try {
    const v = JSON.parse(localStorage.getItem('kuaitu-grad-favs') || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) {
    void e;
    return [];
  }
}
export const gradFavs = ref(loadFavs());
export function saveGradFavs() {
  try {
    localStorage.setItem('kuaitu-grad-favs', JSON.stringify(gradFavs.value));
  } catch (e) {
    void e; // quota/unavailable storage must not crash the click handler
  }
  window.dispatchEvent(new CustomEvent('kuaitu-grad-favs-changed'));
}
export function addGradFav(grad) {
  const key = JSON.stringify(grad);
  if (gradFavs.value.some((f) => JSON.stringify(f) === key)) return;
  gradFavs.value.push(JSON.parse(key));
  saveGradFavs();
}
export function removeGradFav(i) {
  if (i < 0 || i >= gradFavs.value.length) return;
  gradFavs.value.splice(i, 1);
  saveGradFavs();
}
export function gradCss(f) {
  if (!f || !f.stops || !f.stops.length) return '#888';
  const pos = Array.isArray(f.positions) ? f.positions : null;
  const stops = f.stops.map((st, i) => {
    const p = pos && pos[i] !== undefined ? pos[i] : i / (f.stops.length - 1);
    return st + ' ' + Math.max(0, Math.min(1, Number(p) || 0)) * 100 + '%';
  });
  if (f.angle) return 'linear-gradient(' + Number(f.angle) + 'deg,' + stops.join(',') + ')';
  if (f.dir === 'radial') return 'radial-gradient(circle,' + stops.join(',') + ')';
  return (
    'linear-gradient(' + (f.dir === 'horizontal' ? '90deg' : '180deg') + ',' + stops.join(',') + ')'
  );
}
export function gradLabel(f) {
  if (!f) return '渐变';
  if (typeof f.name === 'string' && f.name) return f.name;
  const stops = Array.isArray(f.stops) ? f.stops : [];
  if (!stops.length) return '渐变';
  if (stops.length === 1) return stops[0];
  return stops[0] + '→' + stops[stops.length - 1];
}
export function gradTitle(f) {
  if (!f) return '';
  const name = gradLabel(f);
  const stops = Array.isArray(f.stops) ? f.stops.join(' → ') : '';
  return stops ? `${name}：${stops}` : name;
}
export function syncColors() {
  window.dispatchEvent(new CustomEvent('kuaitu-color-sync'));
}
