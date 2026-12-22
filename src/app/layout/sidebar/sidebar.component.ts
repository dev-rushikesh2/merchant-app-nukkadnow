import { Component, ChangeDetectionStrategy, inject, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { StaffPermissionStore } from '../../core/permissions/staff-permission.store';
import { LanguageService } from '../../core/i18n/language.service';
import { MerchantAuthStore } from '../../core/auth/merchant-auth.store';
import { PosIconComponent } from '../../features/walkin-orders/components/pos-icon.component';

@Component({
  selector: 'merchant-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, PosIconComponent],
  template: `
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-logo-mark">
          <img src="assets/icons/icon-192x192.png" alt="NukkadNow Merchant" style="width: 30px; height: 30px; border-radius: 8px; object-fit: contain; display: block;" />
        </div>
        <div class="brand-text">
          <span class="brand-name">NukkadNow</span>
          <span class="badge">Merchant</span>
        </div>
        <button type="button" class="close-drawer-btn" (click)="close.emit()" aria-label="Close menu">✕</button>
      </div>

      @if (permStore.activeTerminalStaff(); as staff) {
        <div class="staff-mode-banner">
          <span class="staff-mode-dot"></span>
          <div class="staff-mode-info">
            <strong>{{ staff.name }}</strong>
            <span>{{ staff.role }}</span>
          </div>
        </div>
      }

      <button type="button" class="drawer-pin-btn" (click)="switchPin.emit()">
        <span class="pin-dot" [class.staff]="permStore.isStaffMode()"></span>
        <span class="pin-label">
          @if (permStore.activeTerminalStaff(); as staff) {
            {{ staff.name }} ({{ staff.role }})
          } @else {
            Owner Mode
          }
        </span>
        <span class="pin-badge">Switch PIN</span>
      </button>

      <div class="sidebar-lang-strip" data-no-i18n>
        @for (opt of languageService.options; track opt.code) {
          <button
            type="button"
            class="sidebar-lang-btn"
            [class.active]="languageService.lang() === opt.code"
            (click)="languageService.setLanguage(opt.code)">
            {{ opt.nativeLabel }}
          </button>
        }
      </div>

      <nav class="nav-menu">
        <div class="nav-section">Operations</div>
        <a routerLink="/dashboard" (click)="close.emit()" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="nav-link">
          <pos-icon name="layout-dashboard" [size]="17" [strokeWidth]="1.9"></pos-icon>
          <span>Dashboard</span>
        </a>
        @if (canAccess('orders:view')) {
          <a routerLink="/order-inbox" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="bell" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Order Inbox</span>
          </a>
        }
        @if (canAccess('pos:walkin_billing')) {
          <a routerLink="/walkin-orders" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="receipt" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Walk-in Order POS</span>
          </a>
          <a routerLink="/khata" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="book" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Khata (Udhaar)</span>
          </a>
        }
        @if (canAccess('orders:view')) {
          <a routerLink="/queue-board" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="clipboard" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Queue Management</span>
          </a>
        }

        @if (canAccessAny(['catalog:view', 'inventory:view', 'orders:view'])) {
          <div class="nav-section">Catalogue &amp; Stock</div>
        }
        @if (canAccess('catalog:view')) {
          <a routerLink="/catalogue" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="package" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Products</span>
          </a>
        }
        @if (canAccess('inventory:view')) {
          <a routerLink="/inventory" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="trending-down" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Inventory Overview</span>
          </a>
        }
        @if (canAccess('orders:view')) {
          <a routerLink="/preorders" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="calendar" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Pre-orders</span>
          </a>
        }

        @if (canAccessAny(['capacity:manage', 'delivery:manage', 'staff:manage', 'audit:view'])) {
          <div class="nav-section">Fulfillment &amp; Rules</div>
        }
        @if (canAccess('capacity:manage')) {
          <a routerLink="/capacity-settings" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="sliders" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Capacity &amp; Slots</span>
          </a>
        }
        @if (canAccess('delivery:manage')) {
          <a routerLink="/delivery-settings" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="truck" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Delivery Management</span>
          </a>
        }
        @if (canAccess('staff:manage')) {
          <a routerLink="/staff-access" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="users" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Staff Management</span>
          </a>
        }
        @if (canAccess('audit:view')) {
          <a routerLink="/audit-logs" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="shield" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Activity Logs</span>
          </a>
        }

        <div class="nav-section">Store Management</div>
        @if (canAccess('profile:edit')) {
          <a routerLink="/business-profile" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="store" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Shop Profile</span>
          </a>
        }
        @if (canAccess('profile:edit')) {
          <a routerLink="/qr-ordering" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="qr" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Shop QR &amp; Ordering</span>
          </a>
        }
        @if (canAccess('analytics:view')) {
          <a routerLink="/analytics" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="trending-up" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Business Analytics</span>
          </a>
        }
        @if (canAccess('billing:manage')) {
          <a routerLink="/subscriptions" (click)="close.emit()" routerLinkActive="active" class="nav-link">
            <pos-icon name="star" [size]="17" [strokeWidth]="1.9"></pos-icon>
            <span>Subscriptions</span>
          </a>
        }
        <a routerLink="/settings" (click)="close.emit()" routerLinkActive="active" class="nav-link">
          <pos-icon name="settings" [size]="17" [strokeWidth]="1.9"></pos-icon>
          <span>Settings</span>
        </a>
      </nav>

      <div class="sidebar-footer">
        <button type="button" class="sidebar-logout-btn" (click)="onLogout()">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
            <polyline points="16 17 21 12 16 7"/>
            <line x1="21" y1="12" x2="9" y2="12"/>
          </svg>
          <span>Log Out</span>
        </button>
      </div>
    </aside>
  `,
  styles: [`
    .sidebar {
      height: 100vh;
      width: var(--sidebar-width, 260px);
      background: #F8F7FF;
      color: #334155;
      display: flex;
      flex-direction: column;
      position: sticky;
      top: 0;
      overflow-y: auto;
      flex-shrink: 0;
      border-right: 1px solid #E8E5F8;
      scrollbar-width: thin;
      scrollbar-color: #DDD6FE transparent;

      &::-webkit-scrollbar {
        width: 4px;
      }

      &::-webkit-scrollbar-track {
        background: transparent;
      }

      &::-webkit-scrollbar-thumb {
        background: #DDD6FE;
        border-radius: 9999px;
      }

      &::-webkit-scrollbar-thumb:hover {
        background: #C4B5FD;
      }

      &::-webkit-scrollbar-button {
        display: none;
        width: 0;
        height: 0;
      }
    }

    .sidebar-footer {
      margin-top: auto;
      padding: 12px 10px 14px;
      border-top: 1px solid #E8E5F8;
      background: #F8F7FF;
      position: sticky;
      bottom: 0;
    }

    .sidebar-logout-btn {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 9px 12px;
      border: 1px solid #FECACA;
      border-radius: 10px;
      background: #FEF2F2;
      color: #DC2626;
      font-size: 13.5px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease;

      &:hover {
        background: #FEE2E2;
      }
    }

    .brand {
      padding: 18px 16px;
      display: flex;
      align-items: center;
      gap: 10px;
      border-bottom: 1px solid #E8E5F8;
      position: sticky;
      top: 0;
      background: #F8F7FF;
      z-index: 10;
    }

    .brand-logo-mark {
      display: flex;
      align-items: center;
    }

    .brand-text {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 1;

      .brand-name {
        font-size: 1.05rem;
        font-weight: 800;
        color: #1E1B4B;
        letter-spacing: -0.01em;
      }

      .badge {
        background: #EDE9FE;
        color: #6D28D9;
        font-size: 0.65rem;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 9999px;
      }
    }

    .staff-mode-banner {
      margin: 10px 10px 0;
      padding: 8px 12px;
      background: #ECFDF5;
      border: 1px solid #A7F3D0;
      border-radius: 10px;
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .staff-mode-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #10B981;
      flex-shrink: 0;
    }

    .staff-mode-info {
      display: flex;
      flex-direction: column;
      line-height: 1.25;

      strong {
        font-size: 0.78rem;
        color: #065F46;
      }

      span {
        font-size: 0.68rem;
        color: #059669;
        font-weight: 600;
      }
    }

    .close-drawer-btn {
      display: none;
      background: #EFEAFE;
      border: none;
      color: #4C1D95;
      font-size: 0.9rem;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      cursor: pointer;

      @media (max-width: 767px) {
        display: flex;
        align-items: center;
        justify-content: center;
      }
    }

    .drawer-pin-btn {
      margin: 10px 10px 0;
      padding: 8px 12px;
      border-radius: 10px;
      background: #EDE9FE;
      border: 1px solid #DDD6FE;
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      color: #4C1D95;
      font-size: 0.78rem;
      font-weight: 700;
      width: calc(100% - 20px);
      transition: background 0.15s ease;

      &:hover {
        background: #E4DDFD;
      }

      .pin-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #6D28D9;
        flex-shrink: 0;

        &.staff {
          background: #10B981;
        }
      }

      .pin-label {
        flex: 1;
        text-align: left;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .pin-badge {
        background: #FFFFFF;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 0.65rem;
        font-weight: 700;
        color: #6D28D9;
        border: 1px solid #DDD6FE;
      }
    }

    .nav-menu {
      padding: 12px 10px 48px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .nav-section {
      font-size: 0.675rem;
      text-transform: uppercase;
      color: #7C7A93;
      font-weight: 700;
      padding: 14px 10px 4px;
      letter-spacing: 0.06em;
    }

    .nav-link {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 9px 12px;
      border-radius: 0.5rem;
      border-left: 3px solid transparent;
      color: #334155;
      text-decoration: none;
      font-size: 0.85rem;
      font-weight: 500;
      transition: all 0.15s ease;

      .link-icon {
        font-size: 1rem;
      }

      &:hover {
        background: #F1EEFE;
        color: #1E1B4B;
      }

      &.active {
        background: #EDE9FE;
        border-left-color: #6D28D9;
        color: #6D28D9;
        font-weight: 700;
      }
    }

    .sidebar-lang-strip {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
      margin: 8px 10px 4px;
      padding: 4px;
      border-radius: 10px;
      background: #EFEAFE;
      border: 1px solid #E2DCF9;
    }

    .sidebar-lang-btn {
      border: none;
      background: transparent;
      color: #475569;
      font-size: 11px;
      font-weight: 700;
      padding: 6px 4px;
      border-radius: 7px;
      white-space: nowrap;
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover {
        color: #1E1B4B;
      }

      &.active {
        background: #6D28D9;
        color: #FFFFFF;
        box-shadow: 0 2px 6px rgba(109, 40, 217, 0.25);
      }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SidebarComponent {
  readonly permStore = inject(StaffPermissionStore);
  readonly languageService = inject(LanguageService);
  private readonly authStore = inject(MerchantAuthStore);
  close = output<void>();
  switchPin = output<void>();

  onLogout(): void {
    if (window.confirm('Are you sure you want to log out of NukkadNow Merchant?')) {
      this.close.emit();
      this.authStore.logout();
    }
  }

  canAccess(permission: string): boolean {
    if (!this.permStore.isStaffMode()) return true;
    return this.permStore.hasPermission(permission);
  }

  canAccessAny(permissions: string[]): boolean {
    if (!this.permStore.isStaffMode()) return true;
    return permissions.some((p) => this.permStore.hasPermission(p));
  }
}
