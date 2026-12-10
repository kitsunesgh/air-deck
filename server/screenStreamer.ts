import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type ScreenQualityPreset = 'turbo' | 'fast' | 'hd';
type FrameListener = (jpeg: Buffer) => void;

export class ScreenStreamer {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private inFlight = false;
  private rxBuf = Buffer.alloc(0);
  private expectedLen: number | null = null;
  private viewers = new Set<FrameListener>();

  private nextTimer: NodeJS.Timeout | null = null;
  private lastReqTs = 0;
  private scale = 0.54;
  private quality = 46;
  private minFrameIntervalMs = 33; // ~30 FPS target

  public configure(opts: { quality?: ScreenQualityPreset }): void {
    if (opts.quality === 'hd') {
      this.scale = 0.78;
      this.quality = 66;
      this.minFrameIntervalMs = 50; // ~20 FPS HD
    } else if (opts.quality === 'turbo') {
      this.scale = 0.44;
      this.quality = 38;
      this.minFrameIntervalMs = 22; // ~45 FPS ultra-fluid
    } else {
      this.scale = 0.56;
      this.quality = 48;
      this.minFrameIntervalMs = 33; // ~30 FPS balanced
    }
  }

  public addViewer(listener: FrameListener): () => void {
    this.viewers.add(listener);
    if (this.viewers.size === 1) {
      this.ensureProcess();
      this.scheduleNextFrame(0);
    }
    return () => {
      this.viewers.delete(listener);
      if (this.viewers.size === 0) {
        this.stopScheduling();
      }
    };
  }

  private ensureProcess(): void {
    if (this.proc || os.platform() !== 'win32') return;
    const scriptPath = path.join(__dirname, 'winScreenHelper.ps1');
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { windowsHide: true },
    );

    this.proc = child;
    this.ready = false;
    this.inFlight = false;
    this.rxBuf = Buffer.alloc(0);
    this.expectedLen = null;

    child.stdout.on('data', (chunk: Buffer) => {
      this.rxBuf = Buffer.concat([this.rxBuf, chunk]);
      this.processRxBuffer();
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg) console.error('[AirDeck Screen]', msg);
    });

    child.on('exit', () => {
      this.proc = null;
      this.ready = false;
      this.inFlight = false;
      if (this.viewers.size > 0) {
        setTimeout(() => this.ensureProcess(), 1000);
      }
    });
  }

  private processRxBuffer(): void {
    if (!this.ready) {
      const idx = this.rxBuf.indexOf(Buffer.from('RDY!'));
      if (idx === -1) return;
      this.rxBuf = this.rxBuf.subarray(idx + 4);
      this.ready = true;
      this.requestFrameNow();
    }

    while (true) {
      if (this.expectedLen === null) {
        if (this.rxBuf.length < 4) return;
        this.expectedLen = this.rxBuf.readInt32LE(0);
        this.rxBuf = this.rxBuf.subarray(4);
      }

      if (this.expectedLen === 0) {
        this.expectedLen = null;
        this.inFlight = false;
        this.scheduleNextFrame(120);
        continue;
      }

      if (this.rxBuf.length < this.expectedLen) return;
      const frame = this.rxBuf.subarray(0, this.expectedLen);
      this.rxBuf = this.rxBuf.subarray(this.expectedLen);
      this.expectedLen = null;
      this.inFlight = false;

      for (const listener of this.viewers) {
        try {
          listener(frame);
        } catch {
          // ignore
        }
      }

      // Immediately pipeline the next frame respecting minFrameIntervalMs (zero wasted idle gap!)
      if (this.viewers.size > 0) {
        const elapsed = Date.now() - this.lastReqTs;
        const waitMs = Math.max(0, this.minFrameIntervalMs - elapsed);
        this.scheduleNextFrame(waitMs);
      }
    }
  }

  private scheduleNextFrame(delayMs: number): void {
    this.stopScheduling();
    if (this.viewers.size === 0) return;
    if (delayMs <= 0) {
      this.requestFrameNow();
    } else {
      this.nextTimer = setTimeout(() => {
        this.nextTimer = null;
        this.requestFrameNow();
      }, delayMs);
    }
  }

  private requestFrameNow(): void {
    if (!this.proc || !this.ready || this.inFlight || this.viewers.size === 0) return;
    if (!this.proc.stdin.writable) return;
    this.inFlight = true;
    this.lastReqTs = Date.now();
    this.proc.stdin.write(`SNAP ${this.scale} ${this.quality}\n`);
  }

  private stopScheduling(): void {
    if (this.nextTimer) {
      clearTimeout(this.nextTimer);
      this.nextTimer = null;
    }
  }

  public dispose(): void {
    this.stopScheduling();
    this.viewers.clear();
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
  }
}
