import { Component, ChangeDetectionStrategy, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { OutletSwitcherStore } from '../../../core/outlet-context/outlet-switcher.store';
import { KhataCustomer, KhataEntry } from '../../walkin-orders/models/pos.models';
import { PosStorageService } from '../../walkin-orders/services/pos-storage.service';
import { PosKhataApi } from '../../walkin-orders/data-access/pos-khata.api';
import { buildKhataReminderUrl, formatRupees } from '../../walkin-orders/utils/pos-receipt.utils';
import { PosIconComponent } from '../../walkin-orders/components/pos-icon.component';

export type KhataFilter = 'ALL' | 'DUE' | 'OVER_LIMIT' | 'SETTLED';
export type KhataSort = 'HIGHEST_DUE' | 'OLDEST_DUE' | 'RECENT';

@Component({
  selector: 'merchant-khata-list-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PosIconComponent],
  templateUrl: './khata-list.page.html',
  styleUrls: ['./khata-list.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KhataListPageComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly storage = inject(PosStorageService);
  private readonly khataApi = inject(PosKhataApi);
  private readonly authStore = inject(MerchantAuthStore);
  private readonly outletStore = inject(OutletSwitcherStore);

  readonly fmt = formatRupees;

  readonly tenantId = computed(() => this.authStore.activeMerchant()?.tenantId || 'default');
  readonly shopName = computed(() => this.outletStore.activeOutlet()?.name || this.authStore.activeMerchant()?.merchantName || 'NukkadNow Store');

  readonly customers = signal<KhataCustomer[]>([]);
  readonly entries = signal<KhataEntry[]>([]);
  readonly syncState = signal<'idle' | 'syncing' | 'synced' | 'offline'>('idle');
  readonly toast = signal<string | null>(null);

  // Filters & sorting
  readonly searchQuery = signal('');
  readonly activeFilter = signal<KhataFilter>('ALL');
  readonly sortBy = signal<KhataSort>('HIGHEST_DUE');

  // Add Customer modal
  readonly showAddModal = signal(false);
  readonly newName = signal('');
  readonly newPhone = signal('');
  readonly newLimit = signal('5000');

  // Quick Collect bottom sheet
  readonly collectTarget = signal<KhataCustomer | null>(null);
  readonly collectAmount = signal('');
  readonly collectMode = signal<'Cash' | 'UPI' | 'Card'>('Cash');
  readonly collectNote = signal('');

  // KPI metrics
  readonly totalPendingPaise = computed(() =>
    this.customers().reduce((sum, c) => sum + Math.max(0, c.balancePaise), 0)
  );

  readonly totalCollectedTodayPaise = computed(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    return this.entries()
      .filter(e => {
        if (e.voided || e.type !== 'PAYMENT') return false;
        const dt = new Date(e.createdAt);
        return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d;
      })
      .reduce((sum, e) => sum + (Number(e.amountPaise) || 0), 0);
  });

  readonly dueCount = computed(() =>
    this.customers().filter(c => c.balancePaise > 0).length
  );

  readonly overLimitCount = computed(() =>
    this.customers().filter(c => c.creditLimitPaise > 0 && c.balancePaise > c.creditLimitPaise).length
  );

  readonly filteredCustomers = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const f = this.activeFilter();
    const s = this.sortBy();

    const filtered = this.customers().filter(c => {
      if (f === 'DUE' && c.balancePaise <= 0) return false;
      if (f === 'OVER_LIMIT' && !(c.creditLimitPaise > 0 && c.balancePaise > c.creditLimitPaise)) return false;
      if (f === 'SETTLED' && c.balancePaise > 0) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || (c.phone || '').includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (s === 'HIGHEST_DUE') return b.balancePaise - a.balancePaise;
      if (s === 'OLDEST_DUE') {
        if (a.balancePaise > 0 && b.balancePaise <= 0) return -1;
        if (b.balancePaise > 0 && a.balancePaise <= 0) return 1;
        return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  });

  ngOnInit(): void {
    this.loadLocal();
    this.syncFromServer();
  }

  private loadLocal(): void {
    const tid = this.tenantId();
    this.customers.set(this.storage.getKhataCustomers(tid));
    this.entries.set(this.storage.getKhataEntries(tid));
  }

  syncFromServer(): void {
    const tid = this.tenantId();
    this.syncState.set('syncing');
    this.khataApi.listCustomers().subscribe({
      next: res => {
        if (!res?.success || !Array.isArray(res.customers)) {
          this.syncState.set('offline');
          return;
        }
        const remoteCustomers: KhataCustomer[] = res.customers.map(c => ({
          id: c.id,
          name: c.name,
          phone: c.phone || '',
          address: c.address || '',
          balancePaise: c.balancePaise || 0,
          creditLimitPaise: c.creditLimitPaise ?? 500000,
          updatedAt: c.updatedAt,
        }));
        const remoteEntries: KhataEntry[] = [];
        for (const c of res.customers) {
          for (const e of c.entries || []) {
            remoteEntries.push({
              id: e.id,
              customerId: c.id,
              type: e.type,
              amountPaise: e.amountPaise,
              paymentMode: e.paymentMode === 'Cash' || e.paymentMode === 'UPI' || e.paymentMode === 'Card' ? e.paymentMode : undefined,
              billRef: e.billRef || undefined,
              note: e.note || undefined,
              voided: Boolean(e.voided),
              voidReason: e.voidReason || undefined,
              voidedAt: e.voidedAt || undefined,
              createdAt: e.createdAt,
            });
          }
        }
        remoteEntries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        this.customers.set(remoteCustomers);
        this.entries.set(remoteEntries);
        this.storage.saveKhataCustomers(tid, remoteCustomers);
        this.storage.saveKhataEntries(tid, remoteEntries);
        this.syncState.set('synced');
      },
      error: () => this.syncState.set('offline'),
    });
  }

  isOverLimit(c: KhataCustomer): boolean {
    return c.creditLimitPaise > 0 && c.balancePaise > c.creditLimitPaise;
  }

  isNearLimit(c: KhataCustomer): boolean {
    return c.creditLimitPaise > 0 && c.balancePaise > c.creditLimitPaise * 0.8 && c.balancePaise <= c.creditLimitPaise;
  }

  lastActivityLabel(c: KhataCustomer): string {
    const custEntries = this.entries().filter(e => e.customerId === c.id && !e.voided);
    const lastPay = custEntries.find(e => e.type === 'PAYMENT');
    if (lastPay && c.balancePaise > 0) {
      return `Last paid ${this.relativeTime(lastPay.createdAt)}`;
    }
    return `Updated ${this.relativeTime(c.updatedAt)}`;
  }

  relativeTime(iso: string): string {
    if (!iso) return 'recently';
    const diffMs = Date.now() - new Date(iso).getTime();
    if (Number.isNaN(diffMs) || diffMs < 0) return 'just now';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days === 1) return 'yesterday';
    if (days < 30) return `${days}d ago`;
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  }

  openCustomer(c: KhataCustomer): void {
    this.router.navigate(['/khata', c.id]);
  }

  openAddModal(): void {
    this.newName.set('');
    this.newPhone.set('');
    this.newLimit.set('5000');
    this.showAddModal.set(true);
  }

  saveNewCustomer(): void {
    const name = this.newName().trim();
    if (!name) return;
    const phone = this.newPhone().trim();
    const creditLimitPaise = Math.max(0, Math.round((Number(this.newLimit()) || 5000) * 100));
    const localId = `KH-${Date.now()}`;
    const tid = this.tenantId();
    const cust: KhataCustomer = {
      id: localId,
      name,
      phone,
      balancePaise: 0,
      creditLimitPaise,
      updatedAt: new Date().toISOString(),
    };
    const next = [cust, ...this.customers()];
    this.customers.set(next);
    this.storage.saveKhataCustomers(tid, next);
    this.showAddModal.set(false);
    this.showToast(`Added ${name} to Khata`);

    this.khataApi.upsertCustomer({ name, phone, creditLimitPaise }).subscribe({
      next: res => {
        if (res?.data?.id) {
          const synced = this.customers().map(c =>
            c.id === localId ? { ...c, id: res.data.id, balancePaise: res.data.balancePaise, creditLimitPaise: res.data.creditLimitPaise } : c
          );
          this.customers.set(synced);
          this.storage.saveKhataCustomers(tid, synced);
          this.syncState.set('synced');
        }
      },
      error: () => this.syncState.set('offline'),
    });
  }

  openCollect(c: KhataCustomer, ev: Event): void {
    ev.stopPropagation();
    this.collectTarget.set(c);
    this.collectAmount.set(c.balancePaise > 0 ? String(c.balancePaise / 100) : '');
    this.collectMode.set('Cash');
    this.collectNote.set('');
  }

  setCollectPreset(amountRupees: number): void {
    this.collectAmount.set(String(amountRupees));
  }

  confirmCollect(): void {
    const cust = this.collectTarget();
    const amtPaise = Math.round((Number(this.collectAmount()) || 0) * 100);
    if (!cust || amtPaise <= 0) return;

    const tid = this.tenantId();
    const mode = this.collectMode();
    const note = this.collectNote().trim() || `Received via ${mode}`;
    const now = new Date().toISOString();

    const updatedCustomers = this.customers().map(c =>
      c.id === cust.id ? { ...c, balancePaise: c.balancePaise - amtPaise, updatedAt: now } : c
    );
    this.customers.set(updatedCustomers);
    this.storage.saveKhataCustomers(tid, updatedCustomers);

    const entry: KhataEntry = {
      id: `KE-${Date.now()}`,
      customerId: cust.id,
      type: 'PAYMENT',
      amountPaise: amtPaise,
      paymentMode: mode,
      note,
      createdAt: now,
    };
    const nextEntries = [entry, ...this.entries()];
    this.entries.set(nextEntries);
    this.storage.saveKhataEntries(tid, nextEntries);

    const sh = this.storage.getActiveShift(tid);
    if (sh && sh.status === 'OPEN' && mode === 'Cash') {
      sh.cashInPaise += amtPaise;
      this.storage.saveActiveShift(tid, sh);
    }

    this.collectTarget.set(null);
    this.showToast(`Collected ${formatRupees(amtPaise, true)} from ${cust.name}`);

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.recordEntry(cust.id, { type: 'PAYMENT', amountPaise: amtPaise, paymentMode: mode, note }).subscribe({
        next: () => this.syncState.set('synced'),
        error: () => this.syncState.set('offline'),
      });
    }
  }

  sendReminder(c: KhataCustomer, ev: Event): void {
    ev.stopPropagation();
    window.open(buildKhataReminderUrl(c.name, c.phone, c.balancePaise, this.shopName()), '_blank', 'noopener,noreferrer');
  }

  exportCsv(): void {
    const list = this.customers();
    if (list.length === 0) {
      this.showToast('No Khata customers to export.');
      return;
    }
    const headers = ['Customer Name', 'Mobile', 'Balance Due (INR)', 'Credit Limit (INR)', 'Last Updated'];
    const rows = list.map(c => [
      `"${(c.name || '').replace(/"/g, '""')}"`,
      `"${c.phone || ''}"`,
      (c.balancePaise / 100).toFixed(2),
      (c.creditLimitPaise / 100).toFixed(2),
      c.updatedAt || '',
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `khata-ledger-${this.tenantId()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('Exported Khata ledger CSV.');
  }

  private showToast(msg: string): void {
    this.toast.set(msg);
    setTimeout(() => this.toast.set(null), 2800);
  }
}
