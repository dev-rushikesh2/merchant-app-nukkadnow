import { Injectable, DestroyRef, effect, inject } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { TokenStorageService } from '@nukkadnow/auth-client';
import { MerchantAuthStore } from '../auth/merchant-auth.store';
import { OutletSwitcherStore } from '../outlet-context/outlet-switcher.store';
import { ToastService } from '../feedback/toast.service';
import { MerchantRealtimeService } from './merchant-realtime.service';
import { MerchantPushNotificationService } from '../push/push-notification.service';
import { OrderInboxApi } from '../../features/order-inbox/data-access/order-inbox.api';
import { NotificationsApi } from '../../features/notifications/data-access/notifications.api';
import { environment } from '../../../environments/environment';

interface OrderAlertPluginInterface {
  configureMonitor(options: { apiBaseUrl: string; jwt: string; tenantId: string; shopName: string }): Promise<any>;
  markOrdersSeen(options: { ids: string[] }): Promise<void>;
  stopMonitor(): Promise<void>;
}

const OrderAlertNative = registerPlugin<OrderAlertPluginInterface>('OrderAlert');
// Million-user scale: only poll as fallback when WebSocket is down and tab is visible
const FALLBACK_POLL_INTERVAL_MS = 45_000;

/**
 * Watches real-time WebSocket events and background polls globally across all authenticated
 * merchant pages so incoming customer orders play the loud order bell chime and non-order
 * notifications play the distinct softer notification ping, even outside /order-inbox.
 */
@Injectable({ providedIn: 'root' })
export class MerchantAlertWatcherService {
  private readonly merchantAuth = inject(MerchantAuthStore);
  private readonly outletStore = inject(OutletSwitcherStore);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly realtime = inject(MerchantRealtimeService);
  private readonly pushService = inject(MerchantPushNotificationService);
  private readonly toast = inject(ToastService);
  private readonly ordersApi = inject(OrderInboxApi);
  private readonly notificationsApi = inject(NotificationsApi);
  private readonly destroyRef = inject(DestroyRef);

  private wsSub: Subscription | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private activeOutletKey: string | null = null;
  private permissionPrompted = false;
  private wsHealthy = false;

  readonly ordersChanged$ = new Subject<void>();

  private seenOrderIds = new Set<string>();
  private seenNotificationIds = new Set<string>();
  private ordersSeeded = false;
  private notificationsSeeded = false;

  constructor() {
    effect(() => {
      const authed = this.merchantAuth.isAuthenticated();
      const merchant = this.merchantAuth.activeMerchant();
      const outletId = this.outletStore.activeOutletId() || merchant?.outletId || '';

      if (authed && merchant?.tenantId && outletId) {
        if (this.activeOutletKey !== outletId) {
          this.startWatching(outletId);
        }
      } else {
        this.stopWatching();
      }
    });

    this.destroyRef.onDestroy(() => this.stopWatching());
  }

  private startWatching(outletId: string): void {
    this.stopWatching();
    this.activeOutletKey = outletId;
    this.ordersSeeded = false;
    this.notificationsSeeded = false;
    this.seenOrderIds.clear();
    this.seenNotificationIds.clear();
    void this.pushService.autoRegisterIfGranted();
    if (!this.permissionPrompted && this.pushService.pushEnabled() && this.pushService.permission() === 'default') {
      this.permissionPrompted = true;
      void this.pushService.requestPermissionAndRegister();
    }
    this.syncNativeOrderMonitor();

    const tenantId = this.merchantAuth.activeMerchant()?.tenantId;
    this.wsHealthy = false;
    try {
      this.wsSub = this.realtime.connectOrderInbox(outletId, tenantId).subscribe({
        next: (event: any) => {
          this.wsHealthy = true;
          this.handleRealtimeEvent(event);
        },
        error: () => {
          this.wsHealthy = false;
        },
      });
    } catch {
      this.wsHealthy = false;
    }

    // Seed once on connect, then only poll when WebSocket is unhealthy and app is visible
    this.pollNow();
    this.pollTimer = setInterval(() => {
      if (this.wsHealthy) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      this.pollNow();
    }, FALLBACK_POLL_INTERVAL_MS);
  }

  private syncNativeOrderMonitor(): void {
    if (!Capacitor.isNativePlatform()) return;
    const jwt = this.tokenStorage.getAccessToken();
    const merchant = this.merchantAuth.activeMerchant();
    if (!jwt || !merchant?.tenantId) return;
    void OrderAlertNative.configureMonitor({
      apiBaseUrl: environment.apiGatewayUrl,
      jwt,
      tenantId: merchant.tenantId,
      shopName: merchant.merchantName || 'NukkadNow Merchant',
    }).catch(() => {});
  }

  private stopWatching(): void {
    this.activeOutletKey = null;
    this.wsSub?.unsubscribe();
    this.wsSub = null;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.ordersSeeded = false;
    this.notificationsSeeded = false;
    this.seenOrderIds.clear();
    this.seenNotificationIds.clear();
    if (Capacitor.isNativePlatform() && !this.merchantAuth.isAuthenticated()) {
      void OrderAlertNative.stopMonitor().catch(() => {});
    }
  }

