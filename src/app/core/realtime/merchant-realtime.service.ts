import { Injectable, inject } from '@angular/core';
import { WebSocketAdapter } from '@nukkadnow/api-client';
import { AudioAlertService } from './audio-alert.service';

@Injectable({ providedIn: 'root' })
export class MerchantRealtimeService {
  private ws = inject(WebSocketAdapter);
  private audio = inject(AudioAlertService);

  connectOrderInbox(outletId: string, tenantId?: string) {
    const suffix = tenantId ? `/tenants/${tenantId}/outlets/${outletId}/inbox-stream` : `/merchant/outlets/${outletId}/inbox-stream`;
    return this.ws.connect(suffix);
  }

  notifyOrderReceived(): void {
    this.audio.playOrderReceivedSound();
  }

  notifyGeneralNotification(): void {
    this.audio.playNotificationSound();
  }

  /** Backwards-compatible alias for incoming customer order chimes. */
  notifyNewOrder(): void {
    this.notifyOrderReceived();
  }
}
