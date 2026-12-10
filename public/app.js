// AirDeck Comfort Edition — Tactile Precision Trackpad & Bed Remote

const settings = {
  sensitivity: Number(localStorage.getItem('ad_sens') || 1.8),
  scrollSpeed: Number(localStorage.getItem('ad_scroll') || 1.3),
  gameSens: Number(localStorage.getItem('ad_gamesens') || 2.4),
  autoSprint: localStorage.getItem('ad_autosprint') !== '0',
  gamePreset: localStorage.getItem('ad_gamepreset') === 'lol' ? 'lol' : 'wasd',
  autoEnter: localStorage.getItem('ad_autoenter') === '1',
  liveType: localStorage.getItem('ad_livetype') === '1',
  wakeLock: localStorage.getItem('ad_wakelock') !== '0',
  naturalScroll: localStorage.getItem('ad_natural') === '1',
  haptic: localStorage.getItem('ad_haptic') !== '0',
  nightDim: localStorage.getItem('ad_nightdim') === '1',
  leftHand: localStorage.getItem('ad_lefthand') === '1',
};

const urlParams = new URLSearchParams(window.location.search);
let savedPin = urlParams.get('pin') || localStorage.getItem('ad_pin') || '';
if (urlParams.get('pin')) {
  localStorage.setItem('ad_pin', urlParams.get('pin'));
}

let ws = null;
let isAuthed = false;
let serverSupportsScreen = false;
let pcName = '';
let pingMs = null;
let dragLocked = false;
let wakeLockSentinel = null;
let recentTexts = [];

const connDot = document.getElementById('connDot');
const statusText = document.getElementById('statusText');
const restrictedWarn = document.getElementById('restrictedWarn');
const connDetails = document.getElementById('connDetails');
const authOverlay = document.getElementById('authOverlay');
const authForm = document.getElementById('authForm');
const pinInput = document.getElementById('pinInput');
const authErr = document.getElementById('authErr');
const toastEl = document.getElementById('toast');
const btnNightDim = document.getElementById('btnNightDim');
const btnFlipHand = document.getElementById('btnFlipHand');
const padWrapper = document.getElementById('padWrapper');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1900);
}

function vibrate(ms = 10) {
  if (settings.haptic && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

// ========================
// COMFORT MODES: NIGHT DIM, LEFT/RIGHT HAND, WAKE LOCK
// ========================
function applyComfortPrefs() {
  document.body.classList.toggle('night-dim', settings.nightDim);
  btnNightDim.classList.toggle('active', settings.nightDim);
  padWrapper.classList.toggle('left-hand', settings.leftHand);
  btnFlipHand.classList.toggle('active', settings.leftHand);
}
applyComfortPrefs();

btnNightDim.addEventListener('click', () => {
  settings.nightDim = !settings.nightDim;
  localStorage.setItem('ad_nightdim', settings.nightDim ? '1' : '0');
  applyComfortPrefs();
  vibrate(8);
  showToast(settings.nightDim ? 'Gece kısık ekran açık' : 'Normal parlaklık');
});

btnFlipHand.addEventListener('click', () => {
  settings.leftHand = !settings.leftHand;
  localStorage.setItem('ad_lefthand', settings.leftHand ? '1' : '0');
  applyComfortPrefs();
  vibrate(8);
  showToast(settings.leftHand ? 'Scroll şeridi solda' : 'Scroll şeridi sağda');
});

async function updateWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    if (settings.wakeLock && document.visibilityState === 'visible') {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => {
          wakeLockSentinel = null;
        });
      }
    } else if (wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch {
    // Wake Lock unsupported or requires user gesture
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void updateWakeLock();
});
window.addEventListener('pointerdown', () => void updateWakeLock(), { once: true });

// ========================
// WEBSOCKET CONNECTION
// ========================
function updateStatus() {
  if (isAuthed) {
    connDot.classList.add('online');
    statusText.textContent = pingMs !== null ? `${pingMs} ms` : 'Bağlı';
    connDetails.textContent = `Bağlı bilgisayar: ${pcName} (${window.location.host})`;
  } else {
    connDot.classList.remove('online');
    statusText.textContent = 'Bekliyor…';
  }
}

function connectWs() {
  if (ws) {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const query = savedPin ? `?pin=${encodeURIComponent(savedPin)}` : '';
  ws = new WebSocket(`${proto}://${window.location.host}/ws${query}`);
  ws.binaryType = 'blob';

  ws.onmessage = (evt) => {
    // Binary WebSocket frame = Live PC Screen JPEG!
    if (evt.data instanceof Blob) {
      handleScreenFrameBlob(evt.data);
      return;
    }

    let msg;
    try {
      msg = JSON.parse(evt.data);
    } catch {
      return;
    }

    if (typeof msg.desktopAccessOk === 'boolean') {
      restrictedWarn.classList.toggle('hidden', msg.desktopAccessOk);
    }
    if (typeof msg.supportsScreen === 'boolean') {
      serverSupportsScreen = msg.supportsScreen;
    }

    if (msg.type === 'auth') {
      if (msg.ok) {
        isAuthed = true;
        pcName = msg.hostname || 'PC';
        authOverlay.classList.add('hidden');
        authErr.textContent = '';
        updateStatus();
        if (activeTab === 'screen') startScreenStream();
      } else {
        isAuthed = false;
        authOverlay.classList.remove('hidden');
        authErr.textContent = msg.error || 'PIN hatalı';
      }
    } else if (msg.type === 'auth_required') {
      isAuthed = false;
      pcName = msg.hostname || 'PC';
      authOverlay.classList.remove('hidden');
      updateStatus();
    } else if (msg.type === 'pong' && typeof msg.ts === 'number') {
      pingMs = Math.max(1, Math.round(performance.now() - msg.ts));
      updateStatus();
    } else if (msg.type === 'toast' && msg.message) {
      showToast(msg.message);
    }
  };

  ws.onclose = () => {
    isAuthed = false;
    updateStatus();
    setTimeout(connectWs, 1800);
  };
}

setInterval(() => {
  if (isAuthed) send({ type: 'ping', ts: performance.now() });
}, 4000);

authForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const pin = pinInput.value.trim();
  if (!pin) return;
  savedPin = pin;
  localStorage.setItem('ad_pin', pin);
  send({ type: 'auth', pin });
});

