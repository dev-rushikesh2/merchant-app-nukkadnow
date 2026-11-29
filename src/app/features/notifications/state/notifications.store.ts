import { Injectable, signal, computed, inject } from '@angular/core';
import { NotificationCategory, NotificationItem, NotificationPreferences } from '../models/notifications-view.model';
import { AudioAlertService } from '../../../core/realtime/audio-alert.service';
import { NotificationsApi } from '../data-access/notifications.api';

@Injectable()
export class NotificationsStore {
  private audio = inject(AudioAlertService);
  private api = inject(NotificationsApi);

  readonly notifications = signal<NotificationItem[]>([]);
  readonly preferences = computed<NotificationPreferences>(() => {
    const soundPrefs = this.audio.preferences();
    return {
      soundChimeEnabled: soundPrefs.orderSoundEnabled,
      otherNotificationSoundEnabled: soundPrefs.notificationSoundEnabled,
      pushNotificationsEnabled: this.pushEnabled(),
      smsCustomerAlerts: true,
      highPriorityOrderChime: soundPrefs.orderSoundEnabled,
    };
  });

  private readonly pushEnabled = signal<boolean>(true);

  readonly unreadCount = computed(() => {
    return this.notifications().filter(n => !n.isRead).length;
  });

  constructor() {
    this.loadNotifications();
  }

  loadNotifications(): void {
    this.api.fetchList().subscribe((items) => {
      if (!Array.isArray(items) || items.length === 0) return;
      const mapped: NotificationItem[] = items.map((n: any, idx: number) => ({
        id: String(n?.id || `notif-${idx}`),
        title: n?.title || 'Merchant Update',
        message: n?.message || n?.body || '',
        category: this.normalizeCategory(n?.category || n?.type),
        timestamp: n?.timestamp || n?.createdAt || 'Just now',
        isRead: Boolean(n?.isRead),
        actionRoute: n?.actionRoute,
      }));
      this.notifications.set(mapped);
    });
  }

  markRead(id: string): void {
    this.notifications.update(list =>
      list.map(n => n.id === id ? { ...n, isRead: true } : n)
    );
  }

  markAllRead(): void {
    this.notifications.update(list =>
      list.map(n => ({ ...n, isRead: true }))
    );
  }

  testOrderSound(): void {
    this.audio.playOrderReceivedSound(true);
  }

  testNotificationSound(): void {
    this.audio.playNotificationSound(true);
  }

  testChime(): void {
    this.testOrderSound();
  }

  toggleSound(): void {
    this.audio.setOrderSoundEnabled(!this.audio.preferences().orderSoundEnabled);
  }

  toggleOtherNotificationSound(): void {
    this.audio.setNotificationSoundEnabled(!this.audio.preferences().notificationSoundEnabled);
  }

  togglePush(): void {
    this.pushEnabled.update(v => !v);
  }

  pushNotification(item: NotificationItem): void {
    this.notifications.update(list => [item, ...list]);
    if (item.category === 'ORDER_INCOMING') {
      this.audio.playOrderReceivedSound();
    } else {
      this.audio.playNotificationSound();
    }
  }

  private normalizeCategory(raw?: string): NotificationCategory {
    const upper = String(raw || '').toUpperCase();
    if (upper.includes('ORDER')) return 'ORDER_INCOMING';
    if (upper.includes('CAPACITY')) return 'CAPACITY_ALERT';
    if (upper.includes('STOCK')) return 'LOW_STOCK';
    if (upper.includes('PAYMENT') || upper.includes('SETTLEMENT')) return 'PAYMENT';
    return 'SUBSCRIPTION';
  }
}