  private handleRealtimeEvent(event: any): void {
    if (!event?.type) return;

    if (event.type === 'order.created' && event.data) {
      const id = String(event.data.id || event.data.orderNumber || '');
      if (id && this.seenOrderIds.has(id)) return;
      if (id) this.seenOrderIds.add(id);
      if (Capacitor.isNativePlatform() && id) {
        void OrderAlertNative.markOrdersSeen({ ids: [id] }).catch(() => {});
      }

      this.realtime.notifyOrderReceived();
      const orderNum = event.data.orderNumber ? `#${event.data.orderNumber}` : '';
      const title = `New order ${orderNum} received!`.trim();
      this.toast.show(title, 'success');
      void this.pushService.showSystemNotification(title, 'Tap to open Order Inbox and confirm prep time.', '/order-inbox');
      this.ordersChanged$.next();
      return;
    }

    if (event.type === 'order.status.updated') {
      this.ordersChanged$.next();
      return;
    }

    if (event.type === 'notification.created' || event.type === 'alert.created') {
      const payload = event.data || event;
      const id = String(payload.id || '');
      if (id && this.seenNotificationIds.has(id)) return;
      if (id) this.seenNotificationIds.add(id);

      const category = String(payload.category || payload.type || '').toUpperCase();
      if (category.includes('ORDER')) {
        this.realtime.notifyOrderReceived();
        const title = payload.title || 'New customer order received!';
        this.toast.show(title, 'success');
        void this.pushService.showSystemNotification(title, payload.message || 'Check Order Inbox for details.', '/order-inbox');
      } else {
        this.realtime.notifyGeneralNotification();
        const title = payload.title || 'New merchant notification received.';
        this.toast.show(title, 'info');
        void this.pushService.showSystemNotification(title, payload.message || '', '/notifications');
      }
    }
  }

  private pollNow(): void {
    if (!this.merchantAuth.isAuthenticated() || !this.tokenStorage.getAccessToken()) {
      return;
    }

    this.ordersApi.fetchOrders().subscribe({
      next: (res) => {
        const list = Array.isArray(res?.liveOrders)
          ? res.liveOrders
          : Array.isArray(res?.data)
            ? res.data
            : [];
        this.processPolledOrders(list);
      },
      error: () => {},
    });

    this.notificationsApi.fetchList().subscribe({
      next: (list) => {
        if (Array.isArray(list)) {
          this.processPolledNotifications(list);
        }
      },
      error: () => {},
    });
  }

  private processPolledOrders(orders: any[]): void {
    if (!this.ordersSeeded) {
      const ids: string[] = [];
      for (const o of orders) {
        const id = String(o?.id || o?.orderNumber || '');
        if (id) {
          this.seenOrderIds.add(id);
          ids.push(id);
        }
      }
      if (Capacitor.isNativePlatform() && ids.length > 0) {
        void OrderAlertNative.markOrdersSeen({ ids }).catch(() => {});
      }
      this.ordersSeeded = true;
      return;
    }

    let triggeredOrder: any = null;
    const newlySeen: string[] = [];
    for (const o of orders) {
      const id = String(o?.id || o?.orderNumber || '');
      if (!id || this.seenOrderIds.has(id)) continue;
      this.seenOrderIds.add(id);
      newlySeen.push(id);

      const status = String(o?.status || '').toUpperCase();
      if (!triggeredOrder && (status === 'CONFIRMED' || status === 'NEW' || status === 'PLACED' || status === 'PENDING')) {
        triggeredOrder = o;
      }
    }

    if (newlySeen.length > 0) {
      if (Capacitor.isNativePlatform()) {
        void OrderAlertNative.markOrdersSeen({ ids: newlySeen }).catch(() => {});
      }
      this.ordersChanged$.next();
    }

    if (triggeredOrder) {
      this.realtime.notifyOrderReceived();
      const orderNum = triggeredOrder.orderNumber ? `#${triggeredOrder.orderNumber}` : '';
      const title = `New order ${orderNum} received!`.trim();
      this.toast.show(title, 'success');
      void this.pushService.showSystemNotification(title, 'Open Order Inbox to review items and accept.', '/order-inbox');
    }
  }

  private processPolledNotifications(items: any[]): void {
    if (!this.notificationsSeeded) {
      for (const n of items) {
        const id = String(n?.id || '');
        if (id) this.seenNotificationIds.add(id);
      }
      this.notificationsSeeded = true;
      return;
    }

    const freshUnread: any[] = [];
    for (const n of items) {
      const id = String(n?.id || '');
      if (!id || this.seenNotificationIds.has(id)) continue;
      this.seenNotificationIds.add(id);
      if (!n?.isRead) {
        freshUnread.push(n);
      }
    }

    if (freshUnread.length === 0) return;

    const hasOrderAlert = freshUnread.some((n) => {
      const cat = String(n?.category || n?.type || '').toUpperCase();
      return cat.includes('ORDER');
    });

    if (hasOrderAlert) {
      this.realtime.notifyOrderReceived();
      const orderItem = freshUnread.find((n) => String(n?.category || n?.type || '').toUpperCase().includes('ORDER'));
      const title = orderItem?.title || 'New customer order received!';
      this.toast.show(title, 'success');
      void this.pushService.showSystemNotification(title, orderItem?.message || 'Check Order Inbox.', '/order-inbox');
    } else {
      this.realtime.notifyGeneralNotification();
      const title = freshUnread[0]?.title || 'New notification received.';
      this.toast.show(title, 'info');
      void this.pushService.showSystemNotification(title, freshUnread[0]?.message || '', '/notifications');
    }
  }
}