// ========================
// TAB NAVIGATION (AUTO-START / STOP LIVE SCREEN STREAM FOR 0% IDLE CPU!)
// ========================
let activeTab = 'touchpad';
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    activeTab = tab;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`view-${tab}`).classList.add('active');
    if (tab === 'screen') startScreenStream();
    else stopScreenStream();
    vibrate(6);
  });
});

// ========================
// PRECISION MULTI-TOUCH TRACKPAD (1/2/3 Fingers + Glow!)
// ========================
const touchpad = document.getElementById('touchpad');
const fingerGlow = document.getElementById('fingerGlow');
const padRipple = document.getElementById('padRipple');
const padHint = document.getElementById('padHint');
const padCornerBadge = document.getElementById('padCornerBadge');

let activeTouches = new Map();
let touchStartTime = 0;
let maxTouchCount = 0;
let totalMoveDist = 0;
let lastTapTime = 0;
let accumX = 0;
let accumY = 0;
let accumScrollY = 0;
let hasUsedPad = false;

function moveFingerGlow(clientX, clientY) {
  const rect = touchpad.getBoundingClientRect();
  fingerGlow.style.left = `${clientX - rect.left}px`;
  fingerGlow.style.top = `${clientY - rect.top}px`;
  fingerGlow.classList.add('visible');
}

function showRipple(clientX, clientY) {
  const rect = touchpad.getBoundingClientRect();
  padRipple.style.left = `${clientX - rect.left}px`;
  padRipple.style.top = `${clientY - rect.top}px`;
  padRipple.classList.add('show');
  setTimeout(() => padRipple.classList.remove('show'), 210);
}

// Mouse preview support on desktop
let mouseDownOnPad = false;
let lastMouseX = 0;
let lastMouseY = 0;

touchpad.addEventListener('mousedown', (e) => {
  mouseDownOnPad = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  totalMoveDist = 0;
  touchStartTime = performance.now();
  moveFingerGlow(e.clientX, e.clientY);
});

window.addEventListener('mousemove', (e) => {
  if (!mouseDownOnPad) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  totalMoveDist += Math.hypot(dx, dy);
  moveFingerGlow(e.clientX, e.clientY);
  send({ type: 'move', dx: Math.round(dx * settings.sensitivity), dy: Math.round(dy * settings.sensitivity) });
});

window.addEventListener('mouseup', (e) => {
  if (!mouseDownOnPad) return;
  mouseDownOnPad = false;
  fingerGlow.classList.remove('visible');
  if (totalMoveDist < 6 && performance.now() - touchStartTime < 260) {
    showRipple(e.clientX, e.clientY);
    send({ type: 'click', button: 'left' });
  }
});

// Phone Multi-Touch
touchpad.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    if (!hasUsedPad) {
      hasUsedPad = true;
      padHint.classList.add('faded');
    }
    touchpad.classList.add('active-touch');
    if (activeTouches.size === 0) {
      touchStartTime = performance.now();
      maxTouchCount = 0;
      totalMoveDist = 0;
      accumX = 0;
      accumY = 0;
      accumScrollY = 0;
    }
    for (const t of e.changedTouches) {
      activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    maxTouchCount = Math.max(maxTouchCount, activeTouches.size);
    if (e.touches[0]) moveFingerGlow(e.touches[0].clientX, e.touches[0].clientY);
    padCornerBadge.textContent =
      maxTouchCount === 2 ? 'Scroll' : maxTouchCount >= 3 ? 'Orta Tık' : dragLocked ? 'Sürükle' : 'Trackpad';
  },
  { passive: false },
);

touchpad.addEventListener(
  'touchmove',
  (e) => {
    e.preventDefault();
    if (e.touches[0]) moveFingerGlow(e.touches[0].clientX, e.touches[0].clientY);

    if (e.touches.length === 1 && maxTouchCount === 1) {
      const t = e.touches[0];
      const prev = activeTouches.get(t.identifier);
      if (prev) {
        const rawDx = t.clientX - prev.x;
        const rawDy = t.clientY - prev.y;
        const dist = Math.hypot(rawDx, rawDy);
        totalMoveDist += dist;

        const accel = 1 + Math.min(2.05, dist * 0.052);
        accumX += rawDx * settings.sensitivity * accel;
        accumY += rawDy * settings.sensitivity * accel;

        const sendX = Math.trunc(accumX);
        const sendY = Math.trunc(accumY);
        if (sendX !== 0 || sendY !== 0) {
          accumX -= sendX;
          accumY -= sendY;
          send({ type: 'move', dx: sendX, dy: sendY });
        }
      }
      activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    } else if (e.touches.length === 2) {
      let sumDy = 0;
      let count = 0;
      for (const t of e.touches) {
        const prev = activeTouches.get(t.identifier);
        if (prev) {
          sumDy += t.clientY - prev.y;
          count++;
        }
        activeTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
      if (count > 0) {
        const avgDy = sumDy / count;
        totalMoveDist += Math.abs(avgDy);
        const dir = settings.naturalScroll ? 1 : -1;
        accumScrollY += avgDy * 4.8 * settings.scrollSpeed * dir;
        if (Math.abs(accumScrollY) >= 24) {
          const emit = Math.round(accumScrollY);
          accumScrollY = 0;
          send({ type: 'scroll', dy: emit });
        }
      }
    }
  },
  { passive: false },
);

touchpad.addEventListener(
  'touchend',
  (e) => {
    e.preventDefault();
    const lastTouch = e.changedTouches[0];
    for (const t of e.changedTouches) {
      activeTouches.delete(t.identifier);
    }

    if (activeTouches.size === 0) {
      touchpad.classList.remove('active-touch');
      fingerGlow.classList.remove('visible');
      padCornerBadge.textContent = dragLocked ? 'Sürükle' : 'Trackpad';

      const duration = performance.now() - touchStartTime;
      if (totalMoveDist < 12 && duration < 280) {
        showRipple(lastTouch.clientX, lastTouch.clientY);
        if (maxTouchCount === 1) {
          const now = performance.now();
          vibrate(8);
          if (now - lastTapTime < 260) {
            send({ type: 'dblclick' });
            lastTapTime = 0;
          } else {
            send({ type: 'click', button: 'left' });
            lastTapTime = now;
          }
        } else if (maxTouchCount === 2) {
          vibrate(15);
          send({ type: 'click', button: 'right' });
        } else if (maxTouchCount >= 3) {
          vibrate(18);
          send({ type: 'click', button: 'middle' });
          showToast('Orta Tık');
        }
      }
    }
  },
  { passive: false },
);

// Ergonomic Side Scroll Rail
const scrollStrip = document.getElementById('scrollStrip');
let stripLastY = 0;
let stripAccum = 0;

scrollStrip.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    scrollStrip.classList.add('scrolling');
    stripLastY = e.touches[0].clientY;
    stripAccum = 0;
  },
  { passive: false },
);

