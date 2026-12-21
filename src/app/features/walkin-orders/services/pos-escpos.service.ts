import { Injectable } from '@angular/core';
import { CompletedWalkinReceipt, PrinterWidth } from '../models/pos.models';
import { formatRupees } from '../utils/pos-receipt.utils';

// Standard ESC/POS thermal printer command bytes
const ESC = 0x1b;
const GS = 0x1d;
const CMD_INIT = [ESC, 0x40];
const CMD_ALIGN_LEFT = [ESC, 0x61, 0x00];
const CMD_ALIGN_CENTER = [ESC, 0x61, 0x01];
const CMD_BOLD_ON = [ESC, 0x45, 0x01];
const CMD_BOLD_OFF = [ESC, 0x45, 0x00];
const CMD_DOUBLE_ON = [GS, 0x21, 0x11];
const CMD_NORMAL_SIZE = [GS, 0x21, 0x00];
const CMD_CUT_PAPER = [GS, 0x56, 0x41, 0x10];

// Common BLE GATT Service UUIDs used by 58mm/80mm thermal pocket printers
const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

export interface EscPosPrintResult {
  ok: boolean;
  method: 'bluetooth' | 'usb' | 'fallback';
  message: string;
}

@Injectable({ providedIn: 'root' })
export class PosEscPosService {
  private readonly encoder = new TextEncoder();

  get isBluetoothSupported(): boolean {
    return typeof navigator !== 'undefined' && !!(navigator as any).bluetooth?.requestDevice;
  }

  get isUsbSupported(): boolean {
    return typeof navigator !== 'undefined' && !!(navigator as any).usb?.requestDevice;
  }

  private line(left: string, right: string, width: number): string {
    const cleanLeft = left.replace(/₹/g, 'Rs.');
    const cleanRight = right.replace(/₹/g, 'Rs.');
    const space = Math.max(1, width - cleanLeft.length - cleanRight.length);
    return `${cleanLeft.slice(0, width - cleanRight.length - 1)}${' '.repeat(space)}${cleanRight}\n`;
  }

  /**
   * Encodes a CompletedWalkinReceipt into raw ESC/POS binary bytes
   * compatible with 58mm (32-col) and 80mm (48-col) thermal printers.
   */
  encodeReceipt(receipt: CompletedWalkinReceipt, paperWidth: PrinterWidth = '58mm'): Uint8Array {
    const cols = paperWidth === '80mm' ? 48 : 32;
    const divider = '-'.repeat(cols) + '\n';
    const bytes: number[] = [];

    const pushText = (txt: string) => {
      const encoded = this.encoder.encode(txt.replace(/₹/g, 'Rs.'));
      for (let i = 0; i < encoded.length; i++) bytes.push(encoded[i]);
    };

    bytes.push(...CMD_INIT, ...CMD_ALIGN_CENTER);
    bytes.push(...CMD_DOUBLE_ON, ...CMD_BOLD_ON);
    pushText(`${receipt.token}\n`);
    bytes.push(...CMD_NORMAL_SIZE);
    pushText(`${receipt.shopName}\n`);
    bytes.push(...CMD_BOLD_OFF);

    if (receipt.shopGstin) pushText(`GSTIN: ${receipt.shopGstin}\n`);
    pushText(`${receipt.orderId}\n`);
    pushText(`${receipt.dateLabel} ${receipt.timestamp}\n`);
    pushText(divider);

    bytes.push(...CMD_ALIGN_LEFT);
    pushText(`Customer: ${receipt.customerName}\n`);
    if (receipt.tableLabel) pushText(`Mode: ${receipt.tableLabel}\n`);
    pushText(divider);

    for (const item of receipt.items) {
      const qtyStr = item.unitLabel ? `${item.quantity}${item.unitLabel}` : `${item.quantity}`;
      const label = `${qtyStr}x ${item.name}${item.variantName ? ` (${item.variantName})` : ''}`;
      const amt = formatRupees(Math.round(item.unitPricePaise * item.quantity), true);
      pushText(this.line(label, amt, cols));
    }

    pushText(divider);
    pushText(this.line('Subtotal', formatRupees(receipt.calc.subtotalPaise, true), cols));
    if (receipt.calc.discountPaise > 0) {
      pushText(this.line('Discount', `-${formatRupees(receipt.calc.discountPaise, true)}`, cols));
    }
    if (receipt.calc.taxPaise > 0) {
      for (const slab of receipt.calc.gstSlabs) {
        if (slab.gstPercent > 0) {
          pushText(
            this.line(
              `CGST+SGST (${slab.gstPercent}%)`,
              formatRupees(slab.totalTaxPaise, true),
              cols
            )
          );
        }
      }
    }

    bytes.push(...CMD_BOLD_ON);
    pushText(this.line('TOTAL', formatRupees(receipt.calc.grandTotalPaise), cols));
    bytes.push(...CMD_BOLD_OFF);

    if (receipt.calc.mrpSavingsPaise > 0) {
      bytes.push(...CMD_ALIGN_CENTER);
      pushText(`You Saved ${formatRupees(receipt.calc.mrpSavingsPaise)}!\n`);
      bytes.push(...CMD_ALIGN_LEFT);
    }

    const paySummary =
      receipt.paymentBreakdown.length > 1
        ? receipt.paymentBreakdown.map((p) => `${p.mode}:${Math.round(p.amountPaise / 100)}`).join(' ')
        : receipt.paymentMode;
    pushText(this.line('Paid via', paySummary, cols));
    if (receipt.changeReturnedPaise && receipt.changeReturnedPaise > 0) {
      pushText(this.line('Change', formatRupees(receipt.changeReturnedPaise, true), cols));
    }

    pushText(divider);
    bytes.push(...CMD_ALIGN_CENTER);
    pushText('Thank you for shopping!\n\n\n\n');
    bytes.push(...CMD_CUT_PAPER);

    return new Uint8Array(bytes);
  }

  /**
   * Attempts direct Bluetooth ESC/POS thermal printing via WebBluetooth.
   */
  async printViaBluetooth(receipt: CompletedWalkinReceipt, width: PrinterWidth): Promise<EscPosPrintResult> {
    if (!this.isBluetoothSupported) {
      return {
        ok: false,
        method: 'fallback',
        message: 'Bluetooth printing not supported in this browser — use Print dialog.',
      };
    }

    try {
      const device = await (navigator as any).bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLE_PRINTER_SERVICES,
      });
      const server = await device.gatt.connect();
      let targetChar: any = null;

      for (const uuid of BLE_PRINTER_SERVICES) {
        try {
          const service = await server.getPrimaryService(uuid);
          const chars = await service.getCharacteristics();
          targetChar = chars.find(
            (c: any) => c.properties?.write || c.properties?.writeWithoutResponse
          );
          if (targetChar) break;
        } catch {}
      }

      if (!targetChar) {
        return {
          ok: false,
          method: 'fallback',
          message: 'Paired device does not expose a writable ESC/POS service.',
        };
      }

      const payload = this.encodeReceipt(receipt, width);
      const chunkSize = 180;
      for (let i = 0; i < payload.length; i += chunkSize) {
        const chunk = payload.slice(i, i + chunkSize);
        if (targetChar.writeValueWithoutResponse) {
          await targetChar.writeValueWithoutResponse(chunk);
        } else {
          await targetChar.writeValue(chunk);
        }
      }

      return { ok: true, method: 'bluetooth', message: `Printed via Bluetooth (${device.name || 'Printer'})` };
    } catch (err: any) {
      return {
        ok: false,
        method: 'fallback',
        message: err?.message || 'Bluetooth print cancelled or failed.',
      };
    }
  }
}
