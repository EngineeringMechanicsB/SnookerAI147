// ================================================================
//  mobile.js — 手机布局（可选、运行中可切换）
//
//  这个文件**不检测设备**：不看 UA、不看指针类型、不看触摸能力。
//  布局切换只有两个显式入口：
//    · 桌面 HUD 里的「Mobile layout」按钮
//    · 手机抽屉里的「Desktop layout」按钮
//    · 或者地址栏 ?layout=mobile
//
//  切换只做三件事：
//    1. 给 <html> 加/去 mobile 类（CSS 全靠这个）；
//    2. 把低频控件搬进/搬出抽屉，把状态行搬进/搬出台面；
//    3. 重算画布尺寸。
//  游戏逻辑、输入监听器都不动。
// ================================================================
(function (SNK) {
  'use strict';
  if (!SNK) return;

  const html = document.documentElement;
  const $ = (id) => document.getElementById(id);
  const t = (key, vars) => (SNK.i18n ? SNK.i18n.t(key, vars) : key);

  const sheet = $('mobileSheet');
  const sheetBody = $('mobileSheetBody');
  const menuBtn = $('mobileMenuBtn');
  const closeBtn = $('mobileCloseBtn');
  const scrim = $('mobileScrim');
  const fullBtn = $('mobileFullBtn');
  const zoomBtn = $('mobileZoomBtn');
  const foot = $('mobileSheetFoot');
  const rotateTip = $('rotateTip');
  const canvas = $('gc');
  const canvasFit = $('canvasFit');
  const stage = document.querySelector('.stage');
  const statusLine = $('statusLine');
  const desktopLayoutBtn = $('desktopLayoutBtn');
  const mobileLayoutBtn = $('mobileLayoutBtn');

  if (!sheet || !sheetBody || !menuBtn || !canvas || !canvasFit || !stage) return;

  const isMobile = () => html.classList.contains('mobile');

  // ================================================================
  //  1. 抽屉里的小节 + 控件搬家
  // ================================================================
  // 记住每个被搬走的元素原位（回到桌面布局时放回去）。
  const stash = (el) => {
    if (!el) return null;
    return { el, parent: el.parentNode, next: el.nextSibling };
  };
  const hudMore = stash($('hudMore'));
  const restMore = stash($('barMoreRest'));
  const statusStash = stash(statusLine);

  function addSection(titleKey) {
    const sec = document.createElement('div');
    sec.className = 'mobile-sheet-sec';
    const h = document.createElement('div');
    h.className = 'mobile-sheet-sec-title';
    h.dataset.key = titleKey;
    h.textContent = t(titleKey);
    sec.appendChild(h);
    sheetBody.appendChild(sec);
    return sec;
  }

  const playersSec = addSection('mobile.players');
  const viewSec = addSection('mobile.view');

  // 「隐藏界面」：手机布局下按不了 H，观战或看球时从这里进/出。
  const hideBtn = document.createElement('button');
  hideBtn.type = 'button';
  hideBtn.id = 'mobileHideBtn';
  hideBtn.className = 'restart-btn mobile-hide-btn';
  hideBtn.addEventListener('click', function () {
    closeMenu();
    if (SNK.game && SNK.game.toggleUiHidden) SNK.game.toggleUiHidden();
  });
  sheetBody.appendChild(hideBtn);

  // 第一人称时：手机没有 V 键，抽屉里给一个观察视角切换
  const observeBtn = document.createElement('button');
  observeBtn.type = 'button';
  observeBtn.id = 'mobileObserveBtn';
  observeBtn.className = 'restart-btn mobile-observe-btn';
  observeBtn.addEventListener('click', function () {
    if (SNK.game && SNK.game.toggleFpObserve) SNK.game.toggleFpObserve();
  });
  viewSec.appendChild(observeBtn);


  function restore(item) {
    if (!item || !item.parent) return;
    if (item.next && item.next.parentNode === item.parent) {
      item.parent.insertBefore(item.el, item.next);
    } else {
      item.parent.appendChild(item.el);
    }
  }

  function applyMobileDOM(on) {
    if (on) {
      if (hudMore && hudMore.el.parentNode !== playersSec) playersSec.appendChild(hudMore.el);
      if (restMore && restMore.el.parentNode !== viewSec) viewSec.appendChild(restMore.el);
      // 状态行搬进台面内部：它只在有消息时浮出，不占任何常驻高度。
      if (statusStash && statusLine && statusLine.parentNode !== stage) stage.appendChild(statusLine);
    } else {
      restore(hudMore);
      restore(restMore);
      restore(statusStash);
    }
  }

  // 页面加载时若 <html> 已经带 mobile（?layout=mobile），把 DOM 也搬好。
  if (isMobile()) applyMobileDOM(true);

  // ================================================================
  //  2. 布局切换
  // ================================================================
  function enterMobile() {
    if (isMobile()) return;
    html.classList.add('mobile');
    applyMobileDOM(true);
    setSideCollapsed(true);
    if (SNK.game && SNK.game.refreshViewClass) SNK.game.refreshViewClass();
    resetZoom();
    if (SNK.game && SNK.game.updatePowerDisplay) SNK.game.updatePowerDisplay();
    refreshText();
    if (window.dispatchEvent) window.dispatchEvent(new Event('resize'));
  }

  function exitMobile() {
    if (!isMobile()) return;
    closeMenu();
    applyMobileDOM(false);
    html.classList.remove('mobile');
    document.body.classList.remove('side-collapsed');
    if (SNK.game && SNK.game.refreshViewClass) SNK.game.refreshViewClass();
    resetZoom();
    if (SNK.game && SNK.game.updatePowerDisplay) SNK.game.updatePowerDisplay();
    refreshText();
    if (window.dispatchEvent) window.dispatchEvent(new Event('resize'));
  }

  if (mobileLayoutBtn) mobileLayoutBtn.addEventListener('click', enterMobile);
  if (desktopLayoutBtn) desktopLayoutBtn.addEventListener('click', exitMobile);

  // ================================================================
  //  3. 抽屉开合
  // ================================================================
  let lastFocus = null;

  function openMenu() {
    if (!isMobile() || !sheet.hidden) return;
    lastFocus = document.activeElement;
    sheet.hidden = false;
    sheet.setAttribute('aria-hidden', 'false');
    document.body.classList.add('mobile-menu-open');
    const panel = sheet.querySelector('.mobile-sheet-panel');
    if (panel) panel.scrollTop = 0;
    refreshText();
  }

  function closeMenu() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    sheet.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('mobile-menu-open');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
  }

  menuBtn.addEventListener('click', openMenu);

  // 手机上第一人称入口不再只藏在抽屉里：收起侧栏也留一个 1P 快捷按钮。
  const fpQuickBtn = $('mobileFpBtn');
  function refreshFpQuick() {
    if (!fpQuickBtn || !SNK.game) return;
    const on = !!SNK.game.isFirstPerson && SNK.game.isFirstPerson();
    fpQuickBtn.classList.toggle('on', on);
    fpQuickBtn.textContent = '1P';
  }
  if (fpQuickBtn) {
    fpQuickBtn.addEventListener('click', function (e) {
      e.preventDefault();
      if (!SNK.game) return;
      SNK.game.setFirstPerson(!SNK.game.isFirstPerson());
      refreshFpQuick();
    });
    refreshFpQuick();
  }

  // 手机常驻 3D 快捷按钮：第一人称 / 顶视都能一键进自由视图，不用翻抽屉。
  const orbitQuickBtn = $('mobileOrbitBtn');
  function refreshOrbitQuick() {
    if (!orbitQuickBtn) return;
    orbitQuickBtn.classList.toggle('on', document.body.classList.contains('orbit-view'));
  }
  if (orbitQuickBtn) {
    orbitQuickBtn.addEventListener('click', function (e) {
      e.preventDefault();
      if (!SNK.game) return;
      if (SNK.game.isFirstPerson()) SNK.game.setFirstPerson(false);
      if (SNK.game.setOrbit) SNK.game.setOrbit(true);
      refreshOrbitQuick();
      refreshFpQuick();
    });
    refreshOrbitQuick();
  }
  if (closeBtn) closeBtn.addEventListener('click', closeMenu);
  if (scrim) scrim.addEventListener('click', closeMenu);

  // Esc 关抽屉要抢在 main.js「Esc = 隐藏整个 UI」之前。
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheet.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    }
  }, true);

  // 选完一项自动收起；声音 / 存档 / 布局切换例外。
  const keepOpenIds = {
    soundBtn: 1, bgmBtn: 1, volRange: 1, langSelect: 1,
    saveMenuBtn: 1, exportSaveBtn: 1, importSaveBtn: 1, importSaveFile: 1,
    mobileZoomBtn: 1, mobileCloseBtn: 1, desktopLayoutBtn: 1,
  };
  sheetBody.addEventListener('change', (e) => {
    if (e.target && e.target.tagName === 'SELECT') setTimeout(closeMenu, 120);
  });
  sheetBody.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn) return;
    if (keepOpenIds[btn.id]) return;
    if (btn.classList.contains('save-slot-btn')) return;
    setTimeout(closeMenu, 160);
  });

  // ================================================================
  //  3a. 左侧比分栏收起 / 展开
  // ================================================================
  const hudToggle = $('hudToggleBtn');
  function setSideCollapsed(on) {
    document.body.classList.toggle('side-collapsed', !!on);
    if (hudToggle) hudToggle.setAttribute('aria-expanded', String(!on));
  }
  if (hudToggle) {
    hudToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      setSideCollapsed(!document.body.classList.contains('side-collapsed'));
    });
    // 收起状态下，点整块比分面板也能展开
    const hudEl = document.querySelector('.hud');
    if (hudEl) hudEl.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      if (document.body.classList.contains('side-collapsed')) setSideCollapsed(false);
    });
  }
  if (isMobile()) setSideCollapsed(true);

  // ================================================================
  //  3b. 手机摆白球虚拟方向键
  // ================================================================
  const dpad = $('mobileDpad');
  const fineBtn = $('mobileFineBtn');
  const dpadKey = { up: 'w', down: 's', left: 'a', right: 'd' };
  function setFineUI(on) {
    if (fineBtn) fineBtn.classList.toggle('on', !!on);
  }
  if (fineBtn) {
    // 第一人称瞄准时：按住 Fine 拖动 = 原地环视/升降，出杆角不变。
    // 位移不到阈值仍按“轻点”处理，保留原来的精度切换。
    let fineDrag = null;
    let fineMoved = false;
    let fineSuppress = false;
    // 击球时原地看、非击球回合绕台；两种都走 Fine 摇杆。
    const fpCanLook = () => SNK.game && SNK.game.isFirstPerson && SNK.game.isFirstPerson();

    fineBtn.addEventListener('pointerdown', function (e) {
      if (!fpCanLook()) return;
      fineDrag = { x: e.clientX, y: e.clientY };
      fineMoved = false;
      if (SNK.game.fpLookStart) SNK.game.fpLookStart();
      try { fineBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    fineBtn.addEventListener('pointermove', function (e) {
      if (!fineDrag) return;
      const dx = e.clientX - fineDrag.x;
      const dy = e.clientY - fineDrag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) fineMoved = true;
      if (fineMoved && SNK.game.fpLookMove) SNK.game.fpLookMove(dx, dy);
      fineDrag.x = e.clientX;
      fineDrag.y = e.clientY;
      e.preventDefault();
    });
    const fineEnd = function (e) {
      if (!fineDrag) return;
      fineDrag = null;
      if (SNK.game.fpLookEnd) SNK.game.fpLookEnd();
      if (fineMoved) {
        fineSuppress = true;
        setTimeout(function () { fineSuppress = false; }, 350);
      }
      if (e) e.preventDefault();
    };
    fineBtn.addEventListener('pointerup', fineEnd);
    fineBtn.addEventListener('pointercancel', fineEnd);

    fineBtn.addEventListener('click', function (e) {
      e.preventDefault();
      if (fineSuppress) { fineSuppress = false; return; }
      if (SNK.game && SNK.game.togglePrecise) setFineUI(SNK.game.togglePrecise());
    });
  }
  if (dpad) {
    let holdTimer = null;
    let holdDir = null;
    const isPlacing = () => SNK.game && SNK.game.G && SNK.game.G.state === 'placing';
    const step = (initial) => {
      if (!holdDir || !SNK.game) return;
      if (isPlacing()) {
        if (SNK.game.suspendPlacementFollow) SNK.game.suspendPlacementFollow();
        const up = holdDir === 'up' ? 1 : (holdDir === 'down' ? -1 : 0);
        const right = holdDir === 'right' ? 1 : (holdDir === 'left' ? -1 : 0);
        SNK.game.moveCueBallRelative(up, right,
          SNK.game.isPrecise && SNK.game.isPrecise() ? 1 : 3);
      } else if (SNK.game.fpPad && SNK.game.fpPad(holdDir, initial ? 0.02 : 0.05)) {
        // 第一人称观察视角：绕台 / 升降
      } else if (initial && SNK.game.setVirtualKey) {
        // 正常击球：上下=力度，左右=方向；单击立刻走一步，按住交给主循环
        if (SNK.game.dpadNudge) SNK.game.dpadNudge(holdDir);
        SNK.game.setVirtualKey(dpadKey[holdDir], true);
      }
    };
    const stop = () => {
      if (holdTimer) { clearInterval(holdTimer); holdTimer = null; }
      if (holdDir && SNK.game && SNK.game.setVirtualKey) {
        SNK.game.setVirtualKey(dpadKey[holdDir], false);
      }
      holdDir = null;
    };
    for (const b of dpad.querySelectorAll('.dpad-btn')) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        stop();
        holdDir = b.dataset.dir;
        step(true);
        // 摆球需要连续位移；瞄准/力度由主循环按按住状态推进
        holdTimer = setInterval(function () { step(false); }, 75);
        try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      b.addEventListener('pointerup', stop);
      b.addEventListener('pointercancel', stop);
    }
    window.addEventListener('blur', stop);
  }

  // ================================================================
  //  4. 全屏（常驻按钮，不在抽屉里）
  // ================================================================
  const canFullscreen = !!(document.documentElement.requestFullscreen ||
                           document.documentElement.webkitRequestFullscreen);
  if (fullBtn && !canFullscreen) fullBtn.style.display = 'none';

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }
  function toggleFullscreen() {
    try {
      if (isFullscreen()) {
        const ex = document.exitFullscreen || document.webkitExitFullscreen;
        if (ex) ex.call(document);
      } else {
        const rq = document.documentElement.requestFullscreen ||
                   document.documentElement.webkitRequestFullscreen;
        if (rq) {
          const p = rq.call(document.documentElement);
          if (p && p.catch) p.catch(function () {});
        }
      }
    } catch (e) { /* 不支持就安静失败 */ }
  }
  if (fullBtn) fullBtn.addEventListener('click', toggleFullscreen);
  // 全屏切换时视口尺寸突变，任何过渡/动画都会让侧栏“滑一下”。
  // 这两百毫秒里统一关掉，布局直接落位。
  let fsTimer = null;
  function onFullscreenChange() {
    html.classList.add('fs-changing');
    if (fsTimer) clearTimeout(fsTimer);
    fsTimer = setTimeout(function () { html.classList.remove('fs-changing'); }, 400);
    refreshText();
  }
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);

  // 竖屏提示：只出现两秒的短句，不读取也不写存储。
  let tipShown = false;
  let tipTimer = null;
  function refreshRotateTip() {
    if (!rotateTip) return;
    const portrait = window.matchMedia && matchMedia('(orientation: portrait)').matches;
    if (!isMobile() || !portrait) { rotateTip.hidden = true; return; }
    if (tipShown) return;
    tipShown = true;
    rotateTip.hidden = false;
    if (tipTimer) clearTimeout(tipTimer);
    tipTimer = setTimeout(function () {
      tipTimer = null;
      rotateTip.hidden = true;
    }, 2000);
  }
  window.addEventListener('resize', function () {
    if (!window.matchMedia || !matchMedia('(orientation: portrait)').matches) {
      if (rotateTip) rotateTip.hidden = true;
    } else {
      refreshRotateTip();
    }
  });
  window.addEventListener('orientationchange', () => setTimeout(refreshRotateTip, 120));

  // ================================================================
  //  5. 双指缩放 / 平移（只在手机布局 + 2D 俯视）
  // ================================================================
  const z = { s: 1, tx: 0, ty: 0 };
  const ZMAX = 3.5;

  function zoomAllowed() {
    if (!isMobile()) return false;
    if (SNK.game && SNK.game.is3d && SNK.game.is3d()) return false;
    if (document.body.classList.contains('spectating')) return false;
    if (document.body.classList.contains('orbit-view')) return false;
    return true;
  }

  function applyZoom() {
    canvasFit.style.transformOrigin = '0 0';
    canvasFit.style.transform = 'translate(' + z.tx.toFixed(2) + 'px,' +
      z.ty.toFixed(2) + 'px) scale(' + z.s.toFixed(4) + ')';
    if (zoomBtn) zoomBtn.textContent = t('mobile.zoom', { x: (Math.round(z.s * 10) / 10).toFixed(1) });
  }

  function clampZoom() {
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const bw = canvasFit.offsetWidth, bh = canvasFit.offsetHeight;
    z.s = Math.max(1, Math.min(ZMAX, z.s));
    const baseLeft = (sw - bw) / 2;
    const baseTop = (sh - bh) / 2;
    const scaledW = bw * z.s, scaledH = bh * z.s;
    if (scaledW <= sw) z.tx = 0;
    else z.tx = Math.max(sw - baseLeft - scaledW, Math.min(-baseLeft, z.tx));
    if (scaledH <= sh) z.ty = 0;
    else z.ty = Math.max(sh - baseTop - scaledH, Math.min(-baseTop, z.ty));
  }

  function resetZoom() {
    z.s = 1; z.tx = 0; z.ty = 0;
    applyZoom();
  }

  function zoomTo(next) {
    z.s = Math.max(1, Math.min(ZMAX, next));
    clampZoom();
    applyZoom();
  }

  if (zoomBtn) {
    zoomBtn.addEventListener('click', function () {
      if (!zoomAllowed()) return;
      zoomTo(z.s > 1.05 ? 1 : 2);
    });
  }

  function syncZoomState() {
    const ok = zoomAllowed();
    if (!ok && z.s > 1.001) resetZoom();
    if (zoomBtn) {
      zoomBtn.disabled = !ok;
      zoomBtn.style.opacity = ok ? '' : '0.35';
    }
  }
  if (window.MutationObserver) {
    new MutationObserver(syncZoomState).observe(document.body, {
      attributes: true, attributeFilter: ['class'],
    });
  }

  let pinch = null;

  function touchDist(a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
  function touchMid(a, b) {
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
  }

  canvas.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 2 || !zoomAllowed()) return;
    e.preventDefault();
    const a = e.touches[0], b = e.touches[1];
    const rect = stage.getBoundingClientRect();
    pinch = {
      dist: Math.max(1, touchDist(a, b)),
      mid: touchMid(a, b),
      s: z.s,
      px: ((touchMid(a, b).x - rect.left) - ((rect.width - canvasFit.offsetWidth) / 2) - z.tx) / z.s,
      py: ((touchMid(a, b).y - rect.top) - ((rect.height - canvasFit.offsetHeight) / 2) - z.ty) / z.s,
    };
  }, { passive: false });

  canvas.addEventListener('touchmove', function (e) {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const a = e.touches[0], b = e.touches[1];
    const rect = stage.getBoundingClientRect();
    const mid = touchMid(a, b);
    const nextScale = Math.max(1, Math.min(ZMAX, pinch.s * touchDist(a, b) / pinch.dist));
    const baseLeft = rect.left + (rect.width - canvasFit.offsetWidth) / 2;
    const baseTop = rect.top + (rect.height - canvasFit.offsetHeight) / 2;
    z.s = nextScale;
    z.tx = (mid.x - baseLeft) - pinch.px * nextScale;
    z.ty = (mid.y - baseTop) - pinch.py * nextScale;
    clampZoom();
    applyZoom();
  }, { passive: false });

  function endPinch(e) {
    if (!pinch) return;
    if (e.touches && e.touches.length >= 2) return;
    pinch = null;
    clampZoom();
    applyZoom();
  }
  canvas.addEventListener('touchend', endPinch, { passive: true });
  canvas.addEventListener('touchcancel', endPinch, { passive: true });

  let zoomClampTimer = null;
  window.addEventListener('resize', function () {
    if (zoomClampTimer) clearTimeout(zoomClampTimer);
    zoomClampTimer = setTimeout(function () {
      if (!zoomAllowed() || z.s <= 1.001) resetZoom();
      else { clampZoom(); applyZoom(); }
    }, 180);
  });

  // ================================================================
  //  6. 文案
  // ================================================================
  function refreshText() {
    const title = $('mobileSheetTitle');
    if (title) title.textContent = t('mobile.menu');
    const secs = sheetBody.querySelectorAll('.mobile-sheet-sec-title');
    for (const h of secs) h.textContent = t(h.dataset.key || 'mobile.menu');
    if (fullBtn && canFullscreen) {
      const txt = isFullscreen() ? t('mobile.fullscreenExit') : t('mobile.fullscreen');
      fullBtn.title = txt;
      fullBtn.setAttribute('aria-label', txt);
    }
    if (desktopLayoutBtn) desktopLayoutBtn.textContent = t('mobile.desktopLayout');
    if (mobileLayoutBtn) mobileLayoutBtn.textContent = t('mobile.mobileLayout');
    applyZoom();
    if (foot) foot.innerHTML = t('mobile.foot');
    syncZoomState();
    const rt = $('rotateTipTitle');
    if (rt) rt.textContent = t('mobile.rotateTitle');
    if (hudToggle) hudToggle.setAttribute('aria-expanded', String(!document.body.classList.contains('side-collapsed')));
    if (fineBtn) fineBtn.textContent = t('mobile.fine');
    if (fineBtn && SNK.game && SNK.game.isPrecise) setFineUI(SNK.game.isPrecise());
    refreshFpQuick();
    refreshOrbitQuick();
    if (hideBtn) hideBtn.textContent = t('mobile.hideUi');
    if (observeBtn) {
      const fp = !!(SNK.game && SNK.game.isFirstPerson && SNK.game.isFirstPerson());
      observeBtn.style.display = fp ? '' : 'none';
      observeBtn.textContent = t(SNK.game && SNK.game.isFpObserve && SNK.game.isFpObserve()
        ? 'mobile.shotView' : 'mobile.observeView');
    }
    refreshRotateTip();
  }

  refreshText();
  applyZoom();

  SNK.mobile = {
    isMobile,
    enter: enterMobile,
    exit: exitMobile,
    openMenu: openMenu,
    closeMenu: closeMenu,
    resetZoom: resetZoom,
    syncZoom: syncZoomState,
    getZoom: function () { return z.s; },
    refreshText: refreshText,
  };
})(window.SNK = window.SNK || {});
