import { Component, ChangeDetectionStrategy, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { OutletSwitcherStore } from '../../../core/outlet-context/outlet-switcher.store';
import { KhataCustomer, KhataEntry } from '../../walkin-orders/models/pos.models';
import { PosStorageService } from '../../walkin-orders/services/pos-storage.service';
import { PosKhataApi } from '../../walkin-orders/data-access/pos-khata.api';
import { buildKhataReminderUrl, formatRupees } from '../../walkin-orders/utils/pos-receipt.utils';
import { PosIconComponent } from '../../walkin-orders/components/pos-icon.component';

export interface PassbookRow extends KhataEntry {
  runningBalancePaise: number;
}

@Component({
  selector: 'merchant-khata-detail-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PosIconComponent],
  templateUrl: './khata-detail.page.html',
  styleUrls: ['./khata-detail.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KhataDetailPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly storage = inject(PosStorageService);
  private readonly khataApi = inject(PosKhataApi);
  private readonly authStore = inject(MerchantAuthStore);
  private readonly outletStore = inject(OutletSwitcherStore);

  readonly fmt = formatRupees;
  readonly tenantId = computed(() => this.authStore.activeMerchant()?.tenantId || 'default');
  readonly shopName = computed(() => this.outletStore.activeOutlet()?.name || this.authStore.activeMerchant()?.merchantName || 'NukkadNow Store');

  readonly customerId = signal<string>('');
  readonly customers = signal<KhataCustomer[]>([]);
  readonly allEntries = signal<KhataEntry[]>([]);
  readonly syncState = signal<'idle' | 'syncing' | 'synced' | 'offline'>('idle');
  readonly toast = signal<string | null>(null);

  // Give Udhaar sheet
  readonly showUdhaarSheet = signal(false);
  readonly udhaarAmount = signal('');
  readonly udhaarNote = signal('');

  // Receive Payment sheet
  readonly showPaymentSheet = signal(false);
  readonly payAmount = signal('');
  readonly payMode = signal<'Cash' | 'UPI' | 'Card'>('Cash');
  readonly payNote = signal('');

  // Edit Credit Limit / Customer sheet
  readonly showEditSheet = signal(false);
  readonly editName = signal('');
  readonly editPhone = signal('');
  readonly editLimit = signal('5000');

  // Reverse / Void confirmation modal
  readonly voidTarget = signal<KhataEntry | null>(null);
  readonly voidReason = signal('');

  readonly customer = computed<KhataCustomer | null>(() =>
    this.customers().find(c => c.id === this.customerId()) || null
  );

  // Chronological passbook rows with running balance, displayed newest first
  readonly passbookRows = computed<PassbookRow[]>(() => {
    const custEntries = this.allEntries()
      .filter(e => e.customerId === this.customerId())
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    let running = 0;
    const rows: PassbookRow[] = custEntries.map(e => {
      if (!e.voided) {
        running += e.type === 'UDHAAR' ? e.amountPaise : -e.amountPaise;
      }
      return { ...e, runningBalancePaise: running };
    });

    return rows.reverse();
  });

  readonly isOverLimit = computed(() => {
    const c = this.customer();
    return Boolean(c && c.creditLimitPaise > 0 && c.balancePaise > c.creditLimitPaise);
  });

  readonly willExceedLimit = computed(() => {
    const c = this.customer();
    const amt = Math.round((Number(this.udhaarAmount()) || 0) * 100);
    if (!c || c.creditLimitPaise <= 0 || amt <= 0) return false;
    return c.balancePaise + amt > c.creditLimitPaise;
  });

  readonly balanceProgressPct = computed(() => {
    const c = this.customer();
    if (!c || c.balancePaise <= 0 || c.creditLimitPaise <= 0) return 0;
    return Math.min(100, Math.max(4, Math.round((c.balancePaise / c.creditLimitPaise) * 100)));
  });

  readonly isNearLimit = computed(() => {
    const c = this.customer();
    return Boolean(c && c.creditLimitPaise > 0 && c.balancePaise > 0 && c.balancePaise >= c.creditLimitPaise * 0.8 && c.balancePaise <= c.creditLimitPaise);
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe(pm => {
      this.customerId.set(pm.get('customerId') || '');
      this.loadLocal();
      this.syncFromServer();
    });
  }

  private loadLocal(): void {
    const tid = this.tenantId();
    this.customers.set(this.storage.getKhataCustomers(tid));
    this.allEntries.set(this.storage.getKhataEntries(tid));
  }

  private syncFromServer(): void {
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
        this.customers.set(remoteCustomers);
        this.allEntries.set(remoteEntries);
        this.storage.saveKhataCustomers(tid, remoteCustomers);
        this.storage.saveKhataEntries(tid, remoteEntries);
        this.syncState.set('synced');
      },
      error: () => this.syncState.set('offline'),
    });
  }

  goBack(): void {
    this.router.navigate(['/khata']);
  }

  formatDateTime(iso: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  openGiveUdhaar(): void {
    this.udhaarAmount.set('');
    this.udhaarNote.set('');
    this.showUdhaarSheet.set(true);
  }

  confirmGiveUdhaar(): void {
    const cust = this.customer();
    const amtPaise = Math.round((Number(this.udhaarAmount()) || 0) * 100);
    if (!cust || amtPaise <= 0) return;
    const note = this.udhaarNote().trim() || 'Manual Udhaar';
    const tid = this.tenantId();
    const now = new Date().toISOString();

    const updatedCustomers = this.customers().map(c =>
      c.id === cust.id ? { ...c, balancePaise: c.balancePaise + amtPaise, updatedAt: now } : c
    );
    this.customers.set(updatedCustomers);
    this.storage.saveKhataCustomers(tid, updatedCustomers);

    const entry: KhataEntry = {
      id: `KE-${Date.now()}`,
      customerId: cust.id,
      type: 'UDHAAR',
      amountPaise: amtPaise,
      note,
      createdAt: now,
    };
    const nextEntries = [entry, ...this.allEntries()];
    this.allEntries.set(nextEntries);
    this.storage.saveKhataEntries(tid, nextEntries);
    this.showUdhaarSheet.set(false);
    this.showToast(`Recorded ${formatRupees(amtPaise, true)} Udhaar`);

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.recordEntry(cust.id, { type: 'UDHAAR', amountPaise: amtPaise, note }).subscribe({
        next: () => this.syncState.set('synced'),
        error: () => this.syncState.set('offline'),
      });
    }
  }

  openReceivePayment(): void {
    const c = this.customer();
    this.payAmount.set(c && c.balancePaise > 0 ? String(c.balancePaise / 100) : '');
    this.payMode.set('Cash');
    this.payNote.set('');
    this.showPaymentSheet.set(true);
  }

  setPayPreset(rupees: number): void {
    this.payAmount.set(String(rupees));
  }

  confirmReceivePayment(): void {
    const cust = this.customer();
    const amtPaise = Math.round((Number(this.payAmount()) || 0) * 100);
    if (!cust || amtPaise <= 0) return;
    const mode = this.payMode();
    const note = this.payNote().trim() || `Received via ${mode}`;
    const tid = this.tenantId();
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
    const nextEntries = [entry, ...this.allEntries()];
    this.allEntries.set(nextEntries);
    this.storage.saveKhataEntries(tid, nextEntries);

    const sh = this.storage.getActiveShift(tid);
    if (sh && sh.status === 'OPEN' && mode === 'Cash') {
      sh.cashInPaise += amtPaise;
      this.storage.saveActiveShift(tid, sh);
    }

    this.showPaymentSheet.set(false);
    this.showToast(`Received ${formatRupees(amtPaise, true)} via ${mode}`);

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.recordEntry(cust.id, { type: 'PAYMENT', amountPaise: amtPaise, paymentMode: mode, note }).subscribe({
        next: () => this.syncState.set('synced'),
        error: () => this.syncState.set('offline'),
      });
    }
  }

  openEditCustomer(): void {
    const c = this.customer();
    if (!c) return;
    this.editName.set(c.name);
    this.editPhone.set(c.phone || '');
    this.editLimit.set(String((c.creditLimitPaise || 0) / 100));
    this.showEditSheet.set(true);
  }

  saveEditCustomer(): void {
    const cust = this.customer();
    const name = this.editName().trim();
    if (!cust || !name) return;
    const phone = this.editPhone().trim();
    const creditLimitPaise = Math.max(0, Math.round((Number(this.editLimit()) || 0) * 100));
    const tid = this.tenantId();

    const updated = this.customers().map(c =>
      c.id === cust.id ? { ...c, name, phone, creditLimitPaise, updatedAt: new Date().toISOString() } : c
    );
    this.customers.set(updated);
    this.storage.saveKhataCustomers(tid, updated);
    this.showEditSheet.set(false);
    this.showToast('Updated customer profile');

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.updateCustomer(cust.id, { name, phone, creditLimitPaise }).subscribe({
        next: () => this.syncState.set('synced'),
        error: () => this.syncState.set('offline'),
      });
    }
  }

  openVoidModal(entry: KhataEntry): void {
    if (entry.voided) return;
    this.voidTarget.set(entry);
    this.voidReason.set('');
  }

  confirmVoidEntry(): void {
    const target = this.voidTarget();
    const reason = this.voidReason().trim();
    const cust = this.customer();
    if (!target || !reason || !cust) return;

    const tid = this.tenantId();
    const now = new Date().toISOString();
    const reverseDelta = target.type === 'UDHAAR' ? -target.amountPaise : target.amountPaise;

    const nextEntries = this.allEntries().map(e =>
      e.id === target.id ? { ...e, voided: true, voidReason: reason, voidedAt: now } : e
    );
    const nextCustomers = this.customers().map(c =>
      c.id === cust.id ? { ...c, balancePaise: c.balancePaise + reverseDelta, updatedAt: now } : c
    );

    this.allEntries.set(nextEntries);
    this.customers.set(nextCustomers);
    this.storage.saveKhataEntries(tid, nextEntries);
    this.storage.saveKhataCustomers(tid, nextCustomers);
    this.voidTarget.set(null);
    this.showToast('Entry marked as Reversed & balance updated');

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.reverseEntry(cust.id, target.id, reason).subscribe({
        next: () => this.syncState.set('synced'),
        error: () => this.syncState.set('offline'),
      });
    }
  }

  sendReminder(): void {
    const c = this.customer();
    if (!c) return;
    window.open(buildKhataReminderUrl(c.name, c.phone, c.balancePaise, this.shopName()), '_blank', 'noopener,noreferrer');
  }

  exportStatementCsv(): void {
    const c = this.customer();
    if (!c) return;
    const rowsData = this.passbookRows();
    const headers = ['Date', 'Type', 'Mode / Ref', 'Note', 'Amount (INR)', 'Running Balance (INR)', 'Status'];
    const rows = rowsData.map(r => [
      `"${this.formatDateTime(r.createdAt)}"`,
      r.type,
      `"${r.paymentMode || r.billRef || ''}"`,
      `"${(r.note || '').replace(/"/g, '""')}"`,
      `${r.type === 'UDHAAR' ? '+' : '-'}${(r.amountPaise / 100).toFixed(2)}`,
      (r.runningBalancePaise / 100).toFixed(2),
      r.voided ? `"REVERSED: ${(r.voidReason || '').replace(/"/g, '""')}"` : 'ACTIVE',
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `khata-statement-${c.name.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('Downloaded customer statement CSV.');
  }

  private showToast(msg: string): void {
    this.toast.set(msg);
    setTimeout(() => this.toast.set(null), 2800);
  }
}
