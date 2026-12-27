// 标题模板（titleTemplate）纯函数模块：不依赖 vue / fabric / DOM，可在 node 直接单测。
// 数据挂在 obj.extension.titleTemplate 上：
// {
//   v: 1,
//   enabled: true,
//   lines: [
//     {
//       tailN: 0, // 行尾连续 N 个字作为固定“尾部”，换字/变长时保持尾部样式不串位
//       slots: [
//         { fill?, sizeRatio?, fontWeight?, extra? }, // 逐字槽位，只记录真实存在的样式字段
//       ],
//     },
//   ],
//   gradientRule?: {
//     dir, spread, // 保留原值
//     lines: [ [ { offsetInLine, color } ] ], // 每行的渐变 stop 在行内的归一化偏移
//   },
//   locks: { 'line:char': true }, // 锁定位置：换字时保留原位置样式，不被模板覆盖
// }
// 槽位是“按位置”映射而不是按字符身份映射：换字后样式跟随位置，行尾 tailN 个字固定贴住行尾。
// 映射规则：
// - 长度等于槽位数：一一对应。
// - 变长：头部槽位按位固定，中间多出来的字沿用头部最后一个槽位，尾部 tailN 个字贴住行尾。
// - 变短：至少保留第一个槽位，其余按 round(i*(T-1)/(L-1)) 均匀抽稀。
// - 文本行数变化：多出的行继承模板最后一行，少的行按前 N 行使用。
// 对象级 fill 永远不写入槽位：它可能只是 gradientOverlay 的同步副本，写进逐字槽位会把整行渐变
// 变成逐字渐变，改变画面；槽位只记录 styles 里真实存在的逐字 fill。
// 其余逐字样式键（fontFamily/underline/deltaY 等）深拷贝进 slot.extra，apply 时先铺 extra
// 再由 fill/sizeRatio/fontWeight 覆盖，保证整表 dump 的 extra 键不丢失；没有其余键时不写 extra。
// 序列化逐字样式兼容两种形态：
// - 运行时对象：{ line: { char: style } }
// - fabric 序列化区间：[{ start, end, style }]，start/end 是跨行的字形平铺下标（end 不含），
//   换行符不占下标（与 fabric stylesToArray / stylesFromArray 一致）。

const ROUND_EPSILON = 1e-9;

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

function cloneValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.toObject === 'function') return cloneValue(value.toObject());
  if (Array.isArray(value)) return value.map(cloneValue);
  const out = {};
  Object.keys(value).forEach((key) => {
    out[key] = cloneValue(value[key]);
  });
  return out;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) return false;
  }
  return true;
}

function splitChars(line) {
  return Array.from(line);
}

function readStyles(obj, text) {
  const styles = obj && obj.styles;
  const lineStrings = String(text == null ? '' : text).split('\n');
  const out = {};
  if (!styles || typeof styles !== 'object') return out;

  if (Array.isArray(styles)) {
    // 区间形态：字形平铺下标只累计每行字形数，不把换行符算进去。
    const positions = [];
    lineStrings.forEach((line, lineIndex) => {
      splitChars(line).forEach((_, charIndex) => {
        positions.push([lineIndex, charIndex]);
      });
    });
    styles.forEach((range) => {
      if (!range || typeof range !== 'object') return;
      const style = range.style;
      if (!style || typeof style !== 'object') return;
      const start = Number(range.start);
      const end = Number(range.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return;
      const from = Math.max(0, Math.floor(start));
      const to = Math.min(positions.length, Math.floor(end));
      for (let flatIndex = from; flatIndex < to; flatIndex++) {
        const pos = positions[flatIndex];
        if (!pos) continue;
        const [lineIndex, charIndex] = pos;
        if (!out[lineIndex]) out[lineIndex] = {};
        out[lineIndex][charIndex] = style;
      }
    });
    return out;
  }

  Object.keys(styles).forEach((lineKey) => {
    const lineIndex = Number(lineKey);
    if (!Number.isFinite(lineIndex) || lineIndex < 0) return;
    const lineStyles = styles[lineKey];
    if (!lineStyles || typeof lineStyles !== 'object') return;
    Object.keys(lineStyles).forEach((charKey) => {
      const charIndex = Number(charKey);
      if (!Number.isFinite(charIndex) || charIndex < 0) return;
      const style = lineStyles[charKey];
      if (!style || typeof style !== 'object') return;
      if (!out[lineIndex]) out[lineIndex] = {};
      out[lineIndex][charIndex] = style;
    });
  });
  return out;
}

function slotFromStyle(style, baseFontSize) {
  const slot = {};
  if (!style || typeof style !== 'object') return slot;
  if (style.fill !== undefined) {
    slot.fill = cloneValue(style.fill);
  }
  if (style.fontSize !== undefined && Number.isFinite(Number(style.fontSize))) {
    const fontSize = Number(style.fontSize);
    if (Number.isFinite(baseFontSize) && baseFontSize > 0) {
      slot.sizeRatio = fontSize / baseFontSize;
    }
  }
  if (style.fontWeight !== undefined) {
    slot.fontWeight = cloneValue(style.fontWeight);
  }
  const extra = {};
  let hasExtra = false;
  Object.keys(style).forEach((key) => {
    if (key === 'fill' || key === 'fontSize' || key === 'fontWeight') return;
    extra[key] = cloneValue(style[key]);
    hasExtra = true;
  });
  if (hasExtra) slot.extra = extra;
  return slot;
}

function withinRatio(values, maxRatio) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  if (!(min > 0)) return max === min;
  return max / min <= maxRatio + ROUND_EPSILON;
}

