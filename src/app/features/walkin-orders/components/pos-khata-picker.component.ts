import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
  OnInit,
  inject,
  signal,
  computed,
  ElementRef,
  ViewChild,
  AfterViewInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { KhataCustomer } from '../models/pos.models';
import { PosStorageService } from '../services/pos-storage.service';
import { PosKhataApi } from '../data-access/pos-khata.api';
import { formatRupees } from '../utils/pos-receipt.utils';
import { PosIconComponent } from './pos-icon.component';

export interface KhataCheckoutSelection {
  customer: KhataCustomer;
  paidNowPaise: number;
  paidNowMode: 'Cash' | 'UPI';
  udhaarPaise: number;
}

@Component({
  selector: 'merchant-pos-khata-picker',
  standalone: true,
  imports: [CommonModule, FormsModule, PosIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="kp-backdrop no-print" (click)="close.emit()">
      <div class="kp-sheet" (click)="$event.stopPropagation()">
        <header class="kp-head">
          <div>
            <h2>{{ selectedCustomer() ? 'Udhaar / Split Payment' : 'Select Khata Customer' }}</h2>
            <p class="kp-sub">Bill Total: <strong>{{ fmt(billTotalPaise, true) }}</strong></p>
          </div>
          <button type="button" class="kp-close" (click)="close.emit()" aria-label="Close">
            <pos-icon name="x" [size]="18"></pos-icon>
          </button>
        </header>

        <!-- STEP 1: SEARCH & PICK CUSTOMER -->
        @if (!selectedCustomer()) {
          <div class="kp-body">
            <div class="kp-search-row">
              <div class="kp-search-box">
                <pos-icon name="search" [size]="16"></pos-icon>
                <input
                  #searchInput
                  type="text"
                  class="kp-search-input"
                  placeholder="Search name or phone..."
                  [ngModel]="searchQuery()"
                  (ngModelChange)="searchQuery.set($event)" />
                @if (searchQuery()) {
                  <button type="button" class="kp-clear" (click)="searchQuery.set('')">
                    <pos-icon name="x" [size]="14"></pos-icon>
                  </button>
                }
              </div>
              <button type="button" class="kp-btn primary sm" (click)="showQuickAdd.set(!showQuickAdd())">
                + Quick Add
              </button>
            </div>

            @if (showQuickAdd()) {
              <div class="kp-quick-add">
                <input
                  type="text"
                  class="kp-input"
                  placeholder="Customer Name *"
                  [ngModel]="newName()"
                  (ngModelChange)="newName.set($event)" />
                <div class="kp-qa-row">
                  <input
                    type="tel"
                    class="kp-input"
                    maxlength="10"
                    placeholder="10-digit Phone"
                    [ngModel]="newPhone()"
                    (ngModelChange)="newPhone.set($event)" />
                  <input
                    type="number"
                    class="kp-input limit"
                    placeholder="Limit ₹ (5000)"
                    [ngModel]="newLimit()"
                    (ngModelChange)="newLimit.set($event)" />
                </div>
                <div class="kp-qa-actions">
                  <button type="button" class="kp-btn outline sm" (click)="showQuickAdd.set(false)">Cancel</button>
                  <button type="button" class="kp-btn primary sm" [disabled]="!newName().trim()" (click)="quickAddAndSelect()">
                    Save &amp; Select
                  </button>
                </div>
              </div>
            }

            <div class="kp-list">
              @for (cust of filteredCustomers(); track cust.id) {
                <button type="button" class="kp-row" (click)="pickCustomer(cust)">
                  <div class="kp-row-left">
                    <div class="kp-avatar">{{ (cust.name || 'C').slice(0, 1).toUpperCase() }}</div>
                    <div class="kp-meta">
                      <strong>{{ cust.name }}</strong>
                      <span>{{ cust.phone || 'No mobile' }} · Limit {{ fmt(cust.creditLimitPaise) }}</span>
                    </div>
                  </div>
                  <div class="kp-row-right">
                    <span class="kp-due" [class.has-due]="cust.balancePaise > 0">
                      {{ cust.balancePaise > 0 ? (fmt(cust.balancePaise, true) + ' Due') : '₹0 Settled' }}
                    </span>
                    @if (cust.creditLimitPaise > 0 && cust.balancePaise > cust.creditLimitPaise) {
                      <span class="kp-over-tag">Over Limit</span>
                    }
                  </div>
                </button>
              } @empty {
                <div class="kp-empty">
                  <p>No matching Khata customer found.</p>
                  <button type="button" class="kp-btn primary sm" (click)="openQuickAddFromSearch()">
                    + Add "{{ searchQuery().trim() || 'New Customer' }}"
                  </button>
                </div>
              }
            </div>
          </div>
        } @else {
          <!-- STEP 2: PARTIAL / SPLIT UDHAAR & LIMIT CHECK -->
          @if (selectedCustomer(); as cust) {
            <div class="kp-body">
              <div class="kp-selected-card">
                <div class="kp-row-left">
                  <div class="kp-avatar">{{ (cust.name || 'C').slice(0, 1).toUpperCase() }}</div>
                  <div class="kp-meta">
                    <strong>{{ cust.name }}</strong>
                    <span>{{ cust.phone || 'No mobile' }} · Existing Due {{ fmt(cust.balancePaise, true) }}</span>
                  </div>
                </div>
                <button type="button" class="kp-change-btn" (click)="selectedCustomer.set(null)">Change</button>
              </div>

              <!-- Split / Partial Payment -->
              <div class="kp-split-box">
                <div class="kp-split-top">
                  <span>Bill Total</span>
                  <strong>{{ fmt(billTotalPaise, true) }}</strong>
                </div>

                <div class="kp-paid-row">
                  <label class="kp-field">
                    <span>Paid Now (₹)</span>
                    <input
                      type="number"
                      class="kp-input lg"
                      min="0"
                      placeholder="0"
                      [ngModel]="paidNowRupees()"
                      (ngModelChange)="paidNowRupees.set($event)" />
                  </label>
                  <div class="kp-mode-col">
                    <span class="kp-lbl">Mode</span>
                    <div class="kp-mode-toggle">
                      <button type="button" [class.active]="paidNowMode() === 'Cash'" (click)="paidNowMode.set('Cash')">Cash</button>
                      <button type="button" [class.active]="paidNowMode() === 'UPI'" (click)="paidNowMode.set('UPI')">UPI</button>
                    </div>
                  </div>
                </div>

                <div class="kp-presets">
                  <button type="button" class="kp-chip" (click)="setPaidPreset(0)">₹0</button>
                  <button type="button" class="kp-chip" (click)="setPaidPreset(100)">₹100</button>
                  <button type="button" class="kp-chip" (click)="setPaidPreset(200)">₹200</button>
                  <button type="button" class="kp-chip" (click)="setPaidPreset(500)">₹500</button>
                  <button type="button" class="kp-chip" (click)="setHalfPreset()">Half</button>
                </div>

                <div class="kp-summary-bar">
                  <span>Added to Khata</span>
                  <strong>{{ fmt(udhaarPaise(), true) }}</strong>
                </div>
              </div>

              <!-- Live Credit Limit Status Banner -->
              <div class="kp-limit-banner" [class.ok]="limitStatus() === 'ok'" [class.warn]="limitStatus() === 'near'" [class.over]="limitStatus() === 'over'">
                <pos-icon [name]="limitStatus() === 'ok' ? 'check' : 'alert-triangle'" [size]="16"></pos-icon>
                <div class="kp-limit-copy">
                  <strong>
                    New Total Due: {{ fmt(newTotalDuePaise(), true) }}
                    @if (cust.creditLimitPaise > 0) {
                      <span> / {{ fmt(cust.creditLimitPaise) }} limit</span>
                    }
                  </strong>
                  @if (limitStatus() === 'over') {
                    <span>Exceeds credit limit by {{ fmt(newTotalDuePaise() - cust.creditLimitPaise, true) }}. Collect a partial payment above or override below.</span>
                  } @else if (limitStatus() === 'near') {
                    <span>Approaching credit limit (80–100% used).</span>
                  } @else {
                    <span>Within safe credit limit.</span>
                  }
                </div>
              </div>
            </div>

            <footer class="kp-foot">
              <button type="button" class="kp-btn outline" (click)="selectedCustomer.set(null)">Back</button>
              <button
                type="button"
                class="kp-btn"
                [class.primary]="limitStatus() !== 'over'"
                [class.danger]="limitStatus() === 'over'"
                (click)="confirmSelection()">
                @if (limitStatus() === 'over') {
                  Override &amp; Proceed
                } @else if (udhaarPaise() === 0) {
                  Confirm Full {{ paidNowMode() }} Payment
                } @else {
                  Confirm Khata Bill
                }
              </button>
            </footer>
          }
        }
      </div>
    </div>
  `,
  styles: [`
    .kp-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.58);
      display: flex;
      align-items: flex-end;
      justify-content: center;
      z-index: 1200;
      @media (min-width: 640px) { align-items: center; padding: 16px; }
    }
    .kp-sheet {
      width: 100%;
      max-width: 520px;
      max-height: 92vh;
      background: #FFFFFF;
      border-radius: 20px 20px 0 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 24px 64px rgba(15, 23, 42, 0.35);
      @media (min-width: 640px) { border-radius: 18px; }
    }
    .kp-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      padding: 14px 16px;
      border-bottom: 1.5px solid #E2E8F0;
      h2 { margin: 0; font-size: 17px; color: #1E1B4B; }
      .kp-sub { margin: 2px 0 0; font-size: 12.5px; color: #64748B; }
    }
    .kp-close {
      border: none;
      background: #F1F5F9;
      color: #334155;
      width: 34px;
      height: 34px;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .kp-body {
      padding: 14px 16px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .kp-search-row {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .kp-search-box {
      flex: 1;
      min-width: 0;
      min-height: 44px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 0 12px;
      border: 1.5px solid #CBD5E1;
      border-radius: 10px;
      color: #64748B;
      &:focus-within { border-color: #6D28D9; }
    }
    .kp-search-input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      font-size: 14px;
      color: #0F172A;
      background: transparent;
    }
    .kp-clear {
      border: none;
      background: #F1F5F9;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .kp-quick-add {
      background: #F8F7FF;
      border: 1.5px solid #DDD6FE;
      border-radius: 12px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .kp-qa-row {
      display: grid;
      grid-template-columns: 1fr 120px;
      gap: 8px;
    }
    .kp-qa-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .kp-input {
      min-height: 44px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1.5px solid #CBD5E1;
      font-size: 14px;
      outline: none;
      width: 100%;
      box-sizing: border-box;
      &:focus { border-color: #6D28D9; }
      &.lg { font-size: 20px; font-weight: 800; }
    }
    .kp-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: 48vh;
      overflow-y: auto;
    }
    .kp-row {
      width: 100%;
      min-height: 58px;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1.5px solid #EDE9FE;
      background: #FFFFFF;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      text-align: left;
      cursor: pointer;
      &:hover { border-color: #6D28D9; background: #FAF5FF; }
    }
    .kp-row-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }
    .kp-avatar {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #EDE9FE;
      color: #6D28D9;
      font-weight: 800;
      font-size: 15px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .kp-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      strong { font-size: 14px; color: #1E1B4B; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      span { font-size: 11.5px; color: #64748B; }
    }
    .kp-row-right {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      flex-shrink: 0;
    }
    .kp-due {
      font-size: 12.5px;
      font-weight: 800;
      color: #16A34A;
      &.has-due { color: #DC2626; }
    }
    .kp-over-tag {
      font-size: 9.5px;
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 999px;
      background: #FEE2E2;
      color: #991B1B;
    }
    .kp-selected-card {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 12px;
      border-radius: 12px;
      background: #F8F7FF;
      border: 1.5px solid #DDD6FE;
    }
    .kp-change-btn {
      border: 1px solid #C4B5FD;
      background: #FFFFFF;
      color: #6D28D9;
      border-radius: 8px;
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .kp-split-box {
      border: 1.5px solid #E2E8F0;
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .kp-split-top {
      display: flex;
      justify-content: space-between;
      font-size: 14px;
      color: #475569;
      strong { font-size: 18px; color: #0F172A; }
    }
    .kp-paid-row {
      display: grid;
      grid-template-columns: 1fr 126px;
      gap: 10px;
      align-items: end;
    }
    .kp-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      font-weight: 700;
      color: #334155;
    }
    .kp-mode-col {
      display: flex;
      flex-direction: column;
      gap: 4px;
      .kp-lbl { font-size: 12px; font-weight: 700; color: #334155; }
    }
    .kp-mode-toggle {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      background: #F1F5F9;
      padding: 4px;
      border-radius: 10px;
      min-height: 44px;
      button {
        border: none;
        border-radius: 7px;
        background: transparent;
        font-size: 12.5px;
        font-weight: 700;
        color: #475569;
        cursor: pointer;
        &.active { background: #FFFFFF; color: #1E1B4B; box-shadow: 0 2px 5px rgba(15, 23, 42, 0.1); }
      }
    }
    .kp-presets {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .kp-chip {
      flex: 1;
      min-width: 56px;
      min-height: 38px;
      border-radius: 8px;
      border: 1.5px solid #DDD6FE;
      background: #F5F3FF;
      color: #6D28D9;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .kp-summary-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 12px;
      border-radius: 10px;
      background: #FFFBEB;
      border: 1.5px solid #FDE68A;
      font-size: 13.5px;
      font-weight: 700;
      color: #92400E;
      strong { font-size: 18px; color: #B45309; }
    }
    .kp-limit-banner {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 12px;
      font-size: 12.5px;
      .kp-limit-copy { display: flex; flex-direction: column; gap: 2px; }
      &.ok { background: #ECFDF5; border: 1.5px solid #A7F3D0; color: #065F46; }
      &.warn { background: #FFFBEB; border: 1.5px solid #FDE68A; color: #92400E; }
      &.over { background: #FEF2F2; border: 1.5px solid #FECACA; color: #991B1B; }
    }
    .kp-empty {
      padding: 24px;
      text-align: center;
      background: #F8FAFC;
      border: 1.5px dashed #CBD5E1;
      border-radius: 12px;
      p { margin: 0 0 10px; font-size: 13px; color: #64748B; }
    }
    .kp-foot {
      display: flex;
      gap: 8px;
      padding: 12px 16px calc(14px + env(safe-area-inset-bottom, 0px));
      border-top: 1.5px solid #E2E8F0;
      .kp-btn { flex: 1; }
    }
    .kp-btn {
      min-height: 46px;
      padding: 0 14px;
      border-radius: 10px;
      border: 1.5px solid #CBD5E1;
      background: #FFFFFF;
      color: #1E293B;
      font-size: 13.5px;
      font-weight: 700;
      white-space: nowrap;
      cursor: pointer;
      &:disabled { opacity: 0.45; cursor: not-allowed; }
      &.sm { min-height: 40px; font-size: 12.5px; }
      &.primary { background: #6D28D9; border-color: #6D28D9; color: #FFFFFF; }
      &.danger { background: #DC2626; border-color: #DC2626; color: #FFFFFF; }
    }
  `],
})
export class PosKhataPickerComponent implements OnInit, AfterViewInit {
  private readonly storage = inject(PosStorageService);
  private readonly khataApi = inject(PosKhataApi);
  readonly fmt = formatRupees;

  @Input() tenantId = 'default';
  @Input() billTotalPaise = 0;
  @Output() close = new EventEmitter<void>();
  @Output() confirmed = new EventEmitter<KhataCheckoutSelection>();

  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;

  readonly customers = signal<KhataCustomer[]>([]);
  readonly searchQuery = signal('');
  readonly showQuickAdd = signal(false);
  readonly newName = signal('');
  readonly newPhone = signal('');
  readonly newLimit = signal('5000');

  readonly selectedCustomer = signal<KhataCustomer | null>(null);
  readonly paidNowRupees = signal<string>('0');
  readonly paidNowMode = signal<'Cash' | 'UPI'>('Cash');

  readonly filteredCustomers = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const list = [...this.customers()].sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
    if (!q) return list;
    return list.filter(c => c.name.toLowerCase().includes(q) || (c.phone || '').includes(q));
  });

  readonly paidNowPaise = computed(() => {
    const raw = Math.round((Number(this.paidNowRupees()) || 0) * 100);
    return Math.max(0, Math.min(raw, this.billTotalPaise));
  });

  readonly udhaarPaise = computed(() => Math.max(0, this.billTotalPaise - this.paidNowPaise()));

  readonly newTotalDuePaise = computed(() => {
    const c = this.selectedCustomer();
    return (c ? c.balancePaise : 0) + this.udhaarPaise();
  });

  readonly limitStatus = computed<'ok' | 'near' | 'over'>(() => {
    const c = this.selectedCustomer();
    if (!c || c.creditLimitPaise <= 0) return 'ok';
    const next = this.newTotalDuePaise();
    if (next > c.creditLimitPaise) return 'over';
    if (next >= c.creditLimitPaise * 0.8) return 'near';
    return 'ok';
  });

  ngOnInit(): void {
    this.customers.set(this.storage.getKhataCustomers(this.tenantId));
    this.khataApi.listCustomers().subscribe({
      next: res => {
        if (res?.success && Array.isArray(res.customers)) {
          const mapped: KhataCustomer[] = res.customers.map(c => ({
            id: c.id,
            name: c.name,
            phone: c.phone || '',
            balancePaise: c.balancePaise || 0,
            creditLimitPaise: c.creditLimitPaise ?? 500000,
            updatedAt: c.updatedAt,
          }));
          this.customers.set(mapped);
          this.storage.saveKhataCustomers(this.tenantId, mapped);
        }
      },
      error: () => {},
    });
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.searchInputRef?.nativeElement?.focus(), 80);
  }

  pickCustomer(cust: KhataCustomer): void {
    this.selectedCustomer.set(cust);
    this.paidNowRupees.set('0');
    this.paidNowMode.set('Cash');
  }

  openQuickAddFromSearch(): void {
    const q = this.searchQuery().trim();
    if (/^\d+$/.test(q)) {
      this.newPhone.set(q.slice(0, 10));
      this.newName.set('');
    } else {
      this.newName.set(q);
      this.newPhone.set('');
    }
    this.showQuickAdd.set(true);
  }

  quickAddAndSelect(): void {
    const name = this.newName().trim();
    if (!name) return;
    const phone = this.newPhone().trim();
    const creditLimitPaise = Math.max(0, Math.round((Number(this.newLimit()) || 5000) * 100));
    const localId = `KH-${Date.now()}`;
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
    this.storage.saveKhataCustomers(this.tenantId, next);
    this.showQuickAdd.set(false);
    this.pickCustomer(cust);

    this.khataApi.upsertCustomer({ name, phone, creditLimitPaise }).subscribe({
      next: res => {
        if (res?.data?.id) {
          const updated: KhataCustomer = { ...cust, id: res.data.id, balancePaise: res.data.balancePaise, creditLimitPaise: res.data.creditLimitPaise };
          const synced = this.customers().map(c => (c.id === localId ? updated : c));
          this.customers.set(synced);
          this.storage.saveKhataCustomers(this.tenantId, synced);
          if (this.selectedCustomer()?.id === localId) {
            this.selectedCustomer.set(updated);
          }
        }
      },
      error: () => {},
    });
  }

  setPaidPreset(rupees: number): void {
    const capped = Math.min(rupees, this.billTotalPaise / 100);
    this.paidNowRupees.set(String(Math.round(capped)));
  }

  setHalfPreset(): void {
    this.paidNowRupees.set(String(Math.round(this.billTotalPaise / 200)));
  }

  confirmSelection(): void {
    const cust = this.selectedCustomer();
    if (!cust) return;
    this.confirmed.emit({
      customer: cust,
      paidNowPaise: this.paidNowPaise(),
      paidNowMode: this.paidNowMode(),
      udhaarPaise: this.udhaarPaise(),
    });
  }
}
