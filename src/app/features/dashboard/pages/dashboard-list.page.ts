import { Component, inject, signal, computed, ChangeDetectionStrategy, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MerchantShellComponent } from '../../../layout/merchant-shell/merchant-shell.component';
import { OutletSwitcherStore } from '../../../core/outlet-context/outlet-switcher.store';
import { DashboardApi } from '../data-access/dashboard.api';
import { CatalogueApi } from '../../catalogue/data-access/catalogue.api';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { MerchantAlertWatcherService } from '../../../core/realtime/merchant-alert-watcher.service';
import { PosStorageService } from '../../walkin-orders/services/pos-storage.service';
import { KhataCustomer, ShiftSession } from '../../walkin-orders/models/pos.models';
import { buildKhataReminderUrl, formatRupees } from '../../walkin-orders/utils/pos-receipt.utils';
import { PosIconComponent } from '../../walkin-orders/components/pos-icon.component';
import { Subscription } from 'rxjs';

export interface DashboardMetric {
  label: string;
  value: string;
  icon: string;
  subtext: string;
}

export interface RecentOrderSummary {
  id: string;
  time: string;
  amount: number;
  status: 'New' | 'Preparing' | 'Ready' | 'Completed';
  color: 'green' | 'blue' | 'purple';
  customerName?: string;
  itemsCount?: number;
}

export interface LowStockItem {
  id: string;
  name: string;
  category: string;
  stockCount: number;
}