scrollStrip.addEventListener(
  'touchmove',
  (e) => {
    e.preventDefault();
    const y = e.touches[0].clientY;
    const dy = y - stripLastY;
    stripLastY = y;
    const dir = settings.naturalScroll ? 1 : -1;
    stripAccum += dy * 5.4 * settings.scrollSpeed * dir;
    if (Math.abs(stripAccum) >= 24) {
      const emit = Math.round(stripAccum);
      stripAccum = 0;
      send({ type: 'scroll', dy: emit });
    }
  },
  { passive: false },
);

scrollStrip.addEventListener('touchend', () => scrollStrip.classList.remove('scrolling'));

// Mouse Buttons
document.getElementById('btnLeftClick').addEventListener('click', () => {
  vibrate(8);
  send({ type: 'click', button: 'left' });
});

document.getElementById('btnRightClick').addEventListener('click', () => {
  vibrate(14);
  send({ type: 'click', button: 'right' });
});

const btnDragLock = document.getElementById('btnDragLock');
btnDragLock.addEventListener('click', () => {
  dragLocked = !dragLocked;
  btnDragLock.classList.toggle('active', dragLocked);
  touchpad.classList.toggle('dragging', dragLocked);
  padCornerBadge.textContent = dragLocked ? 'Sürükle' : 'Trackpad';
  vibrate(14);
  if (dragLocked) {
    send({ type: 'down', button: 'left' });
    showToast('Sürükleme açık');
  } else {
    send({ type: 'up', button: 'left' });
    showToast('Bırakıldı');
  }
});

// ========================
// TURKISH TYPING + RECENT PHRASES
// ========================
const quickTypeForm = document.getElementById('quickTypeForm');
const quickTypeInput = document.getElementById('quickTypeInput');
const recentCard = document.getElementById('recentCard');
const recentChips = document.getElementById('recentChips');

let prevLiveVal = '';
let isComposing = false;

function recordRecent(text) {
  const clean = text.trim();
  if (!clean || clean.length < 2) return;
  recentTexts = [clean, ...recentTexts.filter((t) => t !== clean)].slice(0, 8);
  recentCard.style.display = recentTexts.length > 0 ? 'flex' : 'none';
  recentChips.innerHTML = '';
  const writeRecent = document.getElementById('writeRecentChips');
  if (writeRecent) {
    writeRecent.style.display = recentTexts.length > 0 ? 'flex' : 'none';
    writeRecent.innerHTML = '';
  }
  for (const item of recentTexts) {
    const chip = document.createElement('button');
    chip.className = 'recent-chip';
    chip.textContent = item;
    chip.addEventListener('click', () => {
      vibrate(8);
      send({ type: 'text', text: item });
      if (settings.autoEnter) send({ type: 'key', key: 'enter' });
      showToast('Tekrar yazıldı');
    });
    recentChips.appendChild(chip);

    if (writeRecent) {
      const wChip = document.createElement('button');
      wChip.className = 'recent-chip';
      wChip.textContent = item;
      wChip.addEventListener('click', () => {
        const ta = document.getElementById('writeTextarea');
        ta.value = item;
        ta.focus();
        updateWriteCounter();
      });
      writeRecent.appendChild(wChip);
    }
  }
}

quickTypeInput.addEventListener('compositionstart', () => {
  isComposing = true;
});

quickTypeInput.addEventListener('compositionend', () => {
  isComposing = false;
  if (settings.liveType) syncLiveInput();
});

function syncLiveInput() {
  const val = quickTypeInput.value;
  if (val.length > prevLiveVal.length && val.startsWith(prevLiveVal)) {
    send({ type: 'text', text: val.slice(prevLiveVal.length) });
  } else if (val.length < prevLiveVal.length) {
    for (let i = 0; i < prevLiveVal.length - val.length; i++) {
      send({ type: 'key', key: 'backspace' });
    }
  } else if (val !== prevLiveVal) {
    for (let i = 0; i < prevLiveVal.length; i++) send({ type: 'key', key: 'backspace' });
    if (val) send({ type: 'text', text: val });
  }
  prevLiveVal = val;
}

quickTypeInput.addEventListener('input', () => {
  if (settings.liveType && !isComposing) syncLiveInput();
});

quickTypeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = quickTypeInput.value;
  if (!settings.liveType && txt) {
    send({ type: 'text', text: txt });
    if (settings.autoEnter) send({ type: 'key', key: 'enter' });
    recordRecent(txt);
    vibrate(8);
    showToast(settings.autoEnter ? 'Gönderildi ↵' : 'Yazıldı');
  } else if (settings.liveType) {
    send({ type: 'key', key: 'enter' });
  }
  quickTypeInput.value = '';
  prevLiveVal = '';
});

// ========================
// HOLD-TO-REPEAT KEYS (Volume, Backspace, Arrows!)
// ========================
document.querySelectorAll('[data-key]').forEach((btn) => {
  const key = btn.dataset.key;
  const repeatable = btn.dataset.repeat === '1';

  if (!repeatable) {
    btn.addEventListener('click', () => {
      vibrate(8);
      send({ type: 'key', key });
    });
    return;
  }

  let holdTimer = null;
  let repeatTimer = null;

  const stopRepeat = () => {
    clearTimeout(holdTimer);
    clearInterval(repeatTimer);
    holdTimer = null;
    repeatTimer = null;
  };

  const startHold = (e) => {
    e.preventDefault();
    vibrate(8);
    send({ type: 'key', key });
    stopRepeat();
    holdTimer = setTimeout(() => {
      repeatTimer = setInterval(() => {
        send({ type: 'key', key });
      }, 95);
    }, 340);
  };

  btn.addEventListener('pointerdown', startHold);
  btn.addEventListener('pointerup', stopRepeat);
  btn.addEventListener('pointercancel', stopRepeat);
  btn.addEventListener('pointerleave', stopRepeat);
});

