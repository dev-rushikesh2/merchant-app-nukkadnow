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
import { PosKhataApi } from '../data-access/pos-khata.api';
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
              <button type="button" class="ops-btn" (click)="exportKhataCsv()">
                Export CSV
              </button>
              <button type="button" class="ops-btn primary" (click)="showAddCustomer.set(!showAddCustomer())">
                + Customer
              </button>
            </div>

            <div class="khata-filter-chips">
              <button type="button" class="kf-chip" [class.active]="khataFilter() === 'ALL'" (click)="khataFilter.set('ALL')">
                All ({{ customers().length }})
              </button>
              <button type="button" class="kf-chip" [class.active]="khataFilter() === 'DUE'" (click)="khataFilter.set('DUE')">
                Due ({{ dueCustomersCount() }})
              </button>
              <button type="button" class="kf-chip warn" [class.active]="khataFilter() === 'OVER_LIMIT'" (click)="khataFilter.set('OVER_LIMIT')">
                Over Limit ({{ overLimitCount() }})
              </button>
              <button type="button" class="kf-chip" [class.active]="khataFilter() === 'SETTLED'" (click)="khataFilter.set('SETTLED')">
                Settled
              </button>
              @if (khataSyncState() === 'syncing') {
                <span class="sync-pill">Syncing...</span>
              } @else if (khataSyncState() === 'offline') {
                <span class="sync-pill off">Offline Mode</span>
              } @else if (khataSyncState() === 'synced') {
                <span class="sync-pill ok">Cloud Synced</span>
              }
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
                        {{ cust.balancePaise > 0 ? fmt(cust.balancePaise, true) : (cust.balancePaise < 0 ? ('Adv ' + fmt(-cust.balancePaise, true)) : 'Settled') }}
                      </span>
                      @if (cust.balancePaise > cust.creditLimitPaise && cust.creditLimitPaise > 0) {
                        <span class="warn-chip">Over Limit</span>
                      }
                    </div>
                  </div>

                  <div class="khata-actions">
                    <button type="button" class="ops-btn sm primary" (click)="openGiveUdhaar(cust)">
                      + Udhaar
                    </button>
                    <button type="button" class="ops-btn sm success" [disabled]="cust.balancePaise <= 0" (click)="openSettle(cust)">
                      ₹ Collect
                    </button>
                    <button type="button" class="ops-btn sm wa" [disabled]="cust.balancePaise <= 0" (click)="sendKhataReminder(cust)">
                      <pos-icon name="message" [size]="12"></pos-icon> Remind
                    </button>
                    <button type="button" class="ops-btn sm" (click)="openEditCustomer(cust)">
                      Edit
                    </button>
                    <button type="button" class="ops-btn sm" (click)="toggleCustomerDetail(cust.id)">
                      {{ selectedCustId() === cust.id ? 'Hide History' : 'History' }}
                    </button>
                    @if (cust.balancePaise <= 0) {
                      <button type="button" class="ops-btn sm danger" (click)="deleteCustomer(cust)">
                        Delete
                      </button>
                    }
                  </div>

                  @if (udhaarCust()?.id === cust.id) {
                    <div class="settle-box">
                      <input type="number" class="ops-input sm" placeholder="Udhaar ₹" [ngModel]="udhaarAmount()" (ngModelChange)="udhaarAmount.set($event)" />
                      <input type="text" class="ops-input" placeholder="Note (e.g. Grocery items)" [ngModel]="udhaarNote()" (ngModelChange)="udhaarNote.set($event)" />
                      <button type="button" class="ops-btn primary sm" (click)="confirmGiveUdhaar()">Add Udhaar</button>
                      <button type="button" class="ops-btn sm" (click)="udhaarCust.set(null)">Cancel</button>
                    </div>
                  }

                  @if (editingCust()?.id === cust.id) {
                    <div class="settle-box">
                      <input type="text" class="ops-input" placeholder="Name" [ngModel]="editCustName()" (ngModelChange)="editCustName.set($event)" />
                      <input type="tel" class="ops-input sm" placeholder="Phone" [ngModel]="editCustPhone()" (ngModelChange)="editCustPhone.set($event)" />
                      <input type="number" class="ops-input sm" placeholder="Limit ₹" [ngModel]="editCustLimit()" (ngModelChange)="editCustLimit.set($event)" />
                      <button type="button" class="ops-btn primary sm" (click)="saveEditCustomer()">Update</button>
                      <button type="button" class="ops-btn sm" (click)="editingCust.set(null)">Cancel</button>
                    </div>
                  }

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
                          <span class="ledger-meta-col">
                            <span>
                              <em class="ltype" [class.pay]="entry.type !== 'UDHAAR'">{{ entry.type === 'RETURN_CREDIT' ? 'RETURN' : entry.type }}</em>
                              {{ entry.note || entry.billRef || '' }}
                              @if (entry.paymentMode) {
                                <span class="pmode-chip">{{ entry.paymentMode }}</span>
                              }
                            </span>
                            <small class="entry-date">{{ formatEntryDate(entry.createdAt) }}</small>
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
                    <button type="button" class="ops-btn sm" (click)="reprint.emit(sale.receipt)">
                      <pos-icon name="printer" [size]="12"></pos-icon> Reprint
                    </button>
                    <button type="button" class="ops-btn sm wa" (click)="shareSale(sale.receipt)">
                      <pos-icon name="message" [size]="12"></pos-icon> WhatsApp
                    </button>
                    <button
                      type="button"
                      class="ops-btn sm danger"
                      [disabled]="sale.refundedPaise >= sale.grandTotalPaise"
                      (click)="openReturn(sale)">
                      <pos-icon name="rotate-ccw" [size]="12"></pos-icon> Return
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
    .khata-filter-chips {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
      align-items: center;
    }
    .kf-chip {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #475569;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      &.active { background: #4f46e5; border-color: #4f46e5; color: #fff; }
      &.warn.active { background: #dc2626; border-color: #dc2626; color: #fff; }
    }
    .sync-pill {
      margin-left: auto;
      font-size: 10.5px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: #f1f5f9;
      color: #475569;
      &.ok { background: #dcfce7; color: #166534; }
      &.off { background: #fef3c7; color: #92400e; }
    }
    .ledger-meta-col {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .entry-date {
      font-size: 10.5px;
      color: #94a3b8;
    }
    .pmode-chip {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 4px;
      background: #eef2ff;
      color: #3730a3;
      margin-left: 4px;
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
  private readonly khataApi = inject(PosKhataApi);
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
  readonly khataFilter = signal<'ALL' | 'DUE' | 'OVER_LIMIT' | 'SETTLED'>('ALL');
  readonly khataSyncState = signal<'idle' | 'syncing' | 'synced' | 'offline'>('idle');
  readonly showAddCustomer = signal(false);
  readonly newCustName = signal('');
  readonly newCustPhone = signal('');
  readonly newCustLimit = signal('5000');
  readonly selectedCustId = signal<string | null>(null);
  readonly settlingCust = signal<KhataCustomer | null>(null);
  readonly settleAmount = signal('');
  readonly settleMode = signal<'Cash' | 'UPI' | 'Card'>('Cash');
  readonly udhaarCust = signal<KhataCustomer | null>(null);
  readonly udhaarAmount = signal('');
  readonly udhaarNote = signal('');
  readonly editingCust = signal<KhataCustomer | null>(null);
  readonly editCustName = signal('');
  readonly editCustPhone = signal('');
  readonly editCustLimit = signal('5000');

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

  readonly dueCustomersCount = computed(() => this.customers().filter((c) => c.balancePaise > 0).length);
  readonly overLimitCount = computed(() =>
    this.customers().filter((c) => c.creditLimitPaise > 0 && c.balancePaise > c.creditLimitPaise).length
  );

  readonly filteredCustomers = computed(() => {
    const q = this.khataSearch().toLowerCase().trim();
    const filter = this.khataFilter();
    return this.customers().filter((c) => {
      if (filter === 'DUE' && c.balancePaise <= 0) return false;
      if (filter === 'OVER_LIMIT' && !(c.creditLimitPaise > 0 && c.balancePaise > c.creditLimitPaise)) return false;
      if (filter === 'SETTLED' && c.balancePaise > 0) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || (c.phone || '').includes(q);
    });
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
    this.syncKhataFromServer();
  }

  private syncKhataFromServer(): void {
    this.khataSyncState.set('syncing');
    this.khataApi.listCustomers().subscribe({
      next: (res) => {
        if (!res?.success || !Array.isArray(res.customers)) {
          this.khataSyncState.set('offline');
          return;
        }
        const remoteCustomers: KhataCustomer[] = res.customers.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone || '',
          balancePaise: c.balancePaise || 0,
          creditLimitPaise: c.creditLimitPaise ?? 500000,
          updatedAt: c.updatedAt,
        }));
        const remoteEntries: KhataEntry[] = [];
        for (const c of res.customers) {
          for (const e of (c.entries || [])) {
            remoteEntries.push({
              id: e.id,
              customerId: c.id,
              type: e.type,
              amountPaise: e.amountPaise,
              paymentMode: (e.paymentMode === 'Cash' || e.paymentMode === 'UPI' || e.paymentMode === 'Card') ? e.paymentMode : undefined,
              billRef: e.billRef || undefined,
              note: e.note || undefined,
              createdAt: e.createdAt,
            });
          }
        }
        remoteEntries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        this.customers.set(remoteCustomers);
        this.entries.set(remoteEntries);
        this.storage.saveKhataCustomers(this.tenantId, remoteCustomers);
        this.storage.saveKhataEntries(this.tenantId, remoteEntries);
        this.khataSyncState.set('synced');
      },
      error: () => {
        this.khataSyncState.set('offline');
      },
    });
  }

  formatEntryDate(iso: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  shiftExpected(sh: ShiftSession): number {
    return sh.openingCashPaise + sh.cashSalesPaise + sh.cashInPaise - sh.cashOutPaise - sh.refundsCashPaise;
  }

  // --- Khata Actions ---
  addKhataCustomer(): void {
    const name = this.newCustName().trim();
    if (!name) return;
    const phone = this.newCustPhone().trim();
    const creditLimitPaise = Math.max(0, Math.round((Number(this.newCustLimit()) || 5000) * 100));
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
    this.newCustName.set('');
    this.newCustPhone.set('');
    this.showAddCustomer.set(false);
    this.toast.emit(`Added ${name} to Khata`);

    this.khataApi.upsertCustomer({ name, phone, creditLimitPaise }).subscribe({
      next: (res) => {
        if (res?.data?.id) {
          const synced = this.customers().map((c) =>
            c.id === localId ? { ...c, id: res.data.id, balancePaise: res.data.balancePaise, creditLimitPaise: res.data.creditLimitPaise } : c
          );
          this.customers.set(synced);
          this.storage.saveKhataCustomers(this.tenantId, synced);
          this.khataSyncState.set('synced');
        }
      },
      error: () => this.khataSyncState.set('offline'),
    });
  }

  openGiveUdhaar(cust: KhataCustomer): void {
    this.settlingCust.set(null);
    this.editingCust.set(null);
    this.udhaarCust.set(cust);
    this.udhaarAmount.set('');
    this.udhaarNote.set('');
  }

  confirmGiveUdhaar(): void {
    const cust = this.udhaarCust();
    const amtPaise = Math.round((Number(this.udhaarAmount()) || 0) * 100);
    if (!cust || amtPaise <= 0) return;
    const note = this.udhaarNote().trim() || 'Manual Udhaar';

    const updatedCustomers = this.customers().map((c) =>
      c.id === cust.id ? { ...c, balancePaise: c.balancePaise + amtPaise, updatedAt: new Date().toISOString() } : c
    );
    this.customers.set(updatedCustomers);
    this.storage.saveKhataCustomers(this.tenantId, updatedCustomers);

    const entry: KhataEntry = {
      id: `KE-${Date.now()}`,
      customerId: cust.id,
      type: 'UDHAAR',
      amountPaise: amtPaise,
      note,
      createdAt: new Date().toISOString(),
    };
    const nextEntries = [entry, ...this.entries()];
    this.entries.set(nextEntries);
    this.storage.saveKhataEntries(this.tenantId, nextEntries);
    this.udhaarCust.set(null);
    this.toast.emit(`Added ${formatRupees(amtPaise, true)} Udhaar for ${cust.name}`);

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.recordEntry(cust.id, { type: 'UDHAAR', amountPaise: amtPaise, note }).subscribe({
        next: () => this.khataSyncState.set('synced'),
        error: () => this.khataSyncState.set('offline'),
      });
    }
  }

  openEditCustomer(cust: KhataCustomer): void {
    this.settlingCust.set(null);
    this.udhaarCust.set(null);
    this.editingCust.set(cust);
    this.editCustName.set(cust.name);
    this.editCustPhone.set(cust.phone || '');
    this.editCustLimit.set(String((cust.creditLimitPaise || 0) / 100));
  }

  saveEditCustomer(): void {
    const cust = this.editingCust();
    const name = this.editCustName().trim();
    if (!cust || !name) return;
    const phone = this.editCustPhone().trim();
    const creditLimitPaise = Math.max(0, Math.round((Number(this.editCustLimit()) || 0) * 100));

    const updated = this.customers().map((c) =>
      c.id === cust.id ? { ...c, name, phone, creditLimitPaise, updatedAt: new Date().toISOString() } : c
    );
    this.customers.set(updated);
    this.storage.saveKhataCustomers(this.tenantId, updated);
    this.editingCust.set(null);
    this.toast.emit(`Updated ${name}`);

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.updateCustomer(cust.id, { name, phone, creditLimitPaise }).subscribe({
        next: () => this.khataSyncState.set('synced'),
        error: () => this.khataSyncState.set('offline'),
      });
    }
  }

  deleteCustomer(cust: KhataCustomer): void {
    if (cust.balancePaise > 0) return;
    const nextCustomers = this.customers().filter((c) => c.id !== cust.id);
    const nextEntries = this.entries().filter((e) => e.customerId !== cust.id);
    this.customers.set(nextCustomers);
    this.entries.set(nextEntries);
    this.storage.saveKhataCustomers(this.tenantId, nextCustomers);
    this.storage.saveKhataEntries(this.tenantId, nextEntries);
    this.toast.emit(`Removed ${cust.name} from Khata`);

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.deleteCustomer(cust.id).subscribe({
        next: () => this.khataSyncState.set('synced'),
        error: () => this.khataSyncState.set('offline'),
      });
    }
  }

  exportKhataCsv(): void {
    const list = this.customers();
    if (list.length === 0) {
      this.toast.emit('No Khata customers to export.');
      return;
    }
    const headers = ['Customer Name', 'Mobile', 'Balance Due (INR)', 'Credit Limit (INR)', 'Last Updated'];
    const rows = list.map((c) => [
      `"${(c.name || '').replace(/"/g, '""')}"`,
      `"${c.phone || ''}"`,
      (c.balancePaise / 100).toFixed(2),
      (c.creditLimitPaise / 100).toFixed(2),
      c.updatedAt || '',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `khata-ledger-${this.tenantId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.toast.emit('Exported Khata ledger CSV.');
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

    if (!cust.id.startsWith('KH-')) {
      this.khataApi.recordEntry(cust.id, {
        type: 'PAYMENT',
        amountPaise: amtPaise,
        paymentMode: this.settleMode(),
        note: `Received via ${this.settleMode()}`,
      }).subscribe({
        next: () => this.khataSyncState.set('synced'),
        error: () => this.khataSyncState.set('offline'),
      });
    }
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
      const updatedCust = this.storage.recordKhataReturnCredit(this.tenantId, sale.customerName, sale.customerPhone, finalAmt, sale.orderId);
      this.customers.set(this.storage.getKhataCustomers(this.tenantId));
      this.entries.set(this.storage.getKhataEntries(this.tenantId));
      if (updatedCust && !updatedCust.id.startsWith('KH-')) {
        this.khataApi.recordEntry(updatedCust.id, {
          type: 'RETURN_CREDIT',
          amountPaise: finalAmt,
          billRef: sale.orderId,
          note: `Return credit for ${sale.orderId}`,
        }).subscribe({
          next: () => this.khataSyncState.set('synced'),
          error: () => this.khataSyncState.set('offline'),
        });
      }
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
