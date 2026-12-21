import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, from, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { AuthStateService, TokenStorageService } from '@nukkadnow/auth-client';
import { environment } from '../../../environments/environment';
import { MerchantAuthStore } from './merchant-auth.store';

export interface TokenRefreshOutcome {
  ok: boolean;
  accessToken?: string;
  /** True only when backend explicitly rejected the refresh token (401/403). */
  authRejected: boolean;
  /** True when refresh could not complete because device/server is offline. */
  networkFailure: boolean;
}

interface RefreshResponse {
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  user?: {
    id: string;
    phoneNumber?: string;
    email?: string;
    fullName?: string;
    roles: string[];
    tenantId: string;
    outletId: string;
    merchantName?: string;
  };
}

@Injectable({ providedIn: 'root' })
export class MerchantTokenRefreshService {
  private readonly httpBackend = inject(HttpBackend);
  private readonly rawHttp = new HttpClient(this.httpBackend);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly authState = inject(AuthStateService);
  private readonly merchantAuthStore = inject(MerchantAuthStore);

  private inFlightRefresh: Promise<TokenRefreshOutcome> | null = null;
  private autoRefreshStarted = false;
  private refreshIntervalId: ReturnType<typeof setInterval> | null = null;

  private get refreshUrl(): string {
    const baseUrl = environment.apiGatewayUrl.replace(/\/api\/v1$/, '');
    return `${baseUrl}/api/v1/merchant/auth/token/refresh`;
  }

  /**
   * Returns true if the JWT is missing, malformed, expired, or will expire
   * within `bufferMs` milliseconds.
   */
  isTokenExpiredOrExpiring(token: string | null, bufferMs = 0): boolean {
    if (!token) return true;
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return true;
      const base64Url = parts[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      const payload = JSON.parse(jsonPayload);
      if (!payload.exp) return false;
      return Date.now() + bufferMs >= payload.exp * 1000;
    } catch {
      return true;
    }
  }

  /**
   * Single-flight token refresh. Concurrent callers share the same HTTP call
   * so rotating refresh tokens never race and revoke each other.
   */
  refreshAccessToken(): Promise<TokenRefreshOutcome> {
    if (this.inFlightRefresh) {
      return this.inFlightRefresh;
    }

    const refreshToken = this.tokenStorage.getRefreshToken();
    if (!refreshToken) {
      return Promise.resolve({
        ok: false,
        authRejected: true,
        networkFailure: false,
      });
    }

    this.inFlightRefresh = new Promise<TokenRefreshOutcome>((resolve) => {
      this.rawHttp
        .post<RefreshResponse>(this.refreshUrl, { refreshToken })
        .pipe(
          map((res) => {
            if (!res?.accessToken) {
              return {
                ok: false,
                authRejected: true,
                networkFailure: false,
              } as TokenRefreshOutcome;
            }

            this.tokenStorage.setAccessToken(res.accessToken);
            if (res.refreshToken) {
              this.tokenStorage.setRefreshToken(res.refreshToken);
            }

            if (res.user?.tenantId) {
              const updatedUser = {
                id: res.user.id,
                phone: res.user.phoneNumber || '',
                email: res.user.email || '',
                name: res.user.fullName || res.user.merchantName || '',
                roles: res.user.roles,
                tenantId: res.user.tenantId,
                outletId: res.user.outletId,
                merchantName: res.user.merchantName,
              };
              this.authState.setUser(updatedUser as any);
              this.merchantAuthStore.applyVerifiedSession(res.user);
            }

            return {
              ok: true,
              accessToken: res.accessToken,
              authRejected: false,
              networkFailure: false,
            } as TokenRefreshOutcome;
          }),
          catchError((err: HttpErrorResponse) => {
            const isAuthRejection = err.status === 401 || err.status === 403;
            return of<TokenRefreshOutcome>({
              ok: false,
              authRejected: isAuthRejection,
              networkFailure: !isAuthRejection,
            });
          })
        )
        .subscribe({
          next: (outcome) => {
            this.inFlightRefresh = null;
            resolve(outcome);
          },
          error: () => {
            this.inFlightRefresh = null;
            resolve({
              ok: false,
              authRejected: false,
              networkFailure: true,
            });
          },
        });
    });

    return this.inFlightRefresh;
  }

  refreshAccessToken$(): Observable<TokenRefreshOutcome> {
    return from(this.refreshAccessToken());
  }

  /**
   * Refreshes silently if a refresh token exists and the access token is
   * expired or expiring within 5 minutes.
   */
  async refreshIfNeeded(): Promise<TokenRefreshOutcome | null> {
    const refreshToken = this.tokenStorage.getRefreshToken();
    if (!refreshToken) return null;

    const accessToken = this.tokenStorage.getAccessToken();
    const fiveMinutesMs = 5 * 60 * 1000;
    if (!this.isTokenExpiredOrExpiring(accessToken, fiveMinutesMs)) {
      return { ok: true, accessToken: accessToken || undefined, authRejected: false, networkFailure: false };
    }

    return this.refreshAccessToken();
  }

  /**
   * Keeps shop users permanently logged in across app restarts, screen locks,
   * and long idle periods by refreshing proactively in the background.
   */
  startAutoRefresh(): void {
    if (this.autoRefreshStarted) return;
    this.autoRefreshStarted = true;

    void this.refreshIfNeeded();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.refreshIfNeeded();
        }
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void this.refreshIfNeeded();
      });
    }

    // Check every 10 minutes while the app is open
    this.refreshIntervalId = setInterval(() => {
      void this.refreshIfNeeded();
    }, 10 * 60 * 1000);
  }
}
