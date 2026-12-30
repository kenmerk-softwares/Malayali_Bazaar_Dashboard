# Super Coins Wallet — Simplified Settings & How It Works

> **Company:** AsianAvenue &nbsp;|&nbsp; **Owner:** Anoop T Sunny &nbsp;|&nbsp; **Copyright:** © 2026 AsianAvenue. All Rights Reserved.

This document explains how the simplified **Super Coins & Wallet** system works across the Admin Dashboard, Cloud Functions, and Checkout/Order flows.

---

## 1. Settings Stored in Firestore (`wallet_settings/default`)

When you save from **Super Coins & Wallet Settings** in the dashboard (`src/Components/Pages/Settings/WalletSettings.jsx`), `manageWalletSettings` writes this clean structure to `wallet_settings/default`:

| Field | Example | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Master on/off switch for earning and redeeming Super Coins. |
| `coinName` | `"Super Coins"` | Display name of the coin. |
| `currency` | `"EUR"` | Currency code used for conversion. |
| `conversion.coinsPerCurrencyUnit` | `100` | How many coins equal €1.00. |
| `conversion.currencyPerCoin` | `0.01` | Auto-calculated as `1 / coinsPerCurrencyUnit`. |
| `earnRules.earnRatePercent` | `2` | Percentage of eligible order subtotal earned as coins. |
| `earnRules.maxCoinsPerOrder` | `500` | Max coins earned per order (`0` = no cap). |
| `redeemRules.minCoinsToRedeem` | `100` | Minimum coins required to redeem at checkout. |
| `redeemRules.maxRedeemPercentOfOrder` | `20` | Max percentage of eligible subtotal payable with coins. |
| `bonuses.signupBonusCoins` | `50` | Coins awarded on signup (`0` = disabled). |
| `bonuses.firstOrderBonusCoins` | `100` | Coins awarded on first delivered order (`0` = disabled). |
| `expiry.expiryEnabled` | `true` | `true` when `coinExpiryDays > 0`, otherwise `false`. |
| `expiry.coinExpiryDays` | `180` | Days before earned coins expire (`null` = never expires). |
| `deliveryMethods.normal` | `true` | Allow earning/redeeming on **Normal Delivery**. |
| `deliveryMethods.monthly_van` | `true` | Allow earning/redeeming on **Monthly Van**. |
| `deliveryMethods.courier` | `true` | Allow earning/redeeming on **Courier**. |
| `allowWithPromoCode` | `true` | Allow earning/redeeming when a promo code is applied. |

---

## 2. Admin Dashboard Flow (`WalletSettings.jsx` → `manageWalletSettings`)

1. **Load (`action: "get"`):** Fetches `wallet_settings/default` (merged with defaults if missing) and sets the form state directly.
2. **Save (`action: "update"`):**
   - Computes `currencyPerCoin = 1 / coinsPerCurrencyUnit` and `expiryEnabled = coinExpiryDays > 0`.
   - `updateWalletSettingsService` validates the payload and overwrites `wallet_settings/default` cleanly (so old unused fields are not kept).

---

## 3. Redemption & Earning Formulas (`wallet.service.js`)

### Redemption (`calculateCoinRedemption`)
1. **Checks:**
   - `settings.enabled` must be `true`.
   - If `deliveryType` is provided, `settings.deliveryMethods[deliveryType]` must not be `false`.
   - If `hasPromoCode` is `true`, `settings.allowWithPromoCode` must not be `false`.
2. **Eligible Base:**
   - `eligibleBase = max(0, subtotal - promoDiscount)`
3. **Caps:**
   - `maxByPercentCoins = floor((eligibleBase * maxRedeemPercentOfOrder / 100) / currencyPerCoin)`
   - `maxRedeemableCoins = min(availableBalance, maxByPercentCoins)` where `availableBalance = balance - lockedBalance`.
   - Must meet `minCoinsToRedeem` (both `availableBalance` and `maxRedeemableCoins`).
4. **Discount:**
   - `coinsToRedeem = requestedCoins ? min(requestedCoins, maxRedeemableCoins) : maxRedeemableCoins`
   - `coinDiscountAmount = min(eligibleBase, round2(coinsToRedeem * currencyPerCoin))`

### Earning (`calculateEarnCoins`)
1. **Checks:**
   - `settings.enabled` must be `true`.
   - If `deliveryType` is provided, `settings.deliveryMethods[deliveryType]` must not be `false`.
   - If `hasPromoCode` is `true`, `settings.allowWithPromoCode` must not be `false`.
2. **Calculation:**
   - `earnBase = max(0, subtotal - promoDiscount - coinDiscountAmount)`
   - `coins = floor((earnBase * earnRatePercent / 100) / currencyPerCoin)`
   - If `maxCoinsPerOrder > 0`, cap at `maxCoinsPerOrder`.

---

## 4. End-to-End Checkout & Order Flows

### A. Checkout Preview (`previewCoinRedemption`)
- Storefront sends `{ subtotal, deliveryFee, promoDiscount, hasPromoCode, requestedCoins }`.
- Backend automatically resolves `deliveryType` from `users/{uid}.placeId` → `delivery_places/{placeId}.deliveryType` (defaulting to `"courier"` if no `placeId` is set).
- Returns `{ canRedeem, reason, availableBalance, maxRedeemableCoins, coinsToRedeem, coinDiscountAmount, estimatedEarnCoins }`.

### B. Offline / Cash on Delivery (`placeOrder`)
1. `prepareValidatedOrderContext` validates items, promo code, and runs `calculateCoinRedemption` (with `deliveryType` and `hasPromoCode`).
2. `placeOrderService` runs `calculateCoinRedemption` inside the order transaction and **immediately debits** `coinsToRedeem` from `wallets/{uid}` (`debitCoinsInTransaction`, idempotent per order).

### C. Online / Stripe Checkout (`createStripeCheckoutSession` → `stripeWebhook` / `reconcilePendingCheckouts`)
1. `createStripeCheckoutSession` runs `prepareValidatedOrderContext` (including `calculateCoinRedemption`), then **locks** `coinsToRedeem` in `wallets/{uid}.lockedBalance` (`lockCoinsInTransaction`).
2. On successful payment, `stripeWebhook` (or `reconcilePendingCheckouts`) calls `placeOrderService`, which **commits** the locked coins (`commitLockedCoinsInTransaction` — reduces both `balance` and `lockedBalance`).
3. If the checkout session expires or is cancelled, the locked coins are **released** (`releaseLockedCoinsInTransaction` — reduces `lockedBalance` only).

### D. Coin Earning on Delivery (`updateOrderStatus`)
- When an order transitions to **`delivered`** (and `paymentStatus` is `Paid` unless `requirePaidStatus` is `false`):
  - Calls `calculateEarnCoins` with `subtotal`, `promoDiscount`, `coinDiscountAmount`, `hasPromoCode`, and `deliveryType`.
  - Credits the earned coins to `wallets/{uid}` (`creditCoinsInTransaction`, idempotent per order) and sets `coinsEarned` + `coinsAwardedAt` on the order.
- If a delivered/redeemed order is **cancelled**, redeemed coins are refunded and earned coins are clawed back idempotently.
