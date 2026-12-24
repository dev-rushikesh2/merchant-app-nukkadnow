import { Component, ChangeDetectionStrategy, OnDestroy, signal, inject, computed, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { TopbarComponent } from '../topbar/topbar.component';
import { MerchantBottomNavComponent } from '../bottom-nav/merchant-bottom-nav.component';
import { MerchantAlertWatcherService } from '../../core/realtime/merchant-alert-watcher.service';
import { AndroidBackButtonService } from '../../core/navigation/android-back-button.service';

@Component({
  selector: 'merchant-shell',
  standalone: true,
  imports: [CommonModule, SidebarComponent, TopbarComponent, MerchantBottomNavComponent],
  template: `
    <div class="merchant-layout" [class.auth-mode]="isAuthOrOnboarding()">
      @if (!isAuthOrOnboarding()) {
        <!-- Desktop Sidebar -->
        <merchant-sidebar class="layout-sidebar" [class.collapsed]="isSidebarCollapsed()" (switchPin)="openPinSwitcher()"></merchant-sidebar>

        <!-- Mobile Drawer Backdrop & Drawer -->
        @if (isMobileMenuOpen()) {
          <div class="mobile-drawer-backdrop" (click)="closeMobileMenu()">
            <merchant-sidebar 
              class="mobile-drawer-sidebar" 
              (close)="closeMobileMenu()" 
              (switchPin)="openPinSwitcher()"
              (click)="$event.stopPropagation()">
            </merchant-sidebar>
          </div>
        }
      }

      <div class="layout-main" [class.full-width]="isAuthOrOnboarding()">
        @if (!isAuthOrOnboarding()) {
          <merchant-topbar (toggleMenu)="toggleSidebarOrDrawer()"></merchant-topbar>
        }

        <main class="layout-content" [class.no-padding]="isAuthOrOnboarding()">
          <div class="content-wrapper" [class.full-width]="isAuthOrOnboarding()">
            <ng-content></ng-content>
          </div>
        </main>
      </div>

      @if (!isAuthOrOnboarding()) {
        <!-- Mobile Bottom Navigation -->
        <merchant-bottom-nav></merchant-bottom-nav>
      }
    </div>
  `,
  styles: [`
    .merchant-layout {
      display: flex;
      min-height: 100vh;
      background:
        radial-gradient(ellipse 65% 280px at 96% 120px, rgba(254, 215, 170, 0.32) 0%, transparent 65%),
        radial-gradient(ellipse 75% 320px at 85% 40px, rgba(221, 214, 254, 0.45) 0%, transparent 70%),
        #F8F7FC;
      position: relative;
    }

    .merchant-layout.auth-mode {
      background: transparent;
    }

    .layout-sidebar {
      width: var(--sidebar-width, 260px);
      flex-shrink: 0;
      overflow: hidden;
      transition: width 0.22s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.18s ease;

      &.collapsed {
        width: 0;
        opacity: 0;
        pointer-events: none;
      }

      @media (max-width: 767px) {
        display: none !important;
      }
    }

    .layout-main {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      overflow-x: clip;
      padding-bottom: calc(var(--bottom-nav-height, 64px) + 16px);

      @media (min-width: 768px) {
        padding-bottom: 0;
      }
    }

    .layout-main.full-width {
      padding-bottom: 0;
    }

    .layout-content {
      flex: 1;
      padding: clamp(12px, 2.5vw, 24px);
    }

    .layout-content.no-padding {
      padding: 0;
    }

    .content-wrapper {
      max-width: var(--content-max-width, 1400px);
      margin: 0 auto;
      width: 100%;
    }

    .content-wrapper.full-width {
      max-width: 100%;
    }

    /* Mobile Drawer */
    .mobile-drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.6);
      backdrop-filter: blur(4px);
      z-index: 2000;
      display: flex;
    }

    .mobile-drawer-sidebar {
      width: min(80vw, 280px);
      height: 100vh;
      animation: slideInLeft 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes slideInLeft {
      from { transform: translateX(-100%); }
      to { transform: translateX(0); }
    }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MerchantShellComponent implements OnDestroy {
  private router = inject(Router);
  private readonly alertWatcher = inject(MerchantAlertWatcherService);
  private readonly backService = inject(AndroidBackButtonService);
  private readonly topbarRef = viewChild(TopbarComponent);
  readonly currentUrl = signal<string>(this.router.url || '');
  readonly isMobileMenuOpen = signal<boolean>(false);
  readonly isSidebarCollapsed = signal<boolean>(this.readSavedSidebarState());
  private readonly unregisterBackHandler: () => void;

  constructor() {
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd)
    ).subscribe((e) => {
      this.currentUrl.set(e.urlAfterRedirects || e.url);
      this.isMobileMenuOpen.set(false);
    });

    this.unregisterBackHandler = this.backService.registerHandler(() => {
      if (this.isMobileMenuOpen()) {
        this.closeMobileMenu();
        return true;
      }
      return false;
    });
  }

  ngOnDestroy(): void {
    this.unregisterBackHandler();
  }

  readonly isAuthOrOnboarding = computed(() => {
    const url = this.currentUrl();
    return url.startsWith('/auth') || url.startsWith('/onboarding');
  });

  toggleSidebarOrDrawer() {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      this.isSidebarCollapsed.update(v => {
        const next = !v;
        try {
          localStorage.setItem('nn_sidebar_collapsed', next ? '1' : '0');
        } catch {}
        return next;
      });
    } else {
      this.toggleMobileMenu();
    }
  }

  private readSavedSidebarState(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('nn_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  }

  toggleMobileMenu() {
    this.isMobileMenuOpen.update(v => !v);
  }

  openPinSwitcher() {
    this.closeMobileMenu();
    this.topbarRef()?.openPinSwitcher();
  }

  closeMobileMenu() {
    this.isMobileMenuOpen.set(false);
  }
}
