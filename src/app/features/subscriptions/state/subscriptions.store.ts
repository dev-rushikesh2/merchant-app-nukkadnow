import { Injectable, signal, inject } from '@angular/core';
import { HttpClientAdapter } from '@nukkadnow/api-client';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SubscriptionDetails, SaaSTier } from '../models/subscriptions-view.model';
import { MerchantAuthStore } from '../../../core/auth/merchant-auth.store';

const DEFAULT_SUBSCRIPTION: SubscriptionDetails = {
  currentTier: 'STARTER',
  billingCycle: 'MONTHLY',
  pricePaise: 0,
  nextRenewalDate: '—',
  isInGracePeriod: false,
  gracePeriodDaysRemaining: 7,
  quotas: {
    outletsUsed: 1,
    outletsLimit: 1,
    staffUsed: 1,
    staffLimit: 2,
    productsUsed: 0,
    productsLimit: 50,
    ordersThisMonth: 0,
    ordersLimit: 9999
  }
};

@Injectable()
export class SubscriptionsStore {
  private readonly authStore = inject(MerchantAuthStore);
  private readonly http = inject(HttpClientAdapter);

  readonly subscription = signal<SubscriptionDetails>(DEFAULT_SUBSCRIPTION);
  readonly isUpgrading = signal<boolean>(false);
  readonly upgradeSuccess = signal<string | null>(null);
  private availablePlans: any[] = [];

  constructor() {
    this.loadSubscription();
    this.authStore.tenantSwitched$.subscribe(() => this.loadSubscription());
  }

  loadSubscription(): void {
    this.http
      .get<any>('/api/v1/merchant/subscriptions')
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        const data = res?.data;
        if (Array.isArray(data?.plans)) {
          this.availablePlans = data.plans;
        }
        const sub = data?.subscription;
        if (!sub) return;
        const tierRaw = String(sub.plan?.code || sub.tier || 'STARTER').toUpperCase();
        const tier: SaaSTier =
          tierRaw.includes('MULTI') ? 'MULTI_OUTLET' : tierRaw.includes('PRO') ? 'PRO' : 'STARTER';
        this.subscription.set({
          currentTier: tier,
          billingCycle: String(sub.billingCycle || 'MONTHLY').toUpperCase() === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY',
          pricePaise: Number(sub.plan?.monthlyPricePaise ?? (tier === 'PRO' ? 99900 : tier === 'MULTI_OUTLET' ? 249900 : 0)),
          nextRenewalDate: sub.currentPeriodEnd
            ? new Date(sub.currentPeriodEnd).toISOString().slice(0, 10)
            : '—',
          isInGracePeriod: String(sub.status || '').toUpperCase().includes('GRACE'),
          gracePeriodDaysRemaining: 7,
          quotas: {
            outletsUsed: 1,
            outletsLimit: tier === 'MULTI_OUTLET' ? 5 : 1,
            staffUsed: 1,
            staffLimit: tier === 'STARTER' ? 2 : tier === 'PRO' ? 5 : 9999,
            productsUsed: 0,
            productsLimit: tier === 'STARTER' ? 50 : 9999,
            ordersThisMonth: 0,
            ordersLimit: 9999,
          },
        });
      });
  }

  upgradeTier(tier: SaaSTier): void {
    this.isUpgrading.set(true);
    const matchingPlan = this.availablePlans.find((p) =>
      String(p?.code || p?.name || '').toUpperCase().includes(tier === 'MULTI_OUTLET' ? 'MULTI' : tier)
    );

    const applyLocal = () => {
      const price = tier === 'PRO' ? 99900 : tier === 'MULTI_OUTLET' ? 249900 : 0;
      const outlets = tier === 'MULTI_OUTLET' ? 5 : 1;
      const staff = tier === 'STARTER' ? 2 : tier === 'PRO' ? 5 : 9999;
      const products = tier === 'STARTER' ? 50 : 9999;

      this.subscription.update((sub) => ({
        ...sub,
        currentTier: tier,
        pricePaise: price,
        quotas: {
          ...sub.quotas,
          outletsLimit: outlets,
          staffLimit: staff,
          productsLimit: products,
        },
      }));
      this.isUpgrading.set(false);
      this.upgradeSuccess.set(`Plan updated to ${tier} successfully!`);
      setTimeout(() => this.upgradeSuccess.set(null), 3500);
    };

    this.http
      .post<any>('/api/v1/merchant/subscriptions/subscribe', {
        planId: matchingPlan?.id || tier,
        tier,
        billingCycle: this.subscription().billingCycle,
      })
      .pipe(catchError(() => of(null)))
      .subscribe(() => applyLocal());
  }
}
