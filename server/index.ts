import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import QRCode from 'qrcode';
import { InputDriver, type MouseButton } from './inputDriver.ts';
import { ScreenStreamer, type ScreenQualityPreset } from './screenStreamer.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 4545);
const PIN = (process.env.AIRDECK_PIN || String(Math.floor(1000 + Math.random() * 9000))).slice(0, 8);

async function detectLanIp(): Promise<string> {
  let gwPrefix = '';
  if (os.platform() === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1).NextHop",
        ],
        { windowsHide: true, timeout: 3000 },
      );
      const parts = stdout.trim().split('.');
      if (parts.length === 4) gwPrefix = `${parts[0]}.${parts[1]}.${parts[2]}.`;
    } catch {
      // fallback below
    }
  }

  const nets = os.networkInterfaces();
  if (gwPrefix) {
    for (const addrs of Object.values(nets)) {
      if (!addrs) continue;
      for (const a of addrs) {
        if (a.family === 'IPv4' && !a.internal && a.address.startsWith(gwPrefix)) {
          return a.address;
        }
      }
    }
  }

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    const lower = name.toLowerCase();
    if (
      lower.includes('vethernet') ||
      lower.includes('vmware') ||
      lower.includes('virtualbox') ||
      lower.includes('local area connection*')
    ) {
      continue;
    }
    for (const a of addrs) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
        return a.address;
      }
    }
  }
  return '127.0.0.1';
}

const app = express();
const publicDir = path.resolve(__dirname, '..', 'public');
app.use(express.static(publicDir));

const driver = new InputDriver();
const screenStreamer = new ScreenStreamer();
let lanIp = '127.0.0.1';
let qrDataUrl = '';

const connectedPhones = new Set<WebSocket>();
const pcViewers = new Set<WebSocket>();