function sizeGroupOk(ratios, tailN) {
  const total = ratios.length;
  const head = ratios.slice(0, total - tailN);
  const tail = ratios.slice(total - tailN);
  if (!head.length || !tail.length) return false;
  const headMax = Math.max(...head);
  const tailMin = Math.min(...tail);
  if (!(tailMin >= 1.08 * headMax - ROUND_EPSILON)) return false;
  return withinRatio(head, 1.15) && withinRatio(tail, 1.02);
}

function colorGroupOk(fills, tailN) {
  const total = fills.length;
  const head = fills.slice(0, total - tailN);
  const tail = fills.slice(total - tailN);
  if (!head.length || !tail.length) return false;
  const allEqual = (arr) => arr.every((value) => deepEqual(value, arr[0]));
  if (!allEqual(head) || !allEqual(tail)) return false;
  return !deepEqual(head[0], tail[0]);
}

function detectTailN(slots) {
  const total = slots.length;
  if (total <= 1) return 0;
  const ratios = slots.map((slot) => {
    const ratio = slot && typeof slot.sizeRatio === 'number' ? slot.sizeRatio : 1;
    return Number.isFinite(ratio) ? ratio : 1;
  });
  const fills = slots.map((slot) => (slot && slot.fill !== undefined ? slot.fill : undefined));
  const both = [];
  const either = [];
  for (let tailN = 1; tailN < total; tailN++) {
    const sizeOk = sizeGroupOk(ratios, tailN);
    const colorOk = colorGroupOk(fills, tailN);
    if (sizeOk || colorOk) either.push(tailN);
    if (sizeOk && colorOk) both.push(tailN);
  }
  const pool = both.length ? both : either;
  return pool.length ? Math.max(...pool) : 0;
}

function findGradientOverlay(obj) {
  const extension = obj && obj.extension;
  const stack = extension && Array.isArray(extension.effectStack) ? extension.effectStack : null;
  if (!stack) return null;
  for (let i = 0; i < stack.length; i++) {
    const effect = stack[i];
    if (effect && effect.type === 'gradientOverlay') return effect;
  }
  return null;
}

function isVerticalGradient(gradient) {
  if (!gradient || typeof gradient !== 'object') return false;
  if (gradient.angle) return false;
  if (gradient.dir === 'horizontal' || gradient.dir === 'radial') return false;
  return (
    gradient.dir === 'vertical' ||
    gradient.dir === undefined ||
    gradient.dir === null ||
    gradient.dir === ''
  );
}

function extractGradientRule(obj, lineCount) {
  const effect = findGradientOverlay(obj);
  if (!effect || effect.enabled === false) return null;
  const gradient = effect.gradient;
  if (!isVerticalGradient(gradient)) return null;
  const stops = gradient.stops;
  const positions = gradient.positions;
  if (!Array.isArray(stops) || !Array.isArray(positions)) return null;
  if (stops.length < 2 || positions.length !== stops.length) return null;
  if (!stops.every((color) => typeof color === 'string')) return null;
  if (!positions.every((position) => Number.isFinite(Number(position)))) return null;

  const total = Math.max(1, lineCount);
  const lines = [];
  for (let i = 0; i < total; i++) lines.push([]);
  for (let i = 0; i < stops.length; i++) {
    let position = Number(positions[i]);
    if (position < 0) position = 0;
    if (position > 1) position = 1;
    let lineIndex = Math.floor(position * total);
    if (lineIndex >= total) lineIndex = total - 1;
    if (lineIndex < 0) lineIndex = 0;
    const offsetInLine = round6(position * total - lineIndex);
    lines[lineIndex].push({ offsetInLine, color: stops[i] });
  }
  return { dir: gradient.dir, spread: gradient.spread, lines };
}

