// AirDeck Mobile Remote Client (Simple, Reliable, Bed-Friendly)

const settings = {
  sensitivity: Number(localStorage.getItem('ad_sens') || 1.8),
  scrollSpeed: Number(localStorage.getItem('ad_scroll') || 1.3),
  liveType: localStorage.getItem('ad_livetype') === '1',
  naturalScroll: localStorage.getItem('ad_natural') === '1',
  haptic: localStorage.getItem('ad_haptic') !== '0',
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

const connDot = document.getElementById('connDot');
const statusPill = document.getElementById('statusPill');
const restrictedWarn = document.getElementById('restrictedWarn');
const connDetails = document.getElementById('connDetails');
const authOverlay = document.getElementById('authOverlay');
const authForm = document.getElementById('authForm');
const pinInput = document.getElementById('pinInput');
const authErr = document.getElementById('authErr');
const toastEl = document.getElementById('toast');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2000);
}

function vibrate(ms = 12) {
  if (settings.haptic && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function updateStatus() {
  if (isAuthed) {
    connDot.classList.add('online');
    statusPill.textContent = pingMs !== null ? `${pcName} · ${pingMs} ms` : `${pcName} · Bağlı`;
    connDetails.textContent = `Bağlı bilgisayar: ${pcName} (${window.location.host})`;
  } else {
    connDot.classList.remove('online');
    statusPill.textContent = 'Bağlantı bekleniyor…';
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
  if (isAuthed) {
    send({ type: 'ping', ts: performance.now() });
  }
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
    vibrate(8);
  });
});

// ========================
// SILKY MULTI-TOUCH TRACKPAD
// ========================
const touchpad = document.getElementById('touchpad');
const padRipple = document.getElementById('padRipple');

let activeTouches = new Map();
let touchStartTime = 0;
let maxTouchCount = 0;
let totalMoveDist = 0;
let lastTapTime = 0;
let accumX = 0;
let accumY = 0;
let accumScrollY = 0;

function showRipple(clientX, clientY) {
  const rect = touchpad.getBoundingClientRect();
  padRipple.style.left = `${clientX - rect.left}px`;
  padRipple.style.top = `${clientY - rect.top}px`;
  padRipple.classList.add('show');
  setTimeout(() => padRipple.classList.remove('show'), 200);
}

// Mouse fallback for desktop preview
let mouseDownOnPad = false;
let lastMouseX = 0;
let lastMouseY = 0;

touchpad.addEventListener('mousedown', (e) => {
  mouseDownOnPad = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  totalMoveDist = 0;
  touchStartTime = performance.now();
});

window.addEventListener('mousemove', (e) => {
  if (!mouseDownOnPad) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  totalMoveDist += Math.hypot(dx, dy);
  send({ type: 'move', dx: Math.round(dx * settings.sensitivity), dy: Math.round(dy * settings.sensitivity) });
});

window.addEventListener('mouseup', (e) => {
  if (!mouseDownOnPad) return;
  mouseDownOnPad = false;
  if (totalMoveDist < 6 && performance.now() - touchStartTime < 260) {
    showRipple(e.clientX, e.clientY);
    send({ type: 'click', button: 'left' });
  }
});

// Real Phone Multi-Touch
touchpad.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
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
  },
  { passive: false },
);

touchpad.addEventListener(
  'touchmove',
  (e) => {
    e.preventDefault();
    if (e.touches.length === 1 && maxTouchCount === 1) {
      const t = e.touches[0];
      const prev = activeTouches.get(t.identifier);
      if (prev) {
        const rawDx = t.clientX - prev.x;
        const rawDy = t.clientY - prev.y;
        const dist = Math.hypot(rawDx, rawDy);
        totalMoveDist += dist;

        const accel = 1 + Math.min(2.0, dist * 0.05);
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
      const duration = performance.now() - touchStartTime;
      if (totalMoveDist < 12 && duration < 270) {
        if (maxTouchCount === 1) {
          const now = performance.now();
          showRipple(lastTouch.clientX, lastTouch.clientY);
          vibrate(10);
          if (now - lastTapTime < 260) {
            send({ type: 'dblclick' });
            lastTapTime = 0;
          } else {
            send({ type: 'click', button: 'left' });
            lastTapTime = now;
          }
        } else if (maxTouchCount >= 2) {
          showRipple(lastTouch.clientX, lastTouch.clientY);
          vibrate(18);
          send({ type: 'click', button: 'right' });
        }
      }
    }
  },
  { passive: false },
);

// Dedicated 1-Thumb Side Scroll Strip
const scrollStrip = document.getElementById('scrollStrip');
let stripLastY = 0;
let stripAccum = 0;

scrollStrip.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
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
    stripAccum += dy * 5.2 * settings.scrollSpeed * dir;
    if (Math.abs(stripAccum) >= 24) {
      const emit = Math.round(stripAccum);
      stripAccum = 0;
      send({ type: 'scroll', dy: emit });
    }
  },
  { passive: false },
);

// Mouse Buttons
document.getElementById('btnLeftClick').addEventListener('click', () => {
  vibrate(10);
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
  vibrate(16);
  if (dragLocked) {
    send({ type: 'down', button: 'left' });
    showToast('Sürükleme açık');
  } else {
    send({ type: 'up', button: 'left' });
    showToast('Bırakıldı');
  }
});

// ========================
// BULLETPROOF TURKISH TYPING BAR (Android Gboard / iOS Safari Safe!)
// ========================
const quickTypeForm = document.getElementById('quickTypeForm');
const quickTypeInput = document.getElementById('quickTypeInput');
let prevLiveVal = '';
let isComposing = false;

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
  if (settings.liveType && !isComposing) {
    syncLiveInput();
  }
});

quickTypeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = quickTypeInput.value;
  if (!settings.liveType && txt) {
    send({ type: 'text', text: txt });
    vibrate(10);
    showToast('Yazıldı');
  } else if (settings.liveType) {
    send({ type: 'key', key: 'enter' });
  }
  quickTypeInput.value = '';
  prevLiveVal = '';
});

// Special Keys & Sleep Timer
document.querySelectorAll('[data-key]').forEach((btn) => {
  btn.addEventListener('click', () => {
    vibrate(10);
    send({ type: 'key', key: btn.dataset.key });
  });
});

document.querySelectorAll('[data-sleep]').forEach((btn) => {
  btn.addEventListener('click', () => {
    vibrate(16);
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

const chkLiveType = document.getElementById('chkLiveType');
chkLiveType.checked = settings.liveType;
chkLiveType.addEventListener('change', () => {
  settings.liveType = chkLiveType.checked;
  localStorage.setItem('ad_livetype', settings.liveType ? '1' : '0');
  quickTypeInput.placeholder = settings.liveType
    ? 'Anlık yaz (her harf direkt gider)…'
    : 'Yaz ve Gönder’e bas (Türkçe)…';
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
