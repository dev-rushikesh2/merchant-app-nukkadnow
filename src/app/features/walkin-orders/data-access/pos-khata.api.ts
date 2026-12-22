import { Injectable, inject } from '@angular/core';
import { HttpClientAdapter } from '@nukkadnow/api-client';
import { Observable } from 'rxjs';

export interface KhataSyncCustomerDto {
  id: string;
  name: string;
  phone: string;
  address?: string;
  balancePaise: number;
  creditLimitPaise: number;
  updatedAt: string;
  entries?: KhataSyncEntryDto[];
}

export interface KhataSyncEntryDto {
  id: string;
  ledgerId: string;
  type: 'UDHAAR' | 'PAYMENT' | 'RETURN_CREDIT';
  amountPaise: number;
  paymentMode?: string | null;
  billRef?: string | null;
  note?: string | null;
  voided?: boolean;
  voidReason?: string | null;
  voidedAt?: string | null;
  createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class PosKhataApi {
  private readonly http = inject(HttpClientAdapter);
  private readonly baseUrl = '/api/v1/merchant/pos/khata';

  listCustomers(): Observable<{ success: boolean; customers: KhataSyncCustomerDto[] }> {
    return this.http.get<{ success: boolean; customers: KhataSyncCustomerDto[] }>(this.baseUrl);
  }

  listEntries(customerId: string): Observable<{ success: boolean; customer: KhataSyncCustomerDto; entries: KhataSyncEntryDto[] }> {
    return this.http.get<{ success: boolean; customer: KhataSyncCustomerDto; entries: KhataSyncEntryDto[] }>(
      `${this.baseUrl}/${encodeURIComponent(customerId)}/entries`
    );
  }

  upsertCustomer(payload: { name: string; phone?: string; address?: string; creditLimitPaise?: number }): Observable<{ success: boolean; data: KhataSyncCustomerDto }> {
    return this.http.post<{ success: boolean; data: KhataSyncCustomerDto }>(this.baseUrl, payload);
  }

  updateCustomer(customerId: string, payload: { name?: string; phone?: string; address?: string; creditLimitPaise?: number }): Observable<{ success: boolean; data: KhataSyncCustomerDto }> {
    return this.http.patch<{ success: boolean; data: KhataSyncCustomerDto }>(`${this.baseUrl}/${encodeURIComponent(customerId)}`, payload);
  }

  deleteCustomer(customerId: string): Observable<{ success: boolean; deletedId: string }> {
    return this.http.delete<{ success: boolean; deletedId: string }>(`${this.baseUrl}/${encodeURIComponent(customerId)}`);
  }

  recordEntry(
    customerId: string,
    payload: { type: 'UDHAAR' | 'PAYMENT' | 'RETURN_CREDIT'; amountPaise: number; paymentMode?: string; billRef?: string; note?: string; idempotencyKey?: string }
  ): Observable<{ success: boolean; deduplicated?: boolean; data: { entry: KhataSyncEntryDto; customer: KhataSyncCustomerDto } }> {
    return this.http.post<{ success: boolean; deduplicated?: boolean; data: { entry: KhataSyncEntryDto; customer: KhataSyncCustomerDto } }>(
      `${this.baseUrl}/${encodeURIComponent(customerId)}/entries`,
      payload
    );
  }

  reverseEntry(
    customerId: string,
    entryId: string,
    reason: string
  ): Observable<{ success: boolean; data: { entry: KhataSyncEntryDto; customer: KhataSyncCustomerDto } }> {
    return this.http.post<{ success: boolean; data: { entry: KhataSyncEntryDto; customer: KhataSyncCustomerDto } }>(
      `${this.baseUrl}/${encodeURIComponent(customerId)}/entries/${encodeURIComponent(entryId)}/reverse`,
      { reason }
    );
  }
}
