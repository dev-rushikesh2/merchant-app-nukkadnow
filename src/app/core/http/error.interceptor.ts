import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthStateService, TokenStorageService } from '@nukkadnow/auth-client';
import { ToastService } from '../feedback/toast.service';
import { MerchantTokenRefreshService } from '../auth/merchant-token-refresh.service';

let last401HandledAt = 0;

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toast = inject(ToastService);
  const router = inject(Router);
  const tokenStorage = inject(TokenStorageService);
  const authState = inject(AuthStateService);
  const refreshService = inject(MerchantTokenRefreshService);

  const clearSessionAndRedirect = () => {
    tokenStorage.clear();
    authState.logout();
    localStorage.removeItem('nk_active_tenant_id');
    localStorage.removeItem('nk_active_merchant_meta');

    const now = Date.now();
    if (now - last401HandledAt > 2500) {
      last401HandledAt = now;
      toast.show('Session expired. Please log in again.', 'error');
      void router.navigate(['/auth/login'], { replaceUrl: true });
    }
  };

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      console.error(`Merchant API Error [${req.method} ${req.url}]:`, error.status, error.message);

      const isAuthEndpoint =
        req.url.includes('/auth/login') ||
        req.url.includes('/auth/otp/') ||
        req.url.includes('/auth/request-otp') ||
        req.url.includes('/auth/verify-otp') ||
        req.url.includes('/auth/token/refresh');

      const rawMsg = error.error?.error?.message ?? error.error?.message;
      const resolvedMsg = Array.isArray(rawMsg) ? rawMsg.join(', ') : rawMsg;

      if (error.status === 401 && !isAuthEndpoint) {
        const refreshToken = tokenStorage.getRefreshToken();
        if (refreshToken && !req.headers.has('x-nk-retried-after-refresh')) {
          return refreshService.refreshAccessToken$().pipe(
            switchMap((outcome) => {
              if (outcome.ok && outcome.accessToken) {
                const retriedReq = req.clone({
                  headers: req.headers
                    .set('Authorization', `Bearer ${outcome.accessToken}`)
                    .set('x-nk-retried-after-refresh', '1'),
                });
                return next(retriedReq);
              }
              if (outcome.authRejected) {
                clearSessionAndRedirect();
              }
              return throwError(() => error);
            })
          );
        }

        clearSessionAndRedirect();
      } else if (error.status === 403 && !isAuthEndpoint) {
        toast.show(resolvedMsg || 'Access denied: You do not have permission for this action.', 'error');
      } else if (error.status === 422) {
        toast.show(resolvedMsg || 'Validation error: Please review the entered details.', 'warning');
      } else if (error.status >= 500 && !isAuthEndpoint) {
        toast.show('Server temporarily unavailable. Please retry in a moment.', 'error');
      } else if (error.status === 0) {
        toast.show('Network offline or backend gateway unreachable.', 'error');
      }

      return throwError(() => error);
    })
  );
};
