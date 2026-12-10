// AirDeck Comfort Edition — Tactile Precision Trackpad & Bed Remote

const settings = {
  sensitivity: Number(localStorage.getItem('ad_sens') || 1.8),
  scrollSpeed: Number(localStorage.getItem('ad_scroll') || 1.3),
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

  ws.onmessage = (evt) => {
    let msg;
    try {
      msg = JSON.parse(evt.data);
    } catch {
      return;
    }

    if (typeof msg.desktopAccessOk === 'boolean') {
      restrictedWarn.classList.toggle('hidden', msg.desktopAccessOk);
    }

    if (msg.type === 'auth') {
      if (msg.ok) {
        isAuthed = true;
        pcName = msg.hostname || 'PC';
        authOverlay.classList.add('hidden');
        authErr.textContent = '';
        updateStatus();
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
// TAB NAVIGATION
// ========================
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`view-${tab}`).classList.add('active');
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

connectWs();
