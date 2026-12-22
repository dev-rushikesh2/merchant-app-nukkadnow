import { Component, inject, signal, computed, ChangeDetectionStrategy, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { OrderInboxApi, OrderApiResponse } from '../data-access/order-inbox.api';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { MerchantAlertWatcherService } from '../../../core/realtime/merchant-alert-watcher.service';
import { AudioAlertService } from '../../../core/realtime/audio-alert.service';
import { Subscription } from 'rxjs';
import {
  formatOrderClockTime,
  formatOrderDateLabel,
  formatOrderLiveTimestamp,
} from '../utils/order-inbox.utils';

export interface OrderAutoTimerMeta {
  enabled: boolean;
  prepMinutes: number;
  startedAt: string;
  readyAt: string;
  targetFinalStatus: 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED';
}

export interface MerchantOrder {
  id: string;
  orderNumber: string;
  time: string;
  date?: string;
  createdAt?: string;
  amount: number;
  itemsCount: number;
  customerName: string;
  customerPhone?: string;
  fulfilmentType: 'Home Delivery' | 'Self Pickup' | 'Walk-in' | 'Table QR';
  distance?: string;
  status: 'New' | 'Preparing' | 'Ready' | 'Out for Delivery' | 'Completed' | 'Cancelled';
  stepIndex?: number; // 0: Accepted, 1: Preparing, 2: Ready, 3: Out for Delivery, 4: Delivered
  items?: any[];
  autoTimer?: OrderAutoTimerMeta | null;
}

export interface PastOrder {
  id: string;
  orderNumber?: string;
  customerName?: string;
  date: string;
  time: string;
  amount: number;
  itemsCount: number;
  status: 'Completed' | 'Cancelled' | 'Returned';
}

@Component({
  selector: 'merchant-order-inbox-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './order-inbox-list.page.html',
  styleUrls: ['./order-inbox-list.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrderInboxPageComponent implements OnInit, OnDestroy {
  private router = inject(Router);
  private orderApi = inject(OrderInboxApi);
  private authStore = inject(MerchantAuthStore);
  private alertWatcher = inject(MerchantAlertWatcherService);
  private audio = inject(AudioAlertService);
  private sub = new Subscription();
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private expiredRefreshTriggered = new Set<string>();

  readonly prepPresetOptions = [5, 10, 15, 20, 30];
  readonly nowTickMs = signal<number>(Date.now());
  readonly timerDraftMinutes = signal<Record<string, number>>({});
  readonly timerDraftTarget = signal<Record<string, 'READY' | 'COMPLETED'>>({});

  readonly isSoundEnabled = computed(() => this.audio.preferences().orderSoundEnabled);

  toggleSound(): void {
    const next = !this.isSoundEnabled();
    this.audio.setOrderSoundEnabled(next);
    if (next) {
      this.audio.playOrderReceivedSound(true);
      this.showToast('Order bell sound ON');
    } else {
      this.showToast('Order bell sound muted');
    }
  }

  testOrderSound(): void {
    this.audio.playOrderReceivedSound(true);
    this.showToast('Playing incoming order bell...');
  }

  // Loading state
  readonly isLoading = signal<boolean>(true);

  // Sub Tab: 'inbox' | 'history'
  readonly subTab = signal<'inbox' | 'history'>('inbox');

  // Filter Pills in Live Inbox
  readonly activeFilter = signal<'All' | 'New' | 'Preparing' | 'Ready' | 'Out for Delivery' | 'Completed'>('All');

  // Filter Pills in Order History
  readonly historyFilter = signal<'All' | 'Completed' | 'Cancelled' | 'Returned'>('All');

  // Search query
  readonly searchQuery = signal<string>('');

  // Live Orders Signal (Strictly from real API)
  readonly orders = signal<MerchantOrder[]>([]);

  // Order History Signal (Strictly from real API)
  readonly pastOrders = signal<PastOrder[]>([]);

  // History date range
  readonly dateRange = signal<string>(this.getInitialDateRange());

  private getInitialDateRange(): string {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const fmt = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    return `${fmt(start)} – ${fmt(end)}`;
  }

  // Toast
  readonly toastMessage = signal<string | null>(null);

  ngOnInit(): void {
    this.loadOrders();

    this.sub.add(
      this.authStore.tenantSwitched$.subscribe(() => {
        this.loadOrders();
      })
    );

    this.sub.add(
      this.alertWatcher.ordersChanged$.subscribe(() => {
        this.loadOrders(true);
      })
    );

    this.clockTimer = setInterval(() => {
      const nowMs = Date.now();
      this.orders.update((list) =>
        list.map((o) =>
          o.createdAt
            ? { ...o, time: formatOrderLiveTimestamp({ createdAt: o.createdAt, time: o.time }, nowMs) }
            : o
        )
      );
    }, 30_000);

    this.countdownTimer = setInterval(() => {
      const now = Date.now();
      this.nowTickMs.set(now);
      for (const ord of this.orders()) {
        if (ord.status === 'Preparing' && ord.autoTimer?.enabled && ord.autoTimer.readyAt) {
          const endMs = new Date(ord.autoTimer.readyAt).getTime();
          if (Number.isFinite(endMs) && now >= endMs + 1200 && !this.expiredRefreshTriggered.has(ord.id)) {
            this.expiredRefreshTriggered.add(ord.id);
            this.loadOrders(true);
            break;
          }
        }
      }
    }, 1_000);
  }

  ngOnDestroy(): void {
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.sub.unsubscribe();
  }

  private normalizeOrderStatus(raw: any): MerchantOrder['status'] {
    const s = String(raw || '').toUpperCase();
    if (s === 'COMPLETED' || s === 'DELIVERED') return 'Completed';
    if (s === 'CANCELLED') return 'Cancelled';
    if (s === 'OUT_FOR_DELIVERY' || s === 'OUT FOR DELIVERY') return 'Out for Delivery';
    if (s === 'READY' || s === 'READY_FOR_PICKUP') return 'Ready';
    if (s === 'PREPARING' || s === 'ACCEPTED') return 'Preparing';
    if (s === 'CONFIRMED' || s === 'PENDING' || s === 'PLACED' || s === 'NEW') return 'New';
    return 'New';
  }

  private resolveStepIndex(status: MerchantOrder['status']): number {
    if (status === 'Completed') return 4;
    if (status === 'Out for Delivery') return 3;
    if (status === 'Ready') return 2;
    if (status === 'Preparing') return 1;
    return 0;
  }

  private resolveOrderAmount(o: any): number {
    if (o?.amount != null && Number.isFinite(Number(o.amount))) return Number(o.amount);
    if (o?.totalAmount != null && Number.isFinite(Number(o.totalAmount))) return Number(o.totalAmount);
    if (o?.totalAmountPaise != null && Number.isFinite(Number(o.totalAmountPaise))) {
      return Math.round(Number(o.totalAmountPaise) / 100);
    }
    return 0;
  }

  loadOrders(silent = false): void {
    if (!silent) {
      this.isLoading.set(true);
    }
    this.orderApi.fetchOrders().subscribe({
      next: (res: OrderApiResponse) => {
        if (res && res.data) {
          const liveRaw = (res.liveOrders || res.data || []).filter((o: any) => {
            const st = this.normalizeOrderStatus(o.status);
            return st !== 'Completed' && st !== 'Cancelled';
          });
          const historyRaw = res.pastOrders || (res.data || []).filter((o: any) => {
            const st = this.normalizeOrderStatus(o.status);
            return st === 'Completed' || st === 'Cancelled';
          });

          const history: PastOrder[] = historyRaw.map((o: any) => ({
            id: o.orderNumber || o.id || '',
            orderNumber: o.orderNumber || o.id,
            customerName: o.customerName || o.customer?.name || o.customerPhone || 'Online Customer',
            date: formatOrderDateLabel(o, '—'),
            time: formatOrderClockTime(o, '—'),
            amount: this.resolveOrderAmount(o),
            itemsCount: o.itemsCount || (Array.isArray(o.items) ? o.items.length : 1),
            status: this.normalizeOrderStatus(o.status) === 'Cancelled' ? 'Cancelled' : 'Completed'
          }));

          const nowMs = Date.now();
          this.orders.set(liveRaw.map((o: any) => {
            const st = this.normalizeOrderStatus(o.status);
            return {
              ...o,
              id: o.orderNumber || o.id || '',
              orderNumber: o.orderNumber || o.id || '',
              createdAt: o.createdAt,
              date: formatOrderDateLabel(o),
              time: formatOrderLiveTimestamp(o, nowMs) || '—',
              amount: this.resolveOrderAmount(o),
              itemsCount: o.itemsCount || (Array.isArray(o.items) ? o.items.length : 1),
              customerName: o.customerName || o.customer?.name || o.customerPhone || 'Online Customer',
              customerPhone: o.customerPhone || 'Verified Customer',
              fulfilmentType:
                String(o.fulfillmentType || o.fulfilmentType || '').toUpperCase().includes('WALK')
                  ? 'Walk-in'
                  : o.fulfilmentType === 'Table QR' || o.qrSource
                    ? 'Table QR'
                    : String(o.fulfilmentType || o.fulfillmentType || '').toUpperCase().includes('PICKUP')
                      ? 'Self Pickup'
                      : 'Home Delivery',
              status: st,
              stepIndex: this.resolveStepIndex(st),
              autoTimer: o.autoTimer || null,
            };
          }));
          this.pastOrders.set(history);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.orders.set([]);
        this.pastOrders.set([]);
        this.isLoading.set(false);
      }
    });
  }

  // Status counts for live filter chips
  readonly statusCounts = computed(() => {
    const list = this.orders();
    const counts = {
      All: list.length,
      New: 0,
      Preparing: 0,
      Ready: 0,
      'Out for Delivery': 0,
      Completed: 0,
    };
    for (const o of list) {
      if (o.status === 'New') counts.New += 1;
      else if (o.status === 'Preparing') counts.Preparing += 1;
      else if (o.status === 'Ready') counts.Ready += 1;
      else if (o.status === 'Out for Delivery') counts['Out for Delivery'] += 1;
      else if (o.status === 'Completed') counts.Completed += 1;
    }
    return counts;
  });

  // Real computed stats for Order History KPIs
  readonly historyStats = computed(() => {
    const list = this.pastOrders();
    const total = list.length;
    let completed = 0;
    let cancelled = 0;
    let sales = 0;
    for (const o of list) {
      if (o.status === 'Cancelled') {
        cancelled += 1;
      } else {
        completed += 1;
        sales += Number(o.amount) || 0;
      }
    }
    const successRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, cancelled, sales, successRate };
  });

  // Filtered Live Orders computed
  readonly filteredOrders = computed(() => {
    const f = this.activeFilter();
    const q = this.searchQuery().toLowerCase().trim();
    let list = this.orders();

    if (f !== 'All') {
      list = list.filter(o => o.status === f);
    }
    if (q) {
      list = list.filter(o =>
        (o.id || '').toLowerCase().includes(q) ||
        (o.customerName || '').toLowerCase().includes(q)
      );
    }
    return list;
  });

  getItemsSummary(order: MerchantOrder): string {
    const items = order.items;
    if (!Array.isArray(items) || items.length === 0) return '';
    return items
      .slice(0, 3)
      .map((it: any) => {
        const name = it?.name || it?.productName || it?.title || '';
        const qty = it?.quantity ?? it?.qty;
        return name ? (qty ? `${name} ×${qty}` : name) : '';
      })
      .filter(Boolean)
      .join(', ');
  }

  getPaymentLabel(order: any): string {
    const raw = String(order?.paymentMode || order?.paymentMethod || '').trim().toUpperCase();
    const status = String(order?.paymentStatus || '').trim().toUpperCase();
    if (!raw && !status) return '';
    const mode =
      raw === 'UPI' ? 'UPI' :
      raw === 'CASH' ? 'Cash' :
      raw === 'CARD' ? 'Card' :
      raw === 'UDHAAR' || raw === 'KHATA' || raw === 'CREDIT' ? 'Udhaar' :
      raw;
    if (status === 'PAID' || status === 'COMPLETED' || status === 'CAPTURED') {
      return mode ? `Paid ${mode}` : 'Paid';
    }
    return mode;
  }

  getStatusPillClass(status: MerchantOrder['status']): string {
    if (status === 'New') return 'status-new';
    if (status === 'Preparing') return 'status-preparing';
    if (status === 'Ready') return 'status-ready';
    if (status === 'Out for Delivery') return 'status-ofd';
    if (status === 'Completed') return 'status-completed';
    return 'status-cancelled';
  }

  // Filtered History computed
  readonly filteredHistory = computed(() => {
    const hf = this.historyFilter();
    let list = this.pastOrders();
    if (hf !== 'All') {
      list = list.filter(o => o.status === hf);
    }
    return list;
  });

  setSubTab(tab: 'inbox' | 'history') {
    this.subTab.set(tab);
  }

  setFilter(f: 'All' | 'New' | 'Preparing' | 'Ready' | 'Out for Delivery' | 'Completed') {
    this.activeFilter.set(f);
  }

  setHistoryFilter(hf: 'All' | 'Completed' | 'Cancelled' | 'Returned') {
    this.historyFilter.set(hf);
  }

  getSelectedMins(orderId: string): number {
    return this.timerDraftMinutes()[orderId] ?? 15;
  }

  setSelectedMins(orderId: string, mins: number, event?: Event): void {
    event?.stopPropagation();
    const clamped = Math.min(180, Math.max(1, Math.round(Number(mins) || 15)));
    this.timerDraftMinutes.update((map) => ({ ...map, [orderId]: clamped }));
  }

  getSelectedTarget(orderId: string): 'READY' | 'COMPLETED' {
    return this.timerDraftTarget()[orderId] ?? 'READY';
  }

  toggleTargetStep(orderId: string, event: Event): void {
    event.stopPropagation();
    const next = this.getSelectedTarget(orderId) === 'READY' ? 'COMPLETED' : 'READY';
    this.timerDraftTarget.update((map) => ({ ...map, [orderId]: next }));
  }

  getRemainingSeconds(order: MerchantOrder): number {
    const timer = order.autoTimer;
    if (!timer?.enabled || !timer.readyAt) return 0;
    const diff = Math.ceil((new Date(timer.readyAt).getTime() - this.nowTickMs()) / 1000);
    return Math.max(0, diff);
  }

  formatCountdown(order: MerchantOrder): string {
    const totalSec = this.getRemainingSeconds(order);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  getTimerProgressPct(order: MerchantOrder): number {
    const timer = order.autoTimer;
    if (!timer?.enabled || !timer.startedAt || !timer.readyAt) return 0;
    const startMs = new Date(timer.startedAt).getTime();
    const endMs = new Date(timer.readyAt).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 100;
    const pct = ((this.nowTickMs() - startMs) / (endMs - startMs)) * 100;
    return Math.min(100, Math.max(4, Math.round(pct)));
  }

  acceptOrder(orderId: string, event: Event, prepMinutes?: number) {
    event.stopPropagation();
    const mins = prepMinutes ?? this.getSelectedMins(orderId);
    const targetFinalStatus = this.getSelectedTarget(orderId);
    this.expiredRefreshTriggered.delete(orderId);

    this.orderApi.updateOrderStatus(orderId, 'Preparing', mins, {
      autoAdvance: true,
      targetFinalStatus,
    }).subscribe({
      next: (res) => {
        const serverTimer = res?.data?.autoTimer || {
          enabled: true,
          prepMinutes: mins,
          startedAt: new Date().toISOString(),
          readyAt: new Date(Date.now() + mins * 60_000).toISOString(),
          targetFinalStatus,
        };
        this.orders.update(list =>
          list.map(o =>
            o.id === orderId
              ? { ...o, status: 'Preparing', stepIndex: 1, autoTimer: serverTimer }
              : o
          )
        );
        this.showToast(
          `Confirmed! Auto-timer set for ${mins} min → auto ${targetFinalStatus === 'COMPLETED' ? 'Complete' : 'Ready'}.`
        );
      },
      error: () => {
        this.showToast(`Error accepting order ${orderId}`);
      }
    });
  }

  extendAutoTimer(order: MerchantOrder, extraMinutes: number, event: Event): void {
    event.stopPropagation();
    const remainingMins = Math.max(1, Math.ceil(this.getRemainingSeconds(order) / 60));
    const nextMins = Math.min(180, remainingMins + extraMinutes);
    const target = order.autoTimer?.targetFinalStatus || 'READY';
    this.expiredRefreshTriggered.delete(order.id);

    this.orderApi.updateOrderStatus(order.id, 'Preparing', nextMins, {
      autoAdvance: true,
      targetFinalStatus: target,
    }).subscribe({
      next: (res) => {
        const serverTimer = res?.data?.autoTimer || {
          enabled: true,
          prepMinutes: nextMins,
          startedAt: new Date().toISOString(),
          readyAt: new Date(Date.now() + nextMins * 60_000).toISOString(),
          targetFinalStatus: target,
        };
        this.orders.update(list =>
          list.map(o => (o.id === order.id ? { ...o, autoTimer: serverTimer } : o))
        );
        this.showToast(`Timer updated to ${nextMins} min.`);
      },
      error: () => this.showToast('Could not update auto-timer.')
    });
  }

  pauseAutoTimer(order: MerchantOrder, event: Event): void {
    event.stopPropagation();
    this.orderApi.updateOrderStatus(order.id, 'Preparing', order.autoTimer?.prepMinutes ?? 15, {
      autoAdvance: false,
    }).subscribe({
      next: () => {
        this.orders.update(list =>
          list.map(o => (o.id === order.id ? { ...o, autoTimer: null } : o))
        );
        this.showToast('Auto-progression paused for this order.');
      },
      error: () => this.showToast('Could not pause auto-timer.')
    });
  }

  rejectOrder(orderId: string, event: Event) {
    event.stopPropagation();
    this.orderApi.updateOrderStatus(orderId, 'Cancelled').subscribe({
      next: () => {
        this.orders.update(list =>
          list.map(o => (o.id === orderId ? { ...o, status: 'Cancelled' } : o))
        );
        this.showToast(`Order ${orderId} rejected.`);
      },
      error: () => {
        this.showToast(`Error rejecting order ${orderId}`);
      }
    });
  }

  markReady(orderId: string, event: Event) {
    event.stopPropagation();
    this.orderApi.updateOrderStatus(orderId, 'Ready').subscribe({
      next: () => {
        this.orders.update(list =>
          list.map(o => (o.id === orderId ? { ...o, status: 'Ready', stepIndex: 2 } : o))
        );
        this.showToast(`Order ${orderId} marked Ready!`);
      },
      error: () => {
        this.showToast(`Error marking order ${orderId} ready`);
      }
    });
  }

  markOutForDelivery(orderId: string, event: Event) {
    event.stopPropagation();
    this.orderApi.updateOrderStatus(orderId, 'OUT_FOR_DELIVERY').subscribe({
      next: () => {
        this.orders.update(list =>
          list.map(o => (o.id === orderId ? { ...o, status: 'Out for Delivery', stepIndex: 3 } : o))
        );
        this.showToast(`Order ${orderId} is now Out for Delivery!`);
      },
      error: () => {
        this.showToast(`Error dispatching order ${orderId}`);
      }
    });
  }

  markCompleted(orderId: string, event: Event) {
    event.stopPropagation();
    this.orderApi.updateOrderStatus(orderId, 'Completed').subscribe({
      next: () => {
        const doneOrder = this.orders().find(o => o.id === orderId);
        this.orders.update(list => list.filter(o => o.id !== orderId));
        if (doneOrder) {
          this.pastOrders.update(hist => [
            {
              id: doneOrder.id,
              orderNumber: doneOrder.orderNumber,
              customerName: doneOrder.customerName,
              date: formatOrderDateLabel({ createdAt: doneOrder.createdAt, date: doneOrder.date }, 'Today'),
              time: formatOrderClockTime({ createdAt: doneOrder.createdAt, time: doneOrder.time }, '—'),
              amount: doneOrder.amount,
              itemsCount: doneOrder.itemsCount,
              status: 'Completed'
            },
            ...hist
          ]);
        }
        this.showToast(`Order ${orderId} delivered & completed!`);
      },
      error: () => {
        this.showToast(`Error updating order ${orderId}`);
      }
    });
  }

  openOrderDetails(orderId: string) {
    this.router.navigate(['/order-inbox', orderId.replace('#', '')]);
  }

  exportReport() {
    const data = this.subTab() === 'inbox' ? this.orders() : this.pastOrders();
    if (!data || data.length === 0) {
      this.showToast('No orders available to export.');
      return;
    }

    const headers = ['Order Number', 'Date', 'Time', 'Customer', 'Amount', 'Items Count', 'Status'];
    const rows = data.map((o: any) => [
      `"${o.orderNumber || o.id}"`,
      `"${o.date || ''}"`,
      `"${o.time || ''}"`,
      `"${o.customerName || 'Customer'}"`,
      o.amount,
      o.itemsCount,
      `"${o.status}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `nukkadnow_orders_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    this.showToast('Order report exported successfully as CSV!');
  }

  private showToast(msg: string) {
    this.toastMessage.set(msg);
    setTimeout(() => {
      this.toastMessage.set(null);
    }, 2800);
  }
}
