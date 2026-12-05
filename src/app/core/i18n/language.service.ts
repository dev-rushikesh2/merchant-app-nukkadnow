import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject, signal } from '@angular/core';
import {
  APP_LANGUAGES,
  AppLanguage,
  LanguageOption,
  translateMerchantText,
} from './translations';

const STORAGE_KEY = 'nk_app_language';

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly doc = inject(DOCUMENT);

  readonly options: LanguageOption[] = APP_LANGUAGES;
  readonly lang = signal<AppLanguage>(this.readInitialLanguage());

  constructor() {
    effect(() => {
      const current = this.lang();
      this.applyDocumentLang(current);
    });
  }

  setLanguage(lang: AppLanguage): void {
    if (this.lang() === lang) return;
    this.lang.set(lang);
    if (isPlatformBrowser(this.platformId)) {
      try {
        window.localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        // ignore storage errors
      }
    }
  }

  cycleLanguage(): AppLanguage {
    const order: AppLanguage[] = ['en', 'hi', 'mr'];
    const next = order[(order.indexOf(this.lang()) + 1) % order.length];
    this.setLanguage(next);
    return next;
  }

  translate(text: string): string {
    return translateMerchantText(text, this.lang());
  }

  getActiveOption(): LanguageOption {
    const current = this.lang();
    return this.options.find((o) => o.code === current) ?? this.options[0];
  }

  private readInitialLanguage(): AppLanguage {
    if (!isPlatformBrowser(this.platformId)) return 'en';
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'hi' || saved === 'mr' || saved === 'en') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'en';
  }

  private applyDocumentLang(lang: AppLanguage): void {
    const root = this.doc?.documentElement;
    if (root) {
      root.lang = lang;
      root.setAttribute('data-lang', lang);
    }
  }
}
