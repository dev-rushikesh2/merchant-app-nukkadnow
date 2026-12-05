import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { LocalNotifications } from '@capacitor/local-notifications';
import { TokenStorageService } from '@nukkadnow/auth-client';
import { MerchantAuthStore } from '../auth/merchant-auth.store';
import { ToastService } from '../feedback/toast.service';

interface FirebaseGuardPlugin {
  isFirebaseConfigured(): Promise<{ configured: boolean }>;
}

const FirebaseGuard = registerPlugin<FirebaseGuardPlugin>('FirebaseGuard');

const MERCHANT_PUSH_TOKEN_KEY = 'nukkadnow_merchant_fcm_token';
const MERCHANT_PUSH_ENABLED_KEY = 'nukkadnow_merchant_push_enabled';
const MERCHANT_CHANNEL_ID = 'nukkadnow_merchant_orders';

@Injectable({ providedIn: 'root' })
export class MerchantPushNotificationService {
  private readonly http = inject(HttpClient);
  private readonly merchantAuth = inject(MerchantAuthStore);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  private readonly isNative = Capacitor.isNativePlatform();
  private listenersAttached = false;
  private fcmRegisterFailed = false;
  private firebaseConfiguredPromise: Promise<boolean> | null = null;

  readonly isSupported = signal<boolean>(
    this.isNative || (typeof window !== 'undefined' && 'Notification' in window)
  );
  readonly permission = signal<NotificationPermission | 'unsupported'>('default');
  readonly deviceToken = signal<string | null>(null);
  readonly pushEnabled = signal<boolean>(true);
  readonly isRegistering = signal<boolean>(false);
  readonly isTesting = signal<boolean>(false);

  readonly isSubscribed = computed(() => {
    return this.pushEnabled() && this.permission() === 'granted' && !!this.deviceToken();
  });

  readonly deviceTokenPreview = computed(() => {
    const token = this.deviceToken();
    if (!token) return '';
    return token.length > 20 ? `${token.slice(0, 18)}...` : token;
  });

  constructor() {
    void this.initStatus();

    effect(() => {
      const authed = this.merchantAuth.isAuthenticated();
      const hasJwt = !!this.tokenStorage.getAccessToken();
      const token = this.deviceToken();
      if (authed && hasJwt && token && this.pushEnabled()) {
        void this.syncTokenWithBackend(token);
      }
    });
  }

  private async initStatus(): Promise<void> {
    try {
      const savedToken = localStorage.getItem(MERCHANT_PUSH_TOKEN_KEY);
      if (savedToken) {
        this.deviceToken.set(savedToken);
      }
      const savedPref = localStorage.getItem(MERCHANT_PUSH_ENABLED_KEY);
      if (savedPref !== null) {
        this.pushEnabled.set(savedPref === 'true');
      }
    } catch {}

    if (this.isNative) {
      await this.attachNativeListeners();
      try {
        const perm = await LocalNotifications.checkPermissions();
        this.permission.set(
          perm.display === 'granted' ? 'granted' : perm.display === 'denied' ? 'denied' : 'default'
        );
      } catch {
        this.permission.set('default');
      }
      return;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      this.permission.set('unsupported');
      return;
    }
    this.permission.set(Notification.permission);
  }

  private async isFirebaseReady(): Promise<boolean> {
    if (!this.isNative) return false;
    if (!this.firebaseConfiguredPromise) {
      this.firebaseConfiguredPromise = FirebaseGuard.isFirebaseConfigured()
        .then((res) => Boolean(res?.configured))
        .catch(() => false);
    }
    return this.firebaseConfiguredPromise;
  }

