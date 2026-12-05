import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, OnDestroy, PLATFORM_ID, effect, inject } from '@angular/core';
import { LanguageService } from './language.service';
import { AppLanguage, translateMerchantText } from './translations';

interface TextRecord {
  original: string;
  lastWritten: string;
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'PATH',
  'CODE',
  'PRE',
  'TEXTAREA',
]);

const SKIP_SELECTOR =
  '[data-no-i18n], .nukkad, .now, .brand-nukkad, .brand-now, .leaflet-container, .maplibregl-map';

const TRANSLATED_ATTRS = ['placeholder', 'aria-label', 'title'] as const;

@Injectable({ providedIn: 'root' })
export class DomI18nService implements OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly doc = inject(DOCUMENT);
  private readonly languageService = inject(LanguageService);

  private readonly textRecords = new WeakMap<Text, TextRecord>();
  private readonly attrRecords = new WeakMap<Element, Map<string, TextRecord>>();

  private observer: MutationObserver | null = null;
  private initialized = false;
  private rafScheduled = false;
  private isMutatingDom = false;

  constructor() {
    effect(() => {
      const activeLang = this.languageService.lang();
      if (this.initialized) {
        this.scheduleFullPass(activeLang);
      }
    });
  }

  initialize(): void {
    if (this.initialized || !isPlatformBrowser(this.platformId)) return;
    this.initialized = true;

    const root = this.doc?.body;
    if (!root) return;

    this.translateSubtree(root, this.languageService.lang());

    this.observer = new MutationObserver(() => {
      if (this.isMutatingDom) return;
      this.scheduleFullPass(this.languageService.lang());
    });

    this.observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATED_ATTRS],
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  private scheduleFullPass(lang: AppLanguage): void {
    if (!isPlatformBrowser(this.platformId) || this.rafScheduled) return;
    this.rafScheduled = true;
    window.requestAnimationFrame(() => {
      this.rafScheduled = false;
      const body = this.doc?.body;
      if (body) {
        this.translateSubtree(body, lang);
      }
    });
  }

  private translateSubtree(root: HTMLElement, lang: AppLanguage): void {
    if (this.isMutatingDom) return;
    this.isMutatingDom = true;
    try {
      const walker = this.doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
          if (parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });

      const nodes: Text[] = [];
      let current = walker.nextNode();
      while (current) {
        nodes.push(current as Text);
        current = walker.nextNode();
      }

      for (const textNode of nodes) {
        this.applyTextTranslation(textNode, lang);
      }

      const elements = root.querySelectorAll(
        'input[placeholder], textarea[placeholder], [aria-label], [title]',
      );
      elements.forEach((el) => {
        if (el.closest(SKIP_SELECTOR)) return;
        this.applyAttributeTranslations(el, lang);
      });
    } finally {
      this.isMutatingDom = false;
    }
  }

  private applyTextTranslation(node: Text, lang: AppLanguage): void {
    const currentValue = node.nodeValue ?? '';
    let rec = this.textRecords.get(node);

    if (!rec) {
      rec = { original: currentValue, lastWritten: currentValue };
      this.textRecords.set(node, rec);
    } else if (currentValue !== rec.lastWritten) {
      rec.original = currentValue;
      rec.lastWritten = currentValue;
    }

    const nextValue =
      lang === 'en' ? rec.original : translateMerchantText(rec.original, lang);

    if (nextValue !== currentValue) {
      node.nodeValue = nextValue;
    }
    rec.lastWritten = nextValue;
  }

  private applyAttributeTranslations(el: Element, lang: AppLanguage): void {
    let map = this.attrRecords.get(el);
    if (!map) {
      map = new Map<string, TextRecord>();
      this.attrRecords.set(el, map);
    }

    for (const attr of TRANSLATED_ATTRS) {
      if (!el.hasAttribute(attr)) continue;
      const currentValue = el.getAttribute(attr) ?? '';
      if (!currentValue.trim()) continue;

      let rec = map.get(attr);
      if (!rec) {
        rec = { original: currentValue, lastWritten: currentValue };
        map.set(attr, rec);
      } else if (currentValue !== rec.lastWritten) {
        rec.original = currentValue;
        rec.lastWritten = currentValue;
      }

      const nextValue =
        lang === 'en' ? rec.original : translateMerchantText(rec.original, lang);

      if (nextValue !== currentValue) {
        el.setAttribute(attr, nextValue);
      }
      rec.lastWritten = nextValue;
    }
  }
}
