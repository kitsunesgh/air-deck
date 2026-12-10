// AirDeck Mobile Remote Client (Zero-Dependency ES Module)

const settings = {
  sensitivity: Number(localStorage.getItem('ad_sens') || 1.6),
  scrollSpeed: Number(localStorage.getItem('ad_scroll') || 1.2),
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
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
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
  setTimeout(() => padRipple.classList.remove('show'), 220);
}

// Mouse fallback for desktop preview testing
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

// Real Multi-Touch Handlers (Phone)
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

        // Smooth speed-adaptive acceleration (precision when slow, fast sweep when flicking!)
        const accel = 1 + Math.min(1.85, dist * 0.045);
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
      // 2-finger smooth scroll!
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
        accumScrollY += avgDy * 4.5 * settings.scrollSpeed * dir;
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

// Dedicated 1-Finger Side Scroll Strip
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

// Mouse Buttons + Drag Lock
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
    showToast('Sürükleme kilidi açıldı');
  } else {
    send({ type: 'up', button: 'left' });
    showToast('Bırakıldı');
  }
});

// ========================
// LIVE QUICK TYPING (NATIVE PHONE KEYBOARD!)
// ========================
const quickTypeInput = document.getElementById('quickTypeInput');
let prevQuickVal = '';

quickTypeInput.addEventListener('input', () => {
  const val = quickTypeInput.value;
  if (val.length > prevQuickVal.length && val.startsWith(prevQuickVal)) {
    const added = val.slice(prevQuickVal.length);
    send({ type: 'text', text: added });
  } else if (val.length < prevQuickVal.length) {
    const diff = prevQuickVal.length - val.length;
    for (let i = 0; i < diff; i++) send({ type: 'key', key: 'backspace' });
  } else if (val !== prevQuickVal) {
    // Handle mobile keyboard autocorrect replacement
    for (let i = 0; i < prevQuickVal.length; i++) send({ type: 'key', key: 'backspace' });
    if (val) send({ type: 'text', text: val });
  }
  prevQuickVal = val;

  // Keep input clean after spaces so buffer never grows infinitely
  if (val.length > 24 && val.endsWith(' ')) {
    quickTypeInput.value = '';
    prevQuickVal = '';
  }
});

quickTypeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    send({ type: 'key', key: 'enter' });
    quickTypeInput.value = '';
    prevQuickVal = '';
  } else if (e.key === 'Backspace' && quickTypeInput.value === '') {
    send({ type: 'key', key: 'backspace' });
  }
});

// Batch Send Text (great for voice typing or pasting a URL)
const sendTextInput = document.getElementById('sendTextInput');
const sendBatch = () => {
  const txt = sendTextInput.value;
  if (!txt) return;
  send({ type: 'text', text: txt });
  sendTextInput.value = '';
  vibrate(12);
  showToast('Metin bilgisayara yazıldı');
};

document.getElementById('btnSendText').addEventListener('click', sendBatch);
sendTextInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    sendBatch();
    send({ type: 'key', key: 'enter' });
  }
});

// Special Keys & Media & Sleep Timer Buttons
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
