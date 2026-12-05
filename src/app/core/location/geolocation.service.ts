import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Geolocation, Position } from '@capacitor/geolocation';

export interface Coordinates {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

export type GeolocationErrorCode =
  | 'PERMISSION_DENIED'
  | 'SERVICES_DISABLED'
  | 'TIMEOUT'
  | 'UNAVAILABLE';

export class GeolocationDetectError extends Error {
  constructor(
    readonly code: GeolocationErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'GeolocationDetectError';
  }
}

const TARGET_GPS_ACCURACY_M = 25;
const REFINE_THRESHOLD_M = 40;
const REFINE_WINDOW_MS = 2500;

@Injectable({ providedIn: 'root' })
export class GeolocationService {
  private currentCoords = signal<Coordinates | null>(null);
  readonly coords = this.currentCoords.asReadonly();

  async detectLocation(): Promise<Coordinates> {
    if (Capacitor.isNativePlatform()) {
      return this.detectNativeLocation();
    }
    return this.detectBrowserLocation();
  }

  private async detectNativeLocation(): Promise<Coordinates> {
    let status;
    try {
      status = await Geolocation.checkPermissions();
    } catch (err) {
      throw this.classifyNativeError(err);
    }

    if (status.location !== 'granted') {
      try {
        status = await Geolocation.requestPermissions({
          permissions: ['location', 'coarseLocation'],
        });
      } catch (err) {
        throw this.classifyNativeError(err);
      }
    }

    if (status.location !== 'granted' && status.coarseLocation !== 'granted') {
      throw new GeolocationDetectError(
        'PERMISSION_DENIED',
        'Location permission was denied on your device.'
      );
    }

    try {
      const initial = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      });

      const acc = initial.coords.accuracy ?? 999;
      if (acc <= REFINE_THRESHOLD_M) {
        return this.saveCoords(initial.coords.latitude, initial.coords.longitude, initial.coords.accuracy);
      }

      const refined = await this.refineNativeFix(initial);
      return this.saveCoords(refined.coords.latitude, refined.coords.longitude, refined.coords.accuracy);
    } catch (err) {
      const classified = this.classifyNativeError(err);
      if (classified.code === 'PERMISSION_DENIED' || classified.code === 'SERVICES_DISABLED') {
        throw classified;
      }
      // Last-resort indoor network fallback only if high-accuracy GPS failed
      try {
        const fallbackPos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 7000,
          maximumAge: 15000,
        });
        return this.saveCoords(
          fallbackPos.coords.latitude,
          fallbackPos.coords.longitude,
          fallbackPos.coords.accuracy
        );
      } catch (fallbackErr) {
        throw this.classifyNativeError(fallbackErr);
      }
    }
  }

  private refineNativeFix(initial: Position): Promise<Position> {
    return new Promise((resolve) => {
      let best: Position = initial;
      let settled = false;
      let watchId: string | undefined;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (watchId !== undefined) {
          Geolocation.clearWatch({ id: watchId }).catch(() => {});
        }
        resolve(best);
      };

      const timer = setTimeout(finish, REFINE_WINDOW_MS);

      Geolocation.watchPosition(
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
        (pos) => {
          if (!pos || settled) return;
          const curAcc = pos.coords.accuracy ?? 999;
          const bestAcc = best.coords.accuracy ?? 999;
          if (curAcc < bestAcc) {
            best = pos;
          }
          if (curAcc <= TARGET_GPS_ACCURACY_M) {
            clearTimeout(timer);
            finish();
          }
        }
      )
        .then((id) => {
          watchId = id;
          if (settled) {
            Geolocation.clearWatch({ id }).catch(() => {});
          }
        })
        .catch(() => {
          clearTimeout(timer);
          finish();
        });
    });
  }

  private detectBrowserLocation(): Promise<Coordinates> {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new GeolocationDetectError('UNAVAILABLE', 'Geolocation not supported'));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const acc = pos.coords.accuracy ?? 999;
          if (acc <= REFINE_THRESHOLD_M || !navigator.geolocation.watchPosition) {
            resolve(this.saveCoords(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy));
            return;
          }

          let best = pos;
          let settled = false;
          let watchId = 0;

          const finish = () => {
            if (settled) return;
            settled = true;
            if (watchId) {
              navigator.geolocation.clearWatch(watchId);
            }
            resolve(this.saveCoords(best.coords.latitude, best.coords.longitude, best.coords.accuracy));
          };

          const timer = setTimeout(finish, REFINE_WINDOW_MS);
          watchId = navigator.geolocation.watchPosition(
            (nextPos) => {
              const curAcc = nextPos.coords.accuracy ?? 999;
              const bestAcc = best.coords.accuracy ?? 999;
              if (curAcc < bestAcc) {
                best = nextPos;
              }
              if (curAcc <= TARGET_GPS_ACCURACY_M) {
                clearTimeout(timer);
                finish();
              }
            },
            () => {
              clearTimeout(timer);
              finish();
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
          );
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            reject(new GeolocationDetectError('PERMISSION_DENIED', err.message));
            return;
          }
          navigator.geolocation.getCurrentPosition(
            (fallbackPos) => {
              resolve(
                this.saveCoords(
                  fallbackPos.coords.latitude,
                  fallbackPos.coords.longitude,
                  fallbackPos.coords.accuracy
                )
              );
            },
            (fallbackErr) => {
              const code: GeolocationErrorCode =
                fallbackErr.code === fallbackErr.PERMISSION_DENIED
                  ? 'PERMISSION_DENIED'
                  : fallbackErr.code === fallbackErr.TIMEOUT
                    ? 'TIMEOUT'
                    : 'UNAVAILABLE';
              reject(new GeolocationDetectError(code, fallbackErr.message));
            },
            { timeout: 7000, enableHighAccuracy: false, maximumAge: 15000 }
          );
        },
        { timeout: 12000, enableHighAccuracy: true, maximumAge: 0 }
      );
    });
  }

  private saveCoords(latitude: number, longitude: number, accuracy?: number): Coordinates {
    const coords: Coordinates = { latitude, longitude, accuracy };
    this.currentCoords.set(coords);
    return coords;
  }

  private classifyNativeError(err: unknown): GeolocationDetectError {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    const lower = msg.toLowerCase();
    if (lower.includes('not enabled') || lower.includes('disabled')) {
      return new GeolocationDetectError(
        'SERVICES_DISABLED',
        'Phone Location (GPS) is turned off.'
      );
    }
    if (lower.includes('denied') || lower.includes('permission')) {
      return new GeolocationDetectError(
        'PERMISSION_DENIED',
        'Location permission was denied on your device.'
      );
    }
    if (lower.includes('timeout')) {
      return new GeolocationDetectError('TIMEOUT', 'Location request timed out.');
    }
    return new GeolocationDetectError('UNAVAILABLE', msg || 'Could not detect location.');
  }
}
