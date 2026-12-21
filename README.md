# NukkadNow Merchant Portal (`merchant-app-nukkadnow`)

The standalone web and mobile merchant management application for NukkadNow quick-commerce.

## 🚀 Features (30 Screens)
- **Merchant Authentication & 7-Step Onboarding Wizard**: Store details, FSSAI/GSTIN documents, bank details, delivery zones, operating hours.
- **Merchant Dashboard**: Live shop open/paused toggle, today's GMV, order volume, live queue size, and instant order alerts.
- **Live Order Management**: Real-time incoming, in-kitchen, ready, completed tabs, customer calling, and pickup token verification.
- **Kitchen Queue Board (KDS)**: Fullscreen TV Kitchen Display System, token status progression, and voice announcement chime.
- **Walk-in POS & Counter Billing**: Instant barcode search, quick category pills, multi-mode payment (Cash, UPI, Card, Due), and print receipt generator.
- **Product & Category Management**: Dynamic image uploader, dietary tagging, MRP vs selling discount calculator, low stock threshold.
- **Inventory & Stock Adjustment**: Audit trail, stock restock/wastage drawer, projected inventory preview.
- **Capacity & Slots**: 15m/30m/45m intervals, slot order limits, blackout window scheduler, and scheduled pre-orders.
- **Delivery & Staff Management**: Self-delivery radius slider, serviceable pincodes, 4-digit staff PIN switcher, and role permissions.
- **Business Analytics & Settings**: GMV revenue trend chart, sales channel distribution, sound alerts, and store profile.

---

## 📋 Comprehensive Changelog & Architectural Log

### [Release: 2026-12-21] — Next-Gen Shop POS (Phases 1–5), Persistent Login, Light Theme & Professional Icons

- **Persistent Merchant Login (No Forced Relogin):**
  - Added `MerchantTokenRefreshService` (`src/app/core/auth/merchant-token-refresh.service.ts`) with single-flight refresh deduplication, offline-safe session retention (`status === 0` / `5xx` never logs users out), and proactive refresh on startup, app resume (`visibilitychange`), reconnect (`online`), and every 10 minutes.
  - Updated `merchantAuthGuard`, `errorInterceptor`, and `AppComponent` so expired access tokens refresh silently and retry failed `401` requests transparently.
- **Next-Gen Counter POS (`/walkin-orders`, Phases 1–5):**
  - **Core Speed POS:** Dual mode (`Retail / Kirana` & `Food / KOT`), real HID USB/Bluetooth + Camera barcode scanning (`BarcodeDetector`), multi-variant picker, decimal loose-weight editor (`100g`–`5kg` & `₹` worth calculator), 2-tap **Quick Add**, **Hold / Recall Bills** (up to 10), keyboard shortcuts (`F2`, `F4`, `F6`, `F8`, `F9`, `F10`, `Esc`), auto-favorites strip, and MRP savings banner.
  - **GST, Payments & Receipts:** Integer-paise per-item GST engine (CGST/SGST, tax-inclusive & exclusive), `%`/`₹` discounts, dynamic exact-amount **UPI QR**, **Cash Tendered & Change Due** calculator, **Split Payments**, `58mm`/`80mm` thermal print layout, **Bluetooth ESC/POS** printing (`pos-escpos.service.ts`), and 1-tap **WhatsApp** bill share.
  - **Offline-First:** IndexedDB catalog mirror (`pos-catalog-db.service.ts`) + offline bill queue with `idempotencyKey` auto-sync.
  - **Khata, Returns & Shift Z-Report (`pos-ops-modal.component.ts`):** Customer Udhaar/Khata ledger with partial settlements & WhatsApp reminders, recent bills lookup/reprint/returns, and cash drawer open/close X/Z-Report with variance tracking.
  - **Pro Features:** Table floor grid with occupied indicators & station-wise KOT routing (`pos-kot-panel.component.ts`), plus Hindi/Marathi/English **Voice Quick-Add** (`pos-voice.service.ts`).
- **UI/UX Polish & Real Data Only:**
  - Switched sidebar to a unified **Soft Lavender-White (`#F8F7FF`)** light theme with slim lavender scrollbar; hid main right-edge scrollbar cleanly.
  - Created reusable Lucide-style outline SVG icon component (`pos-icon.component.ts`) and upgraded Sidebar (all 16 items), Counter POS, Khata/Returns/Shift modal, KOT panel, Dashboard, and Notifications from emojis to crisp vector icons.
  - Upgraded **Home Dashboard** with Needs Attention strip, POS-first quick actions, live Cash/UPI/Card/Udhaar split, Low Stock Alerts, Pending Khata reminders, and honest empty states.
  - Moved audio & background push toggles into **Settings** and simplified **Notifications** to a clean live-only feed (filtering out legacy test-push rows).
  - Compacted **Quick Setup (Master List)** to a small `⚡ Master List` corner pill in Catalogue.

### [Release: 2026-12-02] — Multi-Role Approval Login Fix, Master Catalog Setup, Topbar Wave Header & Light Android Theme

