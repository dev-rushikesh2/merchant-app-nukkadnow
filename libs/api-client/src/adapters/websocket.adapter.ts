import { Injectable, inject, InjectionToken } from '@angular/core';
import { Observable, Subject } from 'rxjs';

export const WS_BASE_URL = new InjectionToken<string>('WS_BASE_URL', {
  providedIn: 'root',
  factory: () => 'wss://api.nukkadnow.rushi.cloud/ws'
});

@Injectable({ providedIn: 'root' })
export class WebSocketAdapter {
  private wsBaseUrl = inject(WS_BASE_URL, { optional: true }) || 'wss://api.nukkadnow.rushi.cloud/ws';
  private socket: WebSocket | null = null;
  private messageSubject = new Subject<any>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private currentUrl = '';

  connect(url: string): Observable<any> {
    if (typeof window === 'undefined') return this.messageSubject.asObservable();
    this.currentUrl = url;
    this.openSocket(url);
    return this.messageSubject.asObservable();
  }

  private resolveSocketIoUrl(): string {
    const base = this.wsBaseUrl
      .replace(/^http:\/\//, 'ws://')
      .replace(/^https:\/\//, 'wss://')
      .replace(/\/ws\/?$/, '')
      .replace(/\/+$/, '');
    return `${base}/socket.io/?EIO=4&transport=websocket`;
  }

  private extractRoomJoins(url: string): Array<[string, string]> {
    const joins: Array<[string, string]> = [];
    const outletMatch = url.match(/\/outlets\/([^/]+)/);
    if (outletMatch?.[1]) joins.push(['join_outlet_room', outletMatch[1]]);
    const tenantMatch = url.match(/\/tenants\/([^/]+)/);
    if (tenantMatch?.[1]) joins.push(['join_tenant_room', tenantMatch[1]]);
    const orderMatch = url.match(/\/orders\/([^/]+)/);
    if (orderMatch?.[1]) joins.push(['join_order_room', orderMatch[1]]);
    return joins;
  }

  private openSocket(url: string): void {
    this.clearReconnect();
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      this.socket.close();
    }

    try {
      const socketUrl =
        url.startsWith('ws://') || url.startsWith('wss://')
          ? url
          : this.resolveSocketIoUrl();

      const ws = new WebSocket(socketUrl);
      this.socket = ws;

      ws.onmessage = (event) => {
        const raw = typeof event.data === 'string' ? event.data : '';
        if (!raw) return;

        // Engine.IO open packet ("0{...}") -> send Socket.IO connect ("40")
        if (raw.startsWith('0')) {
          try { ws.send('40'); } catch {}
          return;
        }
        // Engine.IO ping ("2") -> reply pong ("3")
        if (raw === '2') {
          try { ws.send('3'); } catch {}
          return;
        }
        // Socket.IO connect ack ("40{...}") -> join outlet/tenant/order rooms
        if (raw.startsWith('40')) {
          for (const [evName, roomId] of this.extractRoomJoins(url)) {
            try { ws.send(`42${JSON.stringify([evName, roomId])}`); } catch {}
          }
          return;
        }
        // Socket.IO event packet ("42[\"event\", payload]")
        if (raw.startsWith('42')) {
          try {
            const parsed = JSON.parse(raw.slice(2));
            if (Array.isArray(parsed) && parsed.length >= 2) {
              const [eventName, data] = parsed;
              if (data && typeof data === 'object' && data.type) {
                this.messageSubject.next(data);
              } else {
                this.messageSubject.next({ type: String(eventName), data });
              }
            }
          } catch {}
        }
      };

      ws.onclose = () => {
        if (this.currentUrl === url) {
          this.reconnectTimer = setTimeout(() => {
            if (this.currentUrl === url) this.openSocket(url);
          }, 8000);
        }
      };

      ws.onerror = () => {};
    } catch {
      // Fallback polling stays active
    }
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  send(data: unknown): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(typeof data === 'string' ? data : JSON.stringify(data));
    }
  }

  disconnect(): void {
    this.currentUrl = '';
    this.clearReconnect();
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
