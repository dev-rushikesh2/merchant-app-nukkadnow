import { Injectable, signal, computed, inject } from '@angular/core';
import { AuthApi } from '../data-access/auth.api';
import { TokenStorageService, AuthStateService } from '@nukkadnow/auth-client';
import { TenantStore } from '../../../core/tenant-context/tenant.store';
import { OutletSwitcherStore } from '../../../core/outlet-context/outlet-switcher.store';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { Router } from '@angular/router';

@Injectable({ providedIn: 'root' })
export class AuthStore {
  private api = inject(AuthApi);
  private tokenStorage = inject(TokenStorageService);
  private authState = inject(AuthStateService);
  private merchantAuthStore = inject(MerchantAuthStore);
  private tenantStore = inject(TenantStore);
  private outletStore = inject(OutletSwitcherStore);
  private router = inject(Router);

  readonly email = signal<string>('');
  readonly phoneNumber = signal<string>('');
  readonly identifier = signal<string>('');
  readonly challengeId = signal<string | null>(null);
  readonly cooldownSeconds = signal<number>(0);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly attemptsLeft = signal<number>(3);

  private timerInterval: any = null;

  private extractErrorMessage(err: any, fallback: string): string {
    const raw =
      err?.error?.error?.message ??
      err?.error?.message ??
      (typeof err?.error === 'string' && err.error.trim() ? err.error : null);
    if (Array.isArray(raw)) {
      return raw.filter(Boolean).join(', ') || fallback;
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
    if (typeof err?.message === 'string' && !err.message.startsWith('Http failure response')) {
      return err.message;
    }
    return fallback;
  }

  setIdentifier(value: string) {
    this.identifier.set(value.trim());
    if (value.includes('@')) {
      this.email.set(value.trim());
    } else {
      this.phoneNumber.set(value.trim());
    }
  }

  sendOtp(identifierValue: string, onSuccess?: () => void) {
    const clean = identifierValue.trim();
    if (!clean) {
      this.error.set('Please enter a valid email address');
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    this.setIdentifier(clean);

    this.api.requestOtp(clean).subscribe({
      next: (res) => {
        this.challengeId.set(res.challengeId || 'challenge-' + Date.now());
        this.startCooldown(res.cooldownSeconds || 60);
        this.loading.set(false);
        if (onSuccess) {
          onSuccess();
        } else {
          this.router.navigate(['/auth/verify-otp'], { queryParams: { email: clean } });
        }
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(
          this.extractErrorMessage(err, 'Failed to send OTP email. Please verify email and try again.')
        );
      }
    });
  }

  verifyOtp(otp: string) {
    const target = this.identifier() || this.email() || this.phoneNumber();
    if (!target) {
      this.error.set('Session expired. Please enter your email again.');
      this.router.navigate(['/auth/login']);
      return;
    }

    this.loading.set(true);
    this.error.set(null);

    this.api.verifyOtp(this.challengeId(), target, otp).subscribe({
      next: (res) => {
        const roles = Array.isArray(res?.user?.roles) ? res.user.roles : [];
        if (!res?.user?.tenantId || roles.includes('PENDING_MERCHANT')) {
          this.tokenStorage.clear();
          this.authState.logout();
          this.loading.set(false);
          this.error.set('This email is not registered or not approved yet. Please register first to login.');
          return;
        }

        if (res.accessToken) {
          this.tokenStorage.setAccessToken(res.accessToken);
        }
        if (res.refreshToken) {
          this.tokenStorage.setRefreshToken(res.refreshToken);
        }

        const user = {
          id: res.user.id,
          phone: res.user.phoneNumber || '',
          email: res.user.email || target,
          name: res.user.fullName || res.user.merchantName || target.split('@')[0],
          roles: res.user.roles,
          tenantId: res.user.tenantId,
          outletId: res.user.outletId,
        };
        this.authState.setUser(user as any);

        // Propagate the verified session into the core merchant auth store
        // so every feature that injects MerchantAuthStore gets real identity.
        this.merchantAuthStore.applyVerifiedSession(res.user);

        this.loading.set(false);
        this.clearTimer();
        this.router.navigate(['/dashboard']);
      },
      error: (err) => {
        this.loading.set(false);
        this.attemptsLeft.update((a) => Math.max(0, a - 1));
        this.error.set(
          this.extractErrorMessage(err, 'Invalid verification code. Please check and retry.')
        );
      }
    });
  }

  resendOtp() {
    if (this.cooldownSeconds() > 0) return;
    const target = this.identifier() || this.email() || this.phoneNumber();
    if (target) {
      this.sendOtp(target);
    }
  }

  private startCooldown(seconds: number) {
    this.clearTimer();
    this.cooldownSeconds.set(seconds);
    this.timerInterval = setInterval(() => {
      this.cooldownSeconds.update((s) => {
        if (s <= 1) {
          this.clearTimer();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  }

  private clearTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }
}
