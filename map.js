const canvas = document.querySelector('#view');
const ctx = canvas.getContext('2d', { alpha: false });
const coords = document.querySelector('#coords');
const status = document.querySelector('#status');
const plus = document.querySelector('#plus');
const minus = document.querySelector('#minus');
const fit = document.querySelector('#fit');
const pointers = new Map();
const cache = new Map();
const background = '#151a24';
const maxScale = 5;
let map, known, width, height, ratio, minScale;
let scale = 0, center = [0, 0], frame = 0;

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
function redraw() {
  if (!frame) frame = requestAnimationFrame(draw);
}
function tile(level, x, z) {
  const name = x + '_' + z;
  if (!known[level].has(name)) return null;
  const key = level + '/' + name;
  let entry = cache.get(key);
  if (entry) {
    cache.delete(key);
    cache.set(key, entry);
    return entry.ready ? entry.image : null;
  }
  const image = new Image();
  entry = { image, ready: false };
  cache.set(key, entry);
  image.onload = () => { entry.ready = true; redraw(); };
  image.onerror = () => { entry.ready = false; };
  image.src = './tiles/' + key + '.avif';
  return null;
}
function layer(level, left, top) {
  const blocks = map.tileSize * 2 ** level;
  const x0 = Math.max(0, Math.floor(left / blocks));
  const z0 = Math.max(0, Math.floor(top / blocks));
  const x1 = Math.min(Math.ceil(map.width / blocks), Math.ceil((left + width / scale) / blocks));
  const z1 = Math.min(Math.ceil(map.height / blocks), Math.ceil((top + height / scale) / blocks));
  for (let z = z0; z < z1; z++) {
    for (let x = x0; x < x1; x++) {
      const image = tile(level, x, z);
      if (!image) continue;
      const sx = Math.round((x * blocks - left) * scale * ratio) / ratio;
      const sz = Math.round((z * blocks - top) * scale * ratio) / ratio;
      const ex = Math.round(((x + 1) * blocks - left) * scale * ratio) / ratio;
      const ez = Math.round(((z + 1) * blocks - top) * scale * ratio) / ratio;
      ctx.drawImage(image, sx, sz, ex - sx, ez - sz);
    }
  }
}
function draw() {
  frame = 0;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  if (!map || !scale) return;
  const left = center[0] - width / (2 * scale);
  const top = center[1] - height / (2 * scale);
  const level = clamp(Math.floor(Math.log2(1 / (scale * ratio))), 0, known.length - 1);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-left * scale, -top * scale, map.width * scale, map.height * scale);
  ctx.clip();
  ctx.imageSmoothingEnabled = scale * ratio < 1;
  const overview = known.length - 1;
  layer(overview, left, top);
  if (level + 1 < overview) layer(level + 1, left, top);
  if (level < overview) layer(level, left, top);
  ctx.restore();
  while (cache.size > 220) cache.delete(cache.keys().next().value);
  coords.textContent = 'X ' + Math.round(center[0] + map.origin[0]) + '   Z ' + Math.round(center[1] + map.origin[1]);
  plus.disabled = scale >= maxScale;
  minus.disabled = scale <= minScale;
}
function boundCenter() {
  const limits = [map.width, map.height];
  center = center.map((value, i) => clamp(value, 0, limits[i]));
}
function fitMap() {
  scale = minScale;
  center = [map.width / 2, map.height / 2];
  redraw();
}
function resize() {
  const rect = canvas.getBoundingClientRect();
  const wasFit = scale === minScale || !scale;
  width = rect.width;
  height = rect.height;
  ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  if (!map) return;
  minScale = Math.min(width / map.width, height / map.height) * .94;
  if (wasFit || scale < minScale) fitMap();
  else redraw();
}
function zoom(factor, x = width / 2, y = height / 2) {
  if (!map) return;
  const next = clamp(scale * factor, minScale, maxScale);
  center[0] += (x - width / 2) * (1 / scale - 1 / next);
  center[1] += (y - height / 2) * (1 / scale - 1 / next);
  scale = next;
  boundCenter();
  redraw();
}
function pan(dx, dz) {
  center[0] -= dx / scale;
  center[1] -= dz / scale;
  boundCenter();
  redraw();
}
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  zoom(Math.exp(-clamp(event.deltaY, -120, 120) * .006), event.offsetX, event.offsetY);
}, { passive: false });
canvas.addEventListener('dblclick', event => zoom(2, event.offsetX, event.offsetY));
canvas.addEventListener('pointerdown', event => {
  if (map && (event.pointerType !== 'mouse' || event.button === 0)) {
    pointers.set(event.pointerId, [event.offsetX, event.offsetY]);
    canvas.setPointerCapture(event.pointerId);
  }
});
canvas.addEventListener('pointermove', event => {
  const old = pointers.get(event.pointerId);
  if (!old) return;
  const now = [event.offsetX, event.offsetY];
  pointers.set(event.pointerId, now);
  if (pointers.size === 1) {
    pan(now[0] - old[0], now[1] - old[1]);
  } else if (pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
    const prev = Math.hypot(old[0] - other[0], old[1] - other[1]);
    const next = Math.hypot(now[0] - other[0], now[1] - other[1]);
    pan((now[0] - old[0]) / 2, (now[1] - old[1]) / 2);
    if (prev > 0) zoom(next / prev, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
  }
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(event, e => pointers.delete(e.pointerId));
}
canvas.addEventListener('keydown', event => {
  if (!map) return;
  const actions = {
    '+': () => zoom(2), '=': () => zoom(2), '-': () => zoom(.5), '0': fitMap,
    ArrowLeft: () => pan(90, 0), ArrowRight: () => pan(-90, 0),
    ArrowUp: () => pan(0, 90), ArrowDown: () => pan(0, -90)
  };
  if (actions[event.key]) {
    event.preventDefault();
    actions[event.key]();
  }
});
plus.onclick = () => zoom(2);
minus.onclick = () => zoom(.5);
fit.onclick = () => { if (map) fitMap(); };
new ResizeObserver(resize).observe(canvas);
try {
  const response = await fetch('./map.json');
  if (!response.ok) throw new Error('Map data unavailable');
  map = await response.json();
  known = map.levels.map(level => new Set(level));
  resize();
  status.hidden = true;
} catch {
  status.textContent = 'Не удалось открыть карту. Попробуй обновить страницу.';
}
