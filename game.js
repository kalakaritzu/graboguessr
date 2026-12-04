const GRABO_CENTER = [57.8272, 12.2916];
const ROUNDS = Math.min(5, SPOTS.length);
const MAX_POINTS = 1000;
const SCORE_SCALE_KM = 0.4;   // smaller = stricter. ~780pts at 100m, ~290 at 500m, ~80 at 1km
const PERFECT_KM = 0.02;      // within 20m counts as perfect (phone GPS error)

let round = 0, score = 0, order = [];
let guessMarker = null, actualMarker = null, line = null;
let guessLatLng = null;
let map = null;
let locked = false; // true after guessing, until next round

const $ = (id) => document.getElementById(id);
const sheet = $('map-sheet');

/* ---------- storage (safe) ---------- */
function getBest() { try { return parseInt(localStorage.getItem('graboBest') || '0', 10); } catch (e) { return 0; } }
function setBest(v) { try { localStorage.setItem('graboBest', String(v)); } catch (e) {} }

/* ---------- map ---------- */
function pinIcon(kind) {
  return L.divIcon({ className: '', html: `<div class="pin ${kind}"></div>`, iconSize: [28, 28], iconAnchor: [14, 28] });
}

function initMap() {
  map = L.map('map', { zoomControl: true, tap: true, tapTolerance: 20 }).setView(GRABO_CENTER, 14);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);

  map.on('click', (e) => {
    if (locked || !sheet.classList.contains('expanded')) return;
    placeGuess(e.latlng);
  });
}

function placeGuess(latlng) {
  guessLatLng = latlng;
  if (!guessMarker) {
    guessMarker = L.marker(latlng, { icon: pinIcon('guess'), draggable: true }).addTo(map);
    guessMarker.on('dragend', () => { guessLatLng = guessMarker.getLatLng(); });
  } else {
    guessMarker.setLatLng(latlng);
  }
  const b = $('guess-btn');
  b.disabled = false;
  b.textContent = 'Guess';
}

function resetGuessButton() {
  const b = $('guess-btn');
  b.disabled = true;
  b.textContent = 'Tap the map to place your pin';
}

function setSheet(state) {
  sheet.classList.remove('collapsed', 'expanded', 'result');
  sheet.classList.add(state);
  // let the CSS transition finish, then fix Leaflet's size
  setTimeout(() => map && map.invalidateSize(), 280);
}

/* ---------- helpers ---------- */
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function calcPoints(distKm) {
  if (distKm <= PERFECT_KM) return MAX_POINTS;
  return Math.round(MAX_POINTS * Math.exp(-distKm / SCORE_SCALE_KM));
}

