import {
  Component,
  OnInit,
  inject,
  signal,
  computed,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CatalogueApi } from '../data-access/catalogue.api';
import { CatalogueStore } from '../state/catalogue.store';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import { OutletSwitcherStore } from '../../../core/outlet-context/outlet-switcher.store';

interface EditableVariantRow {
  masterVariantId: string;
  name: string;
  unitLabel?: string;
  barcode?: string;
  selected: boolean;
  priceRupees: number;
  mrpRupees?: number;
  stock: number;
}

interface MasterTemplateRow {
  id: string;
  code: string;
  name: string;
  description?: string;
  storeTypes: string[];
  category: string;
  subCategory?: string;
  searchAliases: string[];
  emoji?: string;
  imageUrl?: string;
  alreadyInOutlet: boolean;
  selected: boolean;
  variants: EditableVariantRow[];
}

@Component({
  selector: 'merchant-master-catalog-setup-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="setup-viewport">
      <header class="setup-header">
        <div class="header-left">
          <a routerLink="/catalogue" class="back-link">← Back to Catalogue</a>
          <h1 class="setup-title">⚡ Quick Setup from Master Catalog</h1>
          <p class="setup-subtitle">
            Pick your store type pack, select regular products, set your selling prices, and seed your inventory in one click.
          </p>
        </div>
      </header>

      @if (errorMessage()) {
        <div class="alert-banner error" role="alert">⚠️ {{ errorMessage() }}</div>
      }
      @if (successMessage()) {
        <div class="alert-banner success" role="status">✅ {{ successMessage() }}</div>
      }

      <!-- Store Type Starter Pack Selector -->
      <section class="packs-strip" aria-label="Store type starter packs">
        <button
          type="button"
          class="pack-pill"
          [class.active]="selectedStoreType() === 'ALL'"
          (click)="selectStoreType('ALL')">
          <span class="pack-emoji">📦</span>
          <div class="pack-meta">
            <strong>All Packs</strong>
            <span>{{ totalCatalogCount() }} items</span>
          </div>
        </button>

        @for (pack of packs(); track pack.code) {
          <button
            type="button"
            class="pack-pill"
            [class.active]="selectedStoreType() === pack.code"
            (click)="selectStoreType(pack.code)">
            <span class="pack-emoji">{{ pack.emoji }}</span>
            <div class="pack-meta">
              <strong>{{ pack.label }}</strong>
              <span>{{ pack.count }} items</span>
            </div>
          </button>
        }
      </section>

      <!-- Search & Bulk Selection Controls -->
      <section class="toolbar-row">
        <div class="search-box">
          <input
            type="text"
            class="search-input"
            placeholder="Search Hindi/English name or barcode (e.g. aloo, tamatar, atta, doodh)..."
            [ngModel]="searchQuery()"
            (ngModelChange)="searchQuery.set($event)" />
        </div>

        <div class="bulk-actions">
          <button type="button" class="btn-secondary" (click)="selectAllVisible(true)">
            Select All Visible ({{ availableVisibleCount() }})
          </button>
          <button type="button" class="btn-ghost" (click)="selectAllVisible(false)">
            Clear Selection
          </button>
        </div>
      </section>

      <!-- Templates List -->
      @if (loading()) {
        <div class="loading-box">Loading Master Catalog starter packs...</div>
      } @else {
        <div class="templates-list">
          @for (item of visibleTemplates(); track item.id) {
            <article
              class="template-card"
              [class.selected]="item.selected && !item.alreadyInOutlet"
              [class.adopted]="item.alreadyInOutlet">
              <div class="template-head">
                <label class="select-wrap">
                  <input
                    type="checkbox"
                    [disabled]="item.alreadyInOutlet"
                    [ngModel]="item.selected"
                    (ngModelChange)="toggleItemSelection(item.id, $event)" />
                  @if (item.imageUrl) {
                    <img [src]="item.imageUrl" [alt]="item.name" class="item-thumb" loading="lazy" />
                  } @else {
                    <span class="item-emoji">{{ item.emoji || '📦' }}</span>
                  }
                  <div class="item-title-block">
                    <div class="title-line">
                      <strong>{{ item.name }}</strong>
                      @if (item.alreadyInOutlet) {
                        <span class="badge-added">✓ Already in Store</span>
                      }
                    </div>
                    <span class="item-cat">{{ item.category }} @if (item.subCategory) { · {{ item.subCategory }} }</span>
                  </div>
                </label>
              </div>

              @if (!item.alreadyInOutlet) {
                <div class="variants-table">
                  <div class="variants-hdr">
                    <span>Pack / Variant</span>
                    <span>Your Price (₹)</span>
                    <span>MRP (₹)</span>
                    <span>Opening Stock</span>
                  </div>
                  @for (v of item.variants; track v.masterVariantId) {
                    <div class="variant-row">
                      <label class="var-check">
                        <input
                          type="checkbox"
                          [ngModel]="v.selected"
                          (ngModelChange)="toggleVariantSelection(item.id, v.masterVariantId, $event)" />
                        <span>{{ v.name }}</span>
                      </label>

                      <div class="input-cell">
                        <span class="rupee-prefix">₹</span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          class="num-input"
                          [ngModel]="v.priceRupees"
                          (ngModelChange)="updateVariantField(item.id, v.masterVariantId, 'priceRupees', $event)" />
                      </div>

                      <div class="mrp-cell">
                        @if (v.mrpRupees) {
                          <span class="mrp-text">₹{{ v.mrpRupees }}</span>
                        } @else {
                          <span class="mrp-text muted">—</span>
                        }
                      </div>

                      <div class="input-cell">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          class="num-input stock-input"
                          [ngModel]="v.stock"
                          (ngModelChange)="updateVariantField(item.id, v.masterVariantId, 'stock', $event)" />
                      </div>
                    </div>
                  }
                </div>
              }
            </article>
          } @empty {
            <div class="empty-box">No master catalog templates matched "{{ searchQuery() }}".</div>
          }
        </div>
      }

      <!-- Sticky Bottom Action Bar -->
      <footer class="sticky-footer">
        <div class="selection-summary">
          <strong>{{ selectedSummary().productsCount }}</strong> products ·
          <strong>{{ selectedSummary().variantsCount }}</strong> variants selected
        </div>
        <button
          type="button"
          class="btn-adopt-primary"
          [disabled]="submitting() || selectedSummary().productsCount === 0"
          (click)="adoptSelected()">
          @if (submitting()) {
            <span>Adding to Store Inventory...</span>
          } @else {
            <span>⚡ Add {{ selectedSummary().productsCount }} Products to My Store</span>
          }
        </button>
      </footer>
    </div>
  `,
  styles: [`
    .setup-viewport {
      display: flex;
      flex-direction: column;
      gap: 18px;
      padding-bottom: 96px;
    }
    .back-link {
      display: inline-block;
      color: #6D28D9;
      font-weight: 700;
      font-size: 13px;
      text-decoration: none;
      margin-bottom: 6px;
    }
    .setup-title {
      margin: 0;
      font-size: clamp(20px, 3vw, 26px);
      font-weight: 800;
      color: #1E1B4B;
    }
    .setup-subtitle {
      margin: 4px 0 0;
      font-size: 13px;
      color: #64748B;
    }
    .alert-banner {
      padding: 12px 16px;
      border-radius: 12px;
      font-size: 13px;
      font-weight: 600;
      &.error { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; }
      &.success { background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; }
    }
    .packs-strip {
      display: flex;
      gap: 10px;
      overflow-x: auto;
      padding-bottom: 4px;
    }
    .pack-pill {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 14px;
      background: #FFFFFF;
      border: 1.5px solid #E2E8F0;
      border-radius: 14px;
      cursor: pointer;
      flex-shrink: 0;
      text-align: left;
      transition: all 0.15s;
      &.active {
        border-color: #6D28D9;
        background: #F5F3FF;
        box-shadow: 0 2px 10px rgba(109, 40, 217, 0.12);
      }
    }
    .pack-emoji { font-size: 22px; }
    .pack-meta {
      display: flex;
      flex-direction: column;
      strong { font-size: 13px; color: #1E293B; }
      span { font-size: 11px; color: #64748B; }
    }
    .toolbar-row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
    }
    .search-box { flex: 1; min-width: 240px; }
    .search-input {
      width: 100%;
      padding: 10px 14px;
      border: 1.5px solid #E2E8F0;
      border-radius: 10px;
      font-size: 13px;
      background: #FFFFFF;
    }
    .bulk-actions { display: flex; gap: 8px; }
    .btn-secondary {
      padding: 9px 14px;
      background: #EDE9FE;
      color: #5B21B6;
      border: none;
      border-radius: 10px;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
    }
    .btn-ghost {
      padding: 9px 12px;
      background: #F1F5F9;
      color: #475569;
      border: none;
      border-radius: 10px;
      font-weight: 600;
      font-size: 12px;
      cursor: pointer;
    }
    .templates-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .template-card {
      background: #FFFFFF;
      border: 1.5px solid #E2E8F0;
      border-radius: 14px;
      padding: 14px 16px;
      &.selected { border-color: #6D28D9; background: #FAF8FF; }
      &.adopted { opacity: 0.72; background: #F8FAFC; }
    }
    .select-wrap {
      display: flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
      input[type="checkbox"] { width: 18px; height: 18px; accent-color: #6D28D9; }
    }
    .item-emoji { font-size: 24px; }
    .item-thumb { width: 42px; height: 42px; border-radius: 10px; object-fit: cover; flex-shrink: 0; border: 1px solid #EDE9FE; background: #F8FAFC; }
    .item-title-block { display: flex; flex-direction: column; gap: 2px; }
    .title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; strong { font-size: 14px; color: #0F172A; } }
    .item-cat { font-size: 12px; color: #64748B; }
    .badge-added {
      padding: 2px 8px;
      background: #D1FAE5;
      color: #065F46;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
    }
    .variants-table {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px dashed #E2E8F0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .variants-hdr, .variant-row {
      display: grid;
      grid-template-columns: 1.5fr 1fr 0.7fr 0.9fr;
      gap: 10px;
      align-items: center;
    }
    .variants-hdr {
      font-size: 11px;
      font-weight: 700;
      color: #64748B;
      text-transform: uppercase;
    }
    .var-check {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: #334155;
      input[type="checkbox"] { width: 15px; height: 15px; accent-color: #6D28D9; }
    }
    .input-cell {
      display: flex;
      align-items: center;
      border: 1px solid #CBD5E1;
      border-radius: 8px;
      background: #FFFFFF;
      padding: 0 8px;
    }
    .rupee-prefix { font-size: 12px; color: #64748B; font-weight: 700; margin-right: 4px; }
    .num-input {
      width: 100%;
      border: none;
      outline: none;
      padding: 6px 0;
      font-size: 13px;
      font-weight: 700;
      color: #0F172A;
      background: transparent;
    }
    .mrp-text { font-size: 12px; color: #64748B; text-decoration: line-through; &.muted { text-decoration: none; } }
    .sticky-footer {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      z-index: 40;
      background: #FFFFFF;
      border-top: 1px solid #E2E8F0;
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 -4px 20px rgba(15, 23, 42, 0.08);
    }
    .selection-summary { font-size: 13px; color: #334155; }
    .btn-adopt-primary {
      padding: 11px 22px;
      background: #6D28D9;
      color: #FFFFFF;
      border: none;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      &:disabled { opacity: 0.5; cursor: not-allowed; }
    }
    .loading-box, .empty-box {
      padding: 40px 20px;
      text-align: center;
      background: #FFFFFF;
      border-radius: 14px;
      border: 1px solid #E2E8F0;
      color: #64748B;
      font-size: 14px;
    }
    @media (max-width: 640px) {
      .variants-hdr, .variant-row {
        grid-template-columns: 1.3fr 1fr 0.6fr 0.8fr;
        gap: 6px;
      }
    }
  `],
})
export class MasterCatalogSetupPageComponent implements OnInit {
  private readonly api = inject(CatalogueApi);
  private readonly store = inject(CatalogueStore);
  private readonly authStore = inject(MerchantAuthStore);
  private readonly outletStore = inject(OutletSwitcherStore);
  private readonly router = inject(Router);

  readonly loading = signal<boolean>(true);
  readonly submitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly packs = signal<Array<{ code: string; label: string; emoji: string; description: string; count: number }>>([]);
  readonly templates = signal<MasterTemplateRow[]>([]);
  readonly selectedStoreType = signal<string>('ALL');
  readonly searchQuery = signal<string>('');

  readonly totalCatalogCount = computed(() => this.templates().length);

  readonly visibleTemplates = computed(() => {
    const st = this.selectedStoreType();
    const q = this.searchQuery().trim().toLowerCase();
    return this.templates().filter((t) => {
      if (st !== 'ALL' && !t.storeTypes.includes(st)) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.subCategory || '').toLowerCase().includes(q) ||
        t.searchAliases.some((a) => a.toLowerCase().includes(q)) ||
        t.variants.some((v) => (v.barcode || '').toLowerCase().includes(q))
      );
    });
  });

  readonly availableVisibleCount = computed(
    () => this.visibleTemplates().filter((t) => !t.alreadyInOutlet).length
  );

  readonly selectedSummary = computed(() => {
    let productsCount = 0;
    let variantsCount = 0;
    for (const t of this.templates()) {
      if (t.alreadyInOutlet || !t.selected) continue;
      const activeVars = t.variants.filter((v) => v.selected);
      if (activeVars.length > 0) {
        productsCount++;
        variantsCount += activeVars.length;
      }
    }
    return { productsCount, variantsCount };
  });

  ngOnInit(): void {
    // Auto-detect recommended pack from merchant category/name if available
    const activeMerchant: any = this.authStore.activeMerchant();
    const hint = `${activeMerchant?.category || ''} ${activeMerchant?.merchantName || ''}`.toLowerCase();
    if (hint.includes('sabji') || hint.includes('veg') || hint.includes('fruit')) {
      this.selectedStoreType.set('SABJI_MANDI');
    } else if (hint.includes('dairy') || hint.includes('milk') || hint.includes('bakery')) {
      this.selectedStoreType.set('DAIRY_BAKERY');
    } else if (hint.includes('snack') || hint.includes('home') || hint.includes('chivda')) {
      this.selectedStoreType.set('SNACKS_HOME_CHEF');
    } else if (hint.includes('grocery') || hint.includes('kirana') || hint.includes('general')) {
      this.selectedStoreType.set('GENERAL_STORE');
    }

    this.loadMasterCatalog();
  }

  private resolveOutletId(): string {
    return this.outletStore.activeOutletId() || this.authStore.activeMerchant()?.outletId || '';
  }

  loadMasterCatalog(): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.api.fetchMasterCatalog({ outletId: this.resolveOutletId() }).subscribe({
      next: (res) => {
        this.packs.set(res.packs || []);
        const rows: MasterTemplateRow[] = (res.items || []).map((t: any) => ({
          id: t.id,
          code: t.code,
          name: t.name,
          description: t.description,
          storeTypes: t.storeTypes || [],
          category: t.category,
          subCategory: t.subCategory,
          searchAliases: t.searchAliases || [],
          emoji: t.emoji,
          imageUrl: t.imageUrl,
          alreadyInOutlet: Boolean(t.alreadyInOutlet),
          selected: false,
          variants: (t.variants || []).map((v: any) => ({
            masterVariantId: v.id,
            name: v.name,
            unitLabel: v.unitLabel,
            barcode: v.barcode,
            selected: true,
            priceRupees: Math.max(1, Math.round((v.suggestedPricePaise || 1000) / 100)),
            mrpRupees: v.mrpPaise ? Math.round(v.mrpPaise / 100) : undefined,
            stock: v.defaultStock ?? 25,
          })),
        }));
        this.templates.set(rows);
        this.loading.set(false);
      },
      error: (err) => {
        this.errorMessage.set(err?.error?.message || 'Could not load Master Catalog templates.');
        this.loading.set(false);
      },
    });
  }

  selectStoreType(code: string): void {
    this.selectedStoreType.set(code);
  }

  toggleItemSelection(templateId: string, checked: boolean): void {
    this.templates.update((list) =>
      list.map((t) => (t.id === templateId && !t.alreadyInOutlet ? { ...t, selected: checked } : t))
    );
  }

  selectAllVisible(checked: boolean): void {
    const visibleIds = new Set(this.visibleTemplates().filter((t) => !t.alreadyInOutlet).map((t) => t.id));
    this.templates.update((list) =>
      list.map((t) => (visibleIds.has(t.id) ? { ...t, selected: checked } : t))
    );
  }

  toggleVariantSelection(templateId: string, masterVariantId: string, checked: boolean): void {
    this.templates.update((list) =>
      list.map((t) => {
        if (t.id !== templateId) return t;
        const variants = t.variants.map((v) =>
          v.masterVariantId === masterVariantId ? { ...v, selected: checked } : v
        );
        const anySelected = variants.some((v) => v.selected);
        return { ...t, variants, selected: anySelected ? t.selected : false };
      })
    );
  }

  updateVariantField(
    templateId: string,
    masterVariantId: string,
    field: 'priceRupees' | 'stock',
    value: any
  ): void {
    const num = Math.max(field === 'priceRupees' ? 1 : 0, Number(value) || 0);
    this.templates.update((list) =>
      list.map((t) => {
        if (t.id !== templateId) return t;
        return {
          ...t,
          variants: t.variants.map((v) =>
            v.masterVariantId === masterVariantId ? { ...v, [field]: num } : v
          ),
        };
      })
    );
  }

  adoptSelected(): void {
    const payloadItems = this.templates()
      .filter((t) => t.selected && !t.alreadyInOutlet)
      .map((t) => ({
        masterProductId: t.id,
        isAvailable: true,
        variants: t.variants
          .filter((v) => v.selected)
          .map((v) => ({
            masterVariantId: v.masterVariantId,
            pricePaise: Math.round(v.priceRupees * 100),
            compareAtPricePaise: v.mrpRupees ? Math.round(v.mrpRupees * 100) : undefined,
            initialStock: Math.max(0, Math.round(v.stock)),
          })),
      }))
      .filter((item) => item.variants.length > 0);

    if (payloadItems.length === 0) return;

    this.submitting.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    const outletId = this.resolveOutletId();
    this.api.adoptMasterCatalog({ outletId: outletId || undefined, items: payloadItems }).subscribe({
      next: (res) => {
        this.submitting.set(false);
        this.successMessage.set(
          `Added ${res.adoptedCount} products to your store! (${res.skippedCount} already existed).`
        );
        this.store.loadProducts(outletId || 'outlet-main');
        setTimeout(() => {
          void this.router.navigate(['/catalogue']);
        }, 900);
      },
      error: (err) => {
        this.submitting.set(false);
        this.errorMessage.set(
          err?.error?.message || 'Failed to add selected products. Check selling prices and try again.'
        );
      },
    });
  }
}
