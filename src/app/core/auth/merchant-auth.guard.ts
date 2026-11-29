import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService, TokenStorageService } from '@nukkadnow/auth-client';

function isTokenExpired(token: string | null): boolean {
  if (!token) return true;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const payload = JSON.parse(jsonPayload);
    if (!payload.exp) return false;
    return Date.now() >= payload.exp * 1000;
  } catch {
    return true;
  }
}

export const merchantAuthGuard: CanActivateFn = () => {
  const authState = inject(AuthStateService);
  const tokenStorage = inject(TokenStorageService);
  const router = inject(Router);

  const token = tokenStorage.getAccessToken();
  const user = authState.user();
  const roles = Array.isArray(user?.roles) ? (user.roles as unknown as string[]) : [];
  const hasRegisteredTenant = !!user?.tenantId && !roles.includes('PENDING_MERCHANT');

  if (authState.isAuthenticated() && !isTokenExpired(token) && hasRegisteredTenant) {
    return true;
  }

  // Token missing, expired, or unregistered/unapproved merchant: clear session and redirect to login
  tokenStorage.clear();
  authState.logout();
  localStorage.removeItem('nk_active_tenant_id');
  localStorage.removeItem('nk_active_merchant_meta');
  router.navigate(['/auth/login'], { queryParams: { mode: 'login' } });
  return false;
};