@Component({
  selector: 'merchant-dashboard-list-page',
  standalone: true,
  imports: [CommonModule, RouterLink, MerchantShellComponent, PosIconComponent],
  templateUrl: './dashboard-list.page.html',
  styleUrls: ['./dashboard-list.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardListPageComponent implements OnInit, OnDestroy {
  private router = inject(Router);
  readonly outletStore = inject(OutletSwitcherStore);
  private dashboardApi = inject(DashboardApi);
  private catalogueApi = inject(CatalogueApi);
  private posStorage = inject(PosStorageService);
  readonly authStore = inject(MerchantAuthStore);
  private alertWatcher = inject(MerchantAlertWatcherService);
  private sub = new Subscription();

  readonly fmt = formatRupees;

  // Loading state
  readonly isLoading = signal<boolean>(true);

  // Shop Info
  readonly shopName = signal<string>('');
  readonly greeting = signal<string>('Good Morning');
  readonly selectedTimeframe = signal<string>('Today');

  // Performance Metrics
  readonly performance = signal({
    sales: 0,
    orders: 0,
    customers: 0,
    growthPercent: 0
  });

  // Recent Orders
  readonly recentOrders = signal<RecentOrderSummary[]>([]);

  // Quick Insights (real empty defaults — no fake numbers!)
  readonly topProduct = signal<string>('No sales yet');
  readonly activeArea = signal<string>('Not set');
  readonly rating = signal<{ score: number; count: number }>({ score: 0, count: 0 });

  // Live Operational Widgets (100% real data)
  readonly lowStockItems = signal<LowStockItem[]>([]);
  readonly totalProductsCount = signal<number>(0);
  readonly khataCustomers = signal<KhataCustomer[]>([]);
  readonly activeShift = signal<ShiftSession | null>(null);
  readonly offlineBillsCount = signal<number>(0);
  readonly posPaymentBreakdown = signal({
    cashPaise: 0,
    upiPaise: 0,
    cardPaise: 0,
    udhaarPaise: 0,
  });

  readonly pendingOrdersCount = computed(() =>
    this.recentOrders().filter(o => o.status === 'New').length
  );

  readonly totalKhataDuePaise = computed(() =>
    this.khataCustomers().reduce((sum, c) => sum + Math.max(0, c.balancePaise), 0)
  );

  readonly topDueKhata = computed(() =>
    this.khataCustomers()
      .filter(c => c.balancePaise > 0)
      .sort((a, b) => b.balancePaise - a.balancePaise)
      .slice(0, 4)
  );

  readonly expectedDrawerPaise = computed(() => {
    const sh = this.activeShift();
    if (!sh) return 0;
    return sh.openingCashPaise + sh.cashSalesPaise + sh.cashInPaise - sh.cashOutPaise - sh.refundsCashPaise;
  });

  readonly hasUrgentActions = computed(() =>
    this.pendingOrdersCount() > 0 ||
    this.lowStockItems().length > 0 ||
    this.offlineBillsCount() > 0 ||
    this.activeShift()?.status === 'OPEN'
  );

  readonly hasPosBreakdown = computed(() => {
    const p = this.posPaymentBreakdown();
    return p.cashPaise > 0 || p.upiPaise > 0 || p.cardPaise > 0 || p.udhaarPaise > 0;
  });

  ngOnInit(): void {
    this.loadDashboard();

    this.sub.add(
      this.authStore.tenantSwitched$.subscribe(() => {
        this.loadDashboard();
      })
    );

    this.sub.add(
      this.alertWatcher.ordersChanged$.subscribe(() => {
        this.loadDashboard();
      })
    );
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  loadDashboard(): void {
    this.isLoading.set(true);
    this.loadLocalPosSnapshot();
    this.loadLowStockItems();

    this.dashboardApi.fetchDashboardSummary().subscribe({
      next: (raw: any) => {
        const data = raw?.data?.performance ? raw.data : raw;
        if (data) {
          const active = this.authStore.activeMerchant();
          const perf = data.performance || { sales: 0, orders: 0, customers: 0, growthPercent: 0 };
          const rawTop = String(data.topProduct || '').trim();
          const isFakeTop =
            !rawTop ||
            rawTop.toLowerCase() === 'daily fresh products' ||
            (Number(perf.orders || 0) === 0 && Number(perf.sales || 0) === 0);

          const rawArea = String(data.activeArea || '').trim();
          const realLocation = [active?.locality, active?.city].filter(Boolean).join(', ');
          const resolvedArea =
            rawArea && rawArea.toLowerCase() !== 'within 10 km'
              ? rawArea
              : realLocation || rawArea || 'Not set';

          this.shopName.set(data.shopName || active?.merchantName || '');
          this.greeting.set(data.greeting || 'Good Day');
          this.selectedTimeframe.set(data.selectedTimeframe || 'Today');
          this.performance.set(perf);
          this.recentOrders.set(data.recentOrders || []);
          this.topProduct.set(isFakeTop ? 'No sales yet' : rawTop);
          this.activeArea.set(resolvedArea);
          this.rating.set(data.rating && data.rating.count > 0 ? data.rating : { score: 0, count: 0 });
        }
        this.isLoading.set(false);
      },
      error: () => {
        const active = this.authStore.activeMerchant();
        this.shopName.set(active?.merchantName ?? '');
        this.activeArea.set(active?.locality || 'Not set');
        this.isLoading.set(false);
      }
    });
  }

  private loadLocalPosSnapshot(): void {
    const tid = this.authStore.activeMerchant()?.tenantId || 'default';
    this.khataCustomers.set(this.posStorage.getKhataCustomers(tid));
    this.activeShift.set(this.posStorage.getActiveShift(tid));
    this.offlineBillsCount.set(this.posStorage.getOfflineQueue(tid).length);

    // Compute real today payment breakdown from POS sales recorded on this device
    const todayStr = new Date().toISOString().slice(0, 10);
    const sales = this.posStorage.getRecentSales(tid).filter(s => (s.createdAt || '').startsWith(todayStr));
    let cashPaise = 0;
    let upiPaise = 0;
    let cardPaise = 0;
    let udhaarPaise = 0;
    for (const sale of sales) {
      for (const leg of sale.paymentBreakdown || []) {
        const amt = Number(leg.amountPaise) || 0;
        if (leg.mode === 'Cash') cashPaise += amt;
        else if (leg.mode === 'UPI') upiPaise += amt;
        else if (leg.mode === 'Card') cardPaise += amt;
        else if (leg.mode === 'Udhaar') udhaarPaise += amt;
      }
    }
    this.posPaymentBreakdown.set({ cashPaise, upiPaise, cardPaise, udhaarPaise });
  }

  private loadLowStockItems(): void {
    const outletId = this.authStore.activeMerchant()?.outletId;
    this.catalogueApi.fetchProducts(outletId).subscribe({
      next: (products) => {
        this.totalProductsCount.set(products.length);
        const low = products
          .filter(p => !p.inStock || p.stockCount <= 5)
          .sort((a, b) => a.stockCount - b.stockCount)
          .slice(0, 5)
          .map(p => ({
            id: p.id,
            name: p.title,
            category: p.category || 'General',
            stockCount: Math.max(0, Number(p.stockCount) || 0),
          }));
        this.lowStockItems.set(low);
      },
      error: () => {
        this.lowStockItems.set([]);
      }
    });
  }

  openOrderDetails(orderId: string) {
    this.router.navigate(['/order-inbox'], { queryParams: { orderId } });
  }

  sendKhataReminder(cust: KhataCustomer): void {
    const url = buildKhataReminderUrl(cust.name, cust.phone, cust.balancePaise, this.shopName() || 'NukkadNow Store');
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  setTimeframe(tf: string) {
    this.selectedTimeframe.set(tf);
  }
}
