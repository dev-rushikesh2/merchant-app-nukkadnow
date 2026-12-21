import { BillCalculation, CartLine, CompletedWalkinReceipt, DiscountType, GstSlabSummary } from '../models/pos.models';

/**
 * Computes exact integer-paise bill totals with per-item GST slabs (CGST/SGST),
 * tax-inclusive or tax-exclusive pricing, round-off, and MRP savings.
 */
export function calculatePosBill(
  lines: CartLine[],
  discountType: DiscountType,
  discountValue: number,
  taxInclusive: boolean
): BillCalculation {
  const grossPaise = lines.reduce((sum, l) => sum + Math.round(l.unitPricePaise * l.quantity), 0);
  const mrpTotalPaise = lines.reduce(
    (sum, l) => sum + Math.round(((l.mrpPaise && l.mrpPaise > l.unitPricePaise ? l.mrpPaise : l.unitPricePaise)) * l.quantity),
    0
  );

  const safeDiscVal = Math.max(0, Number(discountValue) || 0);
  let discountPaise = 0;
  if (discountType === 'percent') {
    discountPaise = Math.round((grossPaise * Math.min(100, safeDiscVal)) / 100);
  } else {
    discountPaise = Math.min(grossPaise, Math.round(safeDiscVal * 100));
  }

  const slabMap = new Map<number, { taxable: number; tax: number }>();
  let totalTaxable = 0;
  let totalTax = 0;

  for (const line of lines) {
    const lineGross = Math.round(line.unitPricePaise * line.quantity);
    if (lineGross <= 0) continue;

    // Distribute bill-level discount proportionally across lines
    const lineDiscount = grossPaise > 0 ? Math.round((discountPaise * lineGross) / grossPaise) : 0;
    const lineNet = Math.max(0, lineGross - lineDiscount);
    const rate = Math.max(0, Number(line.gstPercent) || 0);

    let lineTaxable = lineNet;
    let lineTax = 0;

    if (rate > 0) {
      if (taxInclusive) {
        lineTaxable = Math.round((lineNet * 100) / (100 + rate));
        lineTax = lineNet - lineTaxable;
      } else {
        lineTaxable = lineNet;
        lineTax = Math.round((lineNet * rate) / 100);
      }
    }

    totalTaxable += lineTaxable;
    totalTax += lineTax;

    const current = slabMap.get(rate) || { taxable: 0, tax: 0 };
    slabMap.set(rate, { taxable: current.taxable + lineTaxable, tax: current.tax + lineTax });
  }

  const gstSlabs: GstSlabSummary[] = Array.from(slabMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([gstPercent, vals]) => {
      const cgstPaise = Math.floor(vals.tax / 2);
      const sgstPaise = vals.tax - cgstPaise;
      return {
        gstPercent,
        taxablePaise: vals.taxable,
        cgstPaise,
        sgstPaise,
        totalTaxPaise: vals.tax,
      };
    });

  const exactPayable = taxInclusive ? Math.max(0, grossPaise - discountPaise) : totalTaxable + totalTax;
  const roundedRupees = Math.round(exactPayable / 100);
  const grandTotalPaise = roundedRupees * 100;
  const roundOffPaise = grandTotalPaise - exactPayable;
  const mrpSavingsPaise = Math.max(0, mrpTotalPaise - grandTotalPaise);

  return {
    subtotalPaise: grossPaise,
    discountPaise,
    taxablePaise: totalTaxable,
    taxPaise: totalTax,
    roundOffPaise,
    grandTotalPaise,
    mrpSavingsPaise,
    gstSlabs,
  };
}

export function formatRupees(paise: number, showDecimals = false): string {
  const value = (paise || 0) / 100;
  if (showDecimals || paise % 100 !== 0) {
    return `₹${value.toFixed(2)}`;
  }
  return `₹${value.toLocaleString('en-IN')}`;
}

/**
 * Generates a standard NPCI UPI intent URI for dynamic exact-amount QR display.
 */
