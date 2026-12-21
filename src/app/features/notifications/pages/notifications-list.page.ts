import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { NotificationsStore } from '../state/notifications.store';
import { NetworkSyncService } from '../../../core/network/network-sync.service';
import { PosIconComponent } from '../../walkin-orders/components/pos-icon.component';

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

  refresh(): void {
    this.store.loadNotifications();
  }

  formatTimestamp(raw: string): string {
    if (!raw || raw === 'Just now') return raw || 'Just now';
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return raw;
    return dt.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  navigateTo(route?: string): void {
    if (route) {
      this.router.navigateByUrl(route);
    }
  }

  getCategoryBadge(category: string): string {
    switch (category) {
      case 'ORDER_INCOMING': return 'badge-order';
      case 'CAPACITY_ALERT': return 'badge-capacity';
      case 'LOW_STOCK': return 'badge-stock';
      case 'PAYMENT': return 'badge-payment';
      default: return '';
    }
  }
}