export function getTitleTemplate(obj) {
  const template = obj && obj.extension && obj.extension.titleTemplate;
  if (!template || typeof template !== 'object') return null;
  if (template.v !== 1 || !Array.isArray(template.lines)) return null;
  return template;
}

export function extractTitleTemplate(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const text = obj.text;
  if (typeof text !== 'string' || text === '') return null;

  const lineStrings = text.split('\n');
  const styles = readStyles(obj, text);
  const baseFontSize = Number(obj.fontSize);
  const lines = lineStrings.map((lineString, lineIndex) => {
    const chars = splitChars(lineString);
    const lineStyles = styles[lineIndex] || {};
    const slots = chars.map((_, charIndex) => slotFromStyle(lineStyles[charIndex], baseFontSize));
    return { tailN: detectTailN(slots), slots };
  });

  const template = { v: 1, enabled: true, lines, locks: {} };
  const gradientRule = extractGradientRule(obj, lineStrings.length);
  if (gradientRule) template.gradientRule = gradientRule;
  return template;
}

export function stampTitleTemplate(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const template = extractTitleTemplate(obj);
  if (!template) return null;
  if (!obj.extension || typeof obj.extension !== 'object') obj.extension = {};
  obj.extension.titleTemplate = template;
  return template;
}

export function mapLineSlots(templateLine, targetLen) {
  const length = Math.max(0, Math.floor(Number(targetLen) || 0));
  const slots = templateLine && Array.isArray(templateLine.slots) ? templateLine.slots : [];
  const total = slots.length;
  if (length === 0) return [];
  if (total === 0) return new Array(length).fill(-1);
  if (length === total) {
    const result = [];
    for (let i = 0; i < total; i++) result.push(i);
    return result;
  }
  if (length > total) {
    const rawTail = Number(templateLine && templateLine.tailN);
    const tailN = Math.max(
      0,
      Math.min(total - 1, Number.isFinite(rawTail) ? Math.floor(rawTail) : 0)
    );
    const headCount = total - tailN;
    const result = [];
    for (let i = 0; i < length; i++) {
      if (i < headCount) {
        result.push(i);
      } else if (i >= length - tailN) {
        result.push(total - (length - i));
      } else {
        result.push(headCount - 1);
      }
    }
    return result;
  }
  if (length === 1) return [0];
  const result = [];
  for (let i = 0; i < length; i++) {
    result.push(Math.round((i * (total - 1)) / (length - 1)));
  }
  return result;
}

function buildStyleFromSlot(slot, baseFontSize) {
  const style = {};
  if (!slot || typeof slot !== 'object') return style;
  if (slot.extra && typeof slot.extra === 'object' && !Array.isArray(slot.extra)) {
    Object.keys(slot.extra).forEach((key) => {
      style[key] = cloneValue(slot.extra[key]);
    });
  }
  if (slot.fill !== undefined) {
    style.fill = cloneValue(slot.fill);
  }
  if (slot.sizeRatio !== undefined) {
    const ratio = Number(slot.sizeRatio);
    const fontSize = Math.round(ratio * baseFontSize * 100) / 100;
    if (Number.isFinite(fontSize)) style.fontSize = fontSize;
  }
  if (slot.fontWeight !== undefined) {
    style.fontWeight = cloneValue(slot.fontWeight);
  }
  return style;
}

function hasStyleFields(style) {
  return Object.keys(style).length > 0;
}

function applyGradientRule(obj, template, lineCount) {
  const rule = template.gradientRule;
  if (!rule || typeof rule !== 'object' || !Array.isArray(rule.lines) || !rule.lines.length) {
    return;
  }
  const effect = findGradientOverlay(obj);
  if (!effect || effect.enabled === false) return;
  const gradient = effect.gradient;
  if (!gradient || typeof gradient !== 'object') return;

  const total = Math.max(1, lineCount);
  const stops = [];
  const positions = [];
  for (let lineIndex = 0; lineIndex < total; lineIndex++) {
    const segment = rule.lines[Math.min(lineIndex, rule.lines.length - 1)];
    if (!Array.isArray(segment)) continue;
    for (let i = 0; i < segment.length; i++) {
      const item = segment[i];
      if (!item) continue;
      const offset = Number(item.offsetInLine);
      const position = round6((lineIndex + (Number.isFinite(offset) ? offset : 0)) / total);
      stops.push(item.color);
      positions.push(position);
    }
  }
  gradient.stops = stops;
  gradient.positions = positions;

  const fill = obj.fill;
  if (fill && typeof fill === 'object' && Array.isArray(fill.colorStops)) {
    fill.colorStops = positions.map((offset, index) => ({
      offset,
      color: stops[index],
    }));
  }
}

