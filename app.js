(() => {
  'use strict';

  const isMobileStage = window.matchMedia('(max-width: 860px)').matches;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let TOTAL_FRAMES = isMobileStage ? 96 : 476;
  let DESKTOP_TOTAL_FRAMES = 476;
  let FPS = isMobileStage ? 18 : 24;
  let KF = isMobileStage ? [0, 19, 38, 57, 76, 95] : [0, 95, 190, 285, 380, 475];
  let BEAT_WINDOWS = buildBeatWindows(KF, TOTAL_FRAMES);

  const canvas = document.getElementById('frame-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const stage = document.getElementById('stage');
  const scrollTrack = document.getElementById('scroll-track');
  const counterNum = document.getElementById('counter-num');
  const autoplayBtn = document.getElementById('autoplay-btn');
  const playIcon = autoplayBtn.querySelector('.play-icon');
  const playLabel = autoplayBtn.querySelector('.play-label');
  const cachePill = document.getElementById('cache-pill');
  const cacheText = document.getElementById('cache-text');
  const blogDock = document.getElementById('blog-dock');
  const mobilePrevBtn = document.getElementById('mobile-prev-btn');
  const mobileNextBtn = document.getElementById('mobile-next-btn');
  const mobileNextLabel = document.getElementById('mobile-next-label');

  const navLinks = Array.from(document.querySelectorAll('.nav-link'));
  const railSteps = Array.from(document.querySelectorAll('.rail-step'));
  const overlays = Array.from(document.querySelectorAll('.chapter-overlay'));

  const params = new URLSearchParams(window.location.search);
  const frameParam = params.has('frame') ? Number(params.get('frame')) : null;
  const pParam = params.has('p') ? Number(params.get('p')) : null;
  const qaMode = params.get('qa') === '1' || frameParam !== null || pParam !== null;

  const assetBase = (document.documentElement.dataset.assetBase || '.').replace(/\/+$/, '');
  const frameDir = isMobileStage ? 'frames-mobile' : 'frames';
  const isZh = /^zh\b/i.test(document.documentElement.lang || '');
  const UI = isZh
    ? {
        autoplay: '自动播放',
        pause: '暂停',
        caching: (pct, n, total) => `正在缓存高清序列 ${pct}%（${n}/${total} 帧）`,
        cropEye: '复眼',
        cropWing: '鞘翅',
        nextStep: '下一节',
        restartStep: '回到开头',
      }
    : {
        autoplay: 'Autoplay',
        pause: 'Pause',
        caching: (pct, n, total) => `Caching HD sequence ${pct}% (${n}/${total} frames)`,
        cropEye: 'Compound eye',
        cropWing: 'Wing case',
        nextStep: 'Next',
        restartStep: 'Restart',
      };

  const frameUrl = (idx) => `${assetBase}/${frameDir}/frame_${String(idx).padStart(4, '0')}.webp?v=2`;

  if (isMobileStage) {
    document.documentElement.classList.add('is-mobile-stage');
    document.body.classList.add('is-mobile-stage');
  }

  let images = [];
  let loaded = new Uint8Array(0);
  let loadedCount = 0;

  let targetFrame = 0;
  let currentFrame = 0;
  let lastDrawnIdx = -1;
  let lastOverlayFrame = -1;
  let lastOpacities = overlays.map(() => -1);
  let lastDockOpacity = -1;

  let isPlaying = false;
  let lastAutoTs = 0;
  let activeChapter = -1;
  let settleAnchorChapter = 0;

  let rafId = 0;
  let anim = null; // { from, to, startTs, durationMs, destChapter, syncScroll }
  let settleTimer = 0;
  let programmaticScrollUntil = 0;
  let lastCanvasCssW = 0;
  let lastCanvasCssH = 0;
  let mobileWheelCooldownUntil = 0;

  function buildBeatWindows(kf, total) {
    return kf.map((center, idx) => {
      const gapPrev = idx > 0 ? Math.max(1, center - kf[idx - 1]) : Math.max(1, (kf[1] || total - 1) - center);
      const gapNext = idx < kf.length - 1 ? Math.max(1, kf[idx + 1] - center) : gapPrev;

      if (idx === 0) {
        return {
          start: 0,
          peakIn: 0,
          peakOut: Math.max(1, Math.round(gapNext * 0.23)),
          end: Math.max(2, Math.round(gapNext * 0.44)),
        };
      }
      if (idx === kf.length - 1) {
        return {
          start: Math.max(0, center - Math.round(gapPrev * 0.39)),
          peakIn: Math.max(0, center - Math.round(gapPrev * 0.18)),
          peakOut: total - 1,
          end: total,
        };
      }
      return {
        start: Math.max(0, center - Math.round(gapPrev * 0.31)),
        peakIn: Math.max(0, center - Math.round(gapPrev * 0.12)),
        peakOut: Math.min(total - 1, center + Math.round(gapNext * 0.15)),
        end: Math.min(total, center + Math.round(gapNext * 0.36)),
      };
    });
  }

  function hasOpenDialog() {
    return Boolean(document.querySelector('dialog.modal-dialog[open]'));
  }

  function nearestChapterIndex(frameFloat) {
    let nearest = 0;
    let bestDist = Infinity;
    for (let i = 0; i < KF.length; i++) {
      const dist = Math.abs(frameFloat - KF[i]);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = i;
      }
    }
    return nearest;
  }

  function resizeCanvas(force = false) {
    const cssW = window.innerWidth;
    const cssH = window.innerHeight;
    // Ignore minor mobile address-bar height jitter when viewport width is unchanged
    if (!force && isMobileStage && cssW === lastCanvasCssW && Math.abs(cssH - lastCanvasCssH) < 120) {
      return;
    }
    lastCanvasCssW = cssW;
    lastCanvasCssH = cssH;

    const maxDpr = isMobileStage ? 1.5 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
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

  const easeInOutCubic = (t) => {
    const c = Math.max(0, Math.min(1, t));
    return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  };

  function updateMobileStepButtons(chapterIdx) {
    if (!mobilePrevBtn || !mobileNextBtn) return;
    mobilePrevBtn.disabled = chapterIdx <= 0;
    const isLast = chapterIdx >= KF.length - 1;
    mobileNextBtn.dataset.mode = isLast ? 'restart' : 'next';
    if (mobileNextLabel) {
      mobileNextLabel.textContent = isLast ? UI.restartStep : UI.nextStep;
    }
    const arrow = mobileNextBtn.querySelector('.mobile-next-arrow');
    if (arrow) {
      arrow.textContent = isLast ? '↺' : '↓';
    }
  }

  function updateOverlays(frameFloat, force = false) {
    if (!force && Math.abs(frameFloat - lastOverlayFrame) < 0.005) return;
    lastOverlayFrame = frameFloat;

    const nearest = nearestChapterIndex(frameFloat);
    if (nearest !== activeChapter) {
      activeChapter = nearest;
      counterNum.textContent = String(nearest + 1).padStart(2, '0');
      navLinks.forEach((el, i) => el.classList.toggle('is-active', i === nearest));
      railSteps.forEach((el, i) => el.classList.toggle('is-active', i === nearest));
      updateMobileStepButtons(nearest);
    }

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

      const roundedOp = Math.round(op * 1000) / 1000;
      if (!force && roundedOp === lastOpacities[i]) {
        continue;
      }
      lastOpacities[i] = roundedOp;

      if (roundedOp > 0.01) {
        el.classList.add('is-visible');
        el.style.opacity = roundedOp.toFixed(3);
        if (!el.classList.contains('pos-finale')) {
          const yShift = (1 - roundedOp) * 14;
          el.style.transform = isMobileStage
            ? `translate3d(0, ${yShift.toFixed(1)}px, 0)`
            : `translate3d(0, calc(-50% + ${yShift.toFixed(1)}px), 0)`;
        }
      } else {
        el.classList.remove('is-visible');
        el.style.opacity = '0';
      }

      if (i === 0 && blogDock && roundedOp !== lastDockOpacity) {
        lastDockOpacity = roundedOp;
        if (roundedOp > 0.01) {
          blogDock.classList.remove('is-hidden');
          blogDock.style.opacity = roundedOp.toFixed(3);
          const dockShift = (1 - roundedOp) * 10;
          blogDock.style.transform = `translate3d(0, ${dockShift.toFixed(1)}px, 0)`;
        } else {
          blogDock.classList.add('is-hidden');
          blogDock.style.opacity = '0';
        }
      }
    }
  }

  function maxScrollY() {
    if (isMobileStage || !scrollTrack) return 1;
    return Math.max(1, scrollTrack.offsetHeight - window.innerHeight);
  }

  function syncScrollToFrame(frameIdx) {
    if (isMobileStage) return;
    const ratio = Math.max(0, Math.min(1, frameIdx / Math.max(1, TOTAL_FRAMES - 1)));
    const y = Math.round(ratio * maxScrollY());
    programmaticScrollUntil = performance.now() + 140;
    window.scrollTo({ top: y, behavior: 'auto' });
  }

  function requestTick() {
    if (!rafId) {
      rafId = requestAnimationFrame(loop);
    }
  }

  function cancelAnim() {
    anim = null;
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = 0;
    }
  }

  function animateToChapter(destChapter, { syncScroll = !isMobileStage, minMs = 360, maxMs = 1100 } = {}) {
    const clampedCh = Math.max(0, Math.min(KF.length - 1, destChapter));
    const destFrame = KF[clampedCh];
    settleAnchorChapter = clampedCh;
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = 0;
    }

    const dist = Math.abs(destFrame - currentFrame);
    if (prefersReducedMotion || dist < 0.25) {
      anim = null;
      currentFrame = destFrame;
      targetFrame = destFrame;
      if (syncScroll) syncScrollToFrame(destFrame);
      drawFrame(Math.round(currentFrame));
      updateOverlays(currentFrame, true);
      return;
    }

    const msPerFrame = 1000 / Math.max(18, FPS * 1.05);
    const durationMs = Math.min(maxMs, Math.max(minMs, Math.round(dist * msPerFrame)));
    anim = {
      from: currentFrame,
      to: destFrame,
      startTs: performance.now(),
      durationMs,
      destChapter: clampedCh,
      syncScroll,
    };
    targetFrame = destFrame;
    requestTick();
  }

  function setPlaying(next) {
    isPlaying = next;
    if (isPlaying) {
      cancelAnim();
      if (currentFrame >= TOTAL_FRAMES - 1.5) {
        currentFrame = 0;
        targetFrame = 0;
        settleAnchorChapter = 0;
        syncScrollToFrame(0);
      }
      lastAutoTs = performance.now();
    } else {
      settleAnchorChapter = nearestChapterIndex(currentFrame);
    }
    autoplayBtn.classList.toggle('is-playing', isPlaying);
    autoplayBtn.setAttribute('aria-pressed', String(isPlaying));
    playIcon.textContent = isPlaying ? '⏸' : '▶';
    playLabel.textContent = isPlaying ? UI.pause : UI.autoplay;
    if (isPlaying) requestTick();
  }

  autoplayBtn.addEventListener('click', () => setPlaying(!isPlaying));

  function scheduleDesktopSettle() {
    if (isMobileStage || qaMode || isPlaying || hasOpenDialog()) return;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      if (isPlaying || hasOpenDialog() || anim) return;

      const nearest = nearestChapterIndex(targetFrame);
      if (Math.abs(targetFrame - KF[nearest]) <= 1.5) {
        settleAnchorChapter = nearest;
        return;
      }

      const anchor = Math.max(0, Math.min(KF.length - 1, settleAnchorChapter));
      const anchorFrame = KF[anchor];
      const delta = targetFrame - anchorFrame;
      const forwardSpan = anchor < KF.length - 1 ? KF[anchor + 1] - anchorFrame : 95;
      const backwardSpan = anchor > 0 ? anchorFrame - KF[anchor - 1] : 95;
      const threshold = 0.16;

      let destChapter = nearest;
      if (delta > 0 && anchor < KF.length - 1 && targetFrame < KF[anchor + 1]) {
        destChapter = delta >= forwardSpan * threshold ? anchor + 1 : anchor;
      } else if (delta < 0 && anchor > 0 && targetFrame > KF[anchor - 1]) {
        destChapter = Math.abs(delta) >= backwardSpan * threshold ? anchor - 1 : anchor;
      }

      animateToChapter(destChapter, { syncScroll: true, minMs: 280, maxMs: 950 });
    }, 230);
  }

  if (!isMobileStage) {
    window.addEventListener('wheel', () => {
      if (hasOpenDialog()) return;
      if (isPlaying) setPlaying(false);
      if (anim) cancelAnim();
    }, { passive: true });

    window.addEventListener('touchstart', () => {
      if (hasOpenDialog()) return;
      if (isPlaying) setPlaying(false);
      if (anim) cancelAnim();
    }, { passive: true });

    window.addEventListener('scroll', () => {
      if (isPlaying) return;
      if (performance.now() < programmaticScrollUntil) return;
      if (anim) cancelAnim();
      const p = Math.max(0, Math.min(1, window.scrollY / maxScrollY()));
      targetFrame = p * (TOTAL_FRAMES - 1);
      requestTick();
      scheduleDesktopSettle();
    }, { passive: true });
  } else {
    // Mobile one-swipe-one-chapter interaction
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTs = 0;
    let trackingSwipe = false;

    const isInteractiveTarget = (el) =>
      Boolean(el && el.closest && el.closest('button, a, input, select, textarea, dialog, .top-bar, .lang-hint, .mobile-step-controls'));

    stage.addEventListener('touchstart', (e) => {
      if (hasOpenDialog() || e.touches.length !== 1 || isInteractiveTarget(e.target)) {
        trackingSwipe = false;
        return;
      }
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchStartTs = performance.now();
      trackingSwipe = true;
    }, { passive: true });

    stage.addEventListener('touchmove', (e) => {
      if (!trackingSwipe || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        e.preventDefault();
      }
    }, { passive: false });

    stage.addEventListener('touchend', (e) => {
      if (!trackingSwipe || !e.changedTouches.length) return;
      trackingSwipe = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStartX;
      const dy = touchStartY - t.clientY; // positive = swipe up = next chapter
      const dt = performance.now() - touchStartTs;

      const isVertical = Math.abs(dy) > Math.abs(dx) * 1.15;
      const triggered = isVertical && (Math.abs(dy) >= 36 || (Math.abs(dy) >= 20 && dt < 240));
      if (!triggered) return;

      if (isPlaying) setPlaying(false);
      const baseChapter = anim ? anim.destChapter : nearestChapterIndex(currentFrame);
      const nextChapter = dy > 0 ? baseChapter + 1 : baseChapter - 1;
      animateToChapter(nextChapter, { syncScroll: false, minMs: 480, maxMs: 1050 });
    }, { passive: true });

    // Support trackpad/wheel on narrow mobile-width viewports too
    window.addEventListener('wheel', (e) => {
      if (hasOpenDialog()) return;
      if (Math.abs(e.deltaY) < 12) return;
      const now = performance.now();
      if (now < mobileWheelCooldownUntil) return;
      mobileWheelCooldownUntil = now + 480;
      if (isPlaying) setPlaying(false);
      const baseChapter = anim ? anim.destChapter : nearestChapterIndex(currentFrame);
      const nextChapter = e.deltaY > 0 ? baseChapter + 1 : baseChapter - 1;
      animateToChapter(nextChapter, { syncScroll: false, minMs: 480, maxMs: 1050 });
    }, { passive: true });

    if (mobilePrevBtn) {
      mobilePrevBtn.addEventListener('click', () => {
        if (isPlaying) setPlaying(false);
        const baseChapter = anim ? anim.destChapter : nearestChapterIndex(currentFrame);
        animateToChapter(baseChapter - 1, { syncScroll: false, minMs: 480, maxMs: 1050 });
      });
    }

    if (mobileNextBtn) {
      mobileNextBtn.addEventListener('click', () => {
        if (isPlaying) setPlaying(false);
        const baseChapter = anim ? anim.destChapter : nearestChapterIndex(currentFrame);
        const nextChapter = baseChapter >= KF.length - 1 ? 0 : baseChapter + 1;
        animateToChapter(nextChapter, { syncScroll: false, minMs: 480, maxMs: 1150 });
      });
    }
  }

  function bindChapterJump(el) {
    el.addEventListener('click', () => {
      if (isPlaying) setPlaying(false);
      const ch = Number(el.getAttribute('data-chapter')) || 0;
      animateToChapter(ch, { syncScroll: !isMobileStage, minMs: 420, maxMs: 1100 });
    });
  }
  navLinks.forEach(bindChapterJump);
  railSteps.forEach(bindChapterJump);

  document.getElementById('brand-top').addEventListener('click', (e) => {
    e.preventDefault();
    if (isPlaying) setPlaying(false);
    animateToChapter(0, { syncScroll: !isMobileStage, minMs: 420, maxMs: 1100 });
  });

  // On-demand render loop (idles at 0% CPU when settled)
  function loop(ts) {
    rafId = 0;
    let keepRunning = false;

    if (isPlaying) {
      const dt = Math.min(0.1, Math.max(0, (ts - lastAutoTs) / 1000));
      lastAutoTs = ts;
      currentFrame += dt * FPS;
      if (currentFrame >= TOTAL_FRAMES - 1) {
        currentFrame = TOTAL_FRAMES - 1;
        targetFrame = currentFrame;
        syncScrollToFrame(currentFrame);
        setPlaying(false);
      } else {
        targetFrame = currentFrame;
        syncScrollToFrame(currentFrame);
        keepRunning = true;
      }
    } else if (anim) {
      const elapsed = Math.max(0, ts - anim.startTs);
      const t = Math.min(1, elapsed / Math.max(1, anim.durationMs));
      const eased = easeInOutCubic(t);
      currentFrame = anim.from + (anim.to - anim.from) * eased;
      targetFrame = currentFrame;
      if (anim.syncScroll) {
        syncScrollToFrame(currentFrame);
      }
      if (t >= 1) {
        currentFrame = anim.to;
        targetFrame = anim.to;
        settleAnchorChapter = anim.destChapter;
        if (anim.syncScroll) syncScrollToFrame(currentFrame);
        anim = null;
      } else {
        keepRunning = true;
      }
    } else {
      const diff = targetFrame - currentFrame;
      if (Math.abs(diff) > 0.02) {
        currentFrame += diff * (qaMode ? 1 : 0.24);
        keepRunning = Math.abs(targetFrame - currentFrame) > 0.02;
        if (!keepRunning) currentFrame = targetFrame;
      } else {
        currentFrame = targetFrame;
      }
    }

    drawFrame(Math.round(currentFrame));
    updateOverlays(currentFrame);

    if (keepRunning) {
      requestTick();
    }
  }

  function loadOne(idx) {
    return new Promise((resolve) => {
      if (loaded[idx]) return resolve();
      const img = new Image();
      img.decoding = 'async';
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
        } else if (loadedCount % 6 === 0 || loadedCount < 10) {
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

    if (isMobileStage) {
      // Prioritize frames right after initial chapter so the first swipe is instant
      for (let d = 1; d <= 20; d++) {
        push(initialIdx + d);
        push(initialIdx - d);
      }
      for (let i = 0; i < TOTAL_FRAMES; i += 2) push(i);
      for (let i = 1; i < TOTAL_FRAMES; i += 2) push(i);
    } else {
      for (let i = 0; i < TOTAL_FRAMES; i += 8) push(i);
      for (let i = 0; i < TOTAL_FRAMES; i += 2) push(i);
      for (let i = 1; i < TOTAL_FRAMES; i += 2) push(i);
    }

    await loadOne(initialIdx);
    drawFrame(initialIdx);

    let cursor = 1;
    const WORKERS = isMobileStage ? 4 : 8;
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
    cancelAnim();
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
    isMobileStage,
    frameDir,
    totalFrames: TOTAL_FRAMES,
    loadedCount,
    currentFrame: Math.round(currentFrame),
    activeChapter,
    settleAnchorChapter,
    isPlaying,
    isAnimating: Boolean(anim),
    keyframes: KF,
  });

  async function init() {
    setupLangHint();
    try {
      const res = await fetch(`${assetBase}/${frameDir}/manifest.json`, { cache: 'no-store' });
      if (res.ok) {
        const m = await res.json();
        if (Number.isFinite(m.totalFrames) && m.totalFrames > 0) TOTAL_FRAMES = m.totalFrames;
        if (Number.isFinite(m.desktopTotalFrames) && m.desktopTotalFrames > 0) DESKTOP_TOTAL_FRAMES = m.desktopTotalFrames;
        if (Number.isFinite(m.fps) && m.fps > 0) FPS = m.fps;
        if (Array.isArray(m.keyframeIndices) && m.keyframeIndices.length === 6) KF = m.keyframeIndices;
        BEAT_WINDOWS = buildBeatWindows(KF, TOTAL_FRAMES);
      }
    } catch {
      // Fall back to default manifest values
    }

    images = new Array(TOTAL_FRAMES).fill(null);
    loaded = new Uint8Array(TOTAL_FRAMES);

    if (frameParam !== null && Number.isFinite(frameParam)) {
      const mapped = isMobileStage
        ? Math.round((Math.max(0, Math.min(DESKTOP_TOTAL_FRAMES - 1, frameParam)) / Math.max(1, DESKTOP_TOTAL_FRAMES - 1)) * (TOTAL_FRAMES - 1))
        : Math.max(0, Math.min(TOTAL_FRAMES - 1, Math.round(frameParam)));
      targetFrame = mapped;
      currentFrame = mapped;
      settleAnchorChapter = nearestChapterIndex(mapped);
      syncScrollToFrame(mapped);
    } else if (pParam !== null && Number.isFinite(pParam)) {
      const clamped = Math.max(0, Math.min(1, pParam)) * (TOTAL_FRAMES - 1);
      targetFrame = Math.round(clamped);
      currentFrame = targetFrame;
      settleAnchorChapter = nearestChapterIndex(targetFrame);
      syncScrollToFrame(targetFrame);
    }

    window.addEventListener('resize', () => resizeCanvas(false));
    window.addEventListener('orientationchange', () => setTimeout(() => resizeCanvas(true), 120));
    resizeCanvas(true);
    updateOverlays(currentFrame, true);
    preloadFrames();
  }

  init();
})();
