import { Injectable, inject, InjectionToken } from '@angular/core';
import { Observable, Subject } from 'rxjs';

export const WS_BASE_URL = new InjectionToken<string>('WS_BASE_URL', {
  providedIn: 'root',
  factory: () => 'ws://localhost:4000/ws'
});

@Injectable({ providedIn: 'root' })
export class WebSocketAdapter {
  private wsBaseUrl = inject(WS_BASE_URL, { optional: true }) || 'ws://localhost:4000/ws';
  private socket: WebSocket | null = null;
  private messageSubject = new Subject<any>();

  connect(url: string): Observable<any> {
    if (typeof window === 'undefined') return this.messageSubject.asObservable();
    try {
      const base = this.wsBaseUrl.replace(/\/+$/, '');
      const fullUrl =
        url.startsWith('ws://') || url.startsWith('wss://')
          ? url
          : `${base}${url.startsWith('/') ? '' : '/'}${url}`;
      this.socket = new WebSocket(fullUrl);
      this.socket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          this.messageSubject.next(parsed);
        } catch (err) {
          console.error('Failed to parse WebSocket message', err);
        }
      };
      this.socket.onerror = () => {};
    } catch {
      // Ignore WebSocket initialization errors on constrained networks
    }
    return this.messageSubject.asObservable();
  }

  send(data: unknown): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(data));
    }
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