document.querySelectorAll('[data-sleep]').forEach((btn) => {
  btn.addEventListener('click', () => {
    vibrate(14);
    send({ type: 'sleep', minutes: Number(btn.dataset.sleep) });
  });
});

// ========================
// SETTINGS CONTROLS
// ========================
const sensRange = document.getElementById('sensRange');
const sensVal = document.getElementById('sensVal');
sensRange.value = String(settings.sensitivity);
sensVal.textContent = `${settings.sensitivity.toFixed(1)}x`;
sensRange.addEventListener('input', () => {
  settings.sensitivity = Number(sensRange.value);
  sensVal.textContent = `${settings.sensitivity.toFixed(1)}x`;
  localStorage.setItem('ad_sens', String(settings.sensitivity));
});

const scrollRange = document.getElementById('scrollRange');
const scrollVal = document.getElementById('scrollVal');
scrollRange.value = String(settings.scrollSpeed);
scrollVal.textContent = `${settings.scrollSpeed.toFixed(1)}x`;
scrollRange.addEventListener('input', () => {
  settings.scrollSpeed = Number(scrollRange.value);
  scrollVal.textContent = `${settings.scrollSpeed.toFixed(1)}x`;
  localStorage.setItem('ad_scroll', String(settings.scrollSpeed));
});

const chkAutoEnter = document.getElementById('chkAutoEnter');
chkAutoEnter.checked = settings.autoEnter;
chkAutoEnter.addEventListener('change', () => {
  settings.autoEnter = chkAutoEnter.checked;
  localStorage.setItem('ad_autoenter', settings.autoEnter ? '1' : '0');
});

const chkLiveType = document.getElementById('chkLiveType');
chkLiveType.checked = settings.liveType;
chkLiveType.addEventListener('change', () => {
  settings.liveType = chkLiveType.checked;
  localStorage.setItem('ad_livetype', settings.liveType ? '1' : '0');
  quickTypeInput.placeholder = settings.liveType
    ? 'Anlık yaz (her harf anında gider)…'
    : 'Yaz ve Gönder’e bas…';
});

const chkWakeLock = document.getElementById('chkWakeLock');
chkWakeLock.checked = settings.wakeLock;
chkWakeLock.addEventListener('change', () => {
  settings.wakeLock = chkWakeLock.checked;
  localStorage.setItem('ad_wakelock', settings.wakeLock ? '1' : '0');
  void updateWakeLock();
});

const chkNaturalScroll = document.getElementById('chkNaturalScroll');
chkNaturalScroll.checked = settings.naturalScroll;
chkNaturalScroll.addEventListener('change', () => {
  settings.naturalScroll = chkNaturalScroll.checked;
  localStorage.setItem('ad_natural', settings.naturalScroll ? '1' : '0');
});

const chkHaptic = document.getElementById('chkHaptic');
chkHaptic.checked = settings.haptic;
chkHaptic.addEventListener('change', () => {
  settings.haptic = chkHaptic.checked;
  localStorage.setItem('ad_haptic', settings.haptic ? '1' : '0');
});

document.getElementById('btnReconnect').addEventListener('click', () => {
  authOverlay.classList.remove('hidden');
  pinInput.value = '';
  pinInput.focus();
});

// ========================
// GAME MODE: LANDSCAPE WASD + LEAGUE OF LEGENDS (LoL)
// ========================
const gameOverlay = document.getElementById('gameOverlay');
const gameStageWasd = document.getElementById('gameStageWasd');
const gameStageLol = document.getElementById('gameStageLol');
const gameTopLeftWasd = document.getElementById('gameTopLeftWasd');
const gameTopLeftLol = document.getElementById('gameTopLeftLol');
const btnSwitchGameMode = document.getElementById('btnSwitchGameMode');
const gameLeftZone = document.getElementById('gameLeftZone');
const gameRightZone = document.getElementById('gameRightZone');
const lolTrackpad = document.getElementById('lolTrackpad');
const joyBase = document.getElementById('joyBase');
const joyKnob = document.getElementById('joyKnob');
const gameSensRange = document.getElementById('gameSensRange');
const gameSensVal = document.getElementById('gameSensVal');
const gameOverlaySens = document.getElementById('gameOverlaySens');
const chkAutoSprint = document.getElementById('chkAutoSprint');

function updateGameSensUI() {
  const txt = `${settings.gameSens.toFixed(1)}x`;
  gameSensRange.value = String(settings.gameSens);
  gameSensVal.textContent = txt;
  gameOverlaySens.textContent = txt;
}
updateGameSensUI();

gameSensRange.addEventListener('input', () => {
  settings.gameSens = Number(gameSensRange.value);
  localStorage.setItem('ad_gamesens', String(settings.gameSens));
  updateGameSensUI();
});

document.getElementById('btnGameSensDown').addEventListener('click', () => {
  settings.gameSens = Math.max(0.8, Math.round((settings.gameSens - 0.2) * 10) / 10);
  localStorage.setItem('ad_gamesens', String(settings.gameSens));
  updateGameSensUI();
});

document.getElementById('btnGameSensUp').addEventListener('click', () => {
  settings.gameSens = Math.min(6.0, Math.round((settings.gameSens + 0.2) * 10) / 10);
  localStorage.setItem('ad_gamesens', String(settings.gameSens));
  updateGameSensUI();
});

chkAutoSprint.checked = settings.autoSprint;
chkAutoSprint.addEventListener('change', () => {
  settings.autoSprint = chkAutoSprint.checked;
  localStorage.setItem('ad_autosprint', settings.autoSprint ? '1' : '0');
});

function applyGamePreset(preset) {
  const safePreset = preset === 'lol' ? 'lol' : 'wasd';
  settings.gamePreset = safePreset;
  localStorage.setItem('ad_gamepreset', safePreset);
  document.querySelectorAll('.preset-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.preset === safePreset);
  });

  const isLol = safePreset === 'lol';
  gameStageWasd.style.display = isLol ? 'none' : 'grid';
  gameStageLol.style.display = isLol ? 'grid' : 'none';
  gameTopLeftWasd.style.display = isLol ? 'none' : 'flex';
  gameTopLeftLol.style.display = isLol ? 'flex' : 'none';
  btnSwitchGameMode.textContent = isLol ? 'Mod: LoL' : 'Mod: WASD';
  bindGameButtons();
}

document.querySelectorAll('.preset-card').forEach((card) => {
  card.addEventListener('click', () => {
    vibrate(8);
    applyGamePreset(card.dataset.preset);
  });
});

