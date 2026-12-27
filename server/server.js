// 本地模板素材库服务：模拟 vue-fabric-editor 需要的 Strapi 接口，数据在 data.json，素材在 assets/
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 1337;
const ROOT = __dirname;
const EMPTY_DATA = { templTypes: [], templs: [], materialTypes: [], materials: [], fontStyleTypes: [], fontStyles: [], fonts: [] };
let data;
try { data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8')); }
catch (e) { data = JSON.parse(JSON.stringify(EMPTY_DATA)); }
function reloadData() {
  try { data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8')); } catch (e) {}
}
function saveData() {
  // Atomic write: same-dir temp file + fsync + rename (Windows EPERM/EBUSY retry),
  // so a crash or kill mid-write never truncates data.json.
  const file = path.join(ROOT, 'data.json');
  const tmp = file + '.tmp-' + process.pid;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(data));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      break;
    } catch (e) {
      if ((e.code === 'EPERM' || e.code === 'EBUSY') && attempt < 5) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        continue;
      }
      try { fs.unlinkSync(tmp); } catch (err) {}
      throw e;
    }
  }
}

const MIME = { '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.otf': 'font/otf', '.json': 'application/json' };

function imgAttr(url) {
  return { data: { attributes: { url, formats: { small: { url } } } } };
}
function itemAttr(item, withJson) {
  const a = { name: item.name, desc: item.desc || '', img: imgAttr(item.img) };
  // Title preset record version: expose as stored; legacy records have no
  // version field and the editor reads them as v1 (titlePresetVersion.js).
  if (item.version !== undefined) a.version = item.version;
  if (withJson) a.json = item.json;
  return a;
}
function paginate(list, q) {
  const page = parseInt(q.get('pagination[page]') || '1', 10);
  const pageSize = parseInt(q.get('pagination[pageSize]') || '25', 10);
  const total = list.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return { slice: list.slice((page - 1) * pageSize, page * pageSize),
           meta: { pagination: { page, pageSize, pageCount, total } } };
}
function filterList(list, q, typeKey) {
  let out = list;
  const typeEq = q.get(`filters[${typeKey}][$eq]`);
  const typeContains = q.get(`filters[${typeKey}][$contains]`);
  const nameContains = q.get('filters[name][$contains]') || q.get('filters[name][$containsi]');
  const typeIn = q.get(`filters[${typeKey}][$in]`);
  if (typeEq && !(typeKey === 'templ_type' && String(typeEq) === '20')) out = out.filter((i) => String(i.type) === String(typeEq)); // 短剧封面分类=全部模板
  if (typeContains) out = out.filter((i) => String(i.type) === String(typeContains));
  if (nameContains) out = out.filter((i) => i.name.toLowerCase().includes(nameContains.toLowerCase()));
  if (typeIn) out = out.filter((i) => typeIn.split(',').includes(String(i.type)));
  return out;
}
function send(res, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' });
  res.end(body);
}
function listResponse(res, list, q, typeKey, withJson) {
  const filtered = filterList(list, q, typeKey);
  const { slice, meta } = paginate(filtered, q);
  send(res, { data: slice.map((i) => ({ id: i.id, attributes: itemAttr(i, withJson) })), meta });
}
function typeResponse(res, types, q) {
  const { slice, meta } = paginate(types, q);
  send(res, { data: slice.map((t) => ({ id: t.id, attributes: { name: t.name, pinned: !!t.pinned } })), meta });
}


