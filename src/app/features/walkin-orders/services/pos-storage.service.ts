import { Injectable } from '@angular/core';
import {
  CashDrawerLog,
  HeldBill,
  KhataCustomer,
  KhataEntry,
  OfflineOrderEntry,
  PaymentLeg,
  PosReturnRecord,
  PosSaleRecord,
  PosSettings,
  ShiftSession,
} from '../models/pos.models';

const DEFAULT_SETTINGS: PosSettings = {
  mode: 'retail',
  taxInclusive: true,
  defaultGstPercent: 0,
  merchantUpiId: '',
  merchantGstin: '',
  printerWidth: '58mm',
  autoPrint: false,
  soundEnabled: true,
};

@Injectable({ providedIn: 'root' })
export class PosStorageService {
  private key(tenantId: string, name: string): string {
    return `nk_pos_${tenantId || 'default'}_${name}`;
  }

  private readJson<T>(storageKey: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson<T>(storageKey: string, value: T): void {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {}
  }

  // --- Settings ---
  getSettings(tenantId: string): PosSettings {
    const saved = this.readJson<Partial<PosSettings>>(this.key(tenantId, 'settings'), {});
    return { ...DEFAULT_SETTINGS, ...saved };
  }

  saveSettings(tenantId: string, settings: PosSettings): void {
    this.writeJson(this.key(tenantId, 'settings'), settings);
  }

  // --- Held / Parked Bills ---
  getHeldBills(tenantId: string): HeldBill[] {
    return this.readJson<HeldBill[]>(this.key(tenantId, 'held_bills'), []);
  }

  saveHeldBills(tenantId: string, bills: HeldBill[]): void {
    this.writeJson(this.key(tenantId, 'held_bills'), bills.slice(0, 10));
  }

  // --- Offline Bill Queue ---
  getOfflineQueue(tenantId: string): OfflineOrderEntry[] {
    return this.readJson<OfflineOrderEntry[]>(this.key(tenantId, 'offline_queue'), []);
  }

  saveOfflineQueue(tenantId: string, queue: OfflineOrderEntry[]): void {
    this.writeJson(this.key(tenantId, 'offline_queue'), queue);
  }

  // --- Auto-Favorites (sales frequency counter) ---
  getSalesCounts(tenantId: string): Record<string, number> {
    return this.readJson<Record<string, number>>(this.key(tenantId, 'sales_counts'), {});
  }

  incrementSalesCounts(tenantId: string, productIds: string[]): void {
    const counts = this.getSalesCounts(tenantId);
    for (const id of productIds) {
      if (!id) continue;
      counts[id] = (counts[id] || 0) + 1;
    }
    this.writeJson(this.key(tenantId, 'sales_counts'), counts);
  }

  // --- Phase 4: Khata / Udhaar Ledger ---
  getKhataCustomers(tenantId: string): KhataCustomer[] {
    return this.readJson<KhataCustomer[]>(this.key(tenantId, 'khata_customers'), []);
  }

  saveKhataCustomers(tenantId: string, customers: KhataCustomer[]): void {
    this.writeJson(this.key(tenantId, 'khata_customers'), customers);
  }

  getKhataEntries(tenantId: string): KhataEntry[] {
    return this.readJson<KhataEntry[]>(this.key(tenantId, 'khata_entries'), []);
  }

  saveKhataEntries(tenantId: string, entries: KhataEntry[]): void {
    this.writeJson(this.key(tenantId, 'khata_entries'), entries.slice(0, 500));
  }

  recordKhataUdhaar(
    tenantId: string,
    customerName: string,
    customerPhone: string | undefined,
    amountPaise: number,
    billRef: string
  ): KhataCustomer | null {
    return this.recordKhataAdjustment(tenantId, customerName, customerPhone, amountPaise, 'UDHAAR', billRef, `Counter bill ${billRef}`);
  }

  /**
   * Auto-records every registered customer POS bill in Khata with full date/time:
   * 1) Always creates a UDHAAR (bill charge) entry for totalPaise
   * 2) Creates a matching PAYMENT entry for every non-Udhaar leg (Cash / UPI / Card)
   * Net balance change = unpaid Udhaar portion (₹0 if fully paid).
   */
  recordKhataBillTransaction(
    tenantId: string,
    customerName: string,
    customerPhone: string | undefined,
    customerAddress: string | undefined,
    billRef: string,
    totalPaise: number,
    legs: PaymentLeg[]
  ): { customer: KhataCustomer; createdEntries: KhataEntry[] } | null {
    if (totalPaise <= 0) return null;
    const cleanPhone = (customerPhone || '').replace(/\D/g, '');
    const cleanName = (customerName || 'Walk-in Customer').trim();
    const customers = this.getKhataCustomers(tenantId);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();

    let customer = customers.find(
      (c) =>
        (cleanPhone && c.phone.replace(/\D/g, '') === cleanPhone) ||
        (!cleanPhone && c.name.toLowerCase() === cleanName.toLowerCase())
    );

    if (!customer) {
      customer = {
        id: `KH-${nowMs}-${Math.floor(Math.random() * 1000)}`,
        name: cleanName,
        phone: customerPhone || '',
        address: customerAddress || '',
        balancePaise: 0,
        creditLimitPaise: 500000,
        updatedAt: now,
      };
      customers.unshift(customer);
    } else if (customerAddress && !customer.address) {
      customer.address = customerAddress;
    }
    if (customerPhone && !customer.phone) customer.phone = customerPhone;

    const entries = this.getKhataEntries(tenantId);
    const createdEntries: KhataEntry[] = [];

    const billEntry: KhataEntry = {
      id: `KE-${nowMs}-B`,
      customerId: customer.id,
      type: 'UDHAAR',
      amountPaise: totalPaise,
      billRef,
      note: `POS Bill ${billRef}`,
      createdAt: now,
    };
    customer.balancePaise += totalPaise;
    createdEntries.push(billEntry);
    entries.unshift(billEntry);

    legs.forEach((leg, idx) => {
      const amt = Number(leg.amountPaise) || 0;
      if (leg.mode === 'Udhaar' || amt <= 0) return;
      const payTs = new Date(nowMs + (idx + 1) * 10).toISOString();
      const payEntry: KhataEntry = {
        id: `KE-${nowMs}-P${idx}`,
        customerId: customer!.id,
        type: 'PAYMENT',
        amountPaise: amt,
        paymentMode: leg.mode === 'Cash' || leg.mode === 'UPI' || leg.mode === 'Card' ? leg.mode : 'Cash',
        billRef,
        note: `Paid via ${leg.mode} (${billRef})`,
        createdAt: payTs,
      };
      customer!.balancePaise -= amt;
      createdEntries.push(payEntry);
      entries.unshift(payEntry);
    });

    customer.updatedAt = new Date(nowMs + 50).toISOString();
    this.saveKhataCustomers(tenantId, customers);
    this.saveKhataEntries(tenantId, entries);
    return { customer, createdEntries };
  }

  recordKhataReturnCredit(
    tenantId: string,
    customerName: string,
    customerPhone: string | undefined,
    amountPaise: number,
    billRef: string
  ): KhataCustomer | null {
    return this.recordKhataAdjustment(tenantId, customerName, customerPhone, Math.abs(amountPaise), 'RETURN_CREDIT', billRef, `Return credit for ${billRef}`);
  }

  private recordKhataAdjustment(
    tenantId: string,
    customerName: string,
    customerPhone: string | undefined,
    amountPaise: number,
    type: 'UDHAAR' | 'PAYMENT' | 'RETURN_CREDIT',
    billRef: string,
    note: string
  ): KhataCustomer | null {
    if (amountPaise <= 0) return null;
    const cleanPhone = (customerPhone || '').replace(/\D/g, '');
    const cleanName = (customerName || 'Walk-in Customer').trim();
    const customers = this.getKhataCustomers(tenantId);
    const now = new Date().toISOString();

    let customer = customers.find(
      (c) =>
        (cleanPhone && c.phone.replace(/\D/g, '') === cleanPhone) ||
        (!cleanPhone && c.name.toLowerCase() === cleanName.toLowerCase())
    );

    if (!customer) {
      customer = {
        id: `KH-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: cleanName,
        phone: customerPhone || '',
        balancePaise: 0,
        creditLimitPaise: 500000, // ₹5,000 default soft limit
        updatedAt: now,
      };
      customers.unshift(customer);
    }

    const delta = type === 'UDHAAR' ? amountPaise : -amountPaise;
    customer.balancePaise += delta;
    customer.updatedAt = now;
    if (customerPhone && !customer.phone) customer.phone = customerPhone;
    this.saveKhataCustomers(tenantId, customers);

    const entries = this.getKhataEntries(tenantId);
    entries.unshift({
      id: `KE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      customerId: customer.id,
      type,
      amountPaise,
      billRef,
      note,
      createdAt: now,
    });
    this.saveKhataEntries(tenantId, entries);
    return customer;
  }

  // --- Phase 4: Recent Sales & Returns ---
  getRecentSales(tenantId: string): PosSaleRecord[] {
    return this.readJson<PosSaleRecord[]>(this.key(tenantId, 'recent_sales'), []);
  }

  saveRecentSales(tenantId: string, sales: PosSaleRecord[]): void {
    this.writeJson(this.key(tenantId, 'recent_sales'), sales.slice(0, 200));
  }

  getReturns(tenantId: string): PosReturnRecord[] {
    return this.readJson<PosReturnRecord[]>(this.key(tenantId, 'returns'), []);
  }

  saveReturns(tenantId: string, returns: PosReturnRecord[]): void {
    this.writeJson(this.key(tenantId, 'returns'), returns.slice(0, 200));
  }

  // --- Phase 4: Shift & Cash Drawer (X/Z-Report) ---
  getActiveShift(tenantId: string): ShiftSession | null {
    return this.readJson<ShiftSession | null>(this.key(tenantId, 'active_shift'), null);
  }

  saveActiveShift(tenantId: string, shift: ShiftSession | null): void {
    this.writeJson(this.key(tenantId, 'active_shift'), shift);
  }

  getShiftHistory(tenantId: string): ShiftSession[] {
    return this.readJson<ShiftSession[]>(this.key(tenantId, 'shift_history'), []);
  }

  saveShiftHistory(tenantId: string, history: ShiftSession[]): void {
    this.writeJson(this.key(tenantId, 'shift_history'), history.slice(0, 60));
  }

  getDrawerLogs(tenantId: string): CashDrawerLog[] {
    return this.readJson<CashDrawerLog[]>(this.key(tenantId, 'drawer_logs'), []);
  }

  saveDrawerLogs(tenantId: string, logs: CashDrawerLog[]): void {
    this.writeJson(this.key(tenantId, 'drawer_logs'), logs.slice(0, 200));
  }

  recordSaleInActiveShift(tenantId: string, legs: PaymentLeg[]): void {
    const shift = this.getActiveShift(tenantId);
    if (!shift || shift.status !== 'OPEN') return;

    for (const leg of legs) {
      const amt = Number(leg.amountPaise) || 0;
      if (leg.mode === 'Cash') shift.cashSalesPaise += amt;
      else if (leg.mode === 'UPI') shift.upiSalesPaise += amt;
      else if (leg.mode === 'Card') shift.cardSalesPaise += amt;
      else if (leg.mode === 'Udhaar') shift.udhaarSalesPaise += amt;
    }
    shift.ordersCount += 1;
    this.saveActiveShift(tenantId, shift);
  }
}