btnSwitchGameMode.addEventListener('click', () => {
  resetJoystick();
  send({ type: 'release_all' });
  applyGamePreset(settings.gamePreset === 'lol' ? 'wasd' : 'lol');
  vibrate(10);
});

// Track held WASD + Sprint keys cleanly so we only send deltas (zero key spam!)
const heldJoyKeys = new Set();
function setJoyKeys(desiredKeys) {
  for (const k of heldJoyKeys) {
    if (!desiredKeys.has(k)) {
      heldJoyKeys.delete(k);
      send({ type: 'keyup', key: k });
    }
  }
  for (const k of desiredKeys) {
    if (!heldJoyKeys.has(k)) {
      heldJoyKeys.add(k);
      send({ type: 'keydown', key: k });
    }
  }
}

let joyTouchId = null;
let joyOriginX = 0;
let joyOriginY = 0;
const JOY_MAX_RADIUS = 56;

function updateJoystick(clientX, clientY) {
  const dx = clientX - joyOriginX;
  const dy = clientY - joyOriginY;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(JOY_MAX_RADIUS, dist);
  const angle = Math.atan2(dy, dx);
  const kx = Math.cos(angle) * clamped;
  const ky = Math.sin(angle) * clamped;
  joyKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;

  const desired = new Set();
  const deadzone = 15;
  if (dist > deadzone) {
    const nx = dx / dist;
    const ny = dy / dist;
    // Smooth 8-way directional mapping (diagonals work naturally!)
    if (ny < -0.36) desired.add('w');
    if (ny > 0.36) desired.add('s');
    if (nx < -0.36) desired.add('a');
    if (nx > 0.36) desired.add('d');

    const sprinting = settings.autoSprint && dist > JOY_MAX_RADIUS * 0.86 && desired.has('w');
    joyBase.classList.toggle('sprinting', sprinting);
    if (sprinting) desired.add('shift');
  } else {
    joyBase.classList.remove('sprinting');
  }

  setJoyKeys(desired);
}

function resetJoystick() {
  joyTouchId = null;
  joyKnob.style.transform = 'translate(-50%, -50%)';
  joyBase.classList.remove('sprinting');
  setJoyKeys(new Set());
}

// Left Zone: Dynamic Floating Analog Stick (ignores touches starting on buttons)
gameLeftZone.addEventListener(
  'touchstart',
  (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (joyTouchId !== null) return;
    const t = e.changedTouches[0];
    joyTouchId = t.identifier;
    const rect = gameLeftZone.getBoundingClientRect();
    joyOriginX = t.clientX;
    joyOriginY = t.clientY;
    // Float joystick base right under the user's thumb (clamped neatly inside zone)
    const relX = Math.max(72, Math.min(rect.width - 72, t.clientX - rect.left));
    const relY = Math.max(115, Math.min(rect.height - 90, t.clientY - rect.top));
    joyBase.style.left = `${relX}px`;
    joyBase.style.top = `${relY}px`;
    joyOriginX = rect.left + relX;
    joyOriginY = rect.top + relY;
    updateJoystick(t.clientX, t.clientY);
  },
  { passive: false },
);

gameLeftZone.addEventListener(
  'touchmove',
  (e) => {
    if (joyTouchId === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) {
        e.preventDefault();
        updateJoystick(t.clientX, t.clientY);
      }
    }
  },
  { passive: false },
);

const onJoyEnd = (e) => {
  if (joyTouchId === null) return;
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) {
      resetJoystick();
    }
  }
};
gameLeftZone.addEventListener('touchend', onJoyEnd);
gameLeftZone.addEventListener('touchcancel', onJoyEnd);

// Right Zone: Smooth 360 Free-Look Camera Control (independent touch identifier!)
let camTouchId = null;
let camLastX = 0;
let camLastY = 0;
let camAccumX = 0;
let camAccumY = 0;

gameRightZone.addEventListener(
  'touchstart',
  (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (camTouchId !== null) return;
    const t = e.changedTouches[0];
    camTouchId = t.identifier;
    camLastX = t.clientX;
    camLastY = t.clientY;
    camAccumX = 0;
    camAccumY = 0;
  },
  { passive: false },
);

gameRightZone.addEventListener(
  'touchmove',
  (e) => {
    if (camTouchId === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === camTouchId) {
        e.preventDefault();
        const rawDx = t.clientX - camLastX;
        const rawDy = t.clientY - camLastY;
        camLastX = t.clientX;
        camLastY = t.clientY;

        // Smooth linear game camera look with subtle flick boost
        const speed = Math.hypot(rawDx, rawDy);
        const boost = 1 + Math.min(0.85, speed * 0.02);
        camAccumX += rawDx * settings.gameSens * boost;
        camAccumY += rawDy * settings.gameSens * boost;

        const mx = Math.trunc(camAccumX);
        const my = Math.trunc(camAccumY);
        if (mx !== 0 || my !== 0) {
          camAccumX -= mx;
          camAccumY -= my;
          send({ type: 'move', dx: mx, dy: my });
        }
      }
    }
  },
  { passive: false },
);

const onCamEnd = (e) => {
  if (camTouchId === null) return;
  for (const t of e.changedTouches) {
    if (t.identifier === camTouchId) {
      camTouchId = null;
    }
  }
};
gameRightZone.addEventListener('touchend', onCamEnd);
gameRightZone.addEventListener('touchcancel', onCamEnd);

// LoL Dedicated Cursor Pad: Smooth cursor move, 1-finger tap = Right Click (Move/Attack!), 2-finger tap = Left Click!
const lolTouches = new Map();
let lolStartTime = 0;
let lolMaxCount = 0;
let lolDist = 0;
let lolAccumX = 0;
let lolAccumY = 0;

lolTrackpad.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    if (lolTouches.size === 0) {
      lolStartTime = performance.now();
      lolMaxCount = 0;
      lolDist = 0;
      lolAccumX = 0;
      lolAccumY = 0;
    }
    for (const t of e.changedTouches) {
      lolTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    lolMaxCount = Math.max(lolMaxCount, lolTouches.size);
  },
  { passive: false },
);

