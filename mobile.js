// mobile.js - touch/phone helpers for GråboGuessr.
//
// Purely additive: it never edits game.js / multiplayer.js, it only adds UI
// next to them (tap-to-open map, pinch-zoom on the photo, draggable pin, a
// better map framing after a guess). If anything here fails, the normal game
// still works. Delete this file + mobile.css to go back.

(function () {
  'use strict';

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function safe(fn) { try { return fn(); } catch (e) { return undefined; } }

  // ---------------------------------------------------------------------
  // Pinch / drag / double-tap zoom on the photo (touch only - desktop keeps
  // its own mouse-wheel zoom from game.js).
  // ---------------------------------------------------------------------
  function setupTouchZoom(panel, img) {
    let s = 1, tx = 0, ty = 0;
    const pts = new Map();
    let prevDist = 0, prevMid = null;
    let lastTapTime = 0, lastTapX = 0, lastTapY = 0, tapMoved = false;

    function apply() {
      const r = panel.getBoundingClientRect();
      const mx = (s - 1) * r.width / 2;
      const my = (s - 1) * r.height / 2;
      tx = clamp(tx, -mx, mx);
      ty = clamp(ty, -my, my);
      if (s <= 1.001) { s = 1; tx = 0; ty = 0; }
      img.style.transformOrigin = '50% 50%';
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    }
    function reset() { s = 1; tx = 0; ty = 0; apply(); }

    // Zoom to scale ns, keeping the screen point (px, py) fixed under the fingers.
    function zoomAbout(px, py, ns) {
      const r = panel.getBoundingClientRect();
      const cx = px - r.left - r.width / 2;
      const cy = py - r.top - r.height / 2;
      const qx = (cx - tx) / s;
      const qy = (cy - ty) / s;
      s = clamp(ns, 1, 5);
      tx = cx - qx * s;
      ty = cy - qy * s;
      apply();
    }

    function two() {
      const [a, b] = [...pts.values()];
      return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }

    panel.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || e.target.closest('button')) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const t = two();
        prevDist = t.dist; prevMid = t.mid;
      } else if (pts.size === 1) {
        tapMoved = false;
      }
    });

    panel.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const old = pts.get(e.pointerId);
      const cur = { x: e.clientX, y: e.clientY };
      pts.set(e.pointerId, cur);
      if (Math.hypot(cur.x - old.x, cur.y - old.y) > 2) tapMoved = true;

      if (pts.size === 2) {
        const t = two();
        if (prevDist > 0) {
          zoomAbout(prevMid.x, prevMid.y, s * t.dist / prevDist);
          tx += t.mid.x - prevMid.x;
          ty += t.mid.y - prevMid.y;
          apply();
        }
        prevDist = t.dist; prevMid = t.mid;
      } else if (pts.size === 1 && s > 1) {
        tx += cur.x - old.x;
        ty += cur.y - old.y;
        apply();
      }
    });

    function end(e) {
      if (!pts.has(e.pointerId)) return;
      const wasSingle = pts.size === 1;
      pts.delete(e.pointerId);
      if (pts.size === 1) { // went from pinch to one finger: restart pan cleanly
        prevDist = 0; prevMid = null;
      }
      // double-tap: toggle 2.5x zoom
      if (wasSingle && e.type === 'pointerup' && !tapMoved && !e.target.closest('button')) {
        const now = Date.now();
        if (now - lastTapTime < 320 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 40) {
          if (s > 1) reset(); else zoomAbout(e.clientX, e.clientY, 2.5);
          lastTapTime = 0;
        } else {
          lastTapTime = now; lastTapX = e.clientX; lastTapY = e.clientY;
        }
      }
    }
    panel.addEventListener('pointerup', end);
    panel.addEventListener('pointercancel', end);

    return { reset };
  }

  // ---------------------------------------------------------------------
  // One "screen" = photo panel + map panel (singleplayer and multiplayer
  // each have one).
  // ---------------------------------------------------------------------
  function setupScreen(cfg) {
    const root = document.getElementById(cfg.root);
    const photoPanel = root && root.querySelector(cfg.photoPanel);
    const mapPanel = root && root.querySelector(cfg.mapPanel);
    const photoEl = document.getElementById(cfg.photo);
    const guessBtn = document.getElementById(cfg.guessBtn);
    if (!root || !photoPanel || !mapPanel || !photoEl || !guessBtn) return;

    const zoom = setupTouchZoom(photoPanel, photoEl);

    // --- map: tap to open, ✕ to close ---
    const tap = document.createElement('div');
    tap.className = 'm-tap';
    tap.innerHTML = '<span>🗺️ Gissa</span>';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'm-close';
    close.setAttribute('aria-label', 'Stäng kartan');
    close.textContent = '✕';
    const hint = document.createElement('div');
    hint.className = 'm-hint';
    mapPanel.append(tap, close, hint);

    function refreshMap() {
      const m = safe(cfg.getMap);
      if (m) { m.invalidateSize(); }
    }
    function setOpen(open) {
      mapPanel.classList.toggle('m-open', open);
      setTimeout(refreshMap, 60);
      setTimeout(refreshMap, 320);
    }
    tap.addEventListener('click', () => setOpen(true));
    close.addEventListener('click', () => setOpen(false));
    mapPanel.addEventListener('transitionend', refreshMap);

    // --- fit / fill toggle for the photo ---
    const fit = document.createElement('button');
    fit.type = 'button';
    fit.className = 'm-fit-btn';
    fit.textContent = 'Hela bilden';
    fit.addEventListener('click', () => {
      const on = photoPanel.classList.toggle('m-fit');
      fit.textContent = on ? 'Fyll skärmen' : 'Hela bilden';
      zoom.reset();
    });
    photoPanel.appendChild(fit);

    // --- new round (a new photo src is set every round): fresh state ---
    new MutationObserver(() => {
      zoom.reset();
      setOpen(false);
    }).observe(photoEl, { attributes: true, attributeFilter: ['src'] });

    // --- helper text above the Gissa button ---
    function updateHint() {
      if (!guessBtn.disabled) { hint.classList.remove('show'); return; }
      const waiting = safe(cfg.isWaiting);
      hint.textContent = waiting
        ? 'Gissning skickad – väntar på den andra spelaren…'
        : 'Tryck på kartan för att sätta en nål';
      hint.classList.add('show');
    }
    new MutationObserver(updateHint).observe(guessBtn, { attributes: true, attributeFilter: ['disabled'] });
    updateHint();

    // --- after the guess: re-frame the map so nothing hides behind the card ---
    function refit() {
      const m = safe(cfg.getMap);
      const layers = safe(cfg.getLayers);
      if (!m || !layers || !layers.length) return;
      m.invalidateSize();
      const card = document.querySelector(cfg.card);
      const landscape = window.matchMedia('(max-height: 520px) and (orientation: landscape)').matches;
      const h = card ? card.offsetHeight : 230;
      const w = card ? card.offsetWidth : 340;
      const group = L.featureGroup(layers);
      m.fitBounds(group.getBounds(), landscape
        ? { paddingTopLeft: [50, 50], paddingBottomRight: [w + 50, 50], maxZoom: 18 }
        : { paddingTopLeft: [40, 70], paddingBottomRight: [40, h + 50], maxZoom: 18 });
    }
    let wasReveal = false;
    new MutationObserver(() => {
      const now = mapPanel.classList.contains('reveal');
      if (now && !wasReveal) {
        safe(cfg.lockPin);
        setTimeout(refit, 330);
        setTimeout(refit, 700);
      }
      wasReveal = now;
    }).observe(mapPanel, { attributes: true, attributeFilter: ['class'] });

    // --- make the pin draggable once the Leaflet map exists ---
    function hookMap() {
      const m = safe(cfg.getMap);
      if (!m || m._mobileHooked) return;
      m._mobileHooked = true;
      m.on('click', () => {
        const marker = safe(cfg.getMarker);
        if (!marker || !marker.dragging || marker._mobileDrag) return;
        marker._mobileDrag = true;
        marker.dragging.enable();
        marker.on('dragend', () => safe(() => cfg.setLatLng(marker.getLatLng())));
      });
    }
    new MutationObserver(() => setTimeout(hookMap, 0)).observe(root, { attributes: true, attributeFilter: ['class'] });
    hookMap();
  }

  function init() {
    // Singleplayer (variables come from game.js)
    setupScreen({
      root: 'game', photoPanel: '#photo-panel', mapPanel: '#map-panel',
      photo: 'photo', guessBtn: 'guess-btn', card: '#result-box',
      getMap: () => map,
      getLayers: () => [guessMarker, actualMarker, line].filter(Boolean),
      getMarker: () => guessMarker,
      setLatLng: (ll) => { guessLatLng = ll; },
      isWaiting: () => false,
      lockPin: () => { if (guessMarker && guessMarker.dragging) guessMarker.dragging.disable(); }
    });

    // Multiplayer (variables come from multiplayer.js)
    setupScreen({
      root: 'mp-game', photoPanel: '.photo-panel', mapPanel: '.map-panel',
      photo: 'mp-photo', guessBtn: 'mp-guess-btn', card: '#mp-result-modal .result-box',
      getMap: () => mpMap,
      getLayers: () => mpOverlays,
      getMarker: () => mpGuessMarker,
      setLatLng: (ll) => { mpGuessLatLng = ll; },
      isWaiting: () => mpGuessSubmitted,
      lockPin: () => { if (mpGuessMarker && mpGuessMarker.dragging) mpGuessMarker.dragging.disable(); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
