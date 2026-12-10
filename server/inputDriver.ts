import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type MouseButton = 'left' | 'right' | 'middle';

export class InputDriver {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  public desktopAccessOk = true;
  private queue: string[] = [];

  constructor() {
    if (os.platform() === 'win32') {
      this.spawnWindowsHelper();
    } else {
      console.warn('[AirDeck] Not: Yerel OS kontrolü şu an Windows için tam desteklidir.');
    }
  }

  private spawnWindowsHelper(): void {
    const scriptPath = path.join(__dirname, 'winInputHelper.ps1');
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { windowsHide: true },
    );

    this.proc = child;
    this.ready = false;

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (!this.ready && text.includes('READY')) {
        this.ready = true;
        this.desktopAccessOk = !text.includes('RESTRICTED');
        if (this.desktopAccessOk) {
          console.log('[AirDeck] Windows fare & klavye motoru hazır (<1ms gecikme).');
        } else {
          console.warn(
            '[AirDeck] UYARI: Sunucu kısıtlı/arka plan oturumunda başlatıldığı için Windows fare/klavye kontrolünü engelliyor! Klasördeki baslat.bat dosyasına çift tıklayarak kendi masaüstünüzde başlatın.',
          );
        }
        for (const cmd of this.queue) {
          this.writeLine(cmd);
        }
        this.queue = [];
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) console.error('[AirDeck InputHelper]', msg);
    });

    child.on('exit', () => {
      this.ready = false;
      this.proc = null;
      // Auto-restart if it exited unexpectedly
      setTimeout(() => this.spawnWindowsHelper(), 1000);
    });
  }

  private writeLine(line: string): void {
    if (!this.proc || !this.ready || !this.proc.stdin.writable) {
      if (this.queue.length < 64) this.queue.push(line);
      return;
    }
    this.proc.stdin.write(`${line}\n`);
  }

  public moveMouse(dx: number, dy: number): void {
    const ix = Math.round(dx);
    const iy = Math.round(dy);
    if (ix === 0 && iy === 0) return;
    this.writeLine(`M ${ix} ${iy}`);
  }

  public moveAbsolute(nx: number, ny: number): void {
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    const cx = Math.max(0, Math.min(1, nx));
    const cy = Math.max(0, Math.min(1, ny));
    this.writeLine(`A ${cx.toFixed(4)} ${cy.toFixed(4)}`);
  }

  public click(button: MouseButton = 'left'): void {
    this.writeLine(`C ${button}`);
  }

  public doubleClick(): void {
    this.writeLine('DBL');
  }

  public mouseDown(button: MouseButton = 'left'): void {
    this.writeLine(`D ${button}`);
  }

  public mouseUp(button: MouseButton = 'left'): void {
    this.writeLine(`U ${button}`);
  }

  public scroll(deltaY: number, deltaX = 0): void {
    if (Math.abs(deltaY) > 0) {
      this.writeLine(`W ${Math.round(deltaY)}`);
    }
    if (Math.abs(deltaX) > 0) {
      this.writeLine(`HW ${Math.round(deltaX)}`);
    }
  }

  public typeText(text: string): void {
    if (!text) return;
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    this.writeLine(`T ${b64}`);
  }

  public pressKey(combo: string): void {
    const clean = combo.trim().toLowerCase().replace(/[^a-z0-9+]/g, '');
    if (!clean) return;
    this.writeLine(`K ${clean}`);
  }

  public keyDown(key: string): void {
    const clean = key.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!clean) return;
    this.writeLine(`KD ${clean}`);
  }

  public keyUp(key: string): void {
    const clean = key.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!clean) return;
    this.writeLine(`KU ${clean}`);
  }

  public releaseAll(): void {
    this.writeLine('REL');
  }

  public scheduleShutdown(minutes: number): Promise<string> {
    return new Promise((resolve) => {
      if (os.platform() !== 'win32') {
        resolve('Sadece Windows üzerinde desteklenir');
        return;
      }
      if (minutes <= 0) {
        execFile('shutdown', ['/a'], { windowsHide: true }, () => {
          resolve('Kapatma zamanlayıcısı iptal edildi.');
        });
        return;
      }
      const secs = Math.min(24 * 3600, Math.max(60, Math.round(minutes * 60)));
      execFile('shutdown', ['/s', '/t', String(secs)], { windowsHide: true }, () => {
        resolve(`Bilgisayar ${minutes} dakika sonra kapanacak.`);
      });
    });
  }

  public dispose(): void {
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
  }
}
