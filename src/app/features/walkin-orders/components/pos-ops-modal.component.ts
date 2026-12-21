import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CashDrawerLog,
  CompletedWalkinReceipt,
  KhataCustomer,
  KhataEntry,
  PosReturnRecord,
  PosSaleRecord,
  ShiftSession,
} from '../models/pos.models';
import { PosStorageService } from '../services/pos-storage.service';
import { buildKhataReminderUrl, buildWhatsAppBillUrl, formatRupees } from '../utils/pos-receipt.utils';
import { PosIconComponent } from './pos-icon.component';

export type PosOpsTab = 'khata' | 'returns' | 'shift';

@Component({
  selector: 'merchant-pos-ops-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, PosIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ops-backdrop no-print" (click)="close.emit()">
      <div class="ops-dialog" (click)="$event.stopPropagation()">
        <header class="ops-header">
          <div class="ops-tabs" role="tablist">
            <button type="button" class="ops-tab" [class.active]="activeTab() === 'khata'" (click)="activeTab.set('khata')">
              <pos-icon name="book" [size]="14"></pos-icon>
              <span>Khata</span>
              @if (totalKhataDuePaise() > 0) {
                <span class="tab-pill amber">{{ fmt(totalKhataDuePaise()) }}</span>
              }
            </button>
            <button type="button" class="ops-tab" [class.active]="activeTab() === 'returns'" (click)="activeTab.set('returns')">
              <pos-icon name="rotate-ccw" [size]="14"></pos-icon>
              <span>Returns &amp; Bills</span>
            </button>
            <button type="button" class="ops-tab" [class.active]="activeTab() === 'shift'" (click)="activeTab.set('shift')">
              <pos-icon name="briefcase" [size]="14"></pos-icon>
              <span>Shift / Z-Report</span>
              @if (activeShift()?.status === 'OPEN') {
                <span class="tab-pill green">Open</span>
              }
            </button>
          </div>
          <button type="button" class="ops-close" (click)="close.emit()">×</button>
        </header>

        <div class="ops-body">
          <!-- ==================== TAB 1: KHATA / UDHAAR ==================== -->
          @if (activeTab() === 'khata') {
            <div class="ops-summary-row">
              <div class="sum-card amber">
                <span>Total Pending Udhaar</span>
                <strong>{{ fmt(totalKhataDuePaise(), true) }}</strong>
              </div>
              <div class="sum-card">
                <span>Khata Customers</span>
                <strong>{{ customers().length }}</strong>
              </div>
            </div>

            <div class="ops-toolbar">
              <input
                type="text"
                class="ops-input"
                placeholder="Search customer name or phone..."
                [ngModel]="khataSearch()"
                (ngModelChange)="khataSearch.set($event)" />
              <button type="button" class="ops-btn primary" (click)="showAddCustomer.set(!showAddCustomer())">
                + Customer
              </button>
            </div>

            @if (showAddCustomer()) {
              <div class="ops-inline-form">
                <input type="text" class="ops-input" placeholder="Name *" [ngModel]="newCustName()" (ngModelChange)="newCustName.set($event)" />
                <input type="tel" class="ops-input" placeholder="Mobile" [ngModel]="newCustPhone()" (ngModelChange)="newCustPhone.set($event)" />
                <input type="number" class="ops-input sm" placeholder="Limit ₹" [ngModel]="newCustLimit()" (ngModelChange)="newCustLimit.set($event)" />
                <button type="button" class="ops-btn primary" (click)="addKhataCustomer()">Save</button>
              </div>
            }

            <div class="ops-list">
              @for (cust of filteredCustomers(); track cust.id) {
                <div class="khata-card">
                  <div class="khata-top" (click)="toggleCustomerDetail(cust.id)">
                    <div>
                      <strong>{{ cust.name }}</strong>
                      <div class="meta">{{ cust.phone || 'No mobile' }} · Limit {{ fmt(cust.creditLimitPaise) }}</div>
                    </div>
                    <div class="khata-right">
                      <span class="due-amt" [class.clear]="cust.balancePaise <= 0">
                        {{ cust.balancePaise > 0 ? fmt(cust.balancePaise, true) : 'Settled' }}
                      </span>
                      @if (cust.balancePaise > 0) {
                        <span class="warn-chip" *ngIf="cust.balancePaise > cust.creditLimitPaise">Over Limit</span>
                      }
                    </div>
                  </div>

                  <div class="khata-actions">
                    <button type="button" class="ops-btn sm success" [disabled]="cust.balancePaise <= 0" (click)="openSettle(cust)">
                      ₹ Collect
                    </button>
                    <button type="button" class="ops-btn sm wa" [disabled]="cust.balancePaise <= 0" (click)="sendKhataReminder(cust)">
                      💬 Remind
                    </button>
                    <button type="button" class="ops-btn sm" (click)="toggleCustomerDetail(cust.id)">
                      {{ selectedCustId() === cust.id ? 'Hide History' : 'History' }}
                    </button>
                  </div>

                  @if (settlingCust()?.id === cust.id) {
                    <div class="settle-box">
                      <input type="number" class="ops-input" placeholder="Amount ₹" [ngModel]="settleAmount()" (ngModelChange)="settleAmount.set($event)" />
                      <select class="ops-input sm" [ngModel]="settleMode()" (ngModelChange)="settleMode.set($event)">
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Card">Card</option>
                      </select>
                      <button type="button" class="ops-btn primary sm" (click)="confirmSettle()">Record</button>
                      <button type="button" class="ops-btn sm" (click)="settlingCust.set(null)">Cancel</button>
                    </div>
                  }

                  @if (selectedCustId() === cust.id) {
                    <div class="ledger-history">
                      @for (entry of entriesForCustomer(cust.id); track entry.id) {
                        <div class="ledger-row">
                          <span>
                            <em class="ltype" [class.pay]="entry.type === 'PAYMENT'">{{ entry.type }}</em>
                            {{ entry.note || entry.billRef || '' }}
                          </span>
                          <strong [class.green]="entry.type !== 'UDHAAR'">
                            {{ entry.type === 'UDHAAR' ? '+' : '-' }}{{ fmt(entry.amountPaise, true) }}
                          </strong>
                        </div>
                      } @empty {
                        <div class="meta">No entries yet.</div>
                      }
                    </div>
                  }
                </div>
              } @empty {
                <div class="empty-box">No Khata customers yet. Any bill paid via <strong>Udhaar</strong> creates a Khata entry automatically!</div>
              }
            </div>
          }

          <!-- ==================== TAB 2: RECENT BILLS & RETURNS ==================== -->
          @if (activeTab() === 'returns') {
            <div class="ops-toolbar">
              <input
                type="text"
                class="ops-input"
                placeholder="Search by Token, Bill #, or Customer Phone..."
                [ngModel]="salesSearch()"
                (ngModelChange)="salesSearch.set($event)" />
            </div>

            <div class="ops-list">
              @for (sale of filteredSales(); track sale.orderId) {
                <div class="sale-card">
                  <div class="sale-top">
                    <div>
                      <span class="tok-badge">{{ sale.token }}</span>
                      <strong>{{ sale.orderId }}</strong>
                      <div class="meta">{{ sale.customerName }} · {{ sale.receipt.dateLabel }} {{ sale.receipt.timestamp }} · {{ sale.paymentMode }}</div>
                    </div>
                    <div class="sale-amt">
                      <strong>{{ fmt(sale.grandTotalPaise) }}</strong>
                      @if (sale.refundedPaise > 0) {
                        <span class="refunded-tag">Refunded {{ fmt(sale.refundedPaise) }}</span>
                      }
                    </div>
                  </div>
                  <div class="sale-actions">
                    <button type="button" class="ops-btn sm" (click)="reprint.emit(sale.receipt)">🖨️ Reprint</button>
                    <button type="button" class="ops-btn sm wa" (click)="shareSale(sale.receipt)">💬 WhatsApp</button>
                    <button
                      type="button"
                      class="ops-btn sm danger"
                      [disabled]="sale.refundedPaise >= sale.grandTotalPaise"
                      (click)="openReturn(sale)">
                      ↩️ Return
                    </button>
                  </div>

                  @if (returningSale()?.orderId === sale.orderId) {
                    <div class="return-box">
                      <div class="meta">Max refundable: <strong>{{ fmt(sale.grandTotalPaise - sale.refundedPaise, true) }}</strong></div>
                      <div class="settle-box">
                        <input type="number" class="ops-input" placeholder="Refund ₹" [ngModel]="returnAmount()" (ngModelChange)="returnAmount.set($event)" />
                        <select class="ops-input sm" [ngModel]="returnMode()" (ngModelChange)="returnMode.set($event)">
                          <option value="Cash">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="Khata">Khata Credit</option>
                        </select>
                        <button type="button" class="ops-btn danger sm" (click)="confirmReturn()">Process</button>
                        <button type="button" class="ops-btn sm" (click)="returningSale.set(null)">Cancel</button>
                      </div>
                    </div>
                  }
                </div>
              } @empty {
                <div class="empty-box">No recent counter bills yet. Completed POS bills appear here automatically for reprints & returns.</div>
              }
            </div>

            @if (returns().length > 0) {
              <h4 class="sub-hdr">Recent Returns ({{ returns().length }})</h4>
              <div class="ops-list compact">
                @for (ret of returns().slice(0, 8); track ret.id) {
                  <div class="ledger-row">
                    <span><strong>{{ ret.token }}</strong> {{ ret.orderId }} · {{ ret.refundMode }}</span>
                    <strong class="red">-{{ fmt(ret.amountPaise, true) }}</strong>
                  </div>
                }
              </div>
            }
          }

          <!-- ==================== TAB 3: SHIFT & CASH DRAWER (X/Z-REPORT) ==================== -->
          @if (activeTab() === 'shift') {
            @if (activeShift(); as sh) {
              <div class="xreport-grid">
                <div class="sum-card"><span>Bills</span><strong>{{ sh.ordersCount }}</strong></div>
                <div class="sum-card"><span>Opening Cash</span><strong>{{ fmt(sh.openingCashPaise) }}</strong></div>
                <div class="sum-card green"><span>Cash Sales</span><strong>{{ fmt(sh.cashSalesPaise) }}</strong></div>
                <div class="sum-card"><span>UPI Sales</span><strong>{{ fmt(sh.upiSalesPaise) }}</strong></div>
                <div class="sum-card"><span>Card Sales</span><strong>{{ fmt(sh.cardSalesPaise) }}</strong></div>
                <div class="sum-card amber"><span>Udhaar Sales</span><strong>{{ fmt(sh.udhaarSalesPaise) }}</strong></div>
                <div class="sum-card red"><span>Cash Refunds</span><strong>-{{ fmt(sh.refundsCashPaise) }}</strong></div>
                <div class="sum-card primary"><span>Expected Drawer Cash</span><strong>{{ fmt(expectedDrawerCashPaise()) }}</strong></div>
              </div>

              <div class="drawer-action-box">
                <h4>Quick Cash In / Out (Expenses, Float)</h4>
                <div class="ops-inline-form">
                  <select class="ops-input sm" [ngModel]="drawerType()" (ngModelChange)="drawerType.set($event)">
                    <option value="OUT">Cash Out</option>
                    <option value="IN">Cash In</option>
                  </select>
                  <input type="number" class="ops-input sm" placeholder="₹ Amt" [ngModel]="drawerAmount()" (ngModelChange)="drawerAmount.set($event)" />
                  <input type="text" class="ops-input" placeholder="Reason (e.g. Milk vendor)" [ngModel]="drawerReason()" (ngModelChange)="drawerReason.set($event)" />
                  <button type="button" class="ops-btn primary" (click)="addDrawerLog()">Add</button>
                </div>
              </div>

              <div class="close-shift-box">
                <h4>Close Shift (Generate Z-Report)</h4>
                <div class="ops-inline-form">
                  <input type="number" class="ops-input" placeholder="Counted Cash in Drawer ₹" [ngModel]="countedCash()" (ngModelChange)="countedCash.set($event)" />
                  <button type="button" class="ops-btn danger" (click)="closeShift()">Close & Save Z-Report</button>
                </div>
                @if (countedCash() !== '') {
                  <div class="variance-banner" [class.short]="cashVariancePaise() < 0">
                    Variance: <strong>{{ cashVariancePaise() >= 0 ? '+' : '' }}{{ fmt(cashVariancePaise(), true) }}</strong>
                    ({{ cashVariancePaise() === 0 ? 'Exact Match' : cashVariancePaise() > 0 ? 'Cash Over' : 'Cash Short' }})
                  </div>
                }
              </div>
            } @else {
              <div class="shift-open-card">
                <h3>Open Counter Shift</h3>
                <p class="meta">Enter the starting cash in your drawer to track sales, payouts, and end-of-day Z-Report variance.</p>
                <div class="ops-inline-form">
                  <input type="text" class="ops-input" placeholder="Cashier Name" [ngModel]="cashierName()" (ngModelChange)="cashierName.set($event)" />
                  <input type="number" class="ops-input" placeholder="Opening Cash ₹" [ngModel]="openingCash()" (ngModelChange)="openingCash.set($event)" />
                  <button type="button" class="ops-btn primary" (click)="openShift()">Start Shift</button>
                </div>
              </div>
            }

            @if (shiftHistory().length > 0) {
              <h4 class="sub-hdr">Recent Z-Reports</h4>
              <div class="ops-list compact">
                @for (z of shiftHistory().slice(0, 6); track z.id) {
                  <div class="ledger-row">
                    <span>
                      <strong>{{ z.cashierName }}</strong> · {{ z.ordersCount }} bills · Expected {{ fmt(shiftExpected(z)) }}
                    </span>
                    <strong>Counted {{ fmt(z.countedCashPaise || 0) }}</strong>
                  </div>
                }
              </div>
            }
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    .ops-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.58);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
      z-index: 1150;
    }
    .ops-dialog {
      width: 100%;
      max-width: 720px;
      max-height: 90vh;
      background: #ffffff;
      border-radius: 18px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 24px 64px rgba(15, 23, 42, 0.35);
    }
    .ops-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 16px;
      border-bottom: 1.5px solid #e2e8f0;
      gap: 10px;
    }
    .ops-tabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .ops-tab {
      border: 1.5px solid #e2e8f0;
      background: #f8fafc;
      color: #334155;
      padding: 8px 12px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      &.active {
        background: #0f172a;
        border-color: #0f172a;
        color: #fff;
      }
    }
    .tab-pill {
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 999px;
      &.amber { background: #fef3c7; color: #92400e; }
      &.green { background: #dcfce7; color: #166534; }
    }
    .ops-close {
      border: none;
      background: #f1f5f9;
      color: #334155;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      font-size: 20px;
      cursor: pointer;
    }
    .ops-body {
      padding: 16px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ops-summary-row {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
    }
    .xreport-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
      gap: 8px;
    }
    .sum-card {
      background: #f8fafc;
      border: 1.5px solid #e2e8f0;
      border-radius: 12px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 3px;
      span { font-size: 11px; color: #64748b; font-weight: 700; }
      strong { font-size: 17px; color: #0f172a; }
      &.amber { background: #fffbeb; border-color: #fde68a; strong { color: #92400e; } }
      &.green { background: #ecfdf5; border-color: #a7f3d0; strong { color: #065f46; } }
      &.red { background: #fef2f2; border-color: #fecaca; strong { color: #991b1b; } }
      &.primary { background: #eef2ff; border-color: #c7d2fe; strong { color: #3730a3; } }
    }
    .ops-toolbar, .ops-inline-form, .settle-box {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      align-items: center;
    }
    .ops-input {
      flex: 1;
      min-width: 120px;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1.5px solid #cbd5e1;
      font-size: 13px;
      &.sm { flex: 0 0 105px; min-width: 90px; }
    }
    .ops-btn {
      padding: 9px 13px;
      border-radius: 10px;
      border: 1.5px solid #cbd5e1;
      background: #f8fafc;
      color: #0f172a;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      &:disabled { opacity: 0.45; cursor: not-allowed; }
      &.sm { padding: 6px 10px; font-size: 11.5px; }
      &.primary { background: #4f46e5; border-color: #4f46e5; color: #fff; }
      &.success { background: #16a34a; border-color: #16a34a; color: #fff; }
      &.danger { background: #dc2626; border-color: #dc2626; color: #fff; }
      &.wa { background: #dcfce7; border-color: #86efac; color: #166534; }
    }
    .ops-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      &.compact { gap: 4px; }
    }
    .khata-card, .sale-card, .shift-open-card, .drawer-action-box, .close-shift-box {
      border: 1.5px solid #e2e8f0;
      border-radius: 12px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      h3, h4 { margin: 0; color: #0f172a; }
    }
    .khata-top, .sale-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      cursor: pointer;
    }
    .khata-right, .sale-amt {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
    }
    .due-amt {
      font-size: 16px;
      font-weight: 900;
      color: #b45309;
      &.clear { color: #16a34a; font-size: 13px; }
    }
    .warn-chip, .refunded-tag {
      font-size: 10px;
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 999px;
      background: #fee2e2;
      color: #991b1b;
    }
    .tok-badge {
      display: inline-block;
      margin-right: 6px;
      padding: 2px 7px;
      border-radius: 999px;
      background: #0f172a;
      color: #fff;
      font-size: 11px;
      font-weight: 800;
    }
    .meta {
      font-size: 11.5px;
      color: #64748b;
    }
    .khata-actions, .sale-actions {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .ledger-history, .return-box {
      border-top: 1px dashed #cbd5e1;
      padding-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .ledger-row {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      padding: 4px 0;
      border-bottom: 1px solid #f1f5f9;
      .green { color: #16a34a; }
      .red { color: #dc2626; }
    }
    .ltype {
      font-style: normal;
      font-size: 10px;
      font-weight: 800;
      padding: 1px 5px;
      border-radius: 4px;
      margin-right: 5px;
      background: #fef3c7;
      color: #92400e;
      &.pay { background: #dcfce7; color: #166534; }
    }
    .variance-banner {
      padding: 8px 12px;
      border-radius: 9px;
      background: #ecfdf5;
      color: #065f46;
      font-size: 13px;
      &.short { background: #fef2f2; color: #991b1b; }
    }
    .sub-hdr {
      margin: 4px 0 0;
      font-size: 13px;
      color: #334155;
    }
    .empty-box {
      padding: 24px 14px;
      text-align: center;
      background: #f8fafc;
      border: 1.5px dashed #cbd5e1;
      border-radius: 12px;
      font-size: 13px;
      color: #64748b;
    }
  `],
})
export class PosOpsModalComponent implements OnChanges {
  private readonly storage = inject(PosStorageService);
  readonly fmt = formatRupees;

  @Input() tenantId = 'default';
  @Input() shopName = 'NukkadNow Store';
  @Input() initialTab: PosOpsTab = 'khata';
  @Output() close = new EventEmitter<void>();
  @Output() reprint = new EventEmitter<CompletedWalkinReceipt>();
  @Output() toast = new EventEmitter<string>();

  readonly activeTab = signal<PosOpsTab>('khata');

  // Khata state
  readonly customers = signal<KhataCustomer[]>([]);
  readonly entries = signal<KhataEntry[]>([]);
  readonly khataSearch = signal('');
  readonly showAddCustomer = signal(false);
  readonly newCustName = signal('');
  readonly newCustPhone = signal('');
  readonly newCustLimit = signal('5000');
  readonly selectedCustId = signal<string | null>(null);
  readonly settlingCust = signal<KhataCustomer | null>(null);
  readonly settleAmount = signal('');
  readonly settleMode = signal<'Cash' | 'UPI' | 'Card'>('Cash');

  // Returns state
  readonly sales = signal<PosSaleRecord[]>([]);
  readonly returns = signal<PosReturnRecord[]>([]);
  readonly salesSearch = signal('');
  readonly returningSale = signal<PosSaleRecord | null>(null);
  readonly returnAmount = signal('');
  readonly returnMode = signal<'Cash' | 'UPI' | 'Khata'>('Cash');

  // Shift state
  readonly activeShift = signal<ShiftSession | null>(null);
  readonly shiftHistory = signal<ShiftSession[]>([]);
  readonly drawerLogs = signal<CashDrawerLog[]>([]);
  readonly cashierName = signal('Counter Cashier');
  readonly openingCash = signal('500');
  readonly drawerType = signal<'IN' | 'OUT'>('OUT');
  readonly drawerAmount = signal('');
  readonly drawerReason = signal('');
  readonly countedCash = signal('');

  readonly totalKhataDuePaise = computed(() =>
    this.customers().reduce((s, c) => s + Math.max(0, c.balancePaise), 0)
  );

  readonly filteredCustomers = computed(() => {
    const q = this.khataSearch().toLowerCase().trim();
    if (!q) return this.customers();
    return this.customers().filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q));
  });

  readonly filteredSales = computed(() => {
    const q = this.salesSearch().toLowerCase().trim();
    if (!q) return this.sales();
    return this.sales().filter(
      (s) =>
        s.orderId.toLowerCase().includes(q) ||
        s.token.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.customerPhone || '').includes(q)
    );
  });

  readonly expectedDrawerCashPaise = computed(() => {
    const sh = this.activeShift();
    return sh ? this.shiftExpected(sh) : 0;
  });

  readonly cashVariancePaise = computed(() => {
    const counted = Math.round((Number(this.countedCash()) || 0) * 100);
    return counted - this.expectedDrawerCashPaise();
  });

  ngOnChanges(): void {
    this.activeTab.set(this.initialTab);
    this.reload();
  }

  private reload(): void {
    this.customers.set(this.storage.getKhataCustomers(this.tenantId));
    this.entries.set(this.storage.getKhataEntries(this.tenantId));
    this.sales.set(this.storage.getRecentSales(this.tenantId));
    this.returns.set(this.storage.getReturns(this.tenantId));
    this.activeShift.set(this.storage.getActiveShift(this.tenantId));
    this.shiftHistory.set(this.storage.getShiftHistory(this.tenantId));
    this.drawerLogs.set(this.storage.getDrawerLogs(this.tenantId));
  }

  shiftExpected(sh: ShiftSession): number {
    return sh.openingCashPaise + sh.cashSalesPaise + sh.cashInPaise - sh.cashOutPaise - sh.refundsCashPaise;
  }

  // --- Khata Actions ---
  addKhataCustomer(): void {
    const name = this.newCustName().trim();
    if (!name) return;
    const cust: KhataCustomer = {
      id: `KH-${Date.now()}`,
      name,
      phone: this.newCustPhone().trim(),
      balancePaise: 0,
      creditLimitPaise: Math.max(0, Math.round((Number(this.newCustLimit()) || 5000) * 100)),
      updatedAt: new Date().toISOString(),
    };
    const next = [cust, ...this.customers()];
    this.customers.set(next);
    this.storage.saveKhataCustomers(this.tenantId, next);
    this.newCustName.set('');
    this.newCustPhone.set('');
    this.showAddCustomer.set(false);
    this.toast.emit(`Added ${name} to Khata`);
  }

  toggleCustomerDetail(id: string): void {
    this.selectedCustId.update((cur) => (cur === id ? null : id));
  }

  entriesForCustomer(id: string): KhataEntry[] {
    return this.entries().filter((e) => e.customerId === id);
  }

  openSettle(cust: KhataCustomer): void {
    this.settlingCust.set(cust);
    this.settleAmount.set(String(cust.balancePaise / 100));
  }

  confirmSettle(): void {
    const cust = this.settlingCust();
    const amtPaise = Math.round((Number(this.settleAmount()) || 0) * 100);
    if (!cust || amtPaise <= 0) return;

    const updatedCustomers = this.customers().map((c) =>
      c.id === cust.id ? { ...c, balancePaise: Math.max(0, c.balancePaise - amtPaise), updatedAt: new Date().toISOString() } : c
    );
    this.customers.set(updatedCustomers);
    this.storage.saveKhataCustomers(this.tenantId, updatedCustomers);

    const entry: KhataEntry = {
      id: `KE-${Date.now()}`,
      customerId: cust.id,
      type: 'PAYMENT',
      amountPaise: amtPaise,
      paymentMode: this.settleMode(),
      note: `Received via ${this.settleMode()}`,
      createdAt: new Date().toISOString(),
    };
    const nextEntries = [entry, ...this.entries()];
    this.entries.set(nextEntries);
    this.storage.saveKhataEntries(this.tenantId, nextEntries);

    const sh = this.activeShift();
    if (sh && sh.status === 'OPEN') {
      if (this.settleMode() === 'Cash') sh.cashInPaise += amtPaise;
      this.storage.saveActiveShift(this.tenantId, sh);
      this.activeShift.set({ ...sh });
    }

    this.settlingCust.set(null);
    this.toast.emit(`Collected ${formatRupees(amtPaise, true)} from ${cust.name}`);
  }

  sendKhataReminder(cust: KhataCustomer): void {
    window.open(buildKhataReminderUrl(cust.name, cust.phone, cust.balancePaise, this.shopName), '_blank', 'noopener,noreferrer');
  }

  // --- Returns Actions ---
  shareSale(receipt: CompletedWalkinReceipt): void {
    window.open(buildWhatsAppBillUrl(receipt), '_blank', 'noopener,noreferrer');
  }

  openReturn(sale: PosSaleRecord): void {
    this.returningSale.set(sale);
    this.returnAmount.set(String((sale.grandTotalPaise - sale.refundedPaise) / 100));
  }

  confirmReturn(): void {
    const sale = this.returningSale();
    const amtPaise = Math.round((Number(this.returnAmount()) || 0) * 100);
    if (!sale || amtPaise <= 0) return;
    const maxRef = sale.grandTotalPaise - sale.refundedPaise;
    const finalAmt = Math.min(amtPaise, maxRef);

    const updatedSales = this.sales().map((s) =>
      s.orderId === sale.orderId ? { ...s, refundedPaise: s.refundedPaise + finalAmt } : s
    );
    this.sales.set(updatedSales);
    this.storage.saveRecentSales(this.tenantId, updatedSales);

    const ret: PosReturnRecord = {
      id: `RET-${Date.now()}`,
      orderId: sale.orderId,
      token: sale.token,
      refundMode: this.returnMode(),
      amountPaise: finalAmt,
      itemsSummary: `${sale.receipt.items.length} item(s)`,
      createdAt: new Date().toISOString(),
    };
    const nextReturns = [ret, ...this.returns()];
    this.returns.set(nextReturns);
    this.storage.saveReturns(this.tenantId, nextReturns);

    if (this.returnMode() === 'Cash') {
      const sh = this.activeShift();
      if (sh && sh.status === 'OPEN') {
        sh.refundsCashPaise += finalAmt;
        this.storage.saveActiveShift(this.tenantId, sh);
        this.activeShift.set({ ...sh });
      }
    } else if (this.returnMode() === 'Khata') {
      this.storage.recordKhataUdhaar(this.tenantId, sale.customerName, sale.customerPhone, -finalAmt, sale.orderId);
      this.customers.set(this.storage.getKhataCustomers(this.tenantId));
    }

    this.returningSale.set(null);
    this.toast.emit(`Refunded ${formatRupees(finalAmt, true)} via ${this.returnMode()}`);
  }

  // --- Shift Actions ---
  openShift(): void {
    const sh: ShiftSession = {
      id: `SHF-${Date.now()}`,
      cashierName: this.cashierName().trim() || 'Counter Cashier',
      openedAt: new Date().toISOString(),
      openingCashPaise: Math.max(0, Math.round((Number(this.openingCash()) || 0) * 100)),
      cashSalesPaise: 0,
      upiSalesPaise: 0,
      cardSalesPaise: 0,
      udhaarSalesPaise: 0,
      refundsCashPaise: 0,
      cashInPaise: 0,
      cashOutPaise: 0,
      ordersCount: 0,
      status: 'OPEN',
    };
    this.activeShift.set(sh);
    this.storage.saveActiveShift(this.tenantId, sh);
    this.toast.emit('Shift opened! Drawer tracking is live.');
  }

  addDrawerLog(): void {
    const sh = this.activeShift();
    const amtPaise = Math.round((Number(this.drawerAmount()) || 0) * 100);
    if (!sh || amtPaise <= 0) return;

    const log: CashDrawerLog = {
      id: `DRW-${Date.now()}`,
      shiftId: sh.id,
      type: this.drawerType(),
      amountPaise: amtPaise,
      reason: this.drawerReason().trim() || (this.drawerType() === 'IN' ? 'Cash added' : 'Cash expense'),
      createdAt: new Date().toISOString(),
    };
    const nextLogs = [log, ...this.drawerLogs()];
    this.drawerLogs.set(nextLogs);
    this.storage.saveDrawerLogs(this.tenantId, nextLogs);

    if (this.drawerType() === 'IN') sh.cashInPaise += amtPaise;
    else sh.cashOutPaise += amtPaise;
    this.storage.saveActiveShift(this.tenantId, sh);
    this.activeShift.set({ ...sh });
    this.drawerAmount.set('');
    this.drawerReason.set('');
    this.toast.emit(`Recorded Cash ${log.type}: ${formatRupees(amtPaise)}`);
  }

  closeShift(): void {
    const sh = this.activeShift();
    if (!sh) return;
    const closed: ShiftSession = {
      ...sh,
      status: 'CLOSED',
      closedAt: new Date().toISOString(),
      countedCashPaise: Math.max(0, Math.round((Number(this.countedCash()) || 0) * 100)),
    };
    const nextHist = [closed, ...this.shiftHistory()];
    this.shiftHistory.set(nextHist);
    this.storage.saveShiftHistory(this.tenantId, nextHist);
    this.activeShift.set(null);
    this.storage.saveActiveShift(this.tenantId, null);
    this.countedCash.set('');
    this.toast.emit('Shift closed & Z-Report saved!');
  }
}