lolTrackpad.addEventListener(
  'touchmove',
  (e) => {
    e.preventDefault();
    if (e.touches.length === 1 && lolMaxCount === 1) {
      const t = e.touches[0];
      const prev = lolTouches.get(t.identifier);
      if (prev) {
        const dx = t.clientX - prev.x;
        const dy = t.clientY - prev.y;
        const d = Math.hypot(dx, dy);
        lolDist += d;
        const accel = 1 + Math.min(1.6, d * 0.04);
        lolAccumX += dx * settings.gameSens * 0.85 * accel;
        lolAccumY += dy * settings.gameSens * 0.85 * accel;
        const mx = Math.trunc(lolAccumX);
        const my = Math.trunc(lolAccumY);
        if (mx !== 0 || my !== 0) {
          lolAccumX -= mx;
          lolAccumY -= my;
          send({ type: 'move', dx: mx, dy: my });
        }
      }
      lolTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
  },
  { passive: false },
);

const onLolEnd = (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    lolTouches.delete(t.identifier);
  }
  if (lolTouches.size === 0) {
    const dur = performance.now() - lolStartTime;
    if (lolDist < 12 && dur < 260) {
      vibrate(8);
      if (lolMaxCount >= 2) {
        send({ type: 'click', button: 'left' });
      } else {
        send({ type: 'click', button: 'right' });
      }
    }
  }
};
lolTrackpad.addEventListener('touchend', onLolEnd, { passive: false });
lolTrackpad.addEventListener('touchcancel', onLolEnd, { passive: false });

// Multi-Touch Game Buttons (Tap keys, Hold keys, Hold mouse L2/R2!)
function bindGameButtons() {
  gameOverlay.querySelectorAll('[data-gkey], [data-ghold], [data-gmouse]').forEach((el) => {
    if (el.dataset.bound === '1') return;
    el.dataset.bound = '1';

    const tapKey = el.dataset.gkey;
    const holdKey = el.dataset.ghold;
    const holdMouse = el.dataset.gmouse;

    const pressStart = (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('pressed');
      vibrate(10);
      if (tapKey) send({ type: 'key', key: tapKey });
      else if (holdKey) send({ type: 'keydown', key: holdKey });
      else if (holdMouse) send({ type: 'down', button: holdMouse });
    };

    const pressEnd = (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('pressed');
      if (holdKey) send({ type: 'keyup', key: holdKey });
      else if (holdMouse) send({ type: 'up', button: holdMouse });
    };

    el.addEventListener('touchstart', pressStart, { passive: false });
    el.addEventListener('touchend', pressEnd, { passive: false });
    el.addEventListener('touchcancel', pressEnd, { passive: false });
    el.addEventListener('mousedown', pressStart);
    el.addEventListener('mouseup', pressEnd);
    el.addEventListener('mouseleave', () => {
      if (el.classList.contains('pressed')) {
        el.classList.remove('pressed');
        if (holdKey) send({ type: 'keyup', key: holdKey });
        else if (holdMouse) send({ type: 'up', button: holdMouse });
      }
    });
  });
}

applyGamePreset(settings.gamePreset);

// Launch & Exit Fullscreen Landscape Game Mode
document.getElementById('btnLaunchGame').addEventListener('click', async () => {
  vibrate(14);
  gameOverlay.classList.remove('hidden');
  void updateWakeLock();
  try {
    if (document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
    if (screen.orientation && screen.orientation.lock) {
      await screen.orientation.lock('landscape');
    }
  } catch {
    // Some mobile browsers (iOS Safari) require manual landscape rotation — works great either way!
  }
});

function exitGameMode() {
  resetJoystick();
  camTouchId = null;
  send({ type: 'release_all' });
  gameOverlay.classList.add('hidden');
  try {
    if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen();
    }
  } catch {
    // ignore
  }
}

document.getElementById('btnExitGame').addEventListener('click', exitGameMode);
window.addEventListener('blur', () => {
  if (!gameOverlay.classList.contains('hidden')) {
    resetJoystick();
    send({ type: 'release_all' });
  }
});

// ========================
// LIVE PC SCREEN MIRROR & DIRECT TOUCH CONTROL
// ========================
const screenStage = document.getElementById('screenStage');
const screenImg = document.getElementById('screenImg');
const screenPlaceholder = document.getElementById('screenPlaceholder');
const screenTapDot = document.getElementById('screenTapDot');
const btnScreenModeDirect = document.getElementById('btnScreenModeDirect');
const btnScreenModePad = document.getElementById('btnScreenModePad');
const btnScreenQuality = document.getElementById('btnScreenQuality');
const screenFpsBadge = document.getElementById('screenFpsBadge');
const btnScreenFullscreen = document.getElementById('btnScreenFullscreen');
const btnScreenFsExit = document.getElementById('btnScreenFsExit');
const screenTypeForm = document.getElementById('screenTypeForm');
const screenTypeInput = document.getElementById('screenTypeInput');

let screenControlMode = 'direct'; // 'direct' | 'pad'
let screenQuality = 'fast'; // 'turbo' | 'fast' | 'hd'
let screenStreamActive = false;
let lastBlobUrl = null;
let screenTimeout = null;
let fpsFrameCount = 0;
let fpsWindowStart = performance.now();

function handleScreenFrameBlob(blob) {
  if (!screenStreamActive) return;
  clearTimeout(screenTimeout);
  const url = URL.createObjectURL(blob);
  const prevUrl = lastBlobUrl;
  lastBlobUrl = url;
  screenImg.src = url;
  screenPlaceholder.style.display = 'none';
  if (prevUrl) {
    setTimeout(() => URL.revokeObjectURL(prevUrl), 200);
  }
  fpsFrameCount += 1;
  const now = performance.now();
  if (now - fpsWindowStart >= 1000) {
    const fps = Math.round((fpsFrameCount * 1000) / (now - fpsWindowStart));
    screenFpsBadge.textContent = `${fps} fps`;
    fpsFrameCount = 0;
    fpsWindowStart = now;
  }
}