- **Approved Merchant OTP Login Fix ([merchant-auth.utils.ts](file:///C:/Nukkadnow/merchant-app-nukkadnow/src/app/core/auth/merchant-auth.utils.ts)):**
  - Fixed login rejection for approved merchants holding both `MERCHANT_OWNER` (or outlet assignment) and a residual `PENDING_MERCHANT` role via centralized `isApprovedMerchantUser()` checks in `login.page.ts`, `verify-otp.page.html`, `merchant-auth.guard.ts`, and `auth.store.ts`.
- **Master Catalog Starter Pack Adoption ([master-catalog-setup.page.ts](file:///C:/Nukkadnow/merchant-app-nukkadnow/src/app/features/catalogue/pages/master-catalog-setup.page.ts)):**
  - Added fast merchant onboarding wizard to preview and bulk-adopt store-type Master Catalog templates populated with verified Unsplash product imagery.
- **Merchant Header & Hero Wave Redesign (`topbar.component.ts`, `sidebar.component.ts`, `dashboard-list.page.scss`):**
  - Updated Merchant topbar navigation, owner/staff mode indicators, and dashboard hero greeting header with purple-to-amber wave aesthetic.
- **QR Ordering, Staff PIN, Sound Alerts & Light Android Theme (`MainActivity.java`, `values*/styles.xml`):**
  - Added storefront QR poster downloads, permission-gated staff PIN role switching, customizable dual-chime sound alerts, `@capacitor/geolocation`, `android-back-button.service.ts`, light status/navigation bar system chrome, production Dockerfile/Nginx/CI workflow, and updated Merchant launcher/splash assets.

### [Release: 2026-11-19] — Android Native APK & Mandatory Splash / Authentication Gate
- **Capacitor 6 Android Integration:** Configured `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, and `@capacitor/splash-screen` with `appId: com.nukkadnow.merchant`.
- **Mandatory Splash Screen & Auth Gate:**
  - Launching the Android APK displays the native brand splash screen (`#2E1065` background).
  - Webview initial landing enforces the Splash Screen view mode with 3D storefront vector illustration and two primary actions: **"Login to Shop"** and **"Register New Shop"**.
  - All store management routes (`/dashboard`, `/order-inbox`, `/walkin-orders`, `/queue-board`, `/catalogue`, `/inventory`, `/preorders`, `/outlets`, etc.) are protected with `merchantAuthGuard`.
  - Unauthenticated visits automatically redirect to `/auth/login` (splash view mode).
  - Verified OTP and Demo Shop logins persist session credentials (`nk_merchant_user`) to local storage and route immediately to `/dashboard`.
- **Standalone Android APK Generation:**
  - Compiled using Android Studio toolchain (Microsoft OpenJDK 17 + Android SDK 34 + Gradle 8.2.1).
  - Generated output debug APK: `c:\Nukkadnow\NukkadNow-Merchant.apk` (4.20 MB).

### [Release: 2026-11-18] — Dynamic POS Billing, OpenStreetMap Leaflet Geofencing & Audio Chime Alerts

#### 1. Delivery & Fleet Management with Real OpenStreetMap Leaflet Map (`/delivery-settings`)
- **Interactive Leaflet Map Integration:** Replaced static vector diagram with live OpenStreetMap tiles centered dynamically on the active merchant's coordinates (`Nagpur Sitabuldi`, `Nagpur Dharampeth`, `Akola Civil Lines`, `Akola Ramdaspeth`).
- **Dynamic Store Marker Beacon:** Animated store pin featuring the merchant's avatar icon, store name, and full street address popup.
- **Reactive Geofence Radius Circle:** Dynamic `L.circle` that expands/contracts smoothly in real time as the merchant adjusts the radius slider ($1.0\text{ to }15.0\text{ km}$) or taps quick preset buttons ($2, 3, 5, 6, 8, 10, 15\text{ km}$).
- **Coverage Area Calculation:** Computes total coverage surface in square kilometers ($\text{km}^2 = \pi r^2$) dynamically.
- **Fullscreen Interactive Map View:** Added fullscreen mode toggle (`⛶ Fullscreen`) with floating controls, auto-reflow (`map.invalidateSize()`), store re-centering button (`🎯 Re-center`), and floating radius selector.
- **In-Store Rider Fleet:** Roster for managing personal store riders (name, phone, two-wheeler registration).

#### 2. Walk-in Order & Counter POS Billing (`/walkin-orders`)
- **Backend API Integration:** Connected directly to `CatalogueApi.fetchProducts()` with tenant-scoped outlet resolution.
- **Category Filter Pills:** Dynamic category pills (`All`, `Beverages`, `Snacks`, `Dairy`, `Grocery`, etc.) derived from real catalogue items.
- **Fast-Touch Item Addition:** Instant addition to ticket with stock status checks and item counter.
- **Discount & Tax Computation:** Quick discount selectors ($0\%, 5\%, 10\%, 15\%$), automated $5\%$ GST calculation, subtotal, and grand total.
- **Multi-Mode Payment & Token Creation:** Support for `UPI`, `Cash`, `Card`, and `Udhaar (Due)` payments with thermal receipt preview and direct KDS kitchen dispatch.
- **Empty States:** Enhanced empty state distinguishing between active search query non-matches and empty category collections.

#### 3. Notifications, Audio Chimes & Pilot UAT (`/notifications`)
- **Realtime WebSocket Monitor:** Visual indicator displaying live WebSocket connection state with offline queue fallback.
- **Web Audio API Dual-Chime Synthesizer:** Built-in synthesizer generating dual-frequency order alert chimes ($800\text{ Hz} / 1200\text{ Hz}$) audible across noisy bazaar counters without MP3 dependencies.
- **Background Push Alerts:** Notification preference switch for background alert reception.
- **Nagpur Pilot Launch UAT Sign-Off:** 6-point checklist verifying device accessibility (4GB Android), offline transaction safety, address masking, and ESC/POS thermal printing.


## 🛠️ Development Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Start development server (runs on http://localhost:4200)
pnpm start
# or
npm start

# 3. Production build
pnpm run build:prod
# or
npm run build:prod
```
