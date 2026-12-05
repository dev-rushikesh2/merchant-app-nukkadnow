import {
  Component,
  ChangeDetectionStrategy,
  input,
  output,
  signal,
  effect,
  viewChild,
  ElementRef,
  AfterViewInit,
  OnDestroy,
  PLATFORM_ID,
  inject,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClientAdapter } from '@nukkadnow/api-client';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import * as L from 'leaflet';
import { GeolocationDetectError, GeolocationService } from '../../../core/location/geolocation.service';

export interface ResolvedShopAddress {
  lat: number;
  lng: number;
  locality: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  fullAddress: string;
  explicit?: boolean;
}

@Component({
  selector: 'merchant-map-picker-preview',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="map-wrapper" role="region" aria-label="Interactive Store Location Map">
      <!-- Leaflet Map Container -->
      <div #mapContainer class="leaflet-map-host"></div>

      <!-- Floating Search Bar Overlay -->
      <div class="map-search-overlay">
        <div class="search-pill">
          <span class="search-lens">🔍</span>
          <input
            type="text"
            class="map-search-input"
            placeholder="Search shop street, colony, city or pincode..."
            [ngModel]="searchQuery()"
            (ngModelChange)="onSearchInput($event)" />
          @if (searchQuery()) {
            <button type="button" class="clear-btn" (click)="clearSearch()" aria-label="Clear search">✕</button>
          }
        </div>
        @if (searchResults().length > 0) {
          <div class="search-dropdown">
            @for (item of searchResults(); track item.id) {
              <button type="button" class="dropdown-row" (click)="selectSearchResult(item)">
                <span>📍</span>
                <div class="drop-text">
                  <strong>{{ item.name }}</strong>
                  <small>{{ item.distance }}</small>
                </div>
              </button>
            }
          </div>
        }
      </div>

      <!-- Swiggy-Style Fixed Center Teardrop Pin -->
      <div class="swiggy-center-pin" [class.lifting]="isMapMoving()" aria-hidden="true">
        <div class="pin-tooltip">
          {{ homeBusinessPrivacy() ? '🛡️ Approx. ~500m Zone' : (isMapMoving() ? 'Move map to adjust pin' : 'Shop doorstep pin') }}
        </div>
        <div class="teardrop-head" [class.privacy]="homeBusinessPrivacy()">
          <div class="teardrop-inner-dot"></div>
        </div>
        <div class="pin-ground-shadow"></div>
      </div>

      <!-- Floating Controls Top-Right -->
      <div class="map-overlay-controls">
        <button
          type="button"
          class="map-control-btn gps-pill-btn"
          (click)="triggerLocate(false)"
          [title]="'Detect Real Shop GPS Location'"
          aria-label="Detect current GPS location">
          <span>{{ isLocating() ? '⏳' : '🎯' }}</span>
          <span>{{ isLocating() ? 'Locating...' : 'Use Shop GPS' }}</span>
        </button>

        <div class="zoom-btn-group">
          <button type="button" class="map-control-btn" (click)="zoomIn()" title="Zoom In" aria-label="Zoom in">+</button>
          <button type="button" class="map-control-btn" (click)="zoomOut()" title="Zoom Out" aria-label="Zoom out">−</button>
        </div>
      </div>

      <!-- Bottom Coordinate / Resolved Address Strip -->
      <div class="map-bottom-strip" [class.privacy-active]="homeBusinessPrivacy()">
        @if (homeBusinessPrivacy()) {
          <div class="strip-privacy-indicator">
            <span class="shield-icon">🛡️</span>
            <div class="strip-text">
              <span class="badge-title">Home Privacy Mode Active · {{ resolvedSummary() }}</span>
              <span class="badge-sub">Customers only see approximate ~500m zone. Exact street hidden.</span>
            </div>
          </div>
        } @else {
          <div class="strip-coords-indicator">
            <span class="pin-icon">📍</span>
            <div class="strip-text">
              <span class="badge-title">{{ shopName() || 'My Shop' }} · {{ resolvedSummary() }}</span>
              <span class="badge-sub">
                @if (hasValidCoords()) {
                  {{ currentLat().toFixed(5) }}° N, {{ currentLng().toFixed(5) }}° E · Move map to fine-tune pin
                } @else {
                  Tap "Use Shop GPS" or search your street above to auto-fill address
                }
              </span>
            </div>
          </div>
        }
      </div>

      <!-- Toast Feedback -->
      @if (locateToast()) {
        <div class="locate-toast" role="status">
          {{ locateToast() }}
        </div>
      }
    </div>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
    }

    .map-wrapper {
      width: 100%;
      height: 330px;
      border-radius: 16px;
      overflow: hidden;
      position: relative;
      border: 1px solid #E2E8F0;
      background: #E2E8F0;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
    }

    .leaflet-map-host {
      width: 100%;
      height: 100%;
      z-index: 1;
    }

    .map-search-overlay {
      position: absolute;
      top: 10px;
      left: 10px;
      right: 138px;
      z-index: 450;
    }

    .search-pill {
      display: flex;
      align-items: center;
      gap: 6px;
      background: #FFFFFF;
      border: 1px solid #CBD5E1;
      border-radius: 10px;
      padding: 4px 10px;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.12);
    }

    .search-lens { font-size: 13px; }

    .map-search-input {
      flex: 1;
      border: none;
      outline: none;
      font-size: 12.5px;
      color: #0F172A;
      background: transparent;
      padding: 4px 0;
      min-width: 0;
    }

    .clear-btn {
      border: none;
      background: #F1F5F9;
      border-radius: 50%;
      width: 20px;
      height: 20px;
      font-size: 11px;
      cursor: pointer;
    }

    .search-dropdown {
      margin-top: 4px;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.14);
      max-height: 170px;
      overflow-y: auto;
    }

    .dropdown-row {
      width: 100%;
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 8px 10px;
      border: none;
      border-bottom: 1px solid #F1F5F9;
      background: #FFFFFF;
      text-align: left;
      cursor: pointer;

      &:hover { background: #FFF7ED; }
      &:last-child { border-bottom: none; }

      .drop-text {
        display: flex;
        flex-direction: column;
        strong { font-size: 12.5px; color: #0F172A; }
        small { font-size: 11px; color: #64748B; }
      }
    }

    .swiggy-center-pin {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -100%);
      z-index: 410;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      align-items: center;
      transition: transform 150ms ease;

      &.lifting {
        transform: translate(-50%, -118%) scale(1.06);
        .pin-ground-shadow { transform: scale(0.7); opacity: 0.35; }
      }
    }

    .pin-tooltip {
      background: #1e293b;
      color: #ffffff;
      font-size: 10.5px;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 7px;
      white-space: nowrap;
      margin-bottom: 4px;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.25);
    }

    .teardrop-head {
      width: 30px;
      height: 30px;
      background: #fc8019;
      border-radius: 50% 50% 50% 0;
      transform: rotate(-45deg);
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 5px 12px rgba(252, 128, 25, 0.45);
      border: 2.5px solid #ffffff;

      &.privacy { background: #C2410C; }
    }

    .teardrop-inner-dot {
      width: 10px;
      height: 10px;
      background: #ffffff;
      border-radius: 50%;
      transform: rotate(45deg);
    }

    .pin-ground-shadow {
      width: 11px;
      height: 4px;
      background: rgba(15, 23, 42, 0.45);
      border-radius: 50%;
      margin-top: 3px;
      transition: transform 150ms ease, opacity 150ms ease;
    }

    .map-overlay-controls {
      position: absolute;
      top: 10px;
      right: 10px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
      z-index: 400;
    }

    .map-control-btn {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: #FFFFFF;
      border: 1px solid #CBD5E1;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: 16px;
      font-weight: 700;
      color: #1E293B;

      &:hover { background: #F8FAFC; }
    }

    .gps-pill-btn {
      width: auto;
      padding: 0 10px;
      gap: 5px;
      font-size: 11.5px;
      font-weight: 800;
      color: #EA580C;
      border-color: #FED7AA;
      background: #FFF7ED;
      &:hover { background: #FFEDD5; }
    }

    .zoom-btn-group {
      display: flex;
      flex-direction: column;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid #CBD5E1;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);

      .map-control-btn {
        border: none;
        border-radius: 0;
        box-shadow: none;
        &:first-child { border-bottom: 1px solid #E2E8F0; }
      }
    }

    .map-bottom-strip {
      position: absolute;
      bottom: 10px;
      left: 10px;
      right: 10px;
      z-index: 400;
      background: rgba(255, 255, 255, 0.96);
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 8px 12px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
    }

    .strip-privacy-indicator,
    .strip-coords-indicator {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .strip-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    .badge-title {
      font-size: 12px;
      font-weight: 800;
      color: #0F172A;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .badge-sub {
      font-size: 10.5px;
      color: #64748B;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .locate-toast {
      position: absolute;
      top: 52px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 500;
      background: #0F172A;
      color: #FFFFFF;
      padding: 6px 12px;
      border-radius: 9999px;
      font-size: 11.5px;
      font-weight: 700;
      white-space: nowrap;
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapPickerPreviewComponent implements AfterViewInit, OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly http = inject(HttpClientAdapter);
  private readonly geolocation = inject(GeolocationService);
  readonly mapContainerRef = viewChild<ElementRef<HTMLDivElement>>('mapContainer');

  shopName = input<string>('My Shop');
  locality = input<string>('');
  city = input<string>('');
  coordinates = input<{ lat: number; lng: number } | null>(null);
  homeBusinessPrivacy = input<boolean>(false);

  locationChange = output<{ lat: number; lng: number }>();
  addressResolved = output<ResolvedShopAddress>();

  readonly currentLat = signal<number>(0);
  readonly currentLng = signal<number>(0);
  readonly hasValidCoords = signal<boolean>(false);
  readonly isMapMoving = signal<boolean>(false);
  readonly isLocating = signal<boolean>(false);
  readonly locateToast = signal<string | null>(null);
  readonly searchQuery = signal<string>('');
  readonly searchResults = signal<any[]>([]);
  readonly resolvedSummary = signal<string>('Pin shop location');

  private map?: L.Map;
  private privacyCircle?: L.Circle;
  private searchDebounce: ReturnType<typeof setTimeout> | null = null;
  private reverseDebounce: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      const coords = this.coordinates();
      if (
        coords &&
        Math.abs(coords.lat) > 0.1 &&
        (Math.abs(coords.lat - this.currentLat()) > 0.00001 ||
          Math.abs(coords.lng - this.currentLng()) > 0.00001)
      ) {
        queueMicrotask(() => {
          this.currentLat.set(coords.lat);
          this.currentLng.set(coords.lng);
          this.hasValidCoords.set(true);
          this.updateMapView(coords.lat, coords.lng, 16);
        });
      }
    });

    effect(() => {
      const isPrivacy = this.homeBusinessPrivacy();
      queueMicrotask(() => this.refreshPrivacyLayer(isPrivacy));
    });

    effect(() => {
      const loc = this.locality();
      const ct = this.city();
      const combined = [loc, ct].filter(Boolean).join(', ');
      if (combined) {
        queueMicrotask(() => this.resolvedSummary.set(combined));
      }
    });
  }

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const el = this.mapContainerRef()?.nativeElement;
    if (!el) return;

    const coords = this.coordinates();
    const hasInitial = Boolean(coords && Math.abs(coords.lat) > 0.1 && Math.abs(coords.lng) > 0.1);
    const initialLat = hasInitial ? coords!.lat : 20.5937;
    const initialLng = hasInitial ? coords!.lng : 78.9629;

    if (hasInitial) {
      this.currentLat.set(initialLat);
      this.currentLng.set(initialLng);
      this.hasValidCoords.set(true);
    }

    this.map = L.map(el, {
      center: [initialLat, initialLng],
      zoom: hasInitial ? 16 : 5,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(this.map);

    L.control.attribution({ position: 'bottomright', prefix: 'OSM' }).addTo(this.map);

    this.map.on('movestart', () => {
      this.isMapMoving.set(true);
    });

    this.map.on('moveend', () => {
      this.isMapMoving.set(false);
      if (!this.map) return;
      if (this.map.getZoom() <= 6 && !this.hasValidCoords()) return;
      const center = this.map.getCenter();
      if (this.reverseDebounce) clearTimeout(this.reverseDebounce);
      this.reverseDebounce = setTimeout(() => {
        this.onPinMoved(center.lat, center.lng, true, true);
      }, 220);
    });

    this.map.on('click', (e: L.LeafletMouseEvent) => {
      this.hasValidCoords.set(true);
      this.map?.flyTo([e.latlng.lat, e.latlng.lng], Math.max(this.map.getZoom(), 16), { duration: 0.35 });
    });

    this.refreshPrivacyLayer(this.homeBusinessPrivacy());

    if (!hasInitial) {
      // Automatically detect shop GPS instead of pinning a hardcoded default city
      void this.triggerLocate(true);
    }

    setTimeout(() => {
      this.map?.invalidateSize();
    }, 250);
  }

  ngOnDestroy(): void {
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    if (this.reverseDebounce) clearTimeout(this.reverseDebounce);
    if (this.map) {
      this.map.remove();
      this.map = undefined;
    }
  }

  onSearchInput(val: string): void {
    this.searchQuery.set(val);
    if (!val.trim()) {
      this.searchResults.set([]);
      return;
    }
    if (this.searchDebounce) clearTimeout(this.searchDebounce);
    this.searchDebounce = setTimeout(() => {
      const params: Record<string, string> = { q: val.trim() };
      if (this.hasValidCoords()) {
        params['lat'] = String(this.currentLat());
        params['lng'] = String(this.currentLng());
      }
      this.http
        .get<any>('/api/v1/merchant/locations/areas', params)
        .pipe(catchError(() => of(null)))
        .subscribe((res) => {
          const items = Array.isArray(res?.data) ? res.data : [];
          this.searchResults.set(items.slice(0, 5));
        });
    }, 280);
  }

  clearSearch(): void {
    this.searchQuery.set('');
    this.searchResults.set([]);
  }

  selectSearchResult(item: any): void {
    this.clearSearch();
    const lat = Number(item.latitude);
    const lng = Number(item.longitude);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return;

    this.hasValidCoords.set(true);
    this.map?.flyTo([lat, lng], 17, { duration: 0.65 });
    this.onPinMoved(lat, lng, true, true);
  }

  zoomIn(): void {
    this.map?.zoomIn();
  }

  zoomOut(): void {
    this.map?.zoomOut();
  }

  async triggerLocate(silent = false): Promise<void> {
    this.isLocating.set(true);
    try {
      const coords = await this.geolocation.detectLocation();
      const lat = coords.latitude;
      const lng = coords.longitude;
      this.isLocating.set(false);
      this.hasValidCoords.set(true);
      this.currentLat.set(lat);
      this.currentLng.set(lng);
      this.map?.flyTo([lat, lng], 17, { duration: 0.7 });
      this.onPinMoved(lat, lng, true, true);
      if (!silent) {
        const acc = coords.accuracy ? ` (±${Math.round(coords.accuracy)}m)` : '';
        this.showToast(`Real shop GPS detected${acc}`);
      }
    } catch (err) {
      this.isLocating.set(false);
      if (silent) return;
      if (err instanceof GeolocationDetectError && err.code === 'SERVICES_DISABLED') {
        this.showToast('Phone Location (GPS) is off — turn it on or pick on map.');
      } else if (err instanceof GeolocationDetectError && err.code === 'PERMISSION_DENIED') {
        this.showToast('Location permission denied — enable in settings or search/tap map.');
      } else {
        this.showToast('Could not detect GPS — search your street above or tap the map.');
      }
    }
  }

  private onPinMoved(lat: number, lng: number, shouldReverse: boolean, explicit: boolean): void {
    this.currentLat.set(lat);
    this.currentLng.set(lng);
    this.hasValidCoords.set(true);
    this.refreshPrivacyLayer(this.homeBusinessPrivacy());
    this.locationChange.emit({ lat, lng });

    if (shouldReverse) {
      this.resolvedSummary.set('Detecting street address...');
      this.http
        .get<any>('/api/v1/merchant/locations/reverse', {
          lat: String(lat),
          lng: String(lng),
        })
        .pipe(catchError(() => of(null)))
        .subscribe((res) => {
          const d = res?.data;
          if (!d) return;
          this.resolvedSummary.set(d.name || `${d.locality}, ${d.city}`);
          this.addressResolved.emit({
            lat,
            lng,
            locality: d.locality || '',
            city: d.city || '',
            district: d.district || d.city || '',
            state: d.state || '',
            pincode: d.pincode || '',
            fullAddress: d.fullAddress || '',
            explicit,
          });
        });
    }
  }

  private updateMapView(lat: number, lng: number, zoom: number): void {
    if (!this.map) return;
    if (this.map.getZoom() <= 6) {
      this.map.setView([lat, lng], zoom);
    } else {
      this.map.panTo([lat, lng]);
    }
    this.refreshPrivacyLayer(this.homeBusinessPrivacy());
  }

  private refreshPrivacyLayer(isPrivacy: boolean): void {
    if (!this.map) return;
    const lat = this.currentLat();
    const lng = this.currentLng();

    if (isPrivacy && this.hasValidCoords()) {
      if (!this.privacyCircle) {
        this.privacyCircle = L.circle([lat, lng], {
          radius: 500,
          color: '#EA580C',
          weight: 2,
          dashArray: '6, 6',
          fillColor: '#FDBA74',
          fillOpacity: 0.28,
        }).addTo(this.map);
      } else {
        this.privacyCircle.setLatLng([lat, lng]);
        this.privacyCircle.addTo(this.map);
      }
    } else if (this.privacyCircle && this.map.hasLayer(this.privacyCircle)) {
      this.map.removeLayer(this.privacyCircle);
    }
  }

  private showToast(msg: string): void {
    this.locateToast.set(msg);
    setTimeout(() => {
      if (this.locateToast() === msg) {
        this.locateToast.set(null);
      }
    }, 3500);
  }
}
