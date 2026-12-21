import { Injectable } from '@angular/core';
import { PosProduct } from '../models/pos.models';

const DB_NAME = 'nukkadnow_pos_catalog_db';
const DB_VERSION = 1;
const STORE_NAME = 'catalog_snapshots';

interface CatalogSnapshot {
  tenantId: string;
  products: PosProduct[];
  updatedAt: string;
}

/**
 * Zero-dependency IndexedDB mirror for large (2,000+ SKU) POS product catalogs.
 * Enables instant (< 30ms) startup and uninterrupted offline billing.
 */
@Injectable({ providedIn: 'root' })
export class PosCatalogDbService {
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'tenantId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  async getCachedCatalog(tenantId: string): Promise<PosProduct[] | null> {
    const db = await this.openDb();
    if (!db || !tenantId) return null;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(tenantId);
        req.onsuccess = () => {
          const snap = req.result as CatalogSnapshot | undefined;
          resolve(snap?.products ?? null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async saveCatalogSnapshot(tenantId: string, products: PosProduct[]): Promise<void> {
    const db = await this.openDb();
    if (!db || !tenantId) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const snapshot: CatalogSnapshot = {
          tenantId,
          products,
          updatedAt: new Date().toISOString(),
        };
        store.put(snapshot);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clearCatalog(tenantId: string): Promise<void> {
    const db = await this.openDb();
    if (!db || !tenantId) return;

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(tenantId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
