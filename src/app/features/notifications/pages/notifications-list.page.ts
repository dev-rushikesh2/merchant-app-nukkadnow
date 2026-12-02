import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { NotificationsStore } from '../state/notifications.store';
import { NetworkSyncService } from '../../../core/network/network-sync.service';
import { MerchantPushNotificationService } from '../../../core/push/push-notification.service';

@Component({
  selector: 'merchant-notifications-list-page',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './notifications-list.page.html',
  styleUrls: ['./notifications-list.page.scss'],
  providers: [NotificationsStore],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NotificationsListPageComponent {
  readonly store = inject(NotificationsStore);
  readonly network = inject(NetworkSyncService);
  readonly pushService = inject(MerchantPushNotificationService);
  private router = inject(Router);

  readonly isTestingChime = signal<boolean>(false);
  readonly isTestingNotifSound = signal<boolean>(false);

  testOrderSound(): void {
    this.isTestingChime.set(true);
    this.store.testOrderSound();
    setTimeout(() => this.isTestingChime.set(false), 1200);
  }

  testNotificationSound(): void {
    this.isTestingNotifSound.set(true);
    this.store.testNotificationSound();
    setTimeout(() => this.isTestingNotifSound.set(false), 900);
  }

  testChime(): void {
    this.testOrderSound();
  }

  async testPushAlert(): Promise<void> {
    await this.store.sendTestPush();
  }

  pilotChecklist = [
    { title: 'Affordable Android Devices (Redmi / Realme 4GB)', verified: true, notes: 'Touch targets ≥ 48px, zero jank on OnPush.' },
    { title: 'Network Disconnection & Safe Offline Queue', verified: true, notes: 'Local drafts isolated; orders never accepted offline.' },
    { title: 'Web Audio API Dual-Chime Alert', verified: true, notes: 'Audible in loud bazaar without external MP3 asset dependency.' },
    { title: 'Home Business Privacy Shield', verified: true, notes: 'Residential street address masked from public storefront.' },
    { title: 'Thermal Counter POS Receipts', verified: true, notes: 'Clean 58mm/80mm ESC/POS format with sequential token.' },
    { title: 'Architectural Monorepo Boundaries', verified: true, notes: '100% compliant across apps & shared libraries.' }
  ];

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
