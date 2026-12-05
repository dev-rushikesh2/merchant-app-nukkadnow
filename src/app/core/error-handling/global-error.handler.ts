import { ErrorHandler, Injectable, inject } from '@angular/core';
import { ToastService } from '../feedback/toast.service';

@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private readonly toast = inject(ToastService);
  private lastAlertTime = 0;

  handleError(error: unknown): void {
    const errorMsg = error instanceof Error ? error.message : String(error);

    console.error('Unhandled merchant client error:', {
      message: errorMsg,
      timestamp: new Date().toISOString(),
      url: typeof window !== 'undefined' ? window.location.href : '',
      error,
    });

    const now = Date.now();
    if (now - this.lastAlertTime > 8000) {
      this.lastAlertTime = now;
      this.toast.show('Something unexpected occurred. Please try again.', 'warning');
    }
  }
}