function notifyPcViewers(): void {
  const payload = JSON.stringify({
    type: 'status',
    phoneCount: connectedPhones.size,
    desktopAccessOk: driver.desktopAccessOk,
    hostname: os.hostname(),
    lanIp,
    port: PORT,
    pin: PIN,
  });
  for (const ws of pcViewers) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

app.get('/pc', (_req, res) => {
  res.sendFile('pc.html', { root: publicDir });
});

app.get('/api/pairing', (_req, res) => {
  const baseUrl = `http://${lanIp}:${PORT}`;
  res.json({
    hostname: os.hostname(),
    lanIp,
    port: PORT,
    pin: PIN,
    url: baseUrl,
    quickUrl: `${baseUrl}/?pin=${PIN}`,
    qrDataUrl,
    phoneCount: connectedPhones.size,
    desktopAccessOk: driver.desktopAccessOk,
  });
});

app.get('/api/screen.jpg', (req, res) => {
  const pin = String(req.query.pin || '');
  if (pin !== PIN) {
    res.status(401).send('PIN gerekli');
    return;
  }
  const q: ScreenQualityPreset =
    req.query.q === 'hd' ? 'hd' : req.query.q === 'turbo' ? 'turbo' : 'fast';
  screenStreamer.configure({ quality: q });

  let done = false;
  const finish = (buf?: Buffer) => {
    if (done) return;
    done = true;
    unsub();
    clearTimeout(timer);
    if (!buf || res.writableEnded) {
      if (!res.writableEnded) res.status(503).send('Ekran yakalanamadı');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  };

  const unsub = screenStreamer.addViewer((jpeg) => finish(jpeg));
  const timer = setTimeout(() => finish(), 2500);
});

app.get('/api/screen.mjpg', (req, res) => {
  const pin = String(req.query.pin || '');
  if (pin !== PIN) {
    res.status(401).send('PIN gerekli');
    return;
  }

  const q: ScreenQualityPreset =
    req.query.q === 'hd' ? 'hd' : req.query.q === 'turbo' ? 'turbo' : 'fast';
  screenStreamer.configure({ quality: q });

  res.writeHead(200, {
    'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    Connection: 'keep-alive',
  });

  let writing = false;
  const unsubscribe = screenStreamer.addViewer((jpeg) => {
    if (res.writableEnded || writing) return;
    writing = true;
    res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`);
    res.write(jpeg);
    res.write('\r\n', () => {
      writing = false;
    });
  });

  req.on('close', () => {
    unsubscribe();
  });
});

interface IncomingCmd {
  type: string;
  pin?: string;
  dx?: number;
  dy?: number;
  nx?: number;
  ny?: number;
  button?: MouseButton;
  text?: string;
  key?: string;
  minutes?: number;
  enabled?: boolean;
  quality?: ScreenQualityPreset;
  ts?: number;
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const role = reqUrl.searchParams.get('role');

  // Local PC QR Dashboard viewer
  if (role === 'pc') {
    pcViewers.add(ws);
    notifyPcViewers();
    ws.on('close', () => pcViewers.delete(ws));
    return;
  }

  let authenticated = false;
  let screenUnsub: (() => void) | null = null;
  let screenSending = false;

  const stopClientScreen = () => {
    if (screenUnsub) {
      screenUnsub();
      screenUnsub = null;
    }
    screenSending = false;
  };

  const queryPin = reqUrl.searchParams.get('pin');
  if (queryPin === PIN) {
    authenticated = true;
    connectedPhones.add(ws);
    ws.send(
      JSON.stringify({
        type: 'auth',
        ok: true,
        hostname: os.hostname(),
        desktopAccessOk: driver.desktopAccessOk,
        supportsScreen: true,
      }),
    );
    notifyPcViewers();
  } else {
    ws.send(
      JSON.stringify({
        type: 'auth_required',
        hostname: os.hostname(),
        desktopAccessOk: driver.desktopAccessOk,
        supportsScreen: true,
      }),
    );
  }

  ws.on('message', async (raw) => {
    let msg: IncomingCmd;
    try {
      msg = JSON.parse(raw.toString('utf8')) as IncomingCmd;
    } catch {
      return;
    }

    if (msg.type === 'auth') {
      if (String(msg.pin || '').trim() === PIN) {
        authenticated = true;
        connectedPhones.add(ws);
        ws.send(
          JSON.stringify({
            type: 'auth',
            ok: true,
            hostname: os.hostname(),
            desktopAccessOk: driver.desktopAccessOk,
            supportsScreen: true,
          }),
        );
        notifyPcViewers();
      } else {
        ws.send(JSON.stringify({ type: 'auth', ok: false, error: 'PIN hatalı, tekrar deneyin.' }));
      }
      return;
    }

    if (!authenticated) {
      ws.send(JSON.stringify({ type: 'auth_required', hostname: os.hostname() }));
      return;
    }

    switch (msg.type) {
      case 'move':
        driver.moveMouse(Number(msg.dx || 0), Number(msg.dy || 0));
        break;
      case 'move_abs':
        driver.moveAbsolute(Number(msg.nx ?? 0.5), Number(msg.ny ?? 0.5));
        break;
      case 'tap_abs':
        driver.moveAbsolute(Number(msg.nx ?? 0.5), Number(msg.ny ?? 0.5));
        driver.click(msg.button || 'left');
        break;
      case 'dbltap_abs':
        driver.moveAbsolute(Number(msg.nx ?? 0.5), Number(msg.ny ?? 0.5));
        driver.doubleClick();
        break;
      case 'click':
        driver.click(msg.button || 'left');
        break;
      case 'dblclick':
        driver.doubleClick();
        break;
      case 'down':
        driver.mouseDown(msg.button || 'left');
        break;
      case 'up':
        driver.mouseUp(msg.button || 'left');
        break;
      case 'scroll':
        driver.scroll(Number(msg.dy || 0), Number(msg.dx || 0));
        break;
      case 'text':
        if (typeof msg.text === 'string' && msg.text.length > 0) {
          driver.typeText(msg.text.slice(0, 500));
        }
        break;
      case 'key':
        if (typeof msg.key === 'string') {
          driver.pressKey(msg.key);
        }
        break;
      case 'keydown':
        if (typeof msg.key === 'string') {
          driver.keyDown(msg.key);
        }
        break;
      case 'keyup':
        if (typeof msg.key === 'string') {
          driver.keyUp(msg.key);
        }
        break;
      case 'release_all':
        driver.releaseAll();
        break;
      case 'sleep': {
        const resultMsg = await driver.scheduleShutdown(Number(msg.minutes || 0));
        ws.send(JSON.stringify({ type: 'toast', message: resultMsg }));
        break;
      }
      case 'screen_sub':
        if (msg.enabled) {
          const q: ScreenQualityPreset =
            msg.quality === 'hd' ? 'hd' : msg.quality === 'turbo' ? 'turbo' : 'fast';
          screenStreamer.configure({ quality: q });
          if (!screenUnsub) {
            screenUnsub = screenStreamer.addViewer((jpeg) => {
              if (ws.readyState !== WebSocket.OPEN || screenSending || ws.bufferedAmount > 512_000) {
                return;
              }
              screenSending = true;
              ws.send(jpeg, { binary: true, compress: false }, () => {
                screenSending = false;
              });
            });
          }
        } else {
          stopClientScreen();
        }
        break;
      case 'ping':
        ws.send(JSON.stringify({ type: 'pong', ts: msg.ts }));
        break;
    }
  });

  ws.on('close', () => {
    stopClientScreen();
    if (connectedPhones.delete(ws)) {
      driver.releaseAll();
      notifyPcViewers();
    }
  });
});

async function main(): Promise<void> {
  lanIp = await detectLanIp();
  const quickUrl = `http://${lanIp}:${PORT}/?pin=${PIN}`;
  qrDataUrl = await QRCode.toDataURL(quickUrl, {
    width: 320,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });

  const terminalQr = await QRCode.toString(quickUrl, { type: 'terminal', small: true });

  server.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('======================================================');
    console.log('  AirDeck — Telefonunuzdan Kablosuz Mouse & Klavye');
    console.log('======================================================');
    console.log(`  Telefon Adresi : http://${lanIp}:${PORT}`);
    console.log(`  Güvenlik PIN   : ${PIN}`);
    console.log(`  PC QR Ekranı   : http://localhost:${PORT}/pc`);
    console.log('------------------------------------------------------');
    console.log('  Telefon kameranızla QR kodu okutun:');
    console.log(terminalQr);
    console.log('======================================================');
  });
}

process.on('SIGINT', () => {
  screenStreamer.dispose();
  driver.dispose();
  process.exit(0);
});
process.on('SIGTERM', () => {
  screenStreamer.dispose();
  driver.dispose();
  process.exit(0);
});

void main();
