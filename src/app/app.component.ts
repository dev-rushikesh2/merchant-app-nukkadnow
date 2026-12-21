import { Component, ChangeDetectionStrategy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { MerchantShellComponent } from './layout/merchant-shell/merchant-shell.component';
import { ToastService } from './core/feedback/toast.service';
import { AndroidBackButtonService } from './core/navigation/android-back-button.service';
import { MerchantPushNotificationService } from './core/push/push-notification.service';
import { MerchantAlertWatcherService } from './core/realtime/merchant-alert-watcher.service';
import { LanguageService } from './core/i18n/language.service';
import { DomI18nService } from './core/i18n/dom-i18n.service';
import { MerchantTokenRefreshService } from './core/auth/merchant-token-refresh.service';

@Component({
  selector: 'merchant-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, MerchantShellComponent],
  template: `
    <merchant-shell>
      <router-outlet></router-outlet>
    </merchant-shell>

    <!-- Global Toast Notifications Stack -->
    @if (toastService.toasts().length > 0) {
      <div class="toast-container" role="region" aria-live="polite">
        @for (toast of toastService.toasts(); track toast.id) {
          <div class="toast-item" [class]="toast.type" (click)="toastService.dismiss(toast.id)">
            <span class="toast-icon">
              @if (toast.type === 'error') { ⚠️ }
              @else if (toast.type === 'success') { ✓ }
              @else if (toast.type === 'warning') { ⚡ }
              @else { ℹ️ }
            </span>
            <span class="toast-text">{{ toast.message }}</span>
            <button type="button" class="toast-close" (click)="toastService.dismiss(toast.id); $event.stopPropagation()">×</button>
          </div>
        }
      </div>
    }

    @if (backService.exitToastVisible()) {
      <div class="android-exit-toast" role="status" aria-live="polite">
        Press back again to exit
      </div>
    }
  `,
  styles: [`
    .toast-container {
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 99999;
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-width: 420px;
      width: calc(100vw - 32px);
      pointer-events: none;
    }

    .toast-item {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 16px;
      border-radius: 12px;
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.2), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
      cursor: pointer;
      animation: slideIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      transition: transform 0.15s ease;

      &:hover {
        transform: translateY(-2px);
      }

      &.error {
        background: #FEF2F2;
        color: #991B1B;
        border: 1.5px solid #F87171;
      }

      &.warning {
        background: #FFFBEB;
        color: #92400E;
        border: 1.5px solid #FBBF24;
      }

      &.success {
        background: #ECFDF5;
        color: #065F46;
        border: 1.5px solid #34D399;
      }

      &.info {
        background: #EFF6FF;
        color: #1E40AF;
        border: 1.5px solid #60A5FA;
      }
    }

    .toast-icon {
      font-size: 16px;
      flex-shrink: 0;
    }

    .toast-text {
      flex: 1;
      line-height: 1.4;
    }

    .toast-close {
      background: none;
      border: none;
      font-size: 18px;
      line-height: 1;
      color: inherit;
      opacity: 0.6;
      cursor: pointer;
      padding: 0 4px;

      &:hover {
        opacity: 1;
      }
    }

    @keyframes slideIn {
      from {
        opacity: 0;
        transform: translateY(-12px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .android-exit-toast {
      position: fixed;
      bottom: calc(82px + env(safe-area-inset-bottom, 0px));
      left: 50%;
      transform: translateX(-50%);
      z-index: 999999;
      background: rgba(15, 23, 42, 0.92);
      color: #ffffff;
      padding: 10px 18px;
      border-radius: 9999px;
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.01em;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.28);
      pointer-events: none;
      white-space: nowrap;
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppComponent implements OnInit {
  readonly toastService = inject(ToastService);
  readonly backService = inject(AndroidBackButtonService);
  readonly pushService = inject(MerchantPushNotificationService);
  readonly alertWatcher = inject(MerchantAlertWatcherService);
  readonly languageService = inject(LanguageService);
  private readonly domI18n = inject(DomI18nService);
  private readonly tokenRefresh = inject(MerchantTokenRefreshService);

  ngOnInit(): void {
    this.domI18n.initialize();
    this.backService.initialize();
    this.tokenRefresh.startAutoRefresh();
    if (Capacitor.isNativePlatform()) {
      void SplashScreen.hide().catch(() => {});
    }
    setTimeout(() => {
      void this.pushService.autoRegisterIfGranted();
    }, 0);
  }
}
