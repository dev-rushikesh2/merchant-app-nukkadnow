import { Component, inject, signal, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { AuthStore } from '../state/auth.store';
import { AuthStateService } from '@nukkadnow/auth-client';
import { AndroidBackButtonService } from '../../../core/navigation/android-back-button.service';

@Component({
  selector: 'merchant-login-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LoginPageComponent implements OnInit, OnDestroy {
  authStore = inject(AuthStore);
  authState = inject(AuthStateService);
  router = inject(Router);
  route = inject(ActivatedRoute);
  private backService = inject(AndroidBackButtonService);
  private unregisterBackHandler: (() => void) | null = null;

  // View Mode defaults to 'splash' for APK launch
  readonly viewMode = signal<'splash' | 'login'>('splash');

  // Email input (initialized empty - no hardcoded PII)
  email = '';
  validationError = signal<string | null>(null);

  ngOnInit() {
    this.unregisterBackHandler = this.backService.registerHandler(() => {
      if (this.viewMode() === 'login') {
        this.showSplash();
        return true;
      }
      return false;
    });

    this.route.queryParams.subscribe(params => {
      const user = this.authState.user();
      const roles = Array.isArray(user?.roles) ? (user.roles as unknown as string[]) : [];
      const hasValidMerchant = this.authState.isAuthenticated() && !!user?.tenantId && !roles.includes('PENDING_MERCHANT');

      if (params['mode'] === 'login') {
        this.viewMode.set('login');
      } else if (hasValidMerchant) {
        this.router.navigate(['/dashboard']);
      } else {
        this.viewMode.set('splash');
      }
    });
  }

  ngOnDestroy() {
    this.unregisterBackHandler?.();
    this.unregisterBackHandler = null;
  }

  showLogin() {
    this.viewMode.set('login');
  }

  showSplash() {
    this.viewMode.set('splash');
  }

  onSubmit() {
    const raw = this.email.trim();
    if (!raw) {
      this.validationError.set('Please enter your registered email address');
      return;
    }

    // Basic email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(raw)) {
      this.validationError.set('Please enter a valid email address (e.g. merchant@patilsabji.com)');
      return;
    }

    this.validationError.set(null);
    this.authStore.sendOtp(raw);
  }
}