function startScreenStream() {
  screenStreamActive = true;
  clearTimeout(screenTimeout);
  if (!isAuthed) {
    screenPlaceholder.innerHTML = 'Bilgisayara bağlanılıyor…';
    screenPlaceholder.style.display = 'block';
    return;
  }
  if (!serverSupportsScreen) {
    screenPlaceholder.innerHTML =
      '<strong style="color:#f8b4b4;">Bilgisayardaki AirDeck sunucusu eski sürümde açık.</strong><br/>PC’de açık olan <b>baslat.bat</b> penceresini kapatıp yeniden açın, ekran anında gelecek.';
    screenPlaceholder.style.display = 'block';
    return;
  }
  screenPlaceholder.innerHTML =
    'Canlı bilgisayar ekranı açılıyor…<br /><small style="color:var(--muted-2);">Dokun: Sol Tık · 2 Parmak: Sağ Tık / Kaydır</small>';
  screenPlaceholder.style.display = 'block';
  send({ type: 'screen_sub', enabled: true, quality: screenQuality });

  screenTimeout = setTimeout(() => {
    if (screenStreamActive && screenPlaceholder.style.display !== 'none') {
      screenPlaceholder.innerHTML =
        'Ekran görüntüsü alınamadı.<br /><small style="color:var(--muted-2);">PC ekranı kilitliyse kilidi açın veya baslat.bat’ı yeniden başlatın.</small>';
    }
  }, 4500);
}

function stopScreenStream() {
  screenStreamActive = false;
  clearTimeout(screenTimeout);
  fpsFrameCount = 0;
  screenFpsBadge.textContent = '— fps';
  send({ type: 'screen_sub', enabled: false });
  if (lastBlobUrl) {
    URL.revokeObjectURL(lastBlobUrl);
    lastBlobUrl = null;
  }
  screenImg.removeAttribute('src');
  screenPlaceholder.style.display = 'block';
}

document.addEventListener('visibilitychange', () => {
  if (activeTab !== 'screen') return;
  if (document.visibilityState === 'visible') startScreenStream();
  else stopScreenStream();
});

btnScreenModeDirect.addEventListener('click', () => {
  screenControlMode = 'direct';
  btnScreenModeDirect.classList.add('pressed');
  btnScreenModePad.classList.remove('pressed');
  vibrate(8);
  showToast('Dokunduğun yere doğrudan tıklar');
});

btnScreenModePad.addEventListener('click', () => {
  screenControlMode = 'pad';
  btnScreenModePad.classList.add('pressed');
  btnScreenModeDirect.classList.remove('pressed');
  vibrate(8);
  showToast('Ekran üstünde trackpad modu');
});

const QUALITY_ORDER = ['fast', 'turbo', 'hd'];
const QUALITY_LABELS = { fast: 'Akıcı', turbo: 'Turbo', hd: 'HD' };

btnScreenQuality.addEventListener('click', () => {
  const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(screenQuality) + 1) % QUALITY_ORDER.length];
  screenQuality = next;
  btnScreenQuality.textContent = QUALITY_LABELS[next];
  vibrate(8);
  showToast(
    next === 'turbo'
      ? 'Turbo mod (en yüksek FPS)'
      : next === 'hd'
        ? 'HD net görüntü'
        : 'Akıcı dengeli mod',
  );
  if (screenStreamActive) send({ type: 'screen_sub', enabled: true, quality: screenQuality });
});

btnScreenFullscreen.addEventListener('click', async () => {
  screenStage.classList.add('fullscreen');
  vibrate(10);
  try {
    if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
  } catch {
    // fallback works smoothly without fullscreen API
  }
});

btnScreenFsExit.addEventListener('click', (e) => {
  e.stopPropagation();
  screenStage.classList.remove('fullscreen');
  try {
    if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen();
  } catch {
    // ignore
  }
});

document.getElementById('btnScreenLmb').addEventListener('click', () => {
  vibrate(8);
  send({ type: 'click', button: 'left' });
});
document.getElementById('btnScreenRmb').addEventListener('click', () => {
  vibrate(12);
  send({ type: 'click', button: 'right' });
});

screenTypeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = screenTypeInput.value;
  if (!txt) return;
  send({ type: 'text', text: txt });
  if (settings.autoEnter) send({ type: 'key', key: 'enter' });
  recordRecent(txt);
  screenTypeInput.value = '';
  vibrate(8);
  showToast('Yazıldı');
});

// Map touch coordinates accurately onto the rendered PC screen image (handles letterboxing!)
function getNormalizedScreenCoords(clientX, clientY) {
  const rect = screenImg.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return null;
  const nx = (clientX - rect.left) / rect.width;
  const ny = (clientY - rect.top) / rect.height;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
  return { nx, ny };
}

function flashScreenTap(clientX, clientY) {
  const rect = screenStage.getBoundingClientRect();
  screenTapDot.style.left = `${clientX - rect.left}px`;
  screenTapDot.style.top = `${clientY - rect.top}px`;
  screenTapDot.classList.add('show');
  setTimeout(() => screenTapDot.classList.remove('show'), 210);
}

const scrTouches = new Map();
let scrStartTime = 0;
let scrMaxCount = 0;
let scrDist = 0;
let scrLastTap = 0;
let scrAccumX = 0;
let scrAccumY = 0;
let scrScrollY = 0;