export function buildUpiPaymentUri(upiId: string, payeeName: string, amountPaise: number, ref: string): string {
  const cleanId = (upiId || '').trim();
  const amount = ((amountPaise || 0) / 100).toFixed(2);
  const params = new URLSearchParams({
    pa: cleanId,
    pn: (payeeName || 'NukkadNow Store').slice(0, 40),
    am: amount,
    cu: 'INR',
    tn: `Bill ${ref}`.slice(0, 40),
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Uses a lightweight public QR image endpoint with graceful SVG fallback text.
 */
export function buildQrImageUrl(upiUri: string): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&data=${encodeURIComponent(upiUri)}`;
}

/**
 * Builds a clean WhatsApp share link with itemized digital receipt text.
 */
export function buildWhatsAppBillUrl(receipt: CompletedWalkinReceipt): string {
  const lines: string[] = [];
  lines.push(`*${receipt.shopName || 'NukkadNow Store'}*`);
  if (receipt.shopGstin) lines.push(`GSTIN: ${receipt.shopGstin}`);
  lines.push(`Token: *${receipt.token}* | Bill: ${receipt.orderId}`);
  lines.push(`Date: ${receipt.dateLabel} ${receipt.timestamp}`);
  lines.push(`Customer: ${receipt.customerName}`);
  lines.push('------------------------');
  for (const item of receipt.items) {
    const qtyLabel = item.unitLabel ? `${item.quantity} ${item.unitLabel}` : `${item.quantity}`;
    const lineTotal = formatRupees(Math.round(item.unitPricePaise * item.quantity), true);
    lines.push(`${qtyLabel} x ${item.name}${item.variantName ? ` (${item.variantName})` : ''} = ${lineTotal}`);
  }
  lines.push('------------------------');
  lines.push(`Subtotal: ${formatRupees(receipt.calc.subtotalPaise, true)}`);
  if (receipt.calc.discountPaise > 0) {
    lines.push(`Discount: -${formatRupees(receipt.calc.discountPaise, true)}`);
  }
  if (receipt.calc.taxPaise > 0) {
    lines.push(`GST: ${formatRupees(receipt.calc.taxPaise, true)}`);
  }
  lines.push(`*Total Payable: ${formatRupees(receipt.calc.grandTotalPaise)}*`);
  if (receipt.calc.mrpSavingsPaise > 0) {
    lines.push(`You Saved: ${formatRupees(receipt.calc.mrpSavingsPaise)}`);
  }
  const paymentSummary =
    receipt.paymentBreakdown.length > 1
      ? receipt.paymentBreakdown.map((p) => `${p.mode}: ${formatRupees(p.amountPaise)}`).join(', ')
      : receipt.paymentMode;
  lines.push(`Paid via: ${paymentSummary}`);
  lines.push('Thank you for shopping with us!');

  const digits = (receipt.customerPhone || '').replace(/\D/g, '');
  const phonePrefix = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(lines.join('\n'));
  return phonePrefix ? `https://wa.me/${phonePrefix}?text=${text}` : `https://wa.me/?text=${text}`;
}

/**
 * Builds a polite 1-tap WhatsApp payment reminder for pending Khata/Udhaar balance.
 */
export function buildKhataReminderUrl(name: string, phone: string, balancePaise: number, shopName: string): string {
  const text = encodeURIComponent(
    `Namaste ${name},\n\nThis is a friendly reminder from *${shopName || 'NukkadNow Store'}*. Your pending Khata balance is *${formatRupees(balancePaise, true)}*.\n\nPlease settle at your convenience via Cash or UPI. Thank you!`
  );
  const digits = (phone || '').replace(/\D/g, '');
  const phonePrefix = digits.length === 10 ? `91${digits}` : digits;
  return phonePrefix ? `https://wa.me/${phonePrefix}?text=${text}` : `https://wa.me/?text=${text}`;
}

