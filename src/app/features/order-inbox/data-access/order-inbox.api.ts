import { Injectable, inject } from '@angular/core';
import { HttpClientAdapter } from '@nukkadnow/api-client';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { OrderInboxItem } from '../models/order-inbox-view.model';

export interface OrderApiResponse {
  success: boolean;
  data: any[];
  liveOrders?: any[];
  pastOrders?: any[];
  summary?: {
    total: number;
    new: number;
    preparing: number;
    ready: number;
    completed: number;
  };
}

@Injectable({ providedIn: 'root' })
export class OrderInboxApi {
  private readonly http = inject(HttpClientAdapter);
  private readonly baseUrl = '/api/v1/merchant/orders';

  fetchOrders(params?: { status?: string; subTab?: string; q?: string }): Observable<OrderApiResponse> {
    return this.http.get<OrderApiResponse>(this.baseUrl, params);
  }

  fetchList(params?: any): Observable<OrderApiResponse> {
    return this.fetchOrders(params);
  }

  updateOrderStatus(
    orderId: string,
    status: 'New' | 'Preparing' | 'Ready' | 'OUT_FOR_DELIVERY' | 'Out for Delivery' | 'Completed' | 'Cancelled',
    prepMinutes?: number,
    options?: {
      autoAdvance?: boolean;
      targetFinalStatus?: 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED';
    }
  ): Observable<any> {
    const cleanId = encodeURIComponent(orderId.replace('#', ''));
    return this.http.patch<any>(`${this.baseUrl}/${cleanId}/status`, {
      status,
      ...(prepMinutes !== undefined ? { prepMinutes } : {}),
      ...(options?.autoAdvance !== undefined ? { autoAdvance: options.autoAdvance } : {}),
      ...(options?.targetFinalStatus ? { targetFinalStatus: options.targetFinalStatus } : {}),
    });
  }

  getOrderDetails(orderId: string): Observable<any> {
    const cleanId = encodeURIComponent(orderId.replace('#', ''));
    return this.http.get<any>(`${this.baseUrl}/${cleanId}`);
  }

  createWalkinOrder(payload: any): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/walkin`, payload);
  }

  verifyToken(orderId: string, token: string): Observable<{ success: boolean; verified: boolean; message?: string }> {
    const cleanId = encodeURIComponent(orderId.replace('#', ''));
    return this.http.post<any>(`${this.baseUrl}/${cleanId}/verify-token`, { token });
  }

  addNote(orderId: string, note: string): Observable<{ success: boolean; notes: string; message?: string }> {
    const cleanId = encodeURIComponent(orderId.replace('#', ''));
    return this.http.post<any>(`${this.baseUrl}/${cleanId}/notes`, { note });
  }
}