  private async attachNativeListeners(): Promise<void> {
    if (!this.isNative || this.listenersAttached) return;
    this.listenersAttached = true;

    try {
      await LocalNotifications.createChannel({
        id: MERCHANT_CHANNEL_ID,
        name: 'Incoming Customer Orders',
        description: 'High-priority alerts for new customer orders and store updates',
        importance: 5,
        visibility: 1,
        vibration: true,
      });
    } catch {}

    try {
      await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const route = event?.notification?.extra?.actionRoute || '/order-inbox';
        void this.router.navigateByUrl(route);
      });
    } catch {}

    // Never invoke FirebaseMessaging (PushNotifications.register) unless google-services.json is configured
    const fcmReady = await this.isFirebaseReady();
    if (!fcmReady) {
      this.fcmRegisterFailed = true;
      return;
    }

    try {
      await PushNotifications.createChannel({
        id: MERCHANT_CHANNEL_ID,
        name: 'Incoming Customer Orders',
        description: 'High-priority alerts for new customer orders and store updates',
        importance: 5,
        visibility: 1,
      });

      await PushNotifications.addListener('registration', (token) => {
        if (token?.value) {
          this.deviceToken.set(token.value);
          try {
            localStorage.setItem(MERCHANT_PUSH_TOKEN_KEY, token.value);
          } catch {}
          void this.syncTokenWithBackend(token.value, 'android_fcm');
        }
      });

      await PushNotifications.addListener('registrationError', () => {
        this.fcmRegisterFailed = true;
      });

      await PushNotifications.addListener('pushNotificationReceived', (notif) => {
        void this.showSystemNotification(
          notif.title || 'New Merchant Alert',
          notif.body || 'Open your store inbox for details.',
          notif.data?.actionRoute || '/order-inbox'
        );
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const route = action?.notification?.data?.actionRoute || '/order-inbox';
        void this.router.navigateByUrl(route);
      });
    } catch {
      this.fcmRegisterFailed = true;
    }
  }

  private async registerNativeFcmSafely(): Promise<void> {
    if (!this.isNative || this.fcmRegisterFailed) return;
    const fcmReady = await this.isFirebaseReady();
    if (!fcmReady) {
      this.fcmRegisterFailed = true;
      return;
    }
    try {
      const perm = await PushNotifications.checkPermissions();
      if (perm.receive === 'prompt') {
        await PushNotifications.requestPermissions();
      }
      const after = await PushNotifications.checkPermissions();
      if (after.receive === 'granted') {
        await PushNotifications.register();
      }
    } catch {
      this.fcmRegisterFailed = true;
    }
  }

  async autoRegisterIfGranted(): Promise<void> {
    if (!this.pushEnabled()) return;

    if (this.isNative) {
      await this.attachNativeListeners();
      try {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display === 'granted') {
          this.permission.set('granted');
          await this.registerNativeFcmSafely();
          let token = this.deviceToken();
          if (!token) {
            token = this.generateDeviceToken();
            this.deviceToken.set(token);
            try {
              localStorage.setItem(MERCHANT_PUSH_TOKEN_KEY, token);
            } catch {}
          }
          await this.syncTokenWithBackend(token);
        }
      } catch {}
      return;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      let token = this.deviceToken();
      if (!token) {
        token = this.generateDeviceToken();
        this.deviceToken.set(token);
        try {
          localStorage.setItem(MERCHANT_PUSH_TOKEN_KEY, token);
        } catch {}
      }
      await this.syncTokenWithBackend(token);
    }
  }

  setPushEnabled(enabled: boolean): void {
    this.pushEnabled.set(enabled);
    try {
      localStorage.setItem(MERCHANT_PUSH_ENABLED_KEY, String(enabled));
    } catch {}
    if (enabled) {
      void this.requestPermissionAndRegister();
    } else {
      this.toast.show('Background push alerts paused.', 'info');
    }
  }

  async requestPermissionAndRegister(): Promise<boolean> {
    if (!this.isSupported()) {
      this.toast.show('Push notifications are not supported on this browser.', 'warning');
      return false;
    }

    try {
      this.isRegistering.set(true);
      let granted = false;

      if (this.isNative) {
        await this.attachNativeListeners();
        const res = await LocalNotifications.requestPermissions();
        granted = res.display === 'granted';
        this.permission.set(granted ? 'granted' : res.display === 'denied' ? 'denied' : 'default');
        if (granted) {
          await this.registerNativeFcmSafely();
        }
      } else {
        const res = await Notification.requestPermission();
        this.permission.set(res);
        granted = res === 'granted';
      }

      if (granted) {
        this.pushEnabled.set(true);
        try {
          localStorage.setItem(MERCHANT_PUSH_ENABLED_KEY, 'true');
        } catch {}

        let token = this.deviceToken();
        if (!token) {
          token = this.generateDeviceToken();
          this.deviceToken.set(token);
          try {
            localStorage.setItem(MERCHANT_PUSH_TOKEN_KEY, token);
          } catch {}
        }

        await this.syncTokenWithBackend(token);
        await this.showSystemNotification(
          'Merchant Order Alerts Active 🔔',
          'You will now receive instant alerts when new customer orders arrive.',
          '/order-inbox'
        );
        this.toast.show('Merchant push notifications enabled!', 'success');
        this.isRegistering.set(false);
        return true;
      }

      this.isRegistering.set(false);
      if (this.permission() === 'denied') {
        this.toast.show('Please enable notifications in device settings.', 'warning');
      }
      return false;
    } catch {
      this.isRegistering.set(false);
      return false;
    }
  }

  async dispatchTestPush(): Promise<void> {
    if (this.permission() !== 'granted') {
      const ok = await this.requestPermissionAndRegister();
      if (!ok) return;
    }

    this.isTesting.set(true);
    const title = 'NukkadNow Merchant Alert 🔔';
    const message = 'Test push delivered — incoming customer orders will alert here!';

    this.http
      .post<any>('/api/v1/merchant/notifications/test-push', {
        token: this.deviceToken() || undefined,
        title,
        message,
      })
      .subscribe({
        next: () => {
          this.isTesting.set(false);
          void this.showSystemNotification(title, message, '/notifications');
          this.toast.show('Merchant test push sent!', 'success');
        },
        error: () => {
          this.isTesting.set(false);
          void this.showSystemNotification(title, message, '/notifications');
          this.toast.show('Test notification displayed on device!', 'success');
        },
      });
  }

  async showSystemNotification(
    title: string,
    body: string,
    actionRoute = '/order-inbox'
  ): Promise<void> {
    if (!this.pushEnabled()) return;

    if (this.isNative) {
      try {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') return;
        const id = Math.floor((Date.now() % 2_000_000_000) + Math.random() * 100);
        await LocalNotifications.schedule({
          notifications: [
            {
              id,
              title,
              body,
              channelId: MERCHANT_CHANNEL_ID,
              extra: { actionRoute },
            },
          ],
        });
      } catch {}
      return;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    try {
      const n = new Notification(title, { body });
      n.onclick = () => {
        window.focus();
        void this.router.navigateByUrl(actionRoute);
      };
    } catch {}
  }

  private async syncTokenWithBackend(token: string, platformOverride?: string): Promise<void> {
    if (!this.merchantAuth.isAuthenticated() || !this.tokenStorage.getAccessToken()) {
      return;
    }
    const merchant = this.merchantAuth.activeMerchant();
    return new Promise((resolve) => {
      this.http
        .post<any>('/api/v1/merchant/notifications/register-token', {
          token,
          platform: platformOverride || (this.isNative ? 'android' : 'web_pwa'),
          userId: merchant?.tenantId,
        })
        .subscribe({
          next: () => resolve(),
          error: () => resolve(),
        });
    });
  }

  private generateDeviceToken(): string {
    const rand = Math.random().toString(36).substring(2, 12);
    const ts = Date.now().toString(36);
    const prefix = this.isNative ? 'cap_mer' : 'fcm_mer';
    return `${prefix}_${ts}_${rand}`;
  }
}
