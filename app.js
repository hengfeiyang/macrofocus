(() => {
  'use strict';

  let TOTAL_FRAMES = 476;
  let FPS = 24;
  let KF = [0, 95, 190, 285, 380, 475];
  let BEAT_WINDOWS = buildBeatWindows(KF, TOTAL_FRAMES);

  const canvas = document.getElementById('frame-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const scrollTrack = document.getElementById('scroll-track');
  const counterNum = document.getElementById('counter-num');
  const autoplayBtn = document.getElementById('autoplay-btn');
  const playIcon = autoplayBtn.querySelector('.play-icon');
  const playLabel = autoplayBtn.querySelector('.play-label');
  const cachePill = document.getElementById('cache-pill');
  const cacheText = document.getElementById('cache-text');
  const blogDock = document.getElementById('blog-dock');

  const navLinks = Array.from(document.querySelectorAll('.nav-link'));
  const railSteps = Array.from(document.querySelectorAll('.rail-step'));
  const overlays = Array.from(document.querySelectorAll('.chapter-overlay'));

  const params = new URLSearchParams(window.location.search);
  const frameParam = params.has('frame') ? Number(params.get('frame')) : null;
  const pParam = params.has('p') ? Number(params.get('p')) : null;
  const qaMode = params.get('qa') === '1' || frameParam !== null || pParam !== null;

  const assetBase = (document.documentElement.dataset.assetBase || '.').replace(/\/+$/, '');
  const isZh = /^zh\b/i.test(document.documentElement.lang || '');
  const UI = isZh
    ? {
        autoplay: '自动播放',
        pause: '暂停',
        caching: (pct, n, total) => `正在缓存高清序列 ${pct}%（${n}/${total} 帧）`,
        cropEye: '复眼',
        cropWing: '鞘翅',
      }
    : {
        autoplay: 'Autoplay',
        pause: 'Pause',
        caching: (pct, n, total) => `Caching HD sequence ${pct}% (${n}/${total} frames)`,
        cropEye: 'Compound eye',
        cropWing: 'Wing case',
      };

  const frameUrl = (idx) => `${assetBase}/frames/frame_${String(idx).padStart(4, '0')}.webp?v=2`;

  let images = [];
  let loaded = new Uint8Array(0);
  let loadedCount = 0;

  let targetFrame = 0;
  let currentFrame = 0;
  let lastDrawnIdx = -1;
  let isPlaying = false;
  let lastAutoTs = 0;
  let activeChapter = -1;

  function buildBeatWindows(kf, total) {
    return kf.map((center, idx) => {
      if (idx === 0) {
        return { start: 0, peakIn: 0, peakOut: Math.min(22, kf[1] - 25), end: Math.min(42, kf[1] - 12) };
      }
      if (idx === kf.length - 1) {
        return { start: Math.max(0, center - 37), peakIn: Math.max(0, center - 17), peakOut: total - 1, end: total };
      }
      return {
        start: Math.max(0, center - 29),
        peakIn: Math.max(0, center - 11),
        peakOut: Math.min(total - 1, center + 14),
        end: Math.min(total, center + 34),
      };
    });
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      lastDrawnIdx = -1;
      drawFrame(Math.round(currentFrame));
    }
  }

  function findNearestLoaded(idx) {
    if (loaded[idx]) return idx;
    for (let d = 1; d < TOTAL_FRAMES; d++) {
      if (idx - d >= 0 && loaded[idx - d]) return idx - d;
      if (idx + d < TOTAL_FRAMES && loaded[idx + d]) return idx + d;
    }
    return -1;
  }

  function drawFrame(idx) {
    const clamped = Math.max(0, Math.min(TOTAL_FRAMES - 1, idx));
    const readyIdx = findNearestLoaded(clamped);
    if (readyIdx === -1) return;
    if (readyIdx === lastDrawnIdx) return;

    const img = images[readyIdx];
    if (!img || !img.complete || img.naturalWidth === 0) return;

    const cw = canvas.width;
    const ch = canvas.height;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(cw / iw, ch / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (cw - dw) * 0.5;
    const dy = (ch - dh) * 0.5;

    ctx.drawImage(img, dx, dy, dw, dh);
    lastDrawnIdx = readyIdx;
  }

  const smooth = (t) => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  };

  function updateOverlays(frameFloat) {
    let nearest = 0;
    let bestDist = Infinity;
    for (let i = 0; i < KF.length; i++) {
      const dist = Math.abs(frameFloat - KF[i]);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = i;
      }
    }
    if (nearest !== activeChapter) {
      activeChapter = nearest;
      counterNum.textContent = String(nearest + 1).padStart(2, '0');
      navLinks.forEach((el, i) => el.classList.toggle('is-active', i === nearest));
      railSteps.forEach((el, i) => el.classList.toggle('is-active', i === nearest));
    }

    const isMobile = window.innerWidth <= 860;
    for (let i = 0; i < overlays.length; i++) {
      const el = overlays[i];
      const w = BEAT_WINDOWS[i];
      let op = 0;
      if (frameFloat >= w.start && frameFloat <= w.end) {
        if (frameFloat < w.peakIn) {
          op = smooth((frameFloat - w.start) / Math.max(1, w.peakIn - w.start));
        } else if (frameFloat > w.peakOut && i < overlays.length - 1) {
          op = 1 - smooth((frameFloat - w.peakOut) / Math.max(1, w.end - w.peakOut));
        } else {
          op = 1;
        }
      }

      if (op > 0.01) {
        el.classList.add('is-visible');
        el.style.opacity = op.toFixed(3);
        if (!el.classList.contains('pos-finale')) {
          const yShift = (1 - op) * 14;
          el.style.transform = isMobile
            ? `translate3d(0, ${yShift.toFixed(1)}px, 0)`
            : `translate3d(0, calc(-50% + ${yShift.toFixed(1)}px), 0)`;
        }
      } else {
        el.classList.remove('is-visible');
        el.style.opacity = '0';
      }

      if (i === 0 && blogDock) {
        if (op > 0.01) {
          blogDock.classList.remove('is-hidden');
          blogDock.style.opacity = op.toFixed(3);
          const dockShift = (1 - op) * 10;
          blogDock.style.transform = `translate3d(0, ${dockShift.toFixed(1)}px, 0)`;
        } else {
          blogDock.classList.add('is-hidden');
          blogDock.style.opacity = '0';
        }
      }
    }
  }

  function maxScrollY() {
    return Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
  }

  function scrollToFrame(frameIdx, smoothScroll = true) {
    const ratio = Math.max(0, Math.min(1, frameIdx / Math.max(1, TOTAL_FRAMES - 1)));
    const y = Math.round(ratio * maxScrollY());
    window.scrollTo({ top: y, behavior: smoothScroll ? 'smooth' : 'auto' });
  }

  function setPlaying(next) {
    isPlaying = next;
    autoplayBtn.classList.toggle('is-playing', isPlaying);
    autoplayBtn.setAttribute('aria-pressed', String(isPlaying));
    playIcon.textContent = isPlaying ? '⏸' : '▶';
    playLabel.textContent = isPlaying ? UI.pause : UI.autoplay;
    if (isPlaying) {
      if (currentFrame >= TOTAL_FRAMES - 2) {
        window.scrollTo({ top: 0, behavior: 'auto' });
        currentFrame = 0;
        targetFrame = 0;
      }
      lastAutoTs = performance.now();
    }
  }

  autoplayBtn.addEventListener('click', () => setPlaying(!isPlaying));

  window.addEventListener('wheel', () => {
    if (isPlaying) setPlaying(false);
  }, { passive: true });

  window.addEventListener('touchstart', () => {
    if (isPlaying) setPlaying(false);
  }, { passive: true });

  window.addEventListener('scroll', () => {
    if (isPlaying) return;
    const p = Math.max(0, Math.min(1, window.scrollY / maxScrollY()));
    targetFrame = p * (TOTAL_FRAMES - 1);
  }, { passive: true });

  function bindChapterJump(el) {
    el.addEventListener('click', () => {
      if (isPlaying) setPlaying(false);
      const ch = Number(el.getAttribute('data-chapter')) || 0;
      scrollToFrame(KF[ch], true);
    });
  }
  navLinks.forEach(bindChapterJump);
  railSteps.forEach(bindChapterJump);

  document.getElementById('brand-top').addEventListener('click', (e) => {
    e.preventDefault();
    if (isPlaying) setPlaying(false);
    scrollToFrame(0, true);
  });

  // Main render loop
  function loop(ts) {
    if (isPlaying) {
      const dt = Math.min(0.1, (ts - lastAutoTs) / 1000);
      lastAutoTs = ts;
      currentFrame += dt * FPS;
      if (currentFrame >= TOTAL_FRAMES - 1) {
        currentFrame = TOTAL_FRAMES - 1;
        targetFrame = currentFrame;
        window.scrollTo({ top: maxScrollY(), behavior: 'auto' });
        setPlaying(false);
      } else {
        targetFrame = currentFrame;
        const ratio = currentFrame / Math.max(1, TOTAL_FRAMES - 1);
        window.scrollTo({ top: Math.round(ratio * maxScrollY()), behavior: 'auto' });
      }
    } else {
      const diff = targetFrame - currentFrame;
      if (Math.abs(diff) > 0.02) {
        currentFrame += diff * (qaMode ? 1 : 0.22);
      } else {
        currentFrame = targetFrame;
      }
    }

    drawFrame(Math.round(currentFrame));
    updateOverlays(currentFrame);
    requestAnimationFrame(loop);
  }

  function loadOne(idx) {
    return new Promise((resolve) => {
      if (loaded[idx]) return resolve();
      const img = new Image();
      img.onload = () => {
        images[idx] = img;
        loaded[idx] = 1;
        loadedCount += 1;
        if (idx === Math.round(currentFrame) || lastDrawnIdx === -1) {
          lastDrawnIdx = -1;
          drawFrame(Math.round(currentFrame));
        }
        const pct = Math.round((loadedCount / TOTAL_FRAMES) * 100);
        if (loadedCount >= TOTAL_FRAMES) {
          cachePill.classList.add('is-done');
        } else if (loadedCount % 12 === 0 || loadedCount < 12) {
          cacheText.textContent = UI.caching(pct, loadedCount, TOTAL_FRAMES);
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = frameUrl(idx);
    });
  }

  async function preloadFrames() {
    const order = [];
    const seen = new Uint8Array(TOTAL_FRAMES);
    const push = (i) => {
      if (i >= 0 && i < TOTAL_FRAMES && !seen[i]) {
        seen[i] = 1;
        order.push(i);
      }
    };

    const initialIdx = Math.max(0, Math.min(TOTAL_FRAMES - 1, Math.round(targetFrame)));
    push(initialIdx);
    KF.forEach(push);
    for (let i = 0; i < TOTAL_FRAMES; i += 8) push(i);
    for (let i = 0; i < TOTAL_FRAMES; i += 2) push(i);
    for (let i = 1; i < TOTAL_FRAMES; i += 2) push(i);

    await loadOne(initialIdx);
    drawFrame(initialIdx);

    let cursor = 1;
    const WORKERS = 10;
    const workers = Array.from({ length: WORKERS }, async () => {
      while (cursor < order.length) {
        const idx = order[cursor++];
        await loadOne(idx);
      }
    });
    await Promise.all(workers);
    cachePill.classList.add('is-done');
    window.__MACROFOCUS_READY__ = true;
  }

  // Native <dialog> Modals & Tab Switching
  const tabButtons = Array.from(document.querySelectorAll('[data-tab-btn]'));
  const tabPanels = {
    agent: document.getElementById('panel-agent'),
    lightroom: document.getElementById('panel-lightroom'),
    specs: document.getElementById('panel-specs'),
  };

  function selectSpecsTab(tabName) {
    const target = Object.prototype.hasOwnProperty.call(tabPanels, tabName) ? tabName : 'agent';
    tabButtons.forEach((btn) => {
      const active = btn.getAttribute('data-tab-btn') === target;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    Object.entries(tabPanels).forEach(([name, panel]) => {
      if (panel) panel.hidden = name !== target;
    });
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => selectSpecsTab(btn.getAttribute('data-tab-btn')));
  });

  function openModal(id, tabName) {
    if (isPlaying) setPlaying(false);
    document.querySelectorAll('dialog.modal-dialog[open]').forEach((openDlg) => {
      if (openDlg.id !== id) openDlg.close();
    });
    if (id === 'specs-dialog' && tabName) {
      selectSpecsTab(tabName);
    }
    const dlg = document.getElementById(id);
    if (dlg && !dlg.open) dlg.showModal();
  }

  document.querySelectorAll('[data-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openModal(btn.getAttribute('data-dialog'), btn.getAttribute('data-tab'));
    });
  });

  document.querySelectorAll('dialog.modal-dialog').forEach((dlg) => {
    dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  });

  // Interactive 100% Focus Comparison Slider
  const study = document.getElementById('focus-study');
  const divider = document.getElementById('focus-divider');
  const cropName = document.getElementById('crop-name');
  const cropBtns = Array.from(document.querySelectorAll('[data-crop-pick]'));

  if (study && divider) {
    divider.addEventListener('input', () => {
      study.style.setProperty('--split', `${divider.value}%`);
    });
    cropBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const crop = btn.getAttribute('data-crop-pick') || 'eye';
        study.dataset.crop = crop;
        if (cropName) cropName.textContent = crop === 'wing' ? UI.cropWing : UI.cropEye;
        cropBtns.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });
  }

  // Language switch & gentle Chinese locale suggestion on English homepage
  const LANG_DISMISS_KEY = 'mf_lang_hint_dismissed';
  const markLangDismissed = () => {
    try {
      sessionStorage.setItem(LANG_DISMISS_KEY, '1');
    } catch {
      // Ignore storage failures in restricted contexts
    }
  };
  const isLangDismissed = () => {
    try {
      return sessionStorage.getItem(LANG_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  };

  document.querySelectorAll('.lang-switch').forEach((link) => {
    link.addEventListener('click', () => {
      if (isZh) markLangDismissed();
    });
  });

  function setupLangHint() {
    if (isZh) return;
    const hint = document.getElementById('lang-hint');
    if (!hint) return;

    const forceHint = params.get('lang_hint') === '1';
    const explicitEn = params.get('lang') === 'en';
    if (explicitEn) markLangDismissed();

    const langs = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];
    const prefersZh = langs.some((l) => /^zh\b/i.test(String(l)));

    if (!forceHint && (qaMode || explicitEn || isLangDismissed() || !prefersZh)) {
      return;
    }

    const goLink = document.getElementById('lang-hint-go');
    if (goLink) {
      const forward = new URLSearchParams(window.location.search);
      forward.delete('lang_hint');
      forward.delete('lang');
      const qs = forward.toString();
      if (qs) {
        const baseHref = goLink.getAttribute('href') || './zh/';
        goLink.setAttribute('href', `${baseHref}?${qs}`);
      }
    }

    const closeBtn = document.getElementById('lang-hint-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        markLangDismissed();
        hint.hidden = true;
      });
    }

    hint.hidden = false;
  }

  // Expose minimal read-only state for QA verification
  window.__MACROFOCUS_STATE__ = () => ({
    totalFrames: TOTAL_FRAMES,
    loadedCount,
    currentFrame: Math.round(currentFrame),
    activeChapter,
    isPlaying,
    keyframes: KF,
  });

  async function init() {
    setupLangHint();
    try {
      const res = await fetch(`${assetBase}/frames/manifest.json`, { cache: 'no-store' });
      if (res.ok) {
        const m = await res.json();
        if (Number.isFinite(m.totalFrames) && m.totalFrames > 0) TOTAL_FRAMES = m.totalFrames;
        if (Number.isFinite(m.fps) && m.fps > 0) FPS = m.fps;
        if (Array.isArray(m.keyframeIndices) && m.keyframeIndices.length === 6) KF = m.keyframeIndices;
        BEAT_WINDOWS = buildBeatWindows(KF, TOTAL_FRAMES);
      }
    } catch {
      // Fall back to default 476-frame manifest
    }

    images = new Array(TOTAL_FRAMES).fill(null);
    loaded = new Uint8Array(TOTAL_FRAMES);

    if (frameParam !== null && Number.isFinite(frameParam)) {
      const clamped = Math.max(0, Math.min(TOTAL_FRAMES - 1, Math.round(frameParam)));
      targetFrame = clamped;
      currentFrame = clamped;
      scrollToFrame(clamped, false);
    } else if (pParam !== null && Number.isFinite(pParam)) {
      const clamped = Math.max(0, Math.min(1, pParam)) * (TOTAL_FRAMES - 1);
      targetFrame = clamped;
      currentFrame = clamped;
      scrollToFrame(Math.round(clamped), false);
    }

    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();
    updateOverlays(currentFrame);
    preloadFrames();
    requestAnimationFrame(loop);
  }

  init();
})();
