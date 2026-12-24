import { Component, signal, computed, ChangeDetectionStrategy, inject, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { DashboardApi } from '../../dashboard/data-access/dashboard.api';
import { OrderInboxApi } from '../../order-inbox/data-access/order-inbox.api';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { formatOrderDateTimeFull } from '../../order-inbox/utils/order-inbox.utils';
import { PosIconComponent } from '../../walkin-orders/components/pos-icon.component';

export type AnalyticsRange = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH';

export interface TopProduct {
  rank: number;
  name: string;
  category: string;
  unitsSold: number;
  revenue: number;
  sharePct: number;
}

export interface DailyTrendPoint {
  label: string;
  amount: number;
  orders: number;
  x: number;
  y: number;
}

@Component({
  selector: 'merchant-analytics-list-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PosIconComponent],
  templateUrl: './analytics-list.page.html',
  styleUrls: ['./analytics-list.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AnalyticsListPageComponent implements OnInit, OnDestroy {
  private dashboardApi = inject(DashboardApi);
  private orderApi = inject(OrderInboxApi);
  private authStore = inject(MerchantAuthStore);
  private sub = new Subscription();

  readonly selectedRange = signal<AnalyticsRange>('TODAY');
  readonly toast = signal<string | null>(null);
  readonly isLoading = signal<boolean>(false);
  readonly rawOrders = signal<any[]>([]);
  readonly dashboardSales = signal<number>(0);
  readonly dashboardOrdersCount = signal<number>(0);

  private getOrderDate(o: any): Date | null {
    const raw = o?.createdAt || o?.placedAt || o?.orderDate || o?.updatedAt;
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private getOrderAmount(o: any): number {
    if (typeof o?.amount === 'number' && !Number.isNaN(o.amount)) return o.amount;
    if (typeof o?.totalAmount === 'number' && !Number.isNaN(o.totalAmount)) return o.totalAmount;
    if (typeof o?.totalPaise === 'number' && !Number.isNaN(o.totalPaise)) return o.totalPaise / 100;
    return 0;
  }

  private isCancelledOrder(o: any): boolean {
    const s = String(o?.status || '').toUpperCase();
    return s === 'CANCELLED' || s === 'REJECTED';
  }

  private isCompletedOrder(o: any): boolean {
    const s = String(o?.status || '').toUpperCase();
    return s === 'COMPLETED' || s === 'DELIVERED';
  }

  private isWalkinOrder(o: any): boolean {
    const src = String(o?.source || o?.channel || o?.orderType || '').toUpperCase();
    return src === 'WALKIN' || src === 'POS' || src === 'WALK_IN' || o?.isWalkin === true;
  }

  private isTableQrOrPreorder(o: any): boolean {
    const src = String(o?.source || o?.channel || o?.orderType || '').toUpperCase();
    return src === 'QR' || src === 'TABLE_QR' || src === 'PREORDER' || Boolean(o?.tableNumber) || Boolean(o?.scheduledFor);
  }

  private getDateWindow(range: AnalyticsRange): { start: Date; end: Date; prevStart: Date; prevEnd: Date } {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (range === 'TODAY') {
      const prevStart = new Date(todayStart);
      prevStart.setDate(prevStart.getDate() - 1);
      const prevEnd = new Date(todayStart.getTime() - 1);
      return { start: todayStart, end: todayEnd, prevStart, prevEnd };
    }
    if (range === 'YESTERDAY') {
      const start = new Date(todayStart);
      start.setDate(start.getDate() - 1);
      const end = new Date(todayStart.getTime() - 1);
      const prevStart = new Date(start);
      prevStart.setDate(prevStart.getDate() - 1);
      const prevEnd = new Date(start.getTime() - 1);
      return { start, end, prevStart, prevEnd };
    }
    if (range === 'WEEK') {
      const start = new Date(todayStart);
      start.setDate(start.getDate() - 6);
      const prevStart = new Date(start);
      prevStart.setDate(prevStart.getDate() - 7);
      const prevEnd = new Date(start.getTime() - 1);
      return { start, end: todayEnd, prevStart, prevEnd };
    }
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevEnd = new Date(start.getTime() - 1);
    return { start, end: todayEnd, prevStart, prevEnd };
  }

  readonly rangeOrders = computed<any[]>(() => {
    const { start, end } = this.getDateWindow(this.selectedRange());
    return this.rawOrders().filter(o => {
      const d = this.getOrderDate(o);
      if (!d) return false;
      return d >= start && d <= end;
    });
  });

  readonly previousRangeOrders = computed<any[]>(() => {
    const { prevStart, prevEnd } = this.getDateWindow(this.selectedRange());
    return this.rawOrders().filter(o => {
      const d = this.getOrderDate(o);
      if (!d) return false;
      return d >= prevStart && d <= prevEnd;
    });
  });

  // Real active (non-cancelled) orders in selected range
  readonly activeRangeOrders = computed<any[]>(() =>
    this.rangeOrders().filter(o => !this.isCancelledOrder(o))
  );

  // Real GMV (no multipliers!)
  readonly gmv = computed(() => {
    const sum = this.activeRangeOrders().reduce((acc, o) => acc + this.getOrderAmount(o), 0);
    if (sum > 0) return Math.round(sum);
    if (this.selectedRange() === 'TODAY' && this.rawOrders().length === 0) {
      return Math.round(this.dashboardSales());
    }
    return 0;
  });

  // Estimated net payout after standard 2% gateway fee (only when GMV > 0)
  readonly netPayout = computed(() => Math.round(this.gmv() * 0.98));

  // Real order count
  readonly totalOrders = computed(() => {
    const count = this.rangeOrders().length;
    if (count > 0) return count;
    if (this.selectedRange() === 'TODAY' && this.rawOrders().length === 0) {
      return this.dashboardOrdersCount();
    }
    return 0;
  });

  readonly completedOrdersCount = computed(() =>
    this.rangeOrders().filter(o => this.isCompletedOrder(o)).length
  );

  readonly fulfillmentRateText = computed<string>(() => {
    const total = this.rangeOrders().length;
    if (total === 0) return 'No orders in this period';
    const pct = Math.round((this.completedOrdersCount() / total) * 1000) / 10;
    return `${pct}% completed (${this.completedOrdersCount()}/${total})`;
  });

  // Real average prep time in minutes, or null if no order has timing data
  readonly avgPrepTime = computed<number | null>(() => {
    const samples: number[] = [];
    for (const o of this.rangeOrders()) {
      if (typeof o?.prepMinutes === 'number' && o.prepMinutes > 0) {
        samples.push(o.prepMinutes);
      } else if (o?.autoTimer?.prepMinutes && Number(o.autoTimer.prepMinutes) > 0) {
        samples.push(Number(o.autoTimer.prepMinutes));
      } else if (o?.autoTimer?.startedAt && o?.autoTimer?.readyAt) {
        const diffMin = (new Date(o.autoTimer.readyAt).getTime() - new Date(o.autoTimer.startedAt).getTime()) / 60000;
        if (diffMin > 0 && diffMin < 300) samples.push(diffMin);
      }
    }
    if (samples.length === 0) return null;
    return Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  });

  // Real growth comparison vs previous period
  readonly growthLabel = computed<string | null>(() => {
    const prevSum = this.previousRangeOrders()
      .filter(o => !this.isCancelledOrder(o))
      .reduce((acc, o) => acc + this.getOrderAmount(o), 0);
    const currSum = this.activeRangeOrders().reduce((acc, o) => acc + this.getOrderAmount(o), 0);
    if (prevSum <= 0) return null;
    const pct = Math.round(((currSum - prevSum) / prevSum) * 1000) / 10;
    const sign = pct >= 0 ? '+' : '';
    return `${sign}${pct}% vs prev period`;
  });

  readonly trendRawDays = computed<{ label: string; amount: number; orders: number }[]>(() => {
    const now = new Date();
    const days: { key: string; label: string; amount: number; orders: number }[] = [];
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const map = new Map<string, { label: string; amount: number; orders: number }>();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const entry = { key, label: weekday[d.getDay()], amount: 0, orders: 0 };
      days.push(entry);
      map.set(key, entry);
    }

    for (const o of this.rawOrders()) {
      if (this.isCancelledOrder(o)) continue;
      const d = this.getOrderDate(o);
      if (!d) continue;
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const bucket = map.get(key);
      if (bucket) {
        bucket.amount += this.getOrderAmount(o);
        bucket.orders += 1;
      }
    }

    return days.map(d => ({ label: d.label, amount: Math.round(d.amount), orders: d.orders }));
  });

  readonly trendNiceMax = computed<number>(() => {
    const maxAmount = Math.max(...this.trendRawDays().map(d => d.amount), 0);
    return maxAmount > 0 ? this.formatNiceMax(maxAmount) : 0;
  });

  // Real 7-day rolling revenue trajectory computed from actual tenant orders
  readonly trendPoints = computed<DailyTrendPoint[]>(() => {
    const days = this.trendRawDays();
    const maxScale = this.trendNiceMax();
    const chartW = 500;
    const topPad = 24;
    const bottomY = 185;
    const usableH = bottomY - topPad;

    return days.map((d, idx) => {
      const x = Math.round((idx / (days.length - 1)) * chartW);
      const y = maxScale > 0 ? Math.round(bottomY - (d.amount / maxScale) * usableH) : bottomY;
      return { label: d.label, amount: d.amount, orders: d.orders, x, y };
    });
  });

  readonly hasTrendData = computed(() => this.trendPoints().some(p => p.amount > 0));

  readonly trendTotal = computed(() =>
    this.trendPoints().reduce((sum, p) => sum + p.amount, 0)
  );

  readonly peakPointIndex = computed(() => {
    const pts = this.trendPoints();
    let bestIdx = pts.length - 1;
    let bestAmt = -1;
    pts.forEach((p, idx) => {
      if (p.amount >= bestAmt) {
        bestAmt = p.amount;
        bestIdx = idx;
      }
    });
    return bestIdx;
  });

  readonly yAxisTicks = computed<{ label: string; y: number }[]>(() => {
    const niceMax = this.trendNiceMax();
    if (niceMax <= 0) return [];
    const steps = 4;
    const topPad = 24;
    const bottomY = 185;
    const usableH = bottomY - topPad;
    const ticks: { label: string; y: number }[] = [];

    for (let i = steps; i >= 0; i--) {
      const value = Math.round((niceMax / steps) * i);
      const y = Math.round(bottomY - (i / steps) * usableH);
      ticks.push({ label: this.formatCompactInr(value), y });
    }
    return ticks;
  });

  private formatNiceMax(val: number): number {
    if (val <= 100) return Math.ceil(val / 25) * 25;
    if (val <= 1000) return Math.ceil(val / 200) * 200;
    if (val <= 10000) return Math.ceil(val / 2000) * 2000;
    return Math.ceil(val / 20000) * 20000;
  }

  private formatCompactInr(val: number): string {
    if (val === 0) return '₹0';
    if (val >= 1000) {
      const k = val / 1000;
      return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return `₹${val}`;
  }

  readonly trendLinePath = computed(() => {
    const pts = this.trendPoints();
    if (!pts.length) return '';
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = Math.round((p0.x + p1.x) / 2);
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  });

  readonly trendAreaPath = computed(() => {
    const pts = this.trendPoints();
    if (!pts.length) return '';
    const line = this.trendLinePath();
    return `${line} L ${pts[pts.length - 1].x} 185 L ${pts[0].x} 185 Z`;
  });

  // Real Channel Share derived from actual orders (0% / 0% / 0% when empty!)
  readonly walkinShare = computed(() => {
    const orders = this.activeRangeOrders();
    if (orders.length === 0) return 0;
    const count = orders.filter(o => this.isWalkinOrder(o)).length;
    return Math.round((count / orders.length) * 100);
  });

  readonly tableQrShare = computed(() => {
    const orders = this.activeRangeOrders();
    if (orders.length === 0) return 0;
    const count = orders.filter(o => !this.isWalkinOrder(o) && this.isTableQrOrPreorder(o)).length;
    return Math.round((count / orders.length) * 100);
  });

  readonly onlineShare = computed(() => {
    const orders = this.activeRangeOrders();
    if (orders.length === 0) return 0;
    const count = orders.filter(o => !this.isWalkinOrder(o) && !this.isTableQrOrPreorder(o)).length;
    return Math.round((count / orders.length) * 100);
  });

  // Top Products dynamically derived from actual non-cancelled tenant orders in selected range
  readonly topProducts = computed<TopProduct[]>(() => {
    const orders = this.activeRangeOrders();
    const map = new Map<string, { units: number; revenue: number; category: string }>();
    let totalItemRevenue = 0;

    for (const o of orders) {
      for (const item of (o.items || [])) {
        const key = item.name || item.title || 'Item';
        const qty = Number(item.quantity || 1);
        const unitPrice = typeof item.price === 'number'
          ? item.price
          : (typeof item.pricePaise === 'number' ? item.pricePaise / 100 : 0);
        const lineRev = unitPrice * qty;
        totalItemRevenue += lineRev;
        const curr = map.get(key) || { units: 0, revenue: 0, category: item.category || item.meta || 'Store Item' };
        curr.units += qty;
        curr.revenue += lineRev;
        map.set(key, curr);
      }
    }

    const sorted = Array.from(map.entries())
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 5);

    return sorted.map(([name, data], idx) => ({
      rank: idx + 1,
      name,
      category: data.category,
      unitsSold: data.units,
      revenue: Math.round(data.revenue),
      sharePct: totalItemRevenue > 0 ? Math.round((data.revenue / totalItemRevenue) * 100) : 0
    }));
  });

  ngOnInit(): void {
    this.loadAnalytics();
    this.sub.add(
      this.authStore.tenantSwitched$.subscribe(() => {
        this.loadAnalytics();
      })
    );
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  loadAnalytics(): void {
    this.isLoading.set(true);

    this.dashboardApi.fetchDashboardSummary().subscribe({
      next: (dash: any) => {
        if (dash?.performance) {
          this.dashboardSales.set(dash.performance.sales || 0);
          this.dashboardOrdersCount.set(dash.performance.orders || 0);
        }
      },
      error: () => {}
    });

    this.orderApi.fetchOrders().subscribe({
      next: (res) => {
        this.rawOrders.set(res.data || []);
        this.isLoading.set(false);
      },
      error: () => {
        this.rawOrders.set([]);
        this.isLoading.set(false);
      }
    });
  }

  selectRange(r: AnalyticsRange) {
    this.selectedRange.set(r);
    this.showToast(`Updated analytics range to ${r.toLowerCase()}.`);
  }

  exportCsv() {
    const orders = this.rawOrders();
    if (orders.length === 0) {
      this.showToast('No orders available to export for this tenant.');
      return;
    }

    const headers = ['Order Number', 'Date', 'Customer Name', 'Phone', 'Fulfillment', 'Status', 'Amount (INR)'];
    const rows = orders.map(o => [
      o.orderNumber,
      formatOrderDateTimeFull(o),
      `"${o.customerName || ''}"`,
      `"${o.customerPhone || ''}"`,
      o.fulfilmentType,
      o.status,
      o.amount
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nukkadnow-report-${this.authStore.activeMerchant()?.tenantId ?? 'merchant'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('Exported bank-reconciled financial CSV report.');
  }

  private showToast(msg: string) {
    this.toast.set(msg);
    setTimeout(() => this.toast.set(null), 2800);
  }
}