// Migrate old saved previews stored as dataURL into files (2026-12-21)
(function migratePreviews() {
  let changed = false;
  for (const key of ['templs', 'fontStyles', 'materials']) {
    for (const item of data[key] || []) {
      const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(item.img || '');
      if (m) {
        const dir = path.join(ROOT, 'assets', 'previews');
        fs.mkdirSync(dir, { recursive: true });
        const file = `saved-${key}-${item.id}.${m[1] === 'jpeg' ? 'jpg' : 'png'}`;
        fs.writeFileSync(path.join(dir, file), Buffer.from(m[2], 'base64'));
        item.img = '/uploads/previews/' + file;
        changed = true;
      }
    }
  }
  if (changed) saveData();
})();
const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' });
    return res.end();
  }
  reloadData();
  const u = new URL(req.url, 'http://localhost');
  const p = u.pathname;
  const q = u.searchParams;

  if (p.startsWith('/uploads/')) {
    const file = path.join(ROOT, 'assets', p.slice('/uploads/'.length));
    if (!path.resolve(file).startsWith(path.resolve(ROOT, 'assets') + path.sep) || !fs.existsSync(file)) {
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=86400' });
    return fs.createReadStream(file).pipe(res);
  }

  if (p === '/api/system-fonts') {
    const dirs = ['C:\\Windows\\Fonts', path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts')];
    const files = [];
    for (const dir of dirs) {
      try {
        for (const f of fs.readdirSync(dir)) {
          if (/\.(ttf|otf|ttc)$/i.test(f)) files.push(f);
        }
      } catch (e) {}
    }
    return send(res, { data: files, meta: { total: files.length } });
  }
  if (p.startsWith('/system-fonts/')) {
    const name = path.basename(decodeURIComponent(p.slice('/system-fonts/'.length)));
    const candidates = [
      path.join('C:\\Windows\\Fonts', name),
      path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts', name),
    ];
    const file = candidates.find((f) => fs.existsSync(f)) || candidates[0];
    if (name.includes('..') || !fs.existsSync(file)) {
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': 'font/ttf', 'Access-Control-Allow-Origin': '*' });
    return fs.createReadStream(file).pipe(res);
  }


  // Export-to-folder (本地用户 2026-12-23): editor POSTs {dir, filename,
  // dataBase64}; validate absolute dir + bare filename (no traversal),
  // create dir if missing, auto-number on clash, never overwrite.
  if (req.method === 'POST' && p === '/api/export-file') {
    // Only the editor origin may write files; other webpages calling
    // 127.0.0.1 cross-site always carry an Origin header and are refused.
    const origin = String(req.headers.origin || '');
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):3000$/.test(origin)) {
      res.writeHead(403, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'origin not allowed' }));
    }
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 96 * 1024 * 1024) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      const fail = (msg) => {
        res.writeHead(400, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: msg }));
      };
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
        const dir = String(body.dir || '').trim();
        if (!/^[a-zA-Z]:[\\/]/.test(dir) || dir.includes('\0')) return fail('导出路径必须是绝对路径，如 D:\\exports');
        const resolvedDir = path.resolve(dir);
        if (/^[a-zA-Z]:\\(windows|program files|program files \(x86\))(\\|$)/i.test(resolvedDir)) {
          return fail('不能导出到系统目录');
        }
        let filename = path.basename(String(body.filename || '').trim());
        filename = filename.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
        const ext = path.extname(filename).toLowerCase();
        const okExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif', '.svg', '.json'];
        if (!filename || !okExt.includes(ext)) return fail('文件名或扩展名不合法（仅图片/JSON）');
        if (!body.dataBase64 || typeof body.dataBase64 !== 'string') return fail('缺少文件数据');
        const buf = Buffer.from(body.dataBase64, 'base64');
        if (!buf.length) return fail('文件数据为空');
        fs.mkdirSync(resolvedDir, { recursive: true });
        let stem = filename.slice(0, filename.length - ext.length) || 'export';
        if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) stem = '_' + stem;
        let finalName = stem + ext;
        let n = 0;
        let full = path.join(resolvedDir, finalName);
        // Atomic create (wx): concurrent exports auto-number, never overwrite.
        for (;;) {
          try {
            fs.writeFileSync(full, buf, { flag: 'wx' });
            break;
          } catch (e) {
            if (!e || e.code !== 'EEXIST' || n > 999) throw e;
            n += 1;
            finalName = stem + ' (' + n + ')' + ext;
            full = path.join(resolvedDir, finalName);
          }
        }
        send(res, { data: { path: full, filename: finalName, renamed: n > 0, size: buf.length }, meta: {} });
      } catch (e) {
        fail(String((e && e.message) || e));
      }
    });
    return;
  }
  // Title category order + pin (phase4 Q11): body {order:[{id,pinned}]}
  // must be the complete id set with no duplicates; pinned categories are
  // stable-partitioned to the front; preset contents are never touched.
  if (req.method === 'POST' && p === '/api/font-style-types/order') {
    const origin = String(req.headers.origin || '');
    if (origin && !/^http:\/\/(localhost|127\.0\.0\.1):3000$/.test(origin)) {
      res.writeHead(403, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'origin not allowed' }));
    }
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      const fail = (code, msg) => {
        res.writeHead(code, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: msg }));
      };
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
        const order = body && body.order;
        const types = data.fontStyleTypes || [];
        if (!Array.isArray(order) || order.length !== types.length) {
          return fail(400, 'order 必须包含全部分类');
        }
        const byId = new Map(types.map((t) => [String(t.id), t]));
        const seen = new Set();
        const next = [];
        for (const entry of order) {
          if (!entry || typeof entry !== 'object') return fail(400, 'order 条目不合法');
          if (entry.pinned !== undefined && typeof entry.pinned !== 'boolean') {
            return fail(400, 'pinned 必须是布尔值');
          }
          const key = String(entry.id);
          if (!byId.has(key) || seen.has(key)) return fail(400, 'order 分类 id 缺失或重复');
          seen.add(key);
          next.push({ item: byId.get(key), pinned: !!entry.pinned });
        }
        const partitioned = [
          ...next.filter((n) => n.pinned),
          ...next.filter((n) => !n.pinned),
        ];
        data.fontStyleTypes = partitioned.map((n) => {
          if (n.pinned) n.item.pinned = true;
          else delete n.item.pinned;
          return n.item;
        });
        saveData();
        send(res, {
          data: { order: data.fontStyleTypes.map((t) => ({ id: t.id, pinned: !!t.pinned })) },
          meta: {},
        });
      } catch (e) {
        fail(400, String((e && e.message) || e));
      }
    });
    return;
  }
  const postMatch = p.match(/^\/api\/(templs|font-styles|materials)$/);
  if (req.method === 'POST' && postMatch) {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 30 * 1024 * 1024) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const item = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!item || !item.json) throw new Error('missing json');
        const kind = postMatch[1];
        const key = { templs: 'templs', 'font-styles': 'fontStyles', materials: 'materials' }[kind];
        const id = Math.max(0, ...data[key].map((i) => Number(i.id) || 0)) + 1;
        let json = item.json;
        let img = '/uploads/previews/font1.jpg';
        const writeDataUrl = (dataUrl, tag) => {
          const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || '');
          if (!m) return null;
          const dir = path.join(ROOT, 'assets', 'previews');
          fs.mkdirSync(dir, { recursive: true });
          const file = `saved-${tag}-${id}.${m[1] === 'jpeg' ? 'jpg' : 'png'}`;
          fs.writeFileSync(path.join(dir, file), Buffer.from(m[2], 'base64'));
          return '/uploads/previews/' + file;
        };
        if (kind === 'font-styles') {
          // Left panel expects a single fabric object (el.type), not {objects:[...]}
          if (json && Array.isArray(json.objects)) {
            json = json.objects.length === 1
              ? json.objects[0]
              : { type: 'group', version: '5.3.0', left: 0, top: 0, objects: json.objects };
          }
          json.left = 0;
          json.top = 0;
          if (!json.fontFamily) json.fontFamily = 'arial';
          img = writeDataUrl(item.img, 'title') || img;
        } else if (kind === 'materials') {
          const obj = json && Array.isArray(json.objects) ? json.objects[0] : null;
          const src = obj && obj.type === 'image' ? obj.src || '' : '';
          if (src.startsWith('/uploads/')) img = src;
          else if (src.startsWith('http://localhost:1337/uploads/')) img = src.slice('http://localhost:1337'.length);
          else img = writeDataUrl(src, 'material') || writeDataUrl(item.img, 'material') || img;
        } else {
          img = writeDataUrl(item.img, 'templ') || img;
        }
        let type = 20;
        if (kind === 'font-styles') {
          if (!data.fontStyleTypes.some((t) => Number(t.id) === 6)) data.fontStyleTypes.push({ id: 6, name: '我的标题' });
          type = 6;
        }
        if (kind === 'materials') {
          if (!data.materialTypes.some((t) => Number(t.id) === 4)) data.materialTypes.push({ id: 4, name: '我的素材' });
          type = 4;
        }
        const record = { id, name: String(item.name || '未命名').slice(0, 80), type, img, json };
        if (kind === 'font-styles') {
          // Title preset record version (2026-12-25): stamp on the record,
          // preserving a valid client-sent version so a future editor's
          // semantics are never silently downgraded; default 1. Future
          // migration: back up data.json first, write via saveData atomic
          // rename, roll back from backup on failure. Legacy records
          // without version stay untouched and read as v1.
          const v = Math.floor(Number(item.version));
          record.version = Number.isFinite(v) && v >= 1 ? v : 1;
        }
        data[key].push(record);
        saveData();
        send(res, { data: { id }, meta: {} });
      } catch (e) {
        res.writeHead(400, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: String(e && e.message || e) }));
      }
    });
    return;
  }
  const delMatch = p.match(/^\/api\/(templs|font-styles|materials)\/(\d+)$/);
  if (req.method === 'DELETE' && delMatch) {
    const key = { templs: 'templs', 'font-styles': 'fontStyles', materials: 'materials' }[delMatch[1]];
    const id = parseInt(delMatch[2], 10);
    const before = data[key].length;
    data[key] = data[key].filter((i) => i.id !== id);
    saveData();
    return send(res, { data: { id, deleted: before - data[key].length }, meta: {} });
  }
  const templMatch = p.match(/^\/api\/templs\/(\d+)$/);
  if (templMatch) {
    const item = data.templs.find((i) => i.id === parseInt(templMatch[1], 10));
    if (!item) { res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); return res.end('{}'); }
    return send(res, { data: { id: item.id, attributes: itemAttr(item, true) }, meta: {} });
  }

  switch (p) {
    case '/api/templ-types': return typeResponse(res, data.templTypes, q);
    case '/api/templs': return listResponse(res, data.templs, q, 'templ_type', true);
    case '/api/material-types': return typeResponse(res, data.materialTypes, q);
    case '/api/materials': return listResponse(res, data.materials, q, 'material_type', false);
    case '/api/font-style-types': return typeResponse(res, data.fontStyleTypes, q);
    case '/api/font-styles': return listResponse(res, data.fontStyles, q, 'font_style_type', true);
    case '/api/fonts': {
      const sysDirs = ['C:\\Windows\\Fonts', path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts')];
      const sysFonts = [];
      let sid = 10000;
      for (const dir of sysDirs) {
        try {
          for (const f of fs.readdirSync(dir)) {
            if (/\.(ttf|otf|ttc)$/i.test(f)) {
              sysFonts.push({ id: sid++, name: f.replace(/\.(ttf|otf|ttc)$/i, ''), type: 'cn', file: '/system-fonts/' + encodeURIComponent(f), img: '/uploads/previews/font1.jpg' });
            }
          }
        } catch (e) {}
      }
      const allFonts = [...data.fonts, ...sysFonts];
      const { slice, meta } = paginate(allFonts, q);
      return send(res, { data: slice.map((f) => ({ id: f.id, attributes: {
        name: f.name, type: f.type,
        file: { data: { attributes: { url: f.file } } },
        img: imgAttr(f.img) } })), meta });
    }
    case '/api/web-site':
      return send(res, { data: { id: 1, attributes: { name: '快图设计本地版', url: 'http://localhost:3000',
        logo: imgAttr('/uploads/previews/font1.jpg') } }, meta: {} });
    case '/api/fontborders':
    case '/api/sizes':
    case '/api/banners':
      return send(res, { data: [], meta: { pagination: { page: 1, pageSize: 25, pageCount: 1, total: 0 } } });
    default:
      res.writeHead(404, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'not found', path: p }));
  }
});

server.on('error', (e) => console.error('本地库启动失败', e.code, e.message));
server.listen(PORT, '127.0.0.1', () => {
  console.log(`本地模板素材库已启动: http://localhost:${PORT} 模板${data.templs.length} 字体样式${data.fontStyles.length} 素材${data.materials.length} 字体${data.fonts.length}`);
});
