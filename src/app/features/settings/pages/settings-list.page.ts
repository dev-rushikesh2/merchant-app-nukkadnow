import { Component, signal, inject, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClientAdapter } from '@nukkadnow/api-client';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AudioAlertService } from '../../../core/realtime/audio-alert.service';
import { MerchantPushNotificationService } from '../../../core/push/push-notification.service';
import { LanguageService } from '../../../core/i18n/language.service';
import { AppLanguage } from '../../../core/i18n/translations';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';

const SETTINGS_STORAGE_KEY = 'nk_merchant_settings_v1';

@Component({
  selector: 'merchant-settings-list-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './settings-list.page.html',
  styleUrls: ['./settings-list.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SettingsListPageComponent implements OnInit {
  private readonly audio = inject(AudioAlertService);
  readonly pushService = inject(MerchantPushNotificationService);
  private readonly http = inject(HttpClientAdapter);
  private readonly router = inject(Router);
  readonly languageService = inject(LanguageService);
  readonly authStore = inject(MerchantAuthStore);
  readonly confirmLogout = signal<boolean>(false);

  // Sub-tabs: 'GENERAL' | 'SUBSCRIPTION'
  readonly activeSubTab = signal<'GENERAL' | 'SUBSCRIPTION'>('GENERAL');

  // General Settings Toggles (synced live with AudioAlertService & PushService)
  readonly orderChimeSound = signal<boolean>(this.audio.preferences().orderSoundEnabled);
  readonly otherNotificationSound = signal<boolean>(this.audio.preferences().notificationSoundEnabled);
  readonly whatsappAlerts = signal<boolean>(true);
  readonly dailySummarySms = signal<boolean>(true);
  readonly autoAcceptOrders = signal<boolean>(false);
  readonly voiceAnnouncementLanguage = signal<string>('hi-IN');

  // Plan Details (loaded from backend subscription service)
  readonly currentPlanName = signal<string>('NukkadNow Starter Merchant');
  readonly planPrice = signal<number>(0);
  readonly renewalDate = signal<string>('—');
  readonly planStatus = signal<'Active' | 'Expiring Soon'>('Active');

  // Toast
  readonly toast = signal<string | null>(null);

  ngOnInit(): void {
    this.loadSavedLocalSettings();
    this.loadBackendSummary();
  }

  private loadSavedLocalSettings(): void {
    this.orderChimeSound.set(this.audio.preferences().orderSoundEnabled);
    this.otherNotificationSound.set(this.audio.preferences().notificationSoundEnabled);
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_STORAGE_KEY) : null;
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.whatsappAlerts === 'boolean') this.whatsappAlerts.set(parsed.whatsappAlerts);
      if (typeof parsed.dailySummarySms === 'boolean') this.dailySummarySms.set(parsed.dailySummarySms);
      if (typeof parsed.autoAcceptOrders === 'boolean') this.autoAcceptOrders.set(parsed.autoAcceptOrders);
      if (typeof parsed.voiceAnnouncementLanguage === 'string') {
        this.voiceAnnouncementLanguage.set(parsed.voiceAnnouncementLanguage);
      }
    } catch {}
  }

  private loadBackendSummary(): void {
    this.http
      .get<any>('/api/v1/merchant/subscriptions')
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        const sub = res?.data?.subscription;
        if (sub) {
          this.currentPlanName.set(sub.plan?.name || `NukkadNow ${sub.tier || 'Pro'} Merchant`);
          this.planPrice.set(Math.round(Number(sub.plan?.monthlyPricePaise || 0) / 100));
          if (sub.currentPeriodEnd) {
            this.renewalDate.set(
              new Date(sub.currentPeriodEnd).toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })
            );
          }
          this.planStatus.set(String(sub.status || '').toUpperCase().includes('GRACE') ? 'Expiring Soon' : 'Active');
        }
      });
  }

  toggleSetting(settingSignal: ReturnType<typeof signal<boolean>>, label: string) {
    settingSignal.update(v => !v);
    const enabled = settingSignal();

    if (settingSignal === this.orderChimeSound) {
      this.audio.setOrderSoundEnabled(enabled);
      if (enabled) {
        this.audio.playOrderReceivedSound(true);
      }
    } else if (settingSignal === this.otherNotificationSound) {
      this.audio.setNotificationSoundEnabled(enabled);
      if (enabled) {
        this.audio.playNotificationSound(true);
      }
    }

    this.persistLocalSettings();
    this.showToast(`${label} ${enabled ? 'enabled' : 'disabled'}.`);
  }

  togglePushNotifications(): void {
    const next = !this.pushService.pushEnabled();
    this.pushService.setPushEnabled(next);
    this.showToast(`Background Push Notifications ${next ? 'enabled' : 'disabled'}.`);
  }

  testOrderSound(): void {
    this.audio.playOrderReceivedSound(true);
  }

  testNotificationSound(): void {
    this.audio.playNotificationSound(true);
  }

  saveAll() {
    this.audio.setOrderSoundEnabled(this.orderChimeSound());
    this.persistLocalSettings();
    this.showToast('Store & audio settings saved!');
  }

  private persistLocalSettings(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({
          whatsappAlerts: this.whatsappAlerts(),
          dailySummarySms: this.dailySummarySms(),
          autoAcceptOrders: this.autoAcceptOrders(),
          voiceAnnouncementLanguage: this.voiceAnnouncementLanguage(),
        })
      );
    } catch {}
  }

  downloadInvoices() {
    void this.router.navigate(['/billing']);
  }

  upgradePlan() {
    void this.router.navigate(['/subscriptions']);
  }

  selectLanguage(code: AppLanguage) {
    this.languageService.setLanguage(code);
    const msg =
      code === 'hi'
        ? 'भाषा बदलकर हिन्दी कर दी गई है'
        : code === 'mr'
          ? 'भाषा बदलून मराठी केली आहे'
          : 'App language changed to English';
    this.showToast(msg);
  }

  private showToast(msg: string) {
    this.toast.set(msg);
    setTimeout(() => this.toast.set(null), 2800);
  }
}
