import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type FrameListener = (jpeg: Buffer) => void;

export class ScreenStreamer {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private inFlight = false;
  private rxBuf = Buffer.alloc(0);
  private expectedLen: number | null = null;
  private viewers = new Set<FrameListener>();

  private timer: NodeJS.Timeout | null = null;
  private scale = 0.58;
  private quality = 54;
  private fps = 14;

  public configure(opts: { quality?: 'fast' | 'hd' }): void {
    if (opts.quality === 'hd') {
      this.scale = 0.78;
      this.quality = 68;
      this.fps = 12;
    } else {
      this.scale = 0.55;
      this.quality = 50;
      this.fps = 16;
    }
    if (this.timer) {
      this.restartLoop();
    }
  }

  public addViewer(listener: FrameListener): () => void {
    this.viewers.add(listener);
    if (this.viewers.size === 1) {
      this.ensureProcess();
      this.restartLoop();
    }
    return () => {
      this.viewers.delete(listener);
      if (this.viewers.size === 0) {
        this.stopLoop();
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
        setTimeout(() => this.ensureProcess(), 1200);
      }
    });
  }

  private processRxBuffer(): void {
    if (!this.ready) {
      const idx = this.rxBuf.indexOf(Buffer.from('RDY!'));
      if (idx === -1) return;
      this.rxBuf = this.rxBuf.subarray(idx + 4);
      this.ready = true;
      this.requestFrame();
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
    }
  }

  private requestFrame(): void {
    if (!this.proc || !this.ready || this.inFlight || this.viewers.size === 0) return;
    if (!this.proc.stdin.writable) return;
    this.inFlight = true;
    this.proc.stdin.write(`SNAP ${this.scale} ${this.quality}\n`);
  }

  private restartLoop(): void {
    this.stopLoop();
    const intervalMs = Math.max(45, Math.round(1000 / this.fps));
    this.timer = setInterval(() => this.requestFrame(), intervalMs);
    this.requestFrame();
  }

  private stopLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public dispose(): void {
    this.stopLoop();
    this.viewers.clear();
    if (this.proc) {
      this.proc.kill();
      this.proc = null;
    }
  }
}
