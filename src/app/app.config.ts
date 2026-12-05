import { ApplicationConfig, ErrorHandler, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { tenantHeaderInterceptor } from './core/http/tenant-header.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { baseUrlInterceptor } from './core/http/base-url.interceptor';
import { GlobalErrorHandler } from './core/error-handling/global-error.handler';
import { environment } from '../environments/environment';
import { WS_BASE_URL } from '@nukkadnow/api-client';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(
      // Order matters: baseUrl runs first (prepends gateway URL),
      // then tenantHeader adds auth/tenant headers, then error handles failures.
      withInterceptors([baseUrlInterceptor, tenantHeaderInterceptor, errorInterceptor])
    ),
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    { provide: WS_BASE_URL, useValue: environment.wsGatewayUrl }
  ]
};
