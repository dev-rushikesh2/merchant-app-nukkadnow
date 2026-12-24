import { Component, inject, signal, computed, ChangeDetectionStrategy, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { OrderInboxApi } from '../../order-inbox/data-access/order-inbox.api';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { MerchantAlertWatcherService } from '../../../core/realtime/merchant-alert-watcher.service';
import { formatOrderClockTime, formatOrderDateLabel } from '../../order-inbox/utils/order-inbox.utils';

export interface PreorderItemDetail {
  title: string;
  quantity: number;
  pricePaise: number;
}

export interface MerchantPreorder {
  id: string;
  orderNumber: string;
  token: string;
  customerName: string;
  customerPhone: string;
  scheduledDate: string;
  scheduledTimeRange: string;
  dayCategory: 'TODAY' | 'TOMORROW' | 'WEEKEND';
  items: PreorderItemDetail[];
  totalPaise: number;
  status: 'CONFIRMED' | 'IN_PREPARATION' | 'READY_FOR_PICKUP' | 'COLLECTED';
  paymentMode: string;
}

@Component({
  selector: 'merchant-preorders-list-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './preorders-list.page.html',
  styleUrls: ['./preorders-list.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PreordersListPageComponent implements OnInit, OnDestroy {
  private orderApi = inject(OrderInboxApi);
  private authStore = inject(MerchantAuthStore);
  private alertWatcher = inject(MerchantAlertWatcherService);
  private sub = new Subscription();

  // Date Filter: 'ALL' | 'TODAY' | 'TOMORROW' | 'WEEKEND'
  readonly filterDate = signal<'ALL' | 'TODAY' | 'TOMORROW' | 'WEEKEND'>('ALL');

  // Status Filter: 'ALL' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY_FOR_PICKUP' | 'COLLECTED'
  readonly filterStatus = signal<'ALL' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY_FOR_PICKUP' | 'COLLECTED'>('ALL');

  // Search
  readonly searchQuery = signal<string>('');

  // Toast
  readonly toastMessage = signal<string | null>(null);

  // Expanded cards for viewing full item details
  readonly expandedOrderIds = signal<Set<string>>(new Set());

  // Preorders Signal (loaded live from merchant orders)
  readonly preorders = signal<MerchantPreorder[]>([]);
  readonly isLoading = signal<boolean>(false);

  ngOnInit(): void {
    this.loadPreorders();
    this.sub.add(
      this.authStore.tenantSwitched$.subscribe(() => {
        this.loadPreorders();
      })
    );
    this.sub.add(
      this.alertWatcher.ordersChanged$.subscribe(() => {
        this.loadPreorders(true);
      })
    );
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  loadPreorders(silent = false): void {
    if (!silent) {
      this.isLoading.set(true);
    }
    this.orderApi.fetchOrders().subscribe({
      next: (res) => {
        const rawOrders = res.data || [];
        const mapped: MerchantPreorder[] = rawOrders.map((o: any) => {
          const rawSt = String(o.status || '').toUpperCase();
          let st: MerchantPreorder['status'] = 'CONFIRMED';
          if (rawSt === 'PREPARING' || rawSt === 'IN_PREPARATION') st = 'IN_PREPARATION';
          else if (rawSt.includes('READY')) st = 'READY_FOR_PICKUP';
          else if (rawSt === 'COMPLETED' || rawSt === 'COLLECTED' || rawSt === 'DELIVERED') st = 'COLLECTED';

          const items: PreorderItemDetail[] = (o.items || []).map((it: any) => ({
            title: it.name || it.title || 'Item',
            quantity: Number(it.quantity) || 1,
            pricePaise: it.unitPricePaise ?? ((it.price || 0) * 100)
          }));

          return {
            id: o.id || o.orderNumber,
            orderNumber: o.orderNumber,
            token: o.token || o.pickupToken || (o.orderNumber ? `P-${o.orderNumber.replace(/[^0-9]/g, '').slice(-2)}` : 'P-01'),
            customerName: o.customerName || 'Customer',
            customerPhone: o.customerPhone || '',
            scheduledDate: formatOrderDateLabel(o, 'Today'),
            scheduledTimeRange: formatOrderClockTime(o, '—'),
            dayCategory: 'TODAY',
            items,
            totalPaise: o.totalAmountPaise ?? ((o.amount || 0) * 100),
            status: st,
            paymentMode: o.paymentMode || o.paymentMethod || 'UPI'
          };
        });

        this.preorders.set(mapped);
        this.isLoading.set(false);
      },
      error: () => {
        this.preorders.set([]);
        this.isLoading.set(false);
      }
    });
  }

  // KPIs
  readonly totalValuePaise = computed(() =>
    this.preorders().reduce((acc, o) => acc + o.totalPaise, 0)
  );

  // Filtered List
  readonly filteredPreorders = computed(() => {
    const d = this.filterDate();
    const s = this.filterStatus();
    const q = this.searchQuery().toLowerCase().trim();

    return this.preorders().filter(o => {
      const matchDate = d === 'ALL' || o.dayCategory === d;
      const matchStatus = s === 'ALL' || o.status === s;
      const matchSearch = !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.includes(q);

      return matchDate && matchStatus && matchSearch;
    });
  });

  setDateFilter(d: 'ALL' | 'TODAY' | 'TOMORROW' | 'WEEKEND') {
    this.filterDate.set(d);
  }

  setStatusFilter(s: 'ALL' | 'CONFIRMED' | 'IN_PREPARATION' | 'READY_FOR_PICKUP' | 'COLLECTED') {
    this.filterStatus.set(s);
  }

  advanceOrderStatus(orderId: string) {
    const current = this.preorders().find(o => o.id === orderId);
    if (!current) return;

    let nextBackendStatus: 'New' | 'Preparing' | 'Ready' | 'Completed' = 'Preparing';
    let nextStatus: MerchantPreorder['status'] = 'IN_PREPARATION';

    if (current.status === 'CONFIRMED') {
      nextBackendStatus = 'Preparing';
      nextStatus = 'IN_PREPARATION';
    } else if (current.status === 'IN_PREPARATION') {
      nextBackendStatus = 'Ready';
      nextStatus = 'READY_FOR_PICKUP';
    } else if (current.status === 'READY_FOR_PICKUP') {
      nextBackendStatus = 'Completed';
      nextStatus = 'COLLECTED';
    }

    this.orderApi.updateOrderStatus(orderId, nextBackendStatus).subscribe({
      next: () => {
        this.preorders.update(list =>
          list.map(o => o.id === orderId ? { ...o, status: nextStatus } : o)
        );
        this.showToast(`Order ${current.orderNumber} advanced to ${nextStatus.replace(/_/g, ' ')}!`);
      },
      error: (err) => {
        this.showToast(err?.error?.message || 'Failed to advance order status');
      }
    });
  }

  private showToast(msg: string) {
    this.toastMessage.set(msg);
    setTimeout(() => this.toastMessage.set(null), 2800);
  }

  getItemsSummary(order: MerchantPreorder): string {
    if (!order.items || order.items.length === 0) return 'No items';
    return order.items.map(i => `${i.quantity}× ${i.title}`).join(', ');
  }

  getItemCount(order: MerchantPreorder): number {
    if (!order.items || order.items.length === 0) return 0;
    return order.items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
  }

  getStatusLabel(status: MerchantPreorder['status']): string {
    switch (status) {
      case 'CONFIRMED': return 'Confirmed';
      case 'IN_PREPARATION': return 'In Prep';
      case 'READY_FOR_PICKUP': return 'Ready';
      case 'COLLECTED': return 'Completed';
      default: return 'Confirmed';
    }
  }

  isExpanded(orderId: string): boolean {
    return this.expandedOrderIds().has(orderId);
  }

  toggleExpand(orderId: string): void {
    this.expandedOrderIds.update(current => {
      const next = new Set(current);
      if (next.has(orderId)) {
        next.delete(orderId);
      } else {
        next.add(orderId);
      }
      return next;
    });
  }
}
