import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthStateService, TokenStorageService } from '@nukkadnow/auth-client';
import { ToastService } from '../feedback/toast.service';

let last401HandledAt = 0;

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toast = inject(ToastService);
  const router = inject(Router);
  const tokenStorage = inject(TokenStorageService);
  const authState = inject(AuthStateService);

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      console.error(`Merchant API Error [${req.method} ${req.url}]:`, error.status, error.message);

      if (error.status === 401) {
        const isAuthEndpoint =
          req.url.includes('/auth/login') ||
          req.url.includes('/auth/otp/') ||
          req.url.includes('/auth/request-otp') ||
          req.url.includes('/auth/verify-otp');

        if (!isAuthEndpoint) {
          tokenStorage.clear();
          authState.logout();
          localStorage.removeItem('nk_active_tenant_id');
          localStorage.removeItem('nk_active_merchant_meta');

          const now = Date.now();
          if (now - last401HandledAt > 2500) {
            last401HandledAt = now;
            toast.show('Session expired. Please log in again.', 'error');
            void router.navigate(['/auth/login'], { queryParams: { mode: 'login' }, replaceUrl: true });
          }
        }
      } else if (error.status === 403) {
        toast.show(error.error?.message || 'Access denied: You do not have permission for this action.', 'error');
      } else if (error.status === 422) {
        toast.show(error.error?.message || 'Validation error: Please review the entered details.', 'warning');
      } else if (error.status >= 500) {
        toast.show('Server temporarily unavailable. Please retry in a moment.', 'error');
      } else if (error.status === 0) {
        toast.show('Network offline or backend gateway unreachable.', 'error');
      }

      return throwError(() => error);
    })
  );
};
