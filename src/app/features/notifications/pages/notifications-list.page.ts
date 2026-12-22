import { Component, inject, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { NotificationsStore } from '../state/notifications.store';
import { NetworkSyncService } from '../../../core/network/network-sync.service';
import { PosIconComponent, PosIconName } from '../../walkin-orders/components/pos-icon.component';

@Component({
  selector: 'merchant-notifications-list-page',
  standalone: true,
  imports: [CommonModule, RouterLink, PosIconComponent],
  templateUrl: './notifications-list.page.html',
  styleUrls: ['./notifications-list.page.scss'],
  providers: [NotificationsStore],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NotificationsListPageComponent {
  readonly store = inject(NotificationsStore);
  readonly network = inject(NetworkSyncService);
  private router = inject(Router);

  readonly activeFilter = signal<'ALL' | 'UNREAD' | 'ORDERS' | 'STOCK'>('ALL');

  readonly filteredNotifications = computed(() => {
    const f = this.activeFilter();
    const list = this.store.notifications();
    if (f === 'UNREAD') return list.filter(n => !n.isRead);
    if (f === 'ORDERS') return list.filter(n => String(n.category).includes('ORDER'));
    if (f === 'STOCK') return list.filter(n => String(n.category).includes('STOCK') || String(n.category).includes('CAPACITY'));
    return list;
  });

  refresh(): void {
    this.store.loadNotifications();
  }

  formatTimestamp(raw: string): string {
    if (!raw || raw === 'Just now') return raw || 'Just now';
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw;
    return dt.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  navigateTo(route?: string): void {
    if (route) {
      this.router.navigateByUrl(route);
    }
  }

  getCategoryIcon(category: string): PosIconName {
    if (category === 'ORDER_INCOMING') return 'shopping-cart';
    if (category === 'LOW_STOCK' || category === 'CAPACITY_ALERT') return 'alert-triangle';
    if (category === 'PAYMENT') return 'check';
    return 'bell';
  }

  getCategoryBadge(category: string): string {
    switch (category) {
      case 'ORDER_INCOMING': return 'badge-order';
      case 'CAPACITY_ALERT': return 'badge-capacity';
      case 'LOW_STOCK': return 'badge-stock';
      case 'PAYMENT': return 'badge-payment';
      default: return 'badge-default';
    }
  }
}
