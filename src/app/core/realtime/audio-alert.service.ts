import { Injectable, signal } from '@angular/core';

export interface SoundAlertPreferences {
  orderSoundEnabled: boolean;
  notificationSoundEnabled: boolean;
}

interface SynthNote {
  freq: number;
  delaySec: number;
  durationSec: number;
  gain: number;
  wave: OscillatorType;
  harmonics?: number[];
}

const SOUND_PREFS_KEY = 'nk_sound_prefs';
const ORDER_SOUND_COOLDOWN_MS = 1200;
const NOTIF_SOUND_COOLDOWN_MS = 900;

@Injectable({ providedIn: 'root' })
export class AudioAlertService {
  private audioContext: AudioContext | null = null;
  private bellAudio: HTMLAudioElement | null = null;
  private unlockBound = false;
  private lastOrderPlayedAt = 0;
  private lastNotifPlayedAt = 0;

  readonly preferences = signal<SoundAlertPreferences>(this.loadPreferences());

  constructor() {
    this.bindUserGestureUnlock();
  }

  setOrderSoundEnabled(enabled: boolean): void {
    this.updatePreferences({ ...this.preferences(), orderSoundEnabled: enabled });
  }

  setNotificationSoundEnabled(enabled: boolean): void {
    this.updatePreferences({ ...this.preferences(), notificationSoundEnabled: enabled });
  }

  /** Plays an unmistakable ascending double-ring bell chime when a new customer order arrives. */
  playOrderReceivedSound(force = false): void {
    if (!force && !this.preferences().orderSoundEnabled) {
      return;
    }
    const now = Date.now();
    if (!force && now - this.lastOrderPlayedAt < ORDER_SOUND_COOLDOWN_MS) {
      return;
    }
    this.lastOrderPlayedAt = now;

    const playFallbackSynth = () => {
      this.playSequence([
        // First ascending triad ring (E5 -> G#5 -> B5 -> E6)
        { freq: 659.25, delaySec: 0.0, durationSec: 0.16, gain: 0.34, wave: 'triangle', harmonics: [2] },
        { freq: 830.61, delaySec: 0.1, durationSec: 0.16, gain: 0.36, wave: 'triangle', harmonics: [2] },
        { freq: 987.77, delaySec: 0.2, durationSec: 0.18, gain: 0.38, wave: 'triangle', harmonics: [2] },
        { freq: 1318.51, delaySec: 0.3, durationSec: 0.26, gain: 0.42, wave: 'triangle', harmonics: [1.5] },
        // Second confirmation ring so shopkeeper hears it in busy counter noise
        { freq: 659.25, delaySec: 0.56, durationSec: 0.16, gain: 0.34, wave: 'triangle', harmonics: [2] },
        { freq: 830.61, delaySec: 0.66, durationSec: 0.16, gain: 0.36, wave: 'triangle', harmonics: [2] },
        { freq: 987.77, delaySec: 0.76, durationSec: 0.18, gain: 0.38, wave: 'triangle', harmonics: [2] },
        { freq: 1318.51, delaySec: 0.86, durationSec: 0.32, gain: 0.44, wave: 'triangle', harmonics: [1.5] },
      ]);
    };

    // Try bundled WAV chime first; automatically fall back to Web Audio API dual-chime on rejection or error
    if (typeof Audio !== 'undefined') {
      try {
        const audio = this.bellAudio ?? new Audio('assets/sounds/order_received.wav');
        this.bellAudio = audio;
        audio.currentTime = 0;
        audio.volume = 1.0;
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          void p.catch(() => playFallbackSynth());
        }
        return;
      } catch {
        // Fall through to synthesized chime
      }
    }

    playFallbackSynth();
  }

  /** Plays a gentle two-note chime for non-order notifications (low stock, capacity, payout, system alerts). */
  playNotificationSound(force = false): void {
    if (!force && !this.preferences().notificationSoundEnabled) {
      return;
    }
    const now = Date.now();
    if (!force && now - this.lastNotifPlayedAt < NOTIF_SOUND_COOLDOWN_MS) {
      return;
    }
    this.lastNotifPlayedAt = now;

    this.playSequence([
      { freq: 783.99, delaySec: 0.0, durationSec: 0.16, gain: 0.22, wave: 'sine' },  // G5
      { freq: 587.33, delaySec: 0.16, durationSec: 0.28, gain: 0.24, wave: 'sine' }, // D5
    ]);
  }

  /** Backwards-compatible alias for incoming order chime. */
  playNewOrderAlert(): void {
    this.playOrderReceivedSound();
  }

  /** Backwards-compatible alias for incoming order chime. */
  playNewOrderChime(): void {
    this.playOrderReceivedSound();
  }

  private playSequence(notes: SynthNote[]): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const schedule = () => {
      const startAt = ctx.currentTime + 0.02;
      for (const note of notes) {
        this.scheduleNote(ctx, startAt + note.delaySec, note.freq, note.durationSec, note.gain, note.wave);
        if (note.harmonics) {
          for (const mult of note.harmonics) {
            this.scheduleNote(
              ctx,
              startAt + note.delaySec,
              note.freq * mult,
              note.durationSec * 0.85,
              note.gain * 0.35,
              'sine'
            );
          }
        }
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(schedule).catch(() => {});
    } else {
      schedule();
    }
  }

  private scheduleNote(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    durationSec: number,
    peakGain: number,
    wave: OscillatorType
  ): void {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + durationSec + 0.02);
    } catch {
      // Ignore oscillator scheduling failures on locked devices
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.audioContext) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.audioContext = new AudioCtx();
        }
      }
      return this.audioContext;
    } catch {
      return null;
    }
  }

  private bindUserGestureUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;

    const unlock = () => {
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (!this.bellAudio && typeof Audio !== 'undefined') {
        try {
          this.bellAudio = new Audio('assets/sounds/order_received.wav');
          this.bellAudio.preload = 'auto';
        } catch {}
      }
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
        window.removeEventListener('touchstart', unlock);
      }
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
  }

  private loadPreferences(): SoundAlertPreferences {
    const defaults: SoundAlertPreferences = { orderSoundEnabled: true, notificationSoundEnabled: true };
    if (typeof localStorage === 'undefined') return defaults;
    try {
      const raw = localStorage.getItem(SOUND_PREFS_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        orderSoundEnabled: parsed?.orderSoundEnabled ?? true,
        notificationSoundEnabled: parsed?.notificationSoundEnabled ?? true,
      };
    } catch {
      return defaults;
    }
  }

  private updatePreferences(next: SoundAlertPreferences): void {
    this.preferences.set(next);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(next));
      } catch {}
    }
  }
}
