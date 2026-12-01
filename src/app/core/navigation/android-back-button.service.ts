import { Injectable, NgZone, OnDestroy, PLATFORM_ID, inject, signal } from '@angular/core';
import { Location, isPlatformBrowser } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';

export type BackButtonHandler = () => boolean;

@Injectable({ providedIn: 'root' })
export class AndroidBackButtonService implements OnDestroy {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly ngZone = inject(NgZone);
  private readonly platformId = inject(PLATFORM_ID);

  private readonly handlers: BackButtonHandler[] = [];
  private readonly historyStack: string[] = [];
  private readonly exitRoutes = new Set(['/dashboard', '/auth/login', '/auth', '/']);

  private listenerHandle: PluginListenerHandle | null = null;
  private routerSub: Subscription | null = null;
  private initialized = false;
  private lastBackPressAt = 0;
  private exitTimer: ReturnType<typeof setTimeout> | null = null;

  readonly exitToastVisible = signal<boolean>(false);

  initialize(): void {
    if (this.initialized || !isPlatformBrowser(this.platformId)) {
      return;
    }
    this.initialized = true;

    const initialPath = this.normalizePath(this.router.url);
    if (initialPath && initialPath !== '/') {
      this.historyStack.push(initialPath);
    }

    this.routerSub = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe((event) => {
        const nextPath = this.normalizePath(event.urlAfterRedirects || event.url);
        if (!nextPath || nextPath === '/') {
          return;
        }
        // Keep authenticated history clean so back press from dashboard never returns to /auth
        if (!nextPath.startsWith('/auth')) {
          while (this.historyStack.length > 0 && this.historyStack[0].startsWith('/auth')) {
            this.historyStack.shift();
          }
        }
        const top = this.historyStack[this.historyStack.length - 1];
        if (top !== nextPath) {
          this.historyStack.push(nextPath);
          if (this.historyStack.length > 50) {
            this.historyStack.shift();
          }
        }
      });

    if (Capacitor.isNativePlatform()) {
      void App.addListener('backButton', () => {
        this.ngZone.run(() => {
          this.handleBackPress();
        });
      }).then((handle) => {
        this.listenerHandle = handle;
      });
    }
  }

  registerHandler(handler: BackButtonHandler): () => void {
    this.handlers.push(handler);
    return () => {
      const idx = this.handlers.lastIndexOf(handler);
      if (idx >= 0) {
        this.handlers.splice(idx, 1);
      }
    };
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    this.routerSub = null;
    if (this.exitTimer) {
      clearTimeout(this.exitTimer);
      this.exitTimer = null;
    }
    void this.listenerHandle?.remove();
    this.listenerHandle = null;
  }

  private handleBackPress(): void {
    // 1. Give active overlays/drawers/modals first chance to close cleanly
    for (let i = this.handlers.length - 1; i >= 0; i--) {
      try {
        if (this.handlers[i]()) {
          return;
        }
      } catch {
        // Ignore faulty handler and continue down the stack
      }
    }

    const currentPath = this.normalizePath(this.router.url);

    // 2. On root screen (/dashboard or /auth/login), require double-back within 2s to exit
    if (this.exitRoutes.has(currentPath)) {
      this.handleDoubleBackExit();
      return;
    }

    // 3. Navigate back if we have a safe previous screen inside the app
    if (this.historyStack.length > 1) {
      const previousPath = this.historyStack[this.historyStack.length - 2];
      if (currentPath.startsWith('/auth') || !previousPath.startsWith('/auth')) {
        this.historyStack.pop();
        this.location.back();
        return;
      }
    }

    const fallback = currentPath.startsWith('/auth') ? '/auth/login' : '/dashboard';
    void this.router.navigate([fallback], { replaceUrl: true });
  }

  private handleDoubleBackExit(): void {
    const now = Date.now();
    if (now - this.lastBackPressAt <= 2000) {
      this.exitToastVisible.set(false);
      if (this.exitTimer) {
        clearTimeout(this.exitTimer);
        this.exitTimer = null;
      }
      void App.exitApp();
      return;
    }

    this.lastBackPressAt = now;
    this.exitToastVisible.set(true);
    if (this.exitTimer) {
      clearTimeout(this.exitTimer);
    }
    this.exitTimer = setTimeout(() => {
      this.exitToastVisible.set(false);
    }, 2000);
  }

  private normalizePath(url: string): string {
    if (!url) return '/';
    const clean = url.split('?')[0].split('#')[0];
    if (clean.length > 1 && clean.endsWith('/')) {
      return clean.slice(0, -1);
    }
    return clean || '/';
  }
}
