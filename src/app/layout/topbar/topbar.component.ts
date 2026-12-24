import { Component, inject, signal, output, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { OutletSwitcherStore, ShopLiveStatus } from '../../core/outlet-context/outlet-switcher.store';
import { TenantStore } from '../../core/tenant-context/tenant.store';
import { StaffPermissionStore } from '../../core/permissions/staff-permission.store';
import { StaffAccessApi } from '../../features/staff-access/data-access/staff-access.api';
import { LanguageService } from '../../core/i18n/language.service';
import { DialogComponent, ButtonComponent } from '@nukkadnow/ui';

@Component({
  selector: 'merchant-topbar',
  standalone: true,
  imports: [CommonModule, RouterLink, DialogComponent, ButtonComponent],
  template: `
    <header class="topbar">
      <div class="left-section">
        <!-- Mobile Hamburger Toggle -->
        <button 
          type="button" 
          class="mobile-hamburger-btn" 
          (click)="toggleMenu.emit()" 
          aria-label="Toggle navigation menu">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
          </svg>
        </button>

        <!-- Mobile Brand Logo -->
        <a routerLink="/dashboard" class="mobile-brand-link">
          <div class="brand-logo-mark">
            <img src="assets/icons/icon-192x192.png" alt="NukkadNow Merchant" class="brand-logo-img" />
          </div>
          <div class="brand-text-col">
            <span class="brand-title">
              <span class="brand-nukkad">Nukkad</span><span class="brand-now">Now</span>
            </span>
            <span class="brand-badge">Merchant</span>
          </div>
        </a>

        <!-- Desktop Tenant Branding -->
        <div class="desktop-tenant-branding">
          <strong class="tenant-name">{{ tenantStore.tenantName() }}</strong>
          <span class="locality-tag">{{ outletStore.activeOutlet()?.locality || '' }}</span>
        </div>
      </div>

      <div class="right-section">
        <!-- Quick App Language Toggle (EN / हिं / म) -->
        <button
          type="button"
          class="topbar-lang-btn"
          data-no-i18n
          (click)="languageService.cycleLanguage()"
          style="display:inline-flex; align-items:center; gap:5px;"
          title="Switch App Language (English / हिन्दी / मराठी)">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <line x1="2" y1="12" x2="22" y2="12"/>
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
          <span>{{ languageService.getActiveOption().shortLabel }}</span>
        </button>

        <!-- Quick Terminal PIN Switcher (always accessible, even when Staff Mgmt is hidden) -->
        <button
          type="button"
          class="terminal-actor-pill"
          [class.staff-active]="permStore.isStaffMode()"
          (click)="openPinSwitcher()"
          title="Switch active POS staff/owner via 4-digit PIN">
          <span class="actor-dot"></span>
          <span class="actor-text">
            @if (permStore.activeTerminalStaff(); as staff) {
              {{ staff.name }} ({{ staff.role }})
            } @else {
              Owner Mode
            }
          </span>
          <span class="switch-badge">PIN</span>
        </button>

        <!-- Notification Bell with red dot -->
        <a routerLink="/notifications" class="icon-action-btn" aria-label="Notifications">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
          </svg>
          <span class="notification-red-dot"></span>
        </a>

        <!-- Store Avatar / Profile link (Owner only) -->
        @if (!permStore.isStaffMode() || permStore.hasPermission('profile:edit')) {
          <a routerLink="/business-profile" class="store-avatar-link" aria-label="Shop Profile">
            <div class="store-avatar-circle" style="color:#4C1D95;">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/>
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/>
                <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/>
                <path d="M2 7h20"/>
                <path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>
              </svg>
            </div>
          </a>
        }
      </div>
    </header>

    <!-- Quick PIN Switch Modal -->
    @if (showPinModal()) {
      <div class="pin-backdrop" (click)="showPinModal.set(false)">
        <div class="pin-keypad-card" (click)="$event.stopPropagation()">
          <header class="pin-card-head">
            <span class="pin-card-sub">Terminal Switcher</span>
            <h3>Enter 4-Digit Staff or Owner PIN</h3>
          </header>

          <div class="pin-dots" [class.error]="pinError()">
            <span [class.filled]="enteredPin().length >= 1"></span>
            <span [class.filled]="enteredPin().length >= 2"></span>
            <span [class.filled]="enteredPin().length >= 3"></span>
            <span [class.filled]="enteredPin().length >= 4"></span>
          </div>

          @if (pinError()) {
            <p class="pin-err-msg">{{ pinError() }}</p>
          }

          <div class="pin-numpad">
            <button type="button" (click)="appendPin('1')">1</button>
            <button type="button" (click)="appendPin('2')">2</button>
            <button type="button" (click)="appendPin('3')">3</button>
            <button type="button" (click)="appendPin('4')">4</button>
            <button type="button" (click)="appendPin('5')">5</button>
            <button type="button" (click)="appendPin('6')">6</button>
            <button type="button" (click)="appendPin('7')">7</button>
            <button type="button" (click)="appendPin('8')">8</button>
            <button type="button" (click)="appendPin('9')">9</button>
            <button type="button" class="clear-btn" (click)="clearPin()">C</button>
            <button type="button" (click)="appendPin('0')">0</button>
            <button type="button" class="close-btn" (click)="showPinModal.set(false)">✕</button>
          </div>
        </div>
      </div>
    }

    <!-- Shop Status Dialog -->
    <ui-dialog
      [isOpen]="isStatusModalOpen()"
      title="Store Operational Status"
      (close)="isStatusModalOpen.set(false)">
      <div class="status-dialog-body">
        <p class="dialog-desc">Change the live order status for <strong>{{ outletStore.activeOutlet()?.name || 'your store' }}</strong>.</p>

        <div class="status-options">
          <button
            type="button"
            class="status-opt-card"
            [class.selected]="outletStore.currentStatus() === 'OPEN'"
            (click)="changeStatus('OPEN')">
            <span class="icon">🟢</span>
            <div class="text">
              <strong>Shop Live &amp; Accepting Orders</strong>
              <p>Customers can place pickup and delivery orders normally.</p>
            </div>
          </button>

          <button
            type="button"
            class="status-opt-card"
            [class.selected]="outletStore.currentStatus() === 'PAUSED'"
            (click)="showPausePresets.set(true)">
            <span class="icon">🟡</span>
            <div class="text">
              <strong>Busy (Pause New Orders)</strong>
              <p>Temporary shop rush throttle. Existing orders continue.</p>
            </div>
          </button>

          @if (showPausePresets()) {
            <div class="pause-presets">
              <span class="preset-label">Select Pause Duration:</span>
              <div class="preset-btns">
                <button type="button" (click)="pauseFor(30)">30 Mins</button>
                <button type="button" (click)="pauseFor(60)">1 Hour</button>
                <button type="button" (click)="pauseFor(120)">2 Hours</button>
                <button type="button" (click)="pauseFor(480)">Rest of Day</button>
              </div>
            </div>
          }

          <button
            type="button"
            class="status-opt-card"
            [class.selected]="outletStore.currentStatus() === 'CLOSED'"
            (click)="changeStatus('CLOSED')">
            <span class="icon">🔴</span>
            <div class="text">
              <strong>Offline / Closed for the Day</strong>
              <p>Store appears closed on the marketplace until next scheduled opening.</p>
            </div>
          </button>
        </div>
      </div>
    </ui-dialog>
  `,
  styles: [`
    .topbar {
      height: var(--topbar-height, 60px);
      background: rgba(255, 255, 255, 0.72);
      border-bottom: 1px solid rgba(237, 233, 254, 0.45);
      backdrop-filter: blur(10px);
      padding: 0 clamp(12px, 3vw, 24px);
      display: flex;
      align-items: center;
      justify-content: space-between;
      position: sticky;
      top: 0;
      z-index: 80;
    }

    .left-section {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .mobile-hamburger-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      background: none;
      border: none;
      color: var(--nn-purple-950, #1E1B4B);
      cursor: pointer;
      padding: 6px;
      border-radius: 8px;
      flex-shrink: 0;
      transition: background 0.15s ease;

      &:hover {
        background: #F5F3FF;
      }
    }

    .mobile-brand-link {
      display: none;
      align-items: center;
      gap: 8px;
      text-decoration: none;

      @media (max-width: 767px) {
        display: flex;
      }

      .brand-logo-img {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        object-fit: contain;
        display: block;
      }

      .brand-text-col {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        line-height: 1;
        gap: 2px;
      }

      .brand-title {
        font-size: 1rem;
        font-weight: 900;
        font-style: italic;
        letter-spacing: -0.02em;
        line-height: 1.05;

        .brand-nukkad {
          color: var(--nn-purple-800, #2E1065);
        }

        .brand-now {
          color: var(--nn-orange-500, #FF5A1F);
        }
      }

      .brand-badge {
        background: linear-gradient(135deg, #5B21B6 0%, #6D28D9 100%);
        color: #FFFFFF;
        font-size: 0.6rem;
        font-weight: 700;
        padding: 2px 9px;
        border-radius: 9999px;
        letter-spacing: 0.01em;
      }
    }

    .desktop-tenant-branding {
      display: flex;
      flex-direction: column;

      @media (max-width: 767px) {
        display: none;
      }

      .tenant-name {
        font-size: 15px;
        font-weight: 700;
        color: var(--nn-purple-950, #1E1B4B);
      }

      .locality-tag {
        font-size: 11px;
        color: #64748B;
      }
    }

    .right-section {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .topbar-lang-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 5px 9px;
      border-radius: 9999px;
      background: #F5F3FF;
      border: 1.5px solid #DDD6FE;
      color: #4C1D95;
      font-size: 11px;
      font-weight: 800;
      white-space: nowrap;
      cursor: pointer;

      &:hover {
        background: #EDE9FE;
      }
    }

    .terminal-actor-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 10px;
      border-radius: 9999px;
      background: #F5F3FF;
      border: 1.5px solid #DDD6FE;
      color: #4C1D95;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;

      @media (max-width: 767px) {
        display: none;
      }

      &:hover {
        background: #EDE9FE;
      }

      &.staff-active {
        background: #ECFDF5;
        border-color: #A7F3D0;
        color: #065F46;

        .actor-dot {
          background: #10B981;
        }
      }

      .actor-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #6D28D9;
      }

      .actor-text {
        max-width: 170px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .switch-badge {
        background: #FFFFFF;
        padding: 1px 6px;
        border-radius: 6px;
        font-size: 10px;
        font-weight: 800;
      }
    }

    .icon-action-btn {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: #FFFFFF;
      border: 1px solid #EDE9FE;
      box-shadow: 0 2px 8px rgba(109, 40, 217, 0.08);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #1E1B4B;
      text-decoration: none;
      position: relative;
      transition: background 0.15s ease;

      &:hover {
        background: #F5F3FF;
        color: var(--nn-purple-600, #6D28D9);
      }

      .notification-red-dot {
        position: absolute;
        top: 6px;
        right: 7px;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #EF4444;
        border: 1.5px solid #FFFFFF;
      }
    }

    .store-avatar-link {
      text-decoration: none;

      .store-avatar-circle {
        width: 38px;
        height: 38px;
        border-radius: 50%;
        background: #FFFFFF;
        border: 1px solid #EDE9FE;
        box-shadow: 0 2px 8px rgba(109, 40, 217, 0.08);
        display: flex;
        align-items: center;
        justify-content: center;
      }
    }

    .pin-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.55);
      backdrop-filter: blur(4px);
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .pin-keypad-card {
      background: #FFFFFF;
      border-radius: 20px;
      width: 100%;
      max-width: 330px;
      padding: 22px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.25);
    }

    .pin-card-head {
      text-align: center;

      .pin-card-sub {
        font-size: 11px;
        font-weight: 700;
        color: #6D28D9;
        text-transform: uppercase;
      }

      h3 {
        margin: 4px 0 0;
        font-size: 16px;
        font-weight: 800;
        color: #1E1B4B;
      }
    }

    .pin-dots {
      display: flex;
      gap: 12px;

      span {
        width: 15px;
        height: 15px;
        border-radius: 50%;
        background: #E2E8F0;

        &.filled {
          background: #6D28D9;
        }
      }

      &.error span {
        background: #DC2626;
      }
    }

    .pin-err-msg {
      margin: 0;
      font-size: 12px;
      font-weight: 600;
      color: #DC2626;
    }

    .pin-numpad {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      width: 100%;

      button {
        height: 52px;
        border-radius: 10px;
        border: 1.5px solid #E2E8F0;
        background: #FFFFFF;
        font-size: 20px;
        font-weight: 800;
        color: #1E1B4B;
        cursor: pointer;

        &:hover {
          background: #EDE9FE;
          color: #6D28D9;
        }

        &.clear-btn {
          color: #DC2626;
          background: #FEF2F2;
        }

        &.close-btn {
          color: #64748B;
        }
      }
    }

    /* Status Dialog */
    .dialog-desc {
      font-size: 14px;
      color: #64748B;
      margin: 0 0 16px;
    }

    .status-options {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .status-opt-card {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 14px;
      border: 1.5px solid #E2E8F0;
      border-radius: 12px;
      background: #FFFFFF;
      cursor: pointer;
      text-align: left;
      transition: all 150ms ease;

      &:hover {
        border-color: #DDD6FE;
        background: #FAF5FF;
      }

      &.selected {
        border-color: var(--nn-purple-600, #6D28D9);
        background: #FAF5FF;
      }

      .icon {
        font-size: 20px;
      }

      .text strong {
        display: block;
        font-size: 14px;
        color: #1E1B4B;
      }

      .text p {
        font-size: 12px;
        color: #64748B;
        margin: 2px 0 0;
      }
    }

    .pause-presets {
      background: #FFFBEB;
      border: 1px solid #FDE68A;
      border-radius: 8px;
      padding: 12px;
      margin-left: 32px;

      .preset-label {
        font-size: 12px;
        font-weight: 600;
        color: #92400E;
        display: block;
        margin-bottom: 8px;
      }

      .preset-btns {
        display: flex;
        gap: 8px;

        button {
          padding: 6px 12px;
          background: #FFFFFF;
          border: 1px solid #F59E0B;
          color: #92400E;
          font-size: 12px;
          font-weight: 600;
          border-radius: 6px;
          cursor: pointer;

          &:hover {
            background: #F59E0B;
            color: #FFFFFF;
          }
        }
      }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class TopbarComponent {
  tenantStore = inject(TenantStore);
  outletStore = inject(OutletSwitcherStore);
  permStore = inject(StaffPermissionStore);
  readonly languageService = inject(LanguageService);
  private staffApi = inject(StaffAccessApi);
  private router = inject(Router);

  toggleMenu = output<void>();

  isStatusModalOpen = signal<boolean>(false);
  showPausePresets = signal<boolean>(false);

  showPinModal = signal<boolean>(false);
  enteredPin = signal<string>('');
  pinError = signal<string | null>(null);

  openPinSwitcher() {
    this.enteredPin.set('');
    this.pinError.set(null);
    this.showPinModal.set(true);
  }

  appendPin(digit: string) {
    if (this.enteredPin().length >= 4) return;
    const next = this.enteredPin() + digit;
    this.enteredPin.set(next);
    if (next.length === 4) {
      this.staffApi.verifyPin(next).subscribe({
        next: (res) => {
          const matched = res?.member;
          if (!matched) {
            this.pinError.set('Invalid PIN');
            setTimeout(() => this.enteredPin.set(''), 700);
            return;
          }
          if (String(matched.role || '').trim().toUpperCase() === 'OWNER') {
            this.permStore.clearActiveStaff();
          } else {
            this.permStore.setActiveStaff(matched, res?.shiftToken || null);
            this.router.navigate(['/dashboard']);
          }
          this.showPinModal.set(false);
        },
        error: () => {
          this.pinError.set('Invalid or suspended PIN.');
          setTimeout(() => this.enteredPin.set(''), 800);
        }
      });
    }
  }

  clearPin() {
    this.enteredPin.set('');
    this.pinError.set(null);
  }

  changeStatus(status: ShopLiveStatus) {
    this.outletStore.setShopStatus(status);
    this.isStatusModalOpen.set(false);
    this.showPausePresets.set(false);
  }

  pauseFor(minutes: number) {
    this.outletStore.setShopStatus('PAUSED', minutes);
    this.isStatusModalOpen.set(false);
    this.showPausePresets.set(false);
  }
}
