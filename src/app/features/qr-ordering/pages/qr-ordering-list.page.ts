import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { QrOrderingStore } from '../state/qr-ordering.store';
import { QrStandeeViewModel, QrStandeeType } from '../models/qr-ordering-view.model';
import { ButtonComponent, DialogComponent } from '@nukkadnow/ui';
import { downloadQrSvg, downloadStandeePosterPng } from '../utils/qr-svg-generator';

@Component({
  selector: 'merchant-qr-ordering-list-page',
  standalone: true,
  imports: [CommonModule, FormsModule, ButtonComponent, DialogComponent],
  templateUrl: './qr-ordering-list.page.html',
  styleUrls: ['./qr-ordering-list.page.scss'],
  providers: [QrOrderingStore],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class QrOrderingListPageComponent {
  readonly store = inject(QrOrderingStore);
  private sanitizer = inject(DomSanitizer);

  showBatchModal = false;
  showCreateModal = false;
  startTable = 3;
  endTable = 10;

  newLabel = '';
  newType: QrStandeeType = 'COUNTER';
  copiedStorefront = false;

  async copyStorefrontLink(): Promise<void> {
    const url = this.store.storefrontOrderUrl();
    if (!url) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        this.copiedStorefront = true;
        setTimeout(() => (this.copiedStorefront = false), 2000);
      }
    } catch {
      // Clipboard API may require secure focus
    }
  }

  async shareStorefrontLink(): Promise<void> {
    const url = this.store.storefrontOrderUrl();
    if (!url) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: this.store.merchantName() || 'NukkadNow Store',
          text: `Order directly from ${this.store.merchantName() || 'our store'} on NukkadNow`,
          url,
        });
        return;
      }
    } catch {
      // User cancelled share or unsupported
    }
    await this.copyStorefrontLink();
  }

  sanitizeSvg(svg: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(svg);
  }

  openBatchModal(): void {
    this.startTable = 3;
    this.endTable = 10;
    this.showBatchModal = true;
  }

  generateBatch(): void {
    if (this.startTable > 0 && this.endTable >= this.startTable) {
      this.store.addTableBatch(this.startTable, this.endTable);
    }
    this.showBatchModal = false;
  }

  openCreateModal(): void {
    this.newLabel = '';
    this.newType = 'COUNTER';
    this.showCreateModal = true;
  }

  createSingle(): void {
    if (!this.newLabel.trim()) return;
    this.store.addStandee(this.newLabel.trim(), this.newType);
    this.showCreateModal = false;
  }

  openPrintPreview(standee: QrStandeeViewModel): void {
    this.store.setPrintModal(standee);
  }

  closePrintPreview(): void {
    this.store.setPrintModal(null);
  }

  printStandee(): void {
    window.print();
  }

  async downloadPosterPng(standee: QrStandeeViewModel): Promise<void> {
    await downloadStandeePosterPng({
      shopName: this.store.merchantName(),
      locality: this.store.locality(),
      city: this.store.city(),
      label: standee.label,
      targetUrl: standee.targetUrl,
      sourceTag: standee.sourceTag
    });
  }

  downloadSvg(standee: QrStandeeViewModel): void {
    downloadQrSvg(`${this.store.merchantName()}-${standee.label}`, standee.targetUrl);
  }

  async copyOrderLink(standee: QrStandeeViewModel): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(standee.targetUrl);
      }
    } catch {
      // Clipboard API may require secure focus
    }
  }
}
