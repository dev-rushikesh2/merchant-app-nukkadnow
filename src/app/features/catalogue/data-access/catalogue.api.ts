import { Injectable, inject } from '@angular/core';
import { HttpClientAdapter } from '@nukkadnow/api-client';
import { Observable, of } from 'rxjs';
import { catchError, map, shareReplay, tap } from 'rxjs/operators';
import { ProductItem } from '../models/catalogue-view.model';

const CATALOG_CACHE_TTL_MS = 60_000;

@Injectable({ providedIn: 'root' })
export class CatalogueApi {
  private http = inject(HttpClientAdapter);
  private readonly baseUrl = '/api/v1/merchant/catalog/products';
  private readonly productsCache = new Map<string, { expiresAt: number; obs$: Observable<ProductItem[]> }>();

  invalidateProductsCache(): void {
    this.productsCache.clear();
  }

  fetchProducts(outletId?: string, forceRefresh = false): Observable<ProductItem[]> {
    const cacheKey = outletId && outletId !== 'outlet-main' ? outletId : '__default__';
    const cached = this.productsCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
      return cached.obs$;
    }

    const params: Record<string, string> = {};
    if (outletId && outletId !== 'outlet-main') {
      params['outletId'] = outletId;
    }
    const obs$ = this.http.get<any[]>(this.baseUrl, Object.keys(params).length > 0 ? params : undefined).pipe(
      map(items => {
        if (!items || items.length === 0) return [];
        return items.map((p: any) => ({
          id: p.id,
          outletId: p.outletId,
          title: p.name,
          description: p.description || '',
          category: p.category || 'General',
          pricePaise: p.variants?.[0]?.pricePaise ?? 0,
          compareAtPricePaise: p.variants?.[0]?.compareAtPricePaise,
          inStock: p.isAvailable !== false && (p.variants?.[0]?.availableStock ?? 0) > 0,
          stockCount: p.variants?.[0]?.availableStock ?? 0,
          isVeg: true,
          isMadeToOrder: p.variants?.[0]?.isPreorder ?? false,
          leadTimeMinutes: p.variants?.[0]?.leadTimeMinutes,
          imageUrl: p.imageUrl || '',
          gstPercent: typeof p.gstPercent === 'number' ? p.gstPercent : undefined,
          variants: (p.variants || []).map((v: any) => ({
            id: v.id,
            name: v.name,
            pricePaise: v.pricePaise,
            compareAtPricePaise: v.compareAtPricePaise,
            stockCount: v.availableStock ?? 0,
            sku: v.sku || undefined,
            barcode: v.barcode || undefined,
          })),
        }));
      }),
      catchError(err => {
        console.warn('Catalog API error or unreachable:', err);
        this.productsCache.delete(cacheKey);
        return of([]);
      }),
      shareReplay(1)
    );

    this.productsCache.set(cacheKey, { expiresAt: Date.now() + CATALOG_CACHE_TTL_MS, obs$ });
    return obs$;
  }

  uploadProductImage(payload: {
    productName?: string;
    fileName: string;
    mimeType: string;
    fileContentBase64: string;
  }): Observable<{ success: boolean; imageUrl: string; relativeUrl: string }> {
    return this.http.post<{ success: boolean; imageUrl: string; relativeUrl: string }>(
      '/api/v1/merchant/catalog/media',
      payload
    );
  }

  createProduct(product: ProductItem): Observable<any> {
    const payload = {
      name: product.title,
      description: product.description,
      category: product.category,
      outletId: product.outletId,
      imageUrl: product.imageUrl || undefined,
      variants: product.variants.length > 0
        ? product.variants.map(v => ({
            name: v.name,
            pricePaise: v.pricePaise,
            compareAtPricePaise: product.compareAtPricePaise,
            initialStock: v.stockCount || 10,
          }))
        : [
            {
              name: 'Standard',
              pricePaise: product.pricePaise,
              compareAtPricePaise: product.compareAtPricePaise,
              initialStock: product.stockCount || 10,
            },
          ],
    };

    return this.http.post<any>(this.baseUrl, payload).pipe(
      tap(() => this.invalidateProductsCache())
    );
  }

  updateProduct(productId: string, product: Partial<ProductItem>): Observable<any> {
    const payload: Record<string, any> = {};
    if (product.title !== undefined) payload['name'] = product.title;
    if (product.description !== undefined) payload['description'] = product.description;
    if (product.category !== undefined) payload['category'] = product.category;
    if (product.imageUrl !== undefined) payload['imageUrl'] = product.imageUrl;
    if (product.inStock !== undefined) payload['isAvailable'] = product.inStock;
    if (product.pricePaise !== undefined) payload['pricePaise'] = product.pricePaise;
    if (product.compareAtPricePaise !== undefined) payload['compareAtPricePaise'] = product.compareAtPricePaise;
    return this.http.put<any>(`${this.baseUrl}/${encodeURIComponent(productId)}`, payload).pipe(
      tap(() => this.invalidateProductsCache())
    );
  }

  deleteProduct(productId: string): Observable<any> {
    return this.http.delete<any>(`${this.baseUrl}/${encodeURIComponent(productId)}`).pipe(
      tap(() => this.invalidateProductsCache())
    );
  }

  updatePricing(productId: string, payload: { variantId: string; pricePaise: number }): Observable<any> {
    return this.http.patch<any>(`${this.baseUrl}/${productId}/pricing`, payload).pipe(
      tap(() => this.invalidateProductsCache())
    );
  }

  fetchMasterCatalog(params: {
    storeType?: string;
    category?: string;
    q?: string;
    outletId?: string;
  }): Observable<{
    packs: Array<{ code: string; label: string; emoji: string; description: string; count: number }>;
    categories: string[];
    total: number;
    items: any[];
  }> {
    const query: Record<string, string> = {};
    if (params.storeType && params.storeType !== 'ALL') query['storeType'] = params.storeType;
    if (params.category && params.category !== 'ALL') query['category'] = params.category;
    if (params.q && params.q.trim()) query['q'] = params.q.trim();
    if (params.outletId && params.outletId !== 'outlet-main') query['outletId'] = params.outletId;

    return this.http
      .get<any>('/api/v1/merchant/catalog/master', Object.keys(query).length > 0 ? query : undefined)
      .pipe(
        map((res) => {
          const data = res?.data ?? res;
          return {
            packs: data?.packs ?? [],
            categories: data?.categories ?? [],
            total: data?.total ?? 0,
            items: data?.items ?? [],
          };
        })
      );
  }

  adoptMasterCatalog(payload: {
    outletId?: string;
    items: Array<{
      masterProductId: string;
      customName?: string;
      isAvailable?: boolean;
      variants: Array<{
        masterVariantId: string;
        pricePaise: number;
        compareAtPricePaise?: number;
        initialStock: number;
      }>;
    }>;
  }): Observable<{ adoptedCount: number; skippedCount: number }> {
    return this.http.post<any>('/api/v1/merchant/catalog/master/adopt', payload).pipe(
      map((res) => {
        const data = res?.data ?? res;
        return {
          adoptedCount: data?.adoptedCount ?? 0,
          skippedCount: data?.skippedCount ?? 0,
        };
      })
    );
  }

  fetchList(outletId?: string): Observable<ProductItem[]> {
    return this.fetchProducts(outletId);
  }
}
