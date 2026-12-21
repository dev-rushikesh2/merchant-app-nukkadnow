import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService, TokenStorageService } from '@nukkadnow/auth-client';
import { isApprovedMerchantUser } from './merchant-auth.utils';
import { MerchantTokenRefreshService } from './merchant-token-refresh.service';

export const merchantAuthGuard: CanActivateFn = async () => {
  const authState = inject(AuthStateService);
  const tokenStorage = inject(TokenStorageService);
  const refreshService = inject(MerchantTokenRefreshService);
  const router = inject(Router);

  const token = tokenStorage.getAccessToken();
  const refreshToken = tokenStorage.getRefreshToken();
  const user = authState.user();
  const hasRegisteredTenant = isApprovedMerchantUser(user);

  // Fast path: valid stored session and non-expired access token
  if (authState.isAuthenticated() && !refreshService.isTokenExpiredOrExpiring(token) && hasRegisteredTenant) {
    return true;
  }

  // Persistent session path: access token expired or missing, but refresh token exists
  if (refreshToken && hasRegisteredTenant) {
    const outcome = await refreshService.refreshAccessToken();
    if (outcome.ok) {
      return true;
    }
    // Keep the shop user logged in when offline or gateway is temporarily unreachable
    if (outcome.networkFailure) {
      return true;
    }
  }

  // No refresh token, unapproved merchant, or backend explicitly revoked the session
  tokenStorage.clear();
  authState.logout();
  localStorage.removeItem('nk_active_tenant_id');
  localStorage.removeItem('nk_active_merchant_meta');
  void router.navigate(['/auth/login'], { replaceUrl: true });
  return false;
};