screenStage.addEventListener(
  'touchstart',
  (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (scrTouches.size === 0) {
      scrStartTime = performance.now();
      scrMaxCount = 0;
      scrDist = 0;
      scrAccumX = 0;
      scrAccumY = 0;
      scrScrollY = 0;
    }
    for (const t of e.changedTouches) {
      scrTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
    scrMaxCount = Math.max(scrMaxCount, scrTouches.size);
  },
  { passive: false },
);

screenStage.addEventListener(
  'touchmove',
  (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (e.touches.length === 1 && scrMaxCount === 1) {
      const t = e.touches[0];
      const prev = scrTouches.get(t.identifier);
      if (prev) {
        const dx = t.clientX - prev.x;
        const dy = t.clientY - prev.y;
        scrDist += Math.hypot(dx, dy);

        if (screenControlMode === 'direct') {
          const norm = getNormalizedScreenCoords(t.clientX, t.clientY);
          if (norm) send({ type: 'move_abs', nx: norm.nx, ny: norm.ny });
        } else {
          const accel = 1 + Math.min(1.8, Math.hypot(dx, dy) * 0.045);
          scrAccumX += dx * settings.sensitivity * accel;
          scrAccumY += dy * settings.sensitivity * accel;
          const mx = Math.trunc(scrAccumX);
          const my = Math.trunc(scrAccumY);
          if (mx !== 0 || my !== 0) {
            scrAccumX -= mx;
            scrAccumY -= my;
            send({ type: 'move', dx: mx, dy: my });
          }
        }
      }
      scrTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    } else if (e.touches.length === 2) {
      let sumDy = 0;
      let cnt = 0;
      for (const t of e.touches) {
        const prev = scrTouches.get(t.identifier);
        if (prev) {
          sumDy += t.clientY - prev.y;
          cnt++;
        }
        scrTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
      if (cnt > 0) {
        const avgDy = sumDy / cnt;
        scrDist += Math.abs(avgDy);
        const dir = settings.naturalScroll ? 1 : -1;
        scrScrollY += avgDy * 4.8 * settings.scrollSpeed * dir;
        if (Math.abs(scrScrollY) >= 24) {
          const emit = Math.round(scrScrollY);
          scrScrollY = 0;
          send({ type: 'scroll', dy: emit });
        }
      }
    }
  },
  { passive: false },
);

screenStage.addEventListener(
  'touchend',
  (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const last = e.changedTouches[0];
    for (const t of e.changedTouches) scrTouches.delete(t.identifier);

    if (scrTouches.size === 0) {
      const dur = performance.now() - scrStartTime;
      if (scrDist < 12 && dur < 320) {
        flashScreenTap(last.clientX, last.clientY);
        const norm = screenControlMode === 'direct' ? getNormalizedScreenCoords(last.clientX, last.clientY) : null;

        if (scrMaxCount >= 2) {
          vibrate(14);
          if (norm) send({ type: 'tap_abs', nx: norm.nx, ny: norm.ny, button: 'right' });
          else send({ type: 'click', button: 'right' });
        } else {
          const now = performance.now();
          vibrate(8);
          if (now - scrLastTap < 270) {
            if (norm) send({ type: 'dbltap_abs', nx: norm.nx, ny: norm.ny });
            else send({ type: 'dblclick' });
            scrLastTap = 0;
          } else {
            if (norm) send({ type: 'tap_abs', nx: norm.nx, ny: norm.ny, button: 'left' });
            else send({ type: 'click', button: 'left' });
            scrLastTap = now;
          }
        }
      }
    }
  },
  { passive: false },
);

// ========================
// ERGONOMIC WRITING MODE OVERLAY (ADAPTS TO MOBILE VIRTUAL KEYBOARD!)
// ========================
const writeOverlay = document.getElementById('writeOverlay');
const writeTextarea = document.getElementById('writeTextarea');
const writeCharCount = document.getElementById('writeCharCount');
const writeModeHint = document.getElementById('writeModeHint');
const btnWriteModeDraft = document.getElementById('btnWriteModeDraft');
const btnWriteModeLive = document.getElementById('btnWriteModeLive');

let writeLiveMode = false;
let writePrevLive = '';
let writeComposing = false;

function updateWriteCounter() {
  writeCharCount.textContent = `${writeTextarea.value.length} karakter`;
}

function fitWriteOverlayToViewport() {
  if (writeOverlay.classList.contains('hidden')) return;
  if (window.visualViewport) {
    writeOverlay.style.height = `${window.visualViewport.height}px`;
    writeOverlay.style.top = `${window.visualViewport.offsetTop}px`;
  }
}

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', fitWriteOverlayToViewport);
  window.visualViewport.addEventListener('scroll', fitWriteOverlayToViewport);
}

document.getElementById('btnOpenWriteMode').addEventListener('click', () => {
  vibrate(8);
  writeOverlay.classList.remove('hidden');
  fitWriteOverlayToViewport();
  setTimeout(() => writeTextarea.focus(), 80);
});

document.getElementById('btnCloseWriteMode').addEventListener('click', () => {
  vibrate(6);
  writeTextarea.blur();
  writeOverlay.classList.add('hidden');
  writeOverlay.style.height = '';
  writeOverlay.style.top = '';
});

btnWriteModeDraft.addEventListener('click', () => {
  writeLiveMode = false;
  btnWriteModeDraft.classList.add('active');
  btnWriteModeLive.classList.remove('active');
  writeModeHint.textContent = 'Taslak modu · Tam Türkçe & sesle yazım destekli';
  vibrate(6);
});

btnWriteModeLive.addEventListener('click', () => {
  writeLiveMode = true;
  writePrevLive = writeTextarea.value;
  btnWriteModeLive.classList.add('active');
  btnWriteModeDraft.classList.remove('active');
  writeModeHint.textContent = 'Canlı klavye · Her harf anında PC’ye yazılır';
  vibrate(6);
});

writeTextarea.addEventListener('compositionstart', () => {
  writeComposing = true;
});

writeTextarea.addEventListener('compositionend', () => {
  writeComposing = false;
  if (writeLiveMode) syncWriteLive();
});

function syncWriteLive() {
  const val = writeTextarea.value;
  if (val.length > writePrevLive.length && val.startsWith(writePrevLive)) {
    send({ type: 'text', text: val.slice(writePrevLive.length) });
  } else if (val.length < writePrevLive.length) {
    for (let i = 0; i < writePrevLive.length - val.length; i++) {
      send({ type: 'key', key: 'backspace' });
    }
  } else if (val !== writePrevLive) {
    for (let i = 0; i < writePrevLive.length; i++) send({ type: 'key', key: 'backspace' });
    if (val) send({ type: 'text', text: val });
  }
  writePrevLive = val;
}

writeTextarea.addEventListener('input', () => {
  updateWriteCounter();
  if (writeLiveMode && !writeComposing) {
    syncWriteLive();
  }
});

document.getElementById('btnWriteClear').addEventListener('click', () => {
  writeTextarea.value = '';
  writePrevLive = '';
  updateWriteCounter();
  writeTextarea.focus();
  vibrate(6);
});

document.getElementById('btnWriteTypeOnly').addEventListener('click', () => {
  const txt = writeTextarea.value;
  if (!txt) return;
  if (!writeLiveMode) {
    send({ type: 'text', text: txt });
    recordRecent(txt);
  }
  writeTextarea.value = '';
  writePrevLive = '';
  updateWriteCounter();
  vibrate(8);
  showToast('PC’ye yazıldı');
  writeTextarea.focus();
});

document.getElementById('btnWriteSendEnter').addEventListener('click', () => {
  const txt = writeTextarea.value;
  if (!writeLiveMode && txt) {
    send({ type: 'text', text: txt });
    recordRecent(txt);
  }
  send({ type: 'key', key: 'enter' });
  writeTextarea.value = '';
  writePrevLive = '';
  updateWriteCounter();
  vibrate(10);
  showToast('Gönderildi ↵');
  writeTextarea.focus();
});

connectWs();