export function applyTitleTemplate(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const template = getTitleTemplate(obj);
  if (!template || template.enabled === false) return false;
  const lines = template.lines;
  if (!lines.length) return false;

  const text = typeof obj.text === 'string' ? obj.text : '';
  const lineStrings = text.split('\n');
  const oldStyles = readStyles(obj, text);
  const locks = template.locks && typeof template.locks === 'object' ? template.locks : {};
  const baseFontSize = Number(obj.fontSize);
  const newStyles = {};

  lineStrings.forEach((lineString, lineIndex) => {
    const chars = splitChars(lineString);
    const templateLine = lines[Math.min(lineIndex, lines.length - 1)];
    const slotIndexes = mapLineSlots(templateLine, chars.length);
    const slots = Array.isArray(templateLine && templateLine.slots) ? templateLine.slots : [];
    const oldLine = oldStyles[lineIndex] || {};
    for (let charIndex = 0; charIndex < chars.length; charIndex++) {
      if (locks[`${lineIndex}:${charIndex}`]) {
        const oldStyle = oldLine[charIndex];
        if (oldStyle && typeof oldStyle === 'object') {
          if (!newStyles[lineIndex]) newStyles[lineIndex] = {};
          newStyles[lineIndex][charIndex] = cloneValue(oldStyle);
        }
        continue;
      }
      const slotIndex = slotIndexes[charIndex];
      if (slotIndex === undefined || slotIndex < 0) continue;
      const slot = slots[slotIndex];
      if (!slot || typeof slot !== 'object') continue;
      const style = buildStyleFromSlot(slot, baseFontSize);
      if (!hasStyleFields(style)) continue;
      if (!newStyles[lineIndex]) newStyles[lineIndex] = {};
      newStyles[lineIndex][charIndex] = style;
    }
  });

  obj.styles = newStyles;
  applyGradientRule(obj, template, lineStrings.length);

  obj.dirty = true;
  obj.__fxCache = undefined;
  obj.__fxCache2 = undefined;
  obj.__fxBrokenKey = undefined;
  return true;
}

export function lockTitleTemplateChar(obj, line, char) {
  const template = getTitleTemplate(obj);
  if (!template) return false;
  const lineIndex = Number(line);
  const charIndex = Number(char);
  if (!Number.isFinite(lineIndex) || !Number.isFinite(charIndex)) return false;
  if (!template.locks || typeof template.locks !== 'object') template.locks = {};
  template.locks[`${lineIndex}:${charIndex}`] = true;
  return true;
}

export function clearTitleTemplateLocks(obj) {
  const template = getTitleTemplate(obj);
  if (!template) return 0;
  const locks = template.locks && typeof template.locks === 'object' ? template.locks : {};
  const count = Object.keys(locks).filter((key) => locks[key]).length;
  template.locks = {};
  return count;
}

export function titleTemplateLockCount(obj) {
  const template = getTitleTemplate(obj);
  if (!template) return 0;
  const locks = template.locks && typeof template.locks === 'object' ? template.locks : {};
  return Object.keys(locks).filter((key) => locks[key]).length;
}

export function markTitleTemplateApplied(obj) {
  if (obj && typeof obj === 'object') {
    obj.__titleTemplateSig = obj.text;
  }
  return obj;
}

export function installTitleTemplate(canvas, opts) {
  const handler = (event, force) => {
    const obj = event && event.target;
    if (!obj) return;
    const template = getTitleTemplate(obj);
    if (!template || template.enabled === false) return;
    if (obj.__titleTemplateApplying) return;
    if (!force && obj.__titleTemplateSig === obj.text) return;

    obj.__titleTemplateSig = obj.text;
    obj.__titleTemplateApplying = true;
    try {
      const applied = applyTitleTemplate(obj);
      if (applied) {
        if (opts && typeof opts.onApplied === 'function') opts.onApplied(obj);
        if (canvas && typeof canvas.requestRenderAll === 'function') canvas.requestRenderAll();
      }
    } finally {
      obj.__titleTemplateApplying = false;
    }
  };

  if (canvas && typeof canvas.on === 'function') {
    canvas.on('text:changed', handler);
  }

  return function disposeTitleTemplate() {
    if (canvas && typeof canvas.off === 'function') {
      canvas.off('text:changed', handler);
    }
  };
}
