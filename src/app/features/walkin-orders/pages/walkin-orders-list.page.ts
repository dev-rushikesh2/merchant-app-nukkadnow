import {
  Component,
  signal,
  computed,
  ChangeDetectionStrategy,
  inject,
  OnInit,
  OnDestroy,
  ViewChild,
  ElementRef,
  HostListener,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { CatalogueApi } from '../../catalogue/data-access/catalogue.api';
import { OrderInboxApi } from '../../order-inbox/data-access/order-inbox.api';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';
import {
  CartLine,
  CompletedWalkinReceipt,
  DiscountType,
  HeldBill,
  OfflineOrderEntry,
  PaymentLeg,
  PaymentMode,
  PosMode,
  PosProduct,
  PosSettings,
  PosVariant,
  PrinterWidth,
} from '../models/pos.models';
import { PosAudioService } from '../services/pos-audio.service';
import { PosStorageService } from '../services/pos-storage.service';
import { PosCatalogDbService } from '../services/pos-catalog-db.service';
import { PosEscPosService } from '../services/pos-escpos.service';
import { PosVoiceService } from '../services/pos-voice.service';
import {
  buildQrImageUrl,
  buildUpiPaymentUri,
  buildWhatsAppBillUrl,
  calculatePosBill,
  formatRupees,
} from '../utils/pos-receipt.utils';
import { PosOpsModalComponent, PosOpsTab } from '../components/pos-ops-modal.component';
import { PosKhataPickerComponent, KhataCheckoutSelection } from '../components/pos-khata-picker.component';
import { PosKhataApi } from '../data-access/pos-khata.api';
import { KotStationGroup, PosKotPanelComponent } from '../components/pos-kot-panel.component';
import { PosIconComponent } from '../components/pos-icon.component';

@Component({
  selector: 'merchant-walkin-orders-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PosOpsModalComponent, PosKhataPickerComponent, PosKotPanelComponent, PosIconComponent],
  templateUrl: './walkin-orders-list.page.html',
  styleUrls: ['./walkin-orders-list.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WalkinOrdersPageComponent implements OnInit, OnDestroy {
  private readonly catalogueApi = inject(CatalogueApi);
  private readonly orderApi = inject(OrderInboxApi);
  private readonly audio = inject(PosAudioService);
  private readonly storage = inject(PosStorageService);
  private readonly khataApi = inject(PosKhataApi);
  private readonly catalogDb = inject(PosCatalogDbService);
  private readonly escPos = inject(PosEscPosService);
  private readonly voice = inject(PosVoiceService);
  readonly authStore = inject(MerchantAuthStore);
  readonly isListeningVoice = signal<boolean>(false);
  private sub = new Subscription();

  @ViewChild('searchInput') searchInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('scannerVideo') scannerVideoRef?: ElementRef<HTMLVideoElement>;

  private cameraStream: MediaStream | null = null;
  private scanLoopTimer: ReturnType<typeof setInterval> | null = null;
  private readonly onlineHandler = () => {
    void this.syncOfflineQueue();
  };

  // Expose utility helper to template
  readonly fmt = formatRupees;

  // Mobile View Switcher
  readonly activeMobileView = signal<'catalog' | 'ticket'>('catalog');

  // Settings (persisted per merchant tenant)
  readonly settings = signal<PosSettings>({
    mode: 'retail',
    taxInclusive: true,
    defaultGstPercent: 0,
    merchantUpiId: '',
    merchantGstin: '',
    printerWidth: '58mm',
    autoPrint: false,
    soundEnabled: true,
  });

  // Search & Category
  readonly searchQuery = signal<string>('');
  readonly activeCategory = signal<string>('All');

  // Customer & Table
  readonly isGuest = signal<boolean>(true);
  readonly custName = signal<string>('');
  readonly custPhone = signal<string>('');
  readonly custAddress = signal<string>('');
  readonly tableLabel = signal<string>('Takeaway');
  readonly posCustomers = signal<any[]>([]);
  readonly custSearchQuery = signal<string>('');
  readonly custDropdownOpen = signal<boolean>(false);
  readonly showInlineRegister = signal<boolean>(false);
  readonly regName = signal<string>('');
  readonly regPhone = signal<string>('');
  readonly regAddress = signal<string>('');
  readonly regLimit = signal<string>('5000');

  readonly selectedPosCustomerDuePaise = computed(() => {
    const name = this.custName().trim().toLowerCase();
    const phone = (this.custPhone() || '').replace(/\D/g, '');
    if (!name && !phone) return 0;
    const match = this.posCustomers().find((c) =>
      (phone && (c.phone || '').replace(/\D/g, '') === phone) ||
      (!phone && (c.name || '').trim().toLowerCase() === name)
    );
    return match ? Number(match.balancePaise || 0) : 0;
  });

  readonly filteredPosCustomers = computed(() => {
    const q = this.custSearchQuery().toLowerCase().trim();
    const list = this.posCustomers();
    if (!q) return list.slice(0, 6);
    return list.filter((c) =>
      (c.name || '').toLowerCase().includes(q) ||
      (c.phone || '').includes(q) ||
      (c.address || '').toLowerCase().includes(q)
    ).slice(0, 8);
  });

  // Discount
  readonly discountType = signal<DiscountType>('percent');
  readonly discountValue = signal<number>(0);

  // Payment
  readonly paymentMode = signal<PaymentMode>('UPI');
  readonly cashReceivedRupees = signal<number | null>(null);
  readonly splitLegs = signal<PaymentLeg[]>([
    { mode: 'Cash', amountPaise: 0 },
    { mode: 'UPI', amountPaise: 0 },
  ]);

  // Catalog & Cart
  readonly products = signal<PosProduct[]>([]);
  readonly salesCounts = signal<Record<string, number>>({});
  readonly isLoading = signal<boolean>(false);
  readonly cart = signal<CartLine[]>([]);

  // Held Bills & Offline Queue
  readonly heldBills = signal<HeldBill[]>([]);
  readonly offlineQueue = signal<OfflineOrderEntry[]>([]);
  readonly isSyncingOffline = signal<boolean>(false);

  // Modals
  readonly variantPickerProduct = signal<PosProduct | null>(null);
  readonly qtyEditorLine = signal<CartLine | null>(null);
  readonly qtyDraft = signal<string>('1');
  readonly worthRupeesDraft = signal<string>('');
  readonly noteDraft = signal<string>('');

  readonly quickAddOpen = signal<boolean>(false);
  readonly quickAddName = signal<string>('');
  readonly quickAddPrice = signal<string>('');
  readonly quickAddGst = signal<number>(0);

  readonly heldDrawerOpen = signal<boolean>(false);
  readonly settingsOpen = signal<boolean>(false);
  readonly checkoutOpen = signal<boolean>(false);
  readonly scannerOpen = signal<boolean>(false);
  readonly scannerManualCode = signal<string>('');
  readonly scannerStatus = signal<string>('');
  readonly cameraSupported = signal<boolean>(false);

  readonly receiptModal = signal<CompletedWalkinReceipt | null>(null);
  readonly opsModalOpen = signal<boolean>(false);
  readonly opsInitialTab = signal<PosOpsTab>('returns');
  readonly khataPickerOpen = signal<boolean>(false);
  readonly pendingKhataSelection = signal<KhataCheckoutSelection | null>(null);
  readonly lastKhataConfirmation = signal<{ summary: string; customerName: string; customerPhone: string; totalDuePaise: number } | null>(null);
  readonly showDiscountBar = signal<boolean>(false);
  readonly isSubmitting = signal<boolean>(false);
  readonly posToast = signal<string | null>(null);

  get activeTenantId(): string {
    return this.tenantId;
  }

  openOps(tab: PosOpsTab): void {
    this.opsInitialTab.set(tab);
    this.opsModalOpen.set(true);
  }

  onReprintFromOps(receipt: CompletedWalkinReceipt): void {
    this.opsModalOpen.set(false);
    this.receiptModal.set(receipt);
  }

  onOpsToast(msg: string): void {
    this.showToast(msg);
  }

  private get tenantId(): string {
    return this.authStore.activeMerchant()?.tenantId || 'default';
  }

  get shopName(): string {
    return this.authStore.activeMerchant()?.merchantName || 'NukkadNow Store';
  }

  ngOnInit(): void {
    this.loadTenantState();
    this.loadCatalogProducts();

    this.sub.add(
      this.authStore.tenantSwitched$.subscribe(() => {
        this.cart.set([]);
        this.activeCategory.set('All');
        this.searchQuery.set('');
        this.loadTenantState();
        this.loadCatalogProducts();
      })
    );

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onlineHandler);
      this.cameraSupported.set(
        typeof navigator !== 'undefined' &&
          !!navigator.mediaDevices?.getUserMedia &&
          typeof (window as any).BarcodeDetector === 'function'
      );
    }

    setTimeout(() => this.focusSearch(), 200);
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
    this.stopCameraScanner();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onlineHandler);
    }
  }

  private loadTenantState(): void {
    const tid = this.tenantId;
    this.settings.set(this.storage.getSettings(tid));
    this.heldBills.set(this.storage.getHeldBills(tid));
    this.offlineQueue.set(this.storage.getOfflineQueue(tid));
    this.salesCounts.set(this.storage.getSalesCounts(tid));
  }

  updateSetting<K extends keyof PosSettings>(key: K, value: PosSettings[K]): void {
    this.settings.update((s) => {
      const next = { ...s, [key]: value };
      this.storage.saveSettings(this.tenantId, next);
      return next;
    });
  }

  setPosMode(mode: PosMode): void {
    this.updateSetting('mode', mode);
    this.showToast(mode === 'retail' ? 'Switched to Retail / Kirana mode' : 'Switched to Food / Cafe KOT mode');
  }

  focusSearch(): void {
    try {
      this.searchInputRef?.nativeElement?.focus();
    } catch {}
  }

  // --- Keyboard Shortcuts for High-Speed Counter Billing ---
  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.scannerOpen()) {
        this.closeScanner();
      } else if (this.checkoutOpen()) {
        this.checkoutOpen.set(false);
      } else if (this.variantPickerProduct()) {
        this.variantPickerProduct.set(null);
      } else if (this.qtyEditorLine()) {
        this.qtyEditorLine.set(null);
      } else if (this.quickAddOpen()) {
        this.quickAddOpen.set(false);
      } else if (this.heldDrawerOpen()) {
        this.heldDrawerOpen.set(false);
      } else if (this.settingsOpen()) {
        this.settingsOpen.set(false);
      } else if (this.opsModalOpen()) {
        this.opsModalOpen.set(false);
      } else if (this.receiptModal()) {
        this.closeReceipt();
      }
      return;
    }

    if (event.key === 'F2') {
      event.preventDefault();
      this.focusSearch();
    } else if (event.key === 'F4') {
      event.preventDefault();
      if (this.cart().length > 0) this.holdCurrentBill();
      else this.heldDrawerOpen.set(true);
    } else if (event.key === 'F6') {
      event.preventDefault();
      this.openQuickAdd();
    } else if (event.key === 'F8') {
      event.preventDefault();
      if (this.cart().length > 0) this.openCheckout('Cash');
    } else if (event.key === 'F9') {
      event.preventDefault();
      if (this.cart().length > 0) this.openCheckout('UPI');
    } else if (event.key === 'F10') {
      event.preventDefault();
      if (this.receiptModal()) {
        this.printReceipt();
      } else if (this.checkoutOpen()) {
        this.completeWalkinOrder();
      } else if (this.cart().length > 0) {
        this.openCheckout(this.paymentMode());
      }
    }
  }

  // --- Catalog Loading (IndexedDB Instant Mirror + Live Sync) ---
  loadCatalogProducts(): void {
    const activeMerchant = this.authStore.activeMerchant();
    if (!activeMerchant) {
      this.products.set([]);
      this.isLoading.set(false);
      return;
    }

    const tid = this.tenantId;
    // Step 1: Hydrate instantly from IndexedDB mirror (< 30ms, works offline)
    void this.catalogDb.getCachedCatalog(tid).then((cached) => {
      if (cached && cached.length > 0 && this.products().length === 0) {
        this.products.set(cached);
        this.isLoading.set(false);
      }
    });

    if (this.products().length === 0) {
      this.isLoading.set(true);
    }

    // Step 2: Refresh from live backend & update IndexedDB snapshot
    this.catalogueApi.fetchProducts(activeMerchant.outletId).subscribe({
      next: (data) => {
        const defaultGst = this.settings().defaultGstPercent;
        const mapped: PosProduct[] = (data || []).map((p: any) => {
          const variants: PosVariant[] = (p.variants || []).map((v: any) => ({
            id: v.id,
            name: v.name || 'Standard',
            pricePaise: Number(v.pricePaise ?? p.pricePaise ?? 0),
            mrpPaise: v.compareAtPricePaise ? Number(v.compareAtPricePaise) : p.compareAtPricePaise ? Number(p.compareAtPricePaise) : undefined,
            stockCount: Number(v.stockCount ?? p.stockCount ?? 0),
            sku: v.sku,
            barcode: v.barcode,
          }));
          const primaryVar = variants[0];
          const pricePaise = primaryVar?.pricePaise ?? Number(p.pricePaise ?? 0);
          const mrpPaise = primaryVar?.mrpPaise ?? (p.compareAtPricePaise ? Number(p.compareAtPricePaise) : undefined);
          const name = p.title || p.name || 'Item';
          const isLoose = /\b(kg|gm|g|gram|litre|liter|ltr|loose)\b/i.test(`${name} ${primaryVar?.name || ''}`);

          return {
            id: p.id,
            name,
            emoji: this.getItemEmoji(name),
            imageUrl: p.imageUrl || undefined,
            category: p.category || 'General',
            pricePaise,
            mrpPaise,
            price: Math.round(pricePaise / 100),
            inStock: p.inStock !== false,
            stockCount: Number(p.stockCount ?? primaryVar?.stockCount ?? 0),
            gstPercent: typeof p.gstPercent === 'number' ? p.gstPercent : defaultGst,
            variants,
            isLooseWeight: isLoose,
            unitLabel: isLoose ? 'kg' : undefined,
          };
        });
        if (mapped.length > 0 || this.products().length === 0) {
          this.products.set(mapped);
        }
        if (mapped.length > 0) {
          void this.catalogDb.saveCatalogSnapshot(tid, mapped);
        }
        this.isLoading.set(false);
      },
      error: () => {
        // Keep IndexedDB cached products available when offline!
        this.isLoading.set(false);
      },
    });
  }

  private getItemEmoji(name: string): string {
    const n = (name || '').toLowerCase();
    if (n.includes('tea') || n.includes('chai') || n.includes('coffee')) return '☕';
    if (n.includes('milk') || n.includes('dairy') || n.includes('butter') || n.includes('paneer') || n.includes('curd') || n.includes('dahi')) return '🥛';
    if (n.includes('bread') || n.includes('bun') || n.includes('bakery') || n.includes('cake') || n.includes('biscuit')) return '🍞';
    if (n.includes('samosa') || n.includes('snack') || n.includes('chivda') || n.includes('bakarwadi') || n.includes('namkeen')) return '🥟';
    if (n.includes('rice') || n.includes('atta') || n.includes('dal') || n.includes('oil') || n.includes('sugar') || n.includes('wheat')) return '🌾';
    if (n.includes('barfi') || n.includes('sweet') || n.includes('laddoo') || n.includes('pedha')) return '🍰';
    if (n.includes('tomato') || n.includes('potato') || n.includes('sabji') || n.includes('vegetable')) return '🥦';
    if (n.includes('spinach') || n.includes('palak') || n.includes('coriander') || n.includes('kothimbir')) return '🥬';
    if (n.includes('onion') || n.includes('kanda')) return '🧅';
    if (n.includes('capsicum') || n.includes('shimla')) return '🫑';
    if (n.includes('ginger') || n.includes('adrak')) return '🫚';
    if (n.includes('chilli') || n.includes('mirchi')) return '🌶️';
    if (n.includes('mango') || n.includes('apple') || n.includes('banana') || n.includes('fruit')) return '🥭';
    if (n.includes('soap') || n.includes('shampoo') || n.includes('detergent')) return '🧴';
    if (n.includes('egg')) return '🥚';
    return '📦';
  }

  // --- Computed Categories, Favorites & Filtered Products ---
  readonly dynamicCategories = computed(() => {
    const set = new Set<string>();
    this.products().forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ['All', ...Array.from(set)];
  });

  readonly favoriteProducts = computed(() => {
    const counts = this.salesCounts();
    const list = this.products().filter((p) => p.inStock && (counts[p.id] || 0) > 0);
    return list.sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0)).slice(0, 8);
  });

  readonly filteredProducts = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const cat = this.activeCategory();
    let list = this.products();

    if (cat !== 'All') {
      list = list.filter((p) => p.category === cat);
    }
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.variants.some(
            (v) =>
              (v.barcode && v.barcode.toLowerCase().includes(q)) ||
              (v.sku && v.sku.toLowerCase().includes(q)) ||
              v.name.toLowerCase().includes(q)
          )
      );
    }
    return list;
  });

  // --- Bill Calculations (Integer Paise) ---
  readonly cartItemsCount = computed(() =>
    this.cart().reduce((sum, item) => sum + (item.isQuickAdd ? 1 : item.quantity >= 1 ? Math.round(item.quantity) : 1), 0)
  );

  readonly billCalc = computed(() =>
    calculatePosBill(this.cart(), this.discountType(), this.discountValue(), this.settings().taxInclusive)
  );

  readonly upiUri = computed(() => {
    const upiId = this.settings().merchantUpiId;
    if (!upiId) return '';
    return buildUpiPaymentUri(upiId, this.shopName, this.billCalc().grandTotalPaise, `POS-${Date.now().toString().slice(-4)}`);
  });

  readonly upiQrImageUrl = computed(() => {
    const uri = this.upiUri();
    return uri ? buildQrImageUrl(uri) : '';
  });

  readonly cashChangePaise = computed(() => {
    const tendered = Math.round((Number(this.cashReceivedRupees()) || 0) * 100);
    if (tendered <= 0) return 0;
    return tendered - this.billCalc().grandTotalPaise;
  });

  readonly splitTotalPaise = computed(() =>
    this.splitLegs().reduce((sum, leg) => sum + (Number(leg.amountPaise) || 0), 0)
  );

  readonly splitRemainingPaise = computed(() =>
    this.billCalc().grandTotalPaise - this.splitTotalPaise()
  );

  getCategoryBadge(cat: string): string {
    return cat;
  }

  setCategory(cat: string): void {
    this.activeCategory.set(cat);
  }

  setActiveMobileView(view: 'catalog' | 'ticket'): void {
    this.activeMobileView.set(view);
  }

  // --- Barcode Scan (HID USB / Bluetooth Scanner + Camera) ---
  onSearchEnter(): void {
    const q = this.searchQuery().trim();
    if (!q) return;
    if (this.tryAddByCode(q)) {
      this.searchQuery.set('');
      return;
    }
    const matches = this.filteredProducts();
    if (matches.length === 1) {
      this.onProductTap(matches[0]);
      this.searchQuery.set('');
      return;
    }
    this.audio.playErrorBuzz(this.settings().soundEnabled);
    this.showToast(`No exact barcode/SKU match for "${q}"`);
  }

  tryAddByCode(code: string): boolean {
    const clean = code.trim().toLowerCase();
    if (!clean) return false;

    for (const prod of this.products()) {
      const matchedVar = prod.variants.find(
        (v) =>
          (v.barcode && v.barcode.toLowerCase() === clean) ||
          (v.sku && v.sku.toLowerCase() === clean)
      );
      if (matchedVar) {
        this.addVariantToCart(prod, matchedVar);
        this.audio.playScanBeep(this.settings().soundEnabled);
        return true;
      }
      if (prod.id.toLowerCase() === clean) {
        this.onProductTap(prod);
        this.audio.playScanBeep(this.settings().soundEnabled);
        return true;
      }
    }
    return false;
  }

  openScanner(): void {
    this.scannerManualCode.set('');
    this.scannerStatus.set('');
    this.scannerOpen.set(true);
    if (this.cameraSupported()) {
      void this.startCameraScanner();
    } else {
      this.scannerStatus.set('Camera barcode detection unavailable on this browser. Type/scan with USB scanner below.');
    }
  }

  closeScanner(): void {
    this.stopCameraScanner();
    this.scannerOpen.set(false);
    this.focusSearch();
  }

  private async startCameraScanner(): Promise<void> {
    try {
      this.scannerStatus.set('Starting camera...');
      this.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      setTimeout(() => {
        const video = this.scannerVideoRef?.nativeElement;
        if (!video || !this.cameraStream) return;
        video.srcObject = this.cameraStream;
        void video.play().catch(() => {});
        this.scannerStatus.set('Point camera at product barcode...');

        const detector = new (window as any).BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'],
        });
        this.scanLoopTimer = setInterval(async () => {
          try {
            if (!video || video.readyState < 2) return;
            const barcodes = await detector.detect(video);
            if (barcodes && barcodes.length > 0) {
              const code = String(barcodes[0].rawValue || '').trim();
              if (code) {
                if (this.tryAddByCode(code)) {
                  this.scannerStatus.set(`Added barcode ${code}!`);
                  this.closeScanner();
                } else {
                  this.audio.playErrorBuzz(this.settings().soundEnabled);
                  this.scannerStatus.set(`Unknown barcode: ${code}`);
                  this.scannerManualCode.set(code);
                }
              }
            }
          } catch {}
        }, 350);
      }, 100);
    } catch {
      this.scannerStatus.set('Camera permission denied. Use manual input or USB scanner.');
    }
  }

  private stopCameraScanner(): void {
    if (this.scanLoopTimer) {
      clearInterval(this.scanLoopTimer);
      this.scanLoopTimer = null;
    }
    if (this.cameraStream) {
      this.cameraStream.getTracks().forEach((t) => t.stop());
      this.cameraStream = null;
    }
  }

  submitManualBarcode(): void {
    const code = this.scannerManualCode().trim();
    if (!code) return;
    if (this.tryAddByCode(code)) {
      this.closeScanner();
    } else {
      this.audio.playErrorBuzz(this.settings().soundEnabled);
      this.scannerStatus.set(`Barcode "${code}" not found in catalogue. Use Quick Add to bill instantly.`);
    }
  }

  // --- Cart Operations ---
  cartQtyForProduct(product: PosProduct): number {
    return this.cart()
      .filter((l) => l.productId === product.id)
      .reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  }

  decrementProductFromGrid(product: PosProduct, ev: Event): void {
    ev.stopPropagation();
    const lines = this.cart().filter((l) => l.productId === product.id);
    if (lines.length === 0) return;
    if (lines.length > 1) {
      this.setActiveMobileView('ticket');
      return;
    }
    this.updateQty(lines[0].key, -1);
  }

  incrementProductFromGrid(product: PosProduct, ev: Event): void {
    ev.stopPropagation();
    this.onProductTap(product);
  }

  quickConfirmBill(): void {
    if (this.cart().length === 0 || this.isSubmitting()) return;
    if (this.paymentMode() === 'Udhaar' && !this.pendingKhataSelection() && this.isGuest()) {
      this.khataPickerOpen.set(true);
      return;
    }
    this.completeWalkinOrder();
  }

  onProductTap(product: PosProduct): void {
    if (!product.inStock) {
      this.audio.playErrorBuzz(this.settings().soundEnabled);
      this.showToast(`"${product.name}" is marked out of stock!`);
      return;
    }
    if (product.variants.length > 1) {
      this.variantPickerProduct.set(product);
      return;
    }
    const singleVariant: PosVariant = product.variants[0] || {
      id: product.id,
      name: '',
      pricePaise: product.pricePaise,
      mrpPaise: product.mrpPaise,
      stockCount: product.stockCount,
    };
    this.addVariantToCart(product, singleVariant);
  }

  addVariantToCart(product: PosProduct, variant: PosVariant): void {
    const key = `${product.id}::${variant.id}`;
    this.cart.update((list) => {
      const existing = list.find((l) => l.key === key);
      if (existing) {
        return list.map((l) => (l.key === key ? { ...l, quantity: Number((l.quantity + 1).toFixed(3)) } : l));
      }
      const line: CartLine = {
        key,
        productId: product.id,
        variantId: variant.id,
        name: product.name,
        variantName: variant.name && variant.name !== 'Standard' ? variant.name : undefined,
        emoji: product.emoji,
        unitPricePaise: variant.pricePaise,
        mrpPaise: variant.mrpPaise,
        gstPercent: product.gstPercent,
        quantity: 1,
        unitLabel: product.unitLabel,
      };
      return [...list, line];
    });
    this.variantPickerProduct.set(null);
    this.audio.playScanBeep(this.settings().soundEnabled);
    this.showToast(`+ Added ${product.name}${variant.name && variant.name !== 'Standard' ? ` (${variant.name})` : ''}`);
  }

  updateQty(key: string, delta: number): void {
    this.cart.update((list) =>
      list
        .map((l) => {
          if (l.key !== key) return l;
          const next = Number((l.quantity + delta).toFixed(3));
          return next > 0 ? { ...l, quantity: next } : null;
        })
        .filter((l): l is CartLine => l !== null)
    );
  }

  removeFromCart(key: string): void {
    this.cart.update((list) => list.filter((l) => l.key !== key));
  }

  clearCart(): void {
    this.cart.set([]);
    this.discountValue.set(0);
    this.cashReceivedRupees.set(null);
  }

  // --- Quantity / Weight / ₹-Worth / Note Editor ---
  openQtyEditor(line: CartLine): void {
    this.qtyEditorLine.set(line);
    this.qtyDraft.set(String(line.quantity));
    this.worthRupeesDraft.set('');
    this.noteDraft.set(line.note || '');
  }

  applyWeightPreset(weightKg: number): void {
    this.qtyDraft.set(String(weightKg));
    this.worthRupeesDraft.set('');
  }

  applyWorthRupees(): void {
    const line = this.qtyEditorLine();
    const rupees = Number(this.worthRupeesDraft());
    if (!line || !rupees || rupees <= 0 || line.unitPricePaise <= 0) return;
    const calculatedQty = Number(((rupees * 100) / line.unitPricePaise).toFixed(3));
    this.qtyDraft.set(String(calculatedQty));
  }

  saveQtyEditor(): void {
    const line = this.qtyEditorLine();
    if (!line) return;
    const parsedQty = Math.max(0.01, Number(this.qtyDraft()) || 1);
    const note = this.noteDraft().trim();
    this.cart.update((list) =>
      list.map((l) => (l.key === line.key ? { ...l, quantity: parsedQty, note: note || undefined } : l))
    );
    this.qtyEditorLine.set(null);
  }

  // --- Smart Quick-Add (Unlisted Item) ---
  openQuickAdd(): void {
    this.quickAddName.set('');
    this.quickAddPrice.set('');
    this.quickAddGst.set(this.settings().defaultGstPercent);
    this.quickAddOpen.set(true);
  }

  addQuickItem(): void {
    const priceRupees = Number(this.quickAddPrice());
    if (!priceRupees || priceRupees <= 0) {
      this.showToast('Enter a valid price amount.');
      return;
    }
    const name = this.quickAddName().trim() || 'Loose / Quick Item';
    const key = `quick-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const line: CartLine = {
      key,
      productId: 'pos-item',
      variantId: 'pos-var',
      name,
      emoji: '⚡',
      unitPricePaise: Math.round(priceRupees * 100),
      gstPercent: Number(this.quickAddGst()) || 0,
      quantity: 1,
      isQuickAdd: true,
    };
    this.cart.update((list) => [...list, line]);
    this.quickAddOpen.set(false);
    this.audio.playScanBeep(this.settings().soundEnabled);
    this.showToast(`+ Added ${name} (₹${priceRupees})`);
  }

  // --- Hold / Park Bills ---
  holdCurrentBill(): void {
    if (this.cart().length === 0) {
      this.showToast('Cart is empty — nothing to hold.');
      return;
    }
    const bill: HeldBill = {
      id: `HOLD-${Date.now()}`,
      label: !this.isGuest() && this.custName().trim()
        ? this.custName().trim()
        : this.settings().mode === 'food' && this.tableLabel()
          ? this.tableLabel()
          : `Bill #${this.heldBills().length + 1}`,
      customerName: this.custName(),
      customerPhone: this.custPhone(),
      tableLabel: this.tableLabel(),
      items: [...this.cart()],
      discountType: this.discountType(),
      discountValue: this.discountValue(),
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      totalPaise: this.billCalc().grandTotalPaise,
    };
    this.heldBills.update((list) => {
      const next = [bill, ...list].slice(0, 10);
      this.storage.saveHeldBills(this.tenantId, next);
      return next;
    });
    this.clearCart();
    this.showToast(`Held "${bill.label}" — ready for next customer!`);
  }

  recallHeldBill(bill: HeldBill): void {
    if (this.cart().length > 0) {
      this.holdCurrentBill();
    }
    this.cart.set([...bill.items]);
    this.custName.set(bill.customerName);
    this.custPhone.set(bill.customerPhone);
    if (bill.customerName || bill.customerPhone) {
      this.isGuest.set(false);
    }
    this.tableLabel.set(bill.tableLabel || 'Takeaway');
    this.discountType.set(bill.discountType);
    this.discountValue.set(bill.discountValue);
    this.heldBills.update((list) => {
      const next = list.filter((b) => b.id !== bill.id);
      this.storage.saveHeldBills(this.tenantId, next);
      return next;
    });
    this.heldDrawerOpen.set(false);
    this.showToast(`Recalled "${bill.label}"`);
  }

  deleteHeldBill(id: string): void {
    this.heldBills.update((list) => {
      const next = list.filter((b) => b.id !== id);
      this.storage.saveHeldBills(this.tenantId, next);
      return next;
    });
  }

  // --- Discount ---
  setDiscountPercent(pct: number): void {
    this.discountType.set('percent');
    this.discountValue.set(pct);
  }

  // --- Checkout & Split Payments ---
  openCheckout(mode?: PaymentMode): void {
    if (this.cart().length === 0) {
      this.showToast('Please add items to ticket first!');
      return;
    }
    if (mode) {
      this.paymentMode.set(mode);
    }
    const totalPaise = this.billCalc().grandTotalPaise;
    if (this.paymentMode() === 'Cash' && !this.cashReceivedRupees()) {
      this.cashReceivedRupees.set(totalPaise / 100);
    }
    if (this.paymentMode() === 'Split') {
      const half = Math.round(totalPaise / 2 / 100) * 100;
      this.splitLegs.set([
        { mode: 'Cash', amountPaise: half },
        { mode: 'UPI', amountPaise: totalPaise - half },
      ]);
    }
    this.checkoutOpen.set(true);
  }

  selectPaymentMode(mode: PaymentMode): void {
    this.paymentMode.set(mode);
    const totalPaise = this.billCalc().grandTotalPaise;
    if (mode === 'Cash') {
      this.cashReceivedRupees.set(totalPaise / 100);
    } else if (mode === 'Split') {
      const half = Math.round(totalPaise / 2 / 100) * 100;
      this.splitLegs.set([
        { mode: 'Cash', amountPaise: half },
        { mode: 'UPI', amountPaise: totalPaise - half },
      ]);
    } else if (mode === 'Udhaar') {
      this.khataPickerOpen.set(true);
    }
  }

  onKhataCheckoutConfirmed(sel: KhataCheckoutSelection): void {
    this.khataPickerOpen.set(false);
    this.pendingKhataSelection.set(sel);
    this.isGuest.set(false);
    this.custName.set(sel.customer.name);
    this.custPhone.set(sel.customer.phone || '');

    if (sel.udhaarPaise === 0 && sel.paidNowPaise > 0) {
      this.paymentMode.set(sel.paidNowMode);
      if (sel.paidNowMode === 'Cash') {
        this.cashReceivedRupees.set(sel.paidNowPaise / 100);
      }
      this.showToast(`Full payment set via ${sel.paidNowMode} for ${sel.customer.name}`);
      return;
    }

    if (sel.paidNowPaise > 0 && sel.udhaarPaise > 0) {
      this.paymentMode.set('Split');
      this.splitLegs.set([
        { mode: sel.paidNowMode, amountPaise: sel.paidNowPaise },
        { mode: 'Udhaar', amountPaise: sel.udhaarPaise },
      ]);
    } else {
      this.paymentMode.set('Udhaar');
    }
    this.completeWalkinOrder();
  }

  sendKhataReceiptReminder(): void {
    const info = this.lastKhataConfirmation();
    if (!info) return;
    const url = `https://wa.me/${(info.customerPhone || '').replace(/\D/g, '') ? '91' + (info.customerPhone || '').replace(/\D/g, '').slice(-10) : ''}?text=${encodeURIComponent(info.summary)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  openCustomerTab(): void {
    this.isGuest.set(false);
    this.custDropdownOpen.set(true);
    this.loadPosCustomers();
  }

  loadPosCustomers(): void {
    this.posCustomers.set(this.storage.getKhataCustomers(this.tenantId));
    this.khataApi.listCustomers().subscribe({
      next: (res) => {
        if (res?.success && Array.isArray(res.customers)) {
          const localMap = new Map(this.storage.getKhataCustomers(this.tenantId).map((c) => [c.id, c]));
          const merged = res.customers.map((c) => ({
            id: c.id,
            name: c.name,
            phone: c.phone || '',
            address: (c as any).address || localMap.get(c.id)?.address || '',
            balancePaise: c.balancePaise || 0,
            creditLimitPaise: c.creditLimitPaise ?? 500000,
            updatedAt: c.updatedAt,
          }));
          this.posCustomers.set(merged);
          this.storage.saveKhataCustomers(this.tenantId, merged);
        }
      },
      error: () => {},
    });
  }

  selectPosCustomer(c: any): void {
    this.isGuest.set(false);
    this.custName.set(c.name || '');
    this.custPhone.set(c.phone || '');
    this.custAddress.set(c.address || '');
    this.custSearchQuery.set('');
    this.custDropdownOpen.set(false);
    this.showInlineRegister.set(false);
  }

  openInlineRegisterForm(): void {
    const q = this.custSearchQuery().trim() || this.custName().trim();
    if (/^\d+$/.test(q)) {
      this.regPhone.set(q.slice(0, 10));
      this.regName.set('');
    } else {
      this.regName.set(q);
      this.regPhone.set('');
    }
    this.regAddress.set('');
    this.regLimit.set('5000');
    this.showInlineRegister.set(true);
    this.custDropdownOpen.set(false);
  }

  saveInlineCustomer(): void {
    const name = this.regName().trim();
    if (!name) return;
    const phone = this.regPhone().trim();
    const address = this.regAddress().trim();
    const creditLimitPaise = Math.max(0, Math.round((Number(this.regLimit()) || 5000) * 100));
    const localId = `KH-${Date.now()}`;
    const newCust = {
      id: localId,
      name,
      phone,
      address,
      balancePaise: 0,
      creditLimitPaise,
      updatedAt: new Date().toISOString(),
    };
    const next = [newCust, ...this.storage.getKhataCustomers(this.tenantId)];
    this.storage.saveKhataCustomers(this.tenantId, next);
    this.posCustomers.set(next);
    this.selectPosCustomer(newCust);
    this.showToast(`Registered ${name}`);

    this.khataApi.upsertCustomer({ name, phone, address, creditLimitPaise }).subscribe({
      next: (res) => {
        if (res?.data?.id) {
          const synced = this.storage.getKhataCustomers(this.tenantId).map((c) =>
            c.id === localId ? { ...c, id: res.data.id, address: c.address || address } : c
          );
          this.storage.saveKhataCustomers(this.tenantId, synced);
          this.posCustomers.set(synced);
        }
      },
      error: () => {},
    });
  }

  clearSelectedPosCustomer(): void {
    this.custName.set('');
    this.custPhone.set('');
    this.custAddress.set('');
    this.custDropdownOpen.set(true);
  }

  setCashChip(rupees: number | 'exact'): void {
    this.cashReceivedRupees.set(rupees === 'exact' ? this.billCalc().grandTotalPaise / 100 : rupees);
  }

  updateSplitLegAmount(index: number, rupeesStr: string): void {
    const amountPaise = Math.max(0, Math.round((Number(rupeesStr) || 0) * 100));
    this.splitLegs.update((legs) => legs.map((l, i) => (i === index ? { ...l, amountPaise } : l)));
  }

  updateSplitLegMode(index: number, mode: 'UPI' | 'Cash' | 'Card' | 'Udhaar'): void {
    this.splitLegs.update((legs) => legs.map((l, i) => (i === index ? { ...l, mode } : l)));
  }

  fillRemainingSplit(index: number): void {
    const rem = this.splitRemainingPaise();
    if (rem <= 0) return;
    this.splitLegs.update((legs) =>
      legs.map((l, i) => (i === index ? { ...l, amountPaise: l.amountPaise + rem } : l))
    );
  }

  completeWalkinOrder(): void {
    if (this.isSubmitting() || this.cart().length === 0) return;

    const calc = this.billCalc();
    const mode = this.paymentMode();

    let paymentBreakdown: PaymentLeg[] = [];
    if (mode === 'Split') {
      if (this.splitRemainingPaise() !== 0) {
        this.showToast(`Split payments must equal ${formatRupees(calc.grandTotalPaise)}.`);
        return;
      }
      paymentBreakdown = this.splitLegs().filter((l) => l.amountPaise > 0);
    } else {
      paymentBreakdown = [{ mode, amountPaise: calc.grandTotalPaise }];
    }

    this.isSubmitting.set(true);
    const idempotencyKey = `pos-${this.tenantId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const customerName = this.isGuest() ? 'Walk-in Guest' : this.custName().trim() || 'Walk-in Customer';
    const customerPhone = this.isGuest() ? '' : this.custPhone().trim();
    const tableLabel = this.settings().mode === 'food' ? this.tableLabel() : undefined;
    const items = [...this.cart()];
    const cashReceivedPaise =
      mode === 'Cash' && this.cashReceivedRupees() !== null
        ? Math.round(Number(this.cashReceivedRupees()) * 100)
        : undefined;
    const changeReturnedPaise =
      cashReceivedPaise !== undefined && cashReceivedPaise > calc.grandTotalPaise
        ? cashReceivedPaise - calc.grandTotalPaise
        : undefined;

    const payload = {
      idempotencyKey,
      customerName,
      customerPhone,
      posMode: this.settings().mode,
      tableLabel,
      items: items.map((c) => ({
        productId: c.productId,
        variantId: c.variantId,
        title: c.variantName ? `${c.name} (${c.variantName})` : c.name,
        name: c.name,
        quantity: c.quantity,
        unitLabel: c.unitLabel,
        unitPricePaise: c.unitPricePaise,
        lineTotalPaise: Math.round(c.unitPricePaise * c.quantity),
        gstPercent: c.gstPercent,
        note: c.note,
      })),
      subtotalPaise: calc.subtotalPaise,
      discountPaise: calc.discountPaise,
      taxPaise: calc.taxPaise,
      roundOffPaise: calc.roundOffPaise,
      mrpSavingsPaise: calc.mrpSavingsPaise,
      totalAmountPaise: calc.grandTotalPaise,
      gstSummary: calc.gstSlabs,
      paymentMethod:
        mode === 'Split'
          ? paymentBreakdown.map((p) => `${p.mode}:${Math.round(p.amountPaise / 100)}`).join('+')
          : mode,
      paymentMode: mode,
      paymentBreakdown,
      cashReceivedPaise,
      changeReturnedPaise,
      fulfillmentType: 'WALK_IN',
      discount: Math.round(calc.discountPaise / 100),
      notes: tableLabel ? `${tableLabel} (${mode})` : `POS Counter (${mode})`,
    };

    const now = new Date();
    const baseReceipt: CompletedWalkinReceipt = {
      token: 'T-001',
      orderId: `LOCAL-${Date.now().toString().slice(-5)}`,
      shopName: this.shopName,
      shopGstin: this.settings().merchantGstin || undefined,
      customerName,
      customerPhone: customerPhone || undefined,
      tableLabel,
      posMode: this.settings().mode,
      items,
      calc,
      paymentMode: mode,
      paymentBreakdown,
      cashReceivedPaise,
      changeReturnedPaise,
      timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      dateLabel: now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      taxInclusive: this.settings().taxInclusive,
    };

    this.orderApi.createWalkinOrder(payload).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        const createdOrder = res?.data || res?.order || res;
        const meta = createdOrder?.events?.[0]?.metadata || {};
        const finalReceipt: CompletedWalkinReceipt = {
          ...baseReceipt,
          token: res?.token || meta.pickupToken || createdOrder?.orderNumber?.slice(-5) || 'T-001',
          orderId: createdOrder?.orderNumber || createdOrder?.id || baseReceipt.orderId,
          offlinePending: false,
        };
        this.finishCheckout(finalReceipt, items);
      },
      error: (err) => {
        this.isSubmitting.set(false);
        // Offline-first fallback: never stop billing when internet fluctuates!
        if (err?.status === 0 || err?.status >= 502) {
          const offlineReceipt: CompletedWalkinReceipt = {
            ...baseReceipt,
            token: `OFF-${String(this.offlineQueue().length + 1).padStart(2, '0')}`,
            offlinePending: true,
          };
          const entry: OfflineOrderEntry = {
            idempotencyKey,
            localRef: offlineReceipt.orderId,
            payload,
            receipt: offlineReceipt,
            createdAt: now.toISOString(),
            attempts: 0,
          };
          this.offlineQueue.update((q) => {
            const next = [...q, entry];
            this.storage.saveOfflineQueue(this.tenantId, next);
            return next;
          });
          this.finishCheckout(offlineReceipt, items);
          this.showToast('Offline: Bill saved locally & will auto-sync when online.');
        } else {
          this.audio.playErrorBuzz(this.settings().soundEnabled);
          this.showToast(err?.error?.message || 'Failed to record walk-in order');
        }
      },
    });
  }

  private finishCheckout(receipt: CompletedWalkinReceipt, soldItems: CartLine[]): void {
    this.storage.incrementSalesCounts(
      this.tenantId,
      soldItems.filter((i) => !i.isQuickAdd).map((i) => i.productId)
    );
    this.salesCounts.set(this.storage.getSalesCounts(this.tenantId));

    // Phase 4: Record recent bill for Returns/Reprint
    const existingSales = this.storage.getRecentSales(this.tenantId);
    this.storage.saveRecentSales(this.tenantId, [
      {
        orderId: receipt.orderId,
        token: receipt.token,
        customerName: receipt.customerName,
        customerPhone: receipt.customerPhone,
        grandTotalPaise: receipt.calc.grandTotalPaise,
        refundedPaise: 0,
        paymentMode: receipt.paymentMode,
        paymentBreakdown: receipt.paymentBreakdown,
        receipt,
        createdAt: new Date().toISOString(),
      },
      ...existingSales,
    ]);

    // Phase 4: Update active Shift X/Z-Report totals
    this.storage.recordSaleInActiveShift(this.tenantId, receipt.paymentBreakdown);

    // Phase 4: Auto-record EVERY registered customer POS transaction in Khata (paid + udhaar + date/time)
    const isRegisteredCustomer = !this.isGuest() && Boolean(receipt.customerName && receipt.customerName !== 'Walk-in Guest');
    const udhaarTotalPaise = receipt.paymentBreakdown
      .filter((leg) => leg.mode === 'Udhaar')
      .reduce((sum, leg) => sum + (Number(leg.amountPaise) || 0), 0);
    const paidLegs = receipt.paymentBreakdown.filter((leg) => leg.mode !== 'Udhaar' && leg.amountPaise > 0);

    if (isRegisteredCustomer || udhaarTotalPaise > 0) {
      const recorded = this.storage.recordKhataBillTransaction(
        this.tenantId,
        receipt.customerName,
        receipt.customerPhone,
        this.custAddress(),
        receipt.orderId,
        receipt.calc.grandTotalPaise,
        receipt.paymentBreakdown
      );
      if (recorded) {
        const { customer: savedCust, createdEntries } = recorded;
        this.posCustomers.set(this.storage.getKhataCustomers(this.tenantId));
        const totalDuePaise = savedCust.balancePaise;
        if (udhaarTotalPaise > 0) {
          const paidSummary = paidLegs.length
            ? paidLegs.map((l) => `${formatRupees(l.amountPaise, true)} ${l.mode}`).join(' + ') + ' + '
            : '';
          this.lastKhataConfirmation.set({
            summary: `${paidSummary}${formatRupees(udhaarTotalPaise, true)} added to ${receipt.customerName}'s Khata — Total Due: ${formatRupees(totalDuePaise, true)}`,
            customerName: receipt.customerName,
            customerPhone: receipt.customerPhone || '',
            totalDuePaise,
          });
        } else {
          this.lastKhataConfirmation.set({
            summary: `Auto-saved in ${receipt.customerName}'s Khata (Paid ${formatRupees(receipt.calc.grandTotalPaise, true)} · Due: ${formatRupees(Math.max(0, totalDuePaise), true)})`,
            customerName: receipt.customerName,
            customerPhone: receipt.customerPhone || '',
            totalDuePaise,
          });
        }

        const remoteId = this.pendingKhataSelection()?.customer?.id || savedCust.id;
        if (remoteId && !remoteId.startsWith('KH-')) {
          for (const ent of createdEntries) {
            this.khataApi.recordEntry(remoteId, {
              type: ent.type,
              amountPaise: ent.amountPaise,
              paymentMode: ent.paymentMode,
              billRef: ent.billRef,
              note: ent.note,
              idempotencyKey: ent.id,
            }).subscribe({ error: () => {} });
          }
        }
      }
    } else {
      this.lastKhataConfirmation.set(null);
    }
    this.pendingKhataSelection.set(null);

    this.checkoutOpen.set(false);
    this.receiptModal.set(receipt);
    this.clearCart();
    this.activeMobileView.set('catalog');
    this.audio.playCheckoutChime(this.settings().soundEnabled);

    if (this.settings().autoPrint) {
      setTimeout(() => this.printReceipt(), 250);
    }
  }

  // --- Offline Queue Auto-Sync ---
  async syncOfflineQueue(): Promise<void> {
    if (this.isSyncingOffline()) return;
    const queue = this.offlineQueue();
    if (queue.length === 0) return;

    this.isSyncingOffline.set(true);
    const remaining: OfflineOrderEntry[] = [];
    let syncedCount = 0;

    for (const entry of queue) {
      try {
        await new Promise<void>((resolve, reject) => {
          this.orderApi.createWalkinOrder(entry.payload).subscribe({
            next: () => resolve(),
            error: (err) => reject(err),
          });
        });
        syncedCount++;
      } catch (err: any) {
        remaining.push({
          ...entry,
          attempts: entry.attempts + 1,
          lastError: err?.error?.message || 'Network unavailable',
        });
      }
    }

    this.offlineQueue.set(remaining);
    this.storage.saveOfflineQueue(this.tenantId, remaining);
    this.isSyncingOffline.set(false);

    if (syncedCount > 0) {
      this.showToast(`Synced ${syncedCount} offline bill(s) to server!`);
    }
  }

  // --- Receipt Actions ---
  closeReceipt(): void {
    this.receiptModal.set(null);
    this.focusSearch();
  }

  printReceipt(): void {
    window.print();
  }

  shareWhatsApp(receipt: CompletedWalkinReceipt): void {
    const url = buildWhatsAppBillUrl(receipt);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async printBluetoothReceipt(receipt: CompletedWalkinReceipt): Promise<void> {
    const result = await this.escPos.printViaBluetooth(receipt, this.settings().printerWidth);
    if (result.ok) {
      this.showToast(result.message);
    } else {
      this.showToast(result.message);
      this.printReceipt();
    }
  }

  async startVoiceQuickAdd(): Promise<void> {
    if (this.isListeningVoice()) return;
    this.isListeningVoice.set(true);
    this.showToast('Listening... say e.g. "2 kilo aloo" or "ek dudh"');
    const result = await this.voice.listenAndParse(this.products(), 'en-IN');
    this.isListeningVoice.set(false);
    if (result.matchedProduct) {
      const prod = result.matchedProduct;
      const primaryVar: PosVariant = prod.variants[0] || {
        id: prod.id,
        name: '',
        pricePaise: prod.pricePaise,
        mrpPaise: prod.mrpPaise,
        stockCount: prod.stockCount,
      };
      this.addVariantToCart(prod, primaryVar);
      if (result.quantity !== 1) {
        const key = `${prod.id}::${primaryVar.id}`;
        this.cart.update((list) =>
          list.map((l) => (l.key === key ? { ...l, quantity: result.quantity } : l))
        );
      }
      this.showToast(`🎙️ Added ${result.quantity}x ${prod.name}`);
    } else {
      this.audio.playErrorBuzz(this.settings().soundEnabled);
      this.showToast(result.error || 'Could not match spoken item.');
    }
  }

  onDispatchKot(groups: KotStationGroup[]): void {
    const summary = groups.map((g) => `${g.station} (${g.items.length})`).join(', ');
    this.audio.playScanBeep(this.settings().soundEnabled);
    this.showToast(`🧾 KOT sent for ${this.tableLabel()}: ${summary}`);
  }

  private showToast(msg: string): void {
    this.posToast.set(msg);
    setTimeout(() => {
      if (this.posToast() === msg) this.posToast.set(null);
    }, 2800);
  }
}
