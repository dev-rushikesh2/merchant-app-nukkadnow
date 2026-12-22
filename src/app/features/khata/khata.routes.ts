import { Routes } from '@angular/router';

export const KHATA_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/khata-list.page').then(m => m.KhataListPageComponent),
  },
  {
    path: ':customerId',
    loadComponent: () => import('./pages/khata-detail.page').then(m => m.KhataDetailPageComponent),
  },
];
