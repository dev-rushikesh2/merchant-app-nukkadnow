export type PosMode = 'retail' | 'food';
export type PaymentMode = 'UPI' | 'Cash' | 'Card' | 'Udhaar' | 'Split';
export type PrinterWidth = '58mm' | '80mm';
export type DiscountType = 'percent' | 'flat';

export interface PosVariant {
  id: string;
  name: string;
  pricePaise: number;
  mrpPaise?: number;
  stockCount: number;
  sku?: string;
  barcode?: string;
}

export interface PosProduct {
  id: string;
  name: string;
  emoji: string;
  imageUrl?: string;
  category: string;
  pricePaise: number;
  mrpPaise?: number;
  price: number; // display convenience in rupees
  inStock: boolean;
  stockCount: number;
  gstPercent: number; // 0, 5, 12, 18, 28
  variants: PosVariant[];
  isLooseWeight?: boolean;
  unitLabel?: string;
}

export interface CartLine {
  key: string; // `${productId}::${variantId}` or unique quick-add key
  productId: string;
  variantId: string;
  name: string;
  variantName?: string;
  emoji: string;
  unitPricePaise: number;
  mrpPaise?: number;
  gstPercent: number;
  quantity: number; // supports decimals like 0.25, 0.5, 1.5
  unitLabel?: string;
  note?: string;
  isQuickAdd?: boolean;
}

export interface PaymentLeg {
  mode: 'UPI' | 'Cash' | 'Card' | 'Udhaar';
  amountPaise: number;
  ref?: string;
}

export interface GstSlabSummary {
  gstPercent: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalTaxPaise: number;
}

export interface BillCalculation {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  mrpSavingsPaise: number;
  gstSlabs: GstSlabSummary[];
}

export interface HeldBill {
  id: string;
  label: string;
  customerName: string;
  customerPhone: string;
  tableLabel: string;
  items: CartLine[];
  discountType: DiscountType;
  discountValue: number;
  createdAt: string;
  totalPaise: number;
}

export interface OfflineOrderEntry {
  idempotencyKey: string;
  localRef: string;
  payload: any;
  receipt: CompletedWalkinReceipt;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface PosSettings {
  mode: PosMode;
  taxInclusive: boolean;
  defaultGstPercent: number;
  merchantUpiId: string;
  merchantGstin: string;
  printerWidth: PrinterWidth;
  autoPrint: boolean;
  soundEnabled: boolean;
}

export interface CompletedWalkinReceipt {
  token: string;
  orderId: string;
  shopName: string;
  shopGstin?: string;
  customerName: string;
  customerPhone?: string;
  tableLabel?: string;
  posMode: PosMode;
  items: CartLine[];
  calc: BillCalculation;
  paymentMode: PaymentMode;
  paymentBreakdown: PaymentLeg[];
  cashReceivedPaise?: number;
  changeReturnedPaise?: number;
  timestamp: string;
  dateLabel: string;
  taxInclusive: boolean;
  offlinePending?: boolean;
}

// --- Phase 4: Khata / Udhaar Ledger ---
export interface KhataCustomer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  balancePaise: number; // positive = customer owes shop
  creditLimitPaise: number;
  updatedAt: string;
}

export interface KhataEntry {
  id: string;
  customerId: string;
  type: 'UDHAAR' | 'PAYMENT' | 'RETURN_CREDIT';
  amountPaise: number;
  paymentMode?: 'Cash' | 'UPI' | 'Card';
  billRef?: string;
  note?: string;
  createdAt: string;
  voided?: boolean;
  voidReason?: string;
  voidedAt?: string;
}

// --- Phase 4: Recent Sales & Returns ---
export interface PosReturnRecord {
  id: string;
  orderId: string;
  token: string;
  refundMode: 'Cash' | 'UPI' | 'Khata';
  amountPaise: number;
  itemsSummary: string;
  createdAt: string;
}

export interface PosSaleRecord {
  orderId: string;
  token: string;
  customerName: string;
  customerPhone?: string;
  grandTotalPaise: number;
  refundedPaise: number;
  paymentMode: PaymentMode;
  paymentBreakdown: PaymentLeg[];
  receipt: CompletedWalkinReceipt;
  createdAt: string;
}

// --- Phase 4: Shift & Cash Drawer (X/Z-Report) ---
export interface CashDrawerLog {
  id: string;
  shiftId: string;
  type: 'IN' | 'OUT';
  amountPaise: number;
  reason: string;
  createdAt: string;
}

export interface ShiftSession {
  id: string;
  cashierName: string;
  openedAt: string;
  closedAt?: string;
  openingCashPaise: number;
  cashSalesPaise: number;
  upiSalesPaise: number;
  cardSalesPaise: number;
  udhaarSalesPaise: number;
  refundsCashPaise: number;
  cashInPaise: number;
  cashOutPaise: number;
  ordersCount: number;
  countedCashPaise?: number;
  status: 'OPEN' | 'CLOSED';
}

