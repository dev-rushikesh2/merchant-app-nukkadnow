import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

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

    if (status.location !== 'granted' && status.coarseLocation !== 'granted') {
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

    const preferHighAccuracy = status.location === 'granted';
    try {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: preferHighAccuracy,
        timeout: 10000,
        maximumAge: 30000,
      });
      return this.saveCoords(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
    } catch (err) {
      const classified = this.classifyNativeError(err);
      if (classified.code === 'PERMISSION_DENIED' || classified.code === 'SERVICES_DISABLED') {
        throw classified;
      }
      try {
        const fallbackPos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 120000,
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

  private detectBrowserLocation(): Promise<Coordinates> {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new GeolocationDetectError('UNAVAILABLE', 'Geolocation not supported'));
        return;
      }

      const onSuccess = (pos: GeolocationPosition) => {
        resolve(this.saveCoords(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy));
      };

      navigator.geolocation.getCurrentPosition(
        onSuccess,
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            reject(new GeolocationDetectError('PERMISSION_DENIED', err.message));
            return;
          }
          navigator.geolocation.getCurrentPosition(
            onSuccess,
            (fallbackErr) => {
              const code: GeolocationErrorCode =
                fallbackErr.code === fallbackErr.PERMISSION_DENIED
                  ? 'PERMISSION_DENIED'
                  : fallbackErr.code === fallbackErr.TIMEOUT
                    ? 'TIMEOUT'
                    : 'UNAVAILABLE';
              reject(new GeolocationDetectError(code, fallbackErr.message));
            },
            { timeout: 10000, enableHighAccuracy: false, maximumAge: 120000 }
          );
        },
        { timeout: 8000, enableHighAccuracy: true, maximumAge: 30000 }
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
