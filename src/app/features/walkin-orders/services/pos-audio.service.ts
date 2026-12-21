import { Injectable } from '@angular/core';

/**
 * Lightweight Web Audio API sound effects for counter POS feedback.
 * Zero external audio assets needed — works completely offline.
 */
@Injectable({ providedIn: 'root' })
export class PosAudioService {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(frequency: number, durationMs: number, type: OscillatorType = 'sine', volume = 0.12, delayMs = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000);
  }

  /** Crisp scanner beep when an item/barcode is matched and added. */
  playScanBeep(enabled = true): void {
    if (!enabled) return;
    this.playTone(1480, 75, 'sine', 0.12);
  }

  /** Soft double buzz when a barcode is unknown or item is out of stock. */
  playErrorBuzz(enabled = true): void {
    if (!enabled) return;
    this.playTone(260, 110, 'sawtooth', 0.08, 0);
    this.playTone(210, 140, 'sawtooth', 0.08, 130);
  }

  /** Pleasant register chime when a bill is completed. */
  playCheckoutChime(enabled = true): void {
    if (!enabled) return;
    this.playTone(880, 90, 'triangle', 0.14, 0);
    this.playTone(1175, 110, 'triangle', 0.14, 85);
    this.playTone(1568, 180, 'triangle', 0.14, 175);
  }
}