function fmtDist(km) {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(2)} km`;
}

function renderDots() {
  $('dots').innerHTML = Array.from({ length: ROUNDS }, (_, i) =>
    `<i class="${i < round ? 'done' : i === round ? 'current' : ''}"></i>`).join('');
}

function bestLine() {
  const best = getBest();
  return best ? `Best score: ${best} / ${ROUNDS * MAX_POINTS}` : '';
}

/* ---------- game flow ---------- */
function startGame() {
  score = 0; round = 0;
  order = shuffle([...Array(SPOTS.length).keys()]).slice(0, ROUNDS);
  $('start-modal').classList.add('hidden');
  $('end-modal').classList.add('hidden');
  if (!map) initMap();
  loadRound();
}

function loadRound() {
  locked = false;
  guessLatLng = null;
  [guessMarker, actualMarker, line].forEach((l) => l && map.removeLayer(l));
  guessMarker = actualMarker = line = null;
  resetGuessButton();
  setSheet('collapsed');
  map.setView(GRABO_CENTER, 14);

  const spot = SPOTS[order[round]];
  $('photo').src = spot.photo;
  resetZoom();
  $('round-info').textContent = `${round + 1}/${ROUNDS}`;
  $('score-info').textContent = `${score} pts`;
  renderDots();

  const hint = $('photo-hint');
  hint.classList.remove('fade');
  setTimeout(() => hint.classList.add('fade'), round === 0 ? 4000 : 1500);

  // preload next photo
  if (round + 1 < ROUNDS) new Image().src = SPOTS[order[round + 1]].photo;
}

function makeGuess() {
  if (locked || !guessLatLng) return;
  locked = true;
  if (navigator.vibrate) navigator.vibrate(30);

  const spot = SPOTS[order[round]];
  const dist = haversine(guessLatLng.lat, guessLatLng.lng, spot.lat, spot.lng);
  const points = calcPoints(dist);
  score += points;

  guessMarker.dragging.disable();
  actualMarker = L.marker([spot.lat, spot.lng], { icon: pinIcon('actual') }).addTo(map);
  line = L.polyline([guessLatLng, [spot.lat, spot.lng]], { color: '#e74c3c', weight: 4, dashArray: '8 8' }).addTo(map);

  setSheet('result');
  setTimeout(() => map.fitBounds(line.getBounds(), { padding: [70, 70], paddingBottomRight: [70, 220], maxZoom: 18 }), 300);

  $('result-title').textContent = dist <= PERFECT_KM ? '🎯 Spot on!' : 'Your guess was';
  $('result-distance').textContent = dist <= PERFECT_KM ? fmtDist(dist) : `${fmtDist(dist)} away`;
  $('score-info').textContent = `${score} pts`;
  $('next-btn').textContent = round + 1 >= ROUNDS ? 'See results' : 'Next round';

  // animate points + bar
  const fill = $('result-fill');
  fill.style.transition = 'none'; fill.style.width = '0%';
  void fill.offsetWidth;
  fill.style.transition = 'width 1s ease';
  fill.style.width = (points / MAX_POINTS * 100) + '%';
  const t0 = performance.now();
  (function tick(t) {
    const p = Math.min(1, (t - t0) / 1000);
    $('result-points').textContent = `+${Math.round(points * p)} pts`;
    if (p < 1) requestAnimationFrame(tick);
  })(t0);
}

function nextRound() {
  round++;
  if (round >= ROUNDS) return endGame();
  loadRound();
}

function endGame() {
  const best = getBest();
  const isNew = score > best;
  if (isNew) setBest(score);
  const pct = score / (ROUNDS * MAX_POINTS);
  $('final-score').textContent = `${score} / ${ROUNDS * MAX_POINTS}`;
  $('final-rating').textContent =
    pct > 0.85 ? '🏆 Gråbo legend' : pct > 0.6 ? '🚲 Local' : pct > 0.3 ? '🙂 Getting to know the place' : '🧭 Tourist';
  $('best-line-end').textContent = isNew && best ? '🎉 New best score!' : bestLine();
  $('end-modal').classList.remove('hidden');
  setSheet('collapsed');
}

/* ---------- photo pinch / pan / double-tap zoom ---------- */
const photoView = $('photo-view');
const photoEl = $('photo');
let zs = 1, zx = 0, zy = 0;
const ptrs = new Map();
let startDist = 0, startScale = 1, lastTap = 0;

function applyZoom() {
  const w = photoView.clientWidth, h = photoView.clientHeight;
  zs = Math.min(6, Math.max(1, zs));
  // keep image covering the view when zoomed
  zx = Math.min(0, Math.max(w - w * zs, zx));
  zy = Math.min(0, Math.max(h - h * zs, zy));
  if (zs === 1) { zx = 0; zy = 0; }
  photoEl.style.transform = `translate(${zx}px, ${zy}px) scale(${zs})`;
}
function resetZoom() { zs = 1; zx = 0; zy = 0; applyZoom(); }

function zoomAt(cx, cy, newScale) {
  const ratio = newScale / zs;
  zx = cx - (cx - zx) * ratio;
  zy = cy - (cy - zy) * ratio;
  zs = newScale;
  applyZoom();
}

photoView.addEventListener('pointerdown', (e) => {
  photoView.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    startDist = Math.hypot(a.x - b.x, a.y - b.y);
    startScale = zs;
  }
  if (ptrs.size === 1) {
    const now = Date.now();
    if (now - lastTap < 300) {
      zs > 1 ? resetZoom() : zoomAt(e.clientX, e.clientY, 2.5);
    }
    lastTap = now;
  }
});

photoView.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = ptrs.get(e.pointerId);
  const cur = { x: e.clientX, y: e.clientY };
  if (ptrs.size === 1 && zs > 1) {
    zx += cur.x - prev.x; zy += cur.y - prev.y;
    applyZoom();
  } else if (ptrs.size === 2) {
    ptrs.set(e.pointerId, cur);
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, startScale * d / startDist);
    return;
  }
  ptrs.set(e.pointerId, cur);
});

['pointerup', 'pointercancel'].forEach((ev) =>
  photoView.addEventListener(ev, (e) => ptrs.delete(e.pointerId)));

photoView.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, zs * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
}, { passive: false });

window.addEventListener('resize', () => { applyZoom(); map && map.invalidateSize(); });

/* ---------- buttons ---------- */
$('start-btn').addEventListener('click', startGame);
$('restart-btn').addEventListener('click', startGame);
$('guess-btn').addEventListener('click', makeGuess);
$('next-btn').addEventListener('click', nextRound);
$('map-tap').addEventListener('click', () => setSheet('expanded'));
$('map-close').addEventListener('click', () => setSheet('collapsed'));

$('best-line').textContent = bestLine();

if (SPOTS.length === 0) {
  document.querySelector('#start-modal .box p').textContent =
    'No photo spots added yet. Add photos and run build_spots.py (or edit spots.js).';
  $('start-btn').disabled = true;
}
