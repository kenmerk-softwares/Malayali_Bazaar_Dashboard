# Storefront Integration Guide — Super Coins & Wallet (Step-by-Step)

> **Company:** AsianAvenue &nbsp;|&nbsp; **Owner:** Anoop T Sunny &nbsp;|&nbsp; **Copyright:** © 2026 AsianAvenue. All Rights Reserved.

All wallet calculations, coin locking, and balance mutations happen **server-side** in region `europe-west1`.  
The storefront only calls these 4 Firebase Cloud Functions (`httpsCallable`) and renders the returned data.

---

## Step 1: Initialize Firebase Functions (`europe-west1`)

```js
import { getFunctions, httpsCallable } from "firebase/functions";
import { app } from "./firebase";

const functions = getFunctions(app, "europe-west1");
```

---

## Step 2: Load Wallet & History (`getMyWallet`)

Call this on the **My Wallet** / **Profile** page (or on app login to show the user's coin badge).

### Request Payload
```json
{}
```
*(Optional: `{ "limit": 25 }` — defaults to `25`.)*

### Response Example
```json
{
  "success": true,
  "data": {
    "wallet": {
      "userId": "uid_123",
      "balance": 450,
      "lockedBalance": 100,
      "availableBalance": 350,
      "availableCurrencyValue": 3.5,
      "lifetimeEarned": 1200,
      "lifetimeRedeemed": 750,
      "lifetimeExpired": 0
    },
    "settings": {
      "enabled": true,
      "coinName": "Super Coins",
      "currency": "EUR",
      "conversion": {
        "coinsPerCurrencyUnit": 100,
        "currencyPerCoin": 0.01,
        "roundingMode": "floor"
      },
      "earnRules": {
        "earnEnabled": true,
        "earnType": "percentage",
        "earnRatePercent": 2,
        "minOrderAmountToEarn": 10,
        "maxCoinsPerOrder": 500
      },
      "redeemRules": {
        "redeemEnabled": true,
        "minOrderAmountToRedeem": 15,
        "minCoinsToRedeem": 100,
        "maxRedeemPercentOfOrder": 20,
        "maxRedeemCoinsPerOrder": 2000
      },
      "promoStacking": {
        "allowStackWithPromoCode": true,
        "applyOrder": "promo_then_coins",
        "earnCoinsWhenPromoUsed": true
      }
    },
    "transactions": [
      {
        "id": "earn_order:ord_abc123",
        "type": "earn_order",
        "direction": "credit",
        "amount": 40,
        "balanceAfter": 450,
        "currencyValue": 0.4,
        "orderId": "ORD-1042",
        "note": "Earned 40 Super Coins on delivered order ORD-1042"
      },
      {
        "id": "redeem_order:ord_prev1",
        "type": "redeem_order",
        "direction": "debit",
        "amount": -200,
        "balanceAfter": 410,
        "currencyValue": 2.0,
        "orderId": "ORD-1039",
        "note": "Redeemed 200 Super Coins on order ORD-1039"
      }
    ]
  }
}
```

**UI Mapping:**
- Show **`wallet.availableBalance`** (`350 coins` = `€3.50`) as spendable balance.
- If `wallet.lockedBalance > 0`, show: *"100 coins reserved in an active online checkout."*

---

## Step 3: Live Checkout Preview (`previewCoinRedemption`)

Call this on the **Cart / Checkout** page whenever cart items, delivery fee, promo code, or coin input changes.

### Request Payload
```json
{
  "subtotal": 50.0,
  "deliveryFee": 4.99,
  "promoDiscount": 5.0,
  "hasPromoCode": true,
  "requestedCoins": null
}
```
- Pass `"requestedCoins": null` for automatic max coins, or an integer (e.g. `200`) if the user enters a custom amount.

### Response Example (Eligible)
```json
{
  "success": true,
  "data": {
    "canRedeem": true,
    "reason": null,
    "availableBalance": 350,
    "maxRedeemableCoins": 350,
    "coinsToRedeem": 350,
    "coinDiscountAmount": 3.5,
    "currencyPerCoin": 0.01,
    "estimatedEarnCoins": 83,
    "coinName": "Super Coins",
    "currency": "EUR"
  }
}
```

### Response Example (Ineligible — e.g. Promo Stacking Disabled)
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "reason": "Super Coins cannot be combined with a promo code.",
    "availableBalance": 350,
    "maxRedeemableCoins": 0,
    "coinsToRedeem": 0,
    "coinDiscountAmount": 0,
    "currencyPerCoin": 0.01,
    "estimatedEarnCoins": 0,
    "coinName": "Super Coins",
    "currency": "EUR"
  }
}
```

**UI Mapping:**
- If `canRedeem === true`: enable the **"Use Super Coins"** toggle, subtract `coinDiscountAmount` (`€3.50`) when toggled ON, and show *"Earn +83 Super Coins on delivery"*.
- If `canRedeem === false`: disable the toggle and show `data.reason`.

---

## Step 4: Place Order — Cart Checkout

### Option A: Cash on Delivery (`placeOrder`)

#### Request Payload
```json
{
  "items": [
    { "productId": "prod_1", "quantity": 2 }
  ],
  "deliveryAddress": {
    "fullName": "Aravind",
    "phone": "+491234567",
    "addressLine": "Main St 1",
    "city": "Frankfurt",
    "postalCode": "60311"
  },
  "promoCode": "SAVE10",
  "useCoins": true,
  "coinsToRedeem": 200
}
```
*(Omit `coinsToRedeem` if you want the server to redeem `maxRedeemableCoins`. Omit `promoCode` if no promo is applied.)*

#### Response Example
```json
{
  "success": true,
  "message": "Order placed successfully.",
  "data": {
    "orderId": "ORD-1043",
    "orderDocId": "doc_xyz",
    "totalAmount": 42.99,
    "discount": 5.0,
    "promoCode": "SAVE10",
    "promoCodeId": "promo_1",
    "deliveryFee": 4.99
  }
}
```

---

### Option B: Online Payment (`createStripeCheckoutSession`)

#### Request Payload
```json
{
  "items": [
    { "productId": "prod_1", "quantity": 2 }
  ],
  "deliveryAddress": {
    "fullName": "Aravind",
    "phone": "+491234567",
    "addressLine": "Main St 1",
    "city": "Frankfurt",
    "postalCode": "60311"
  },
  "promoCode": "SAVE10",
  "useCoins": true,
  "coinsToRedeem": 200
}
```

#### Response Example
```json
{
  "success": true,
  "data": {
    "alreadyPaid": false,
    "checkoutId": "chk_12345",
    "sessionId": "cs_test_a1b2c3",
    "checkoutUrl": "https://checkout.stripe.com/c/pay/cs_test_a1b2c3",
    "expiresAt": "2026-12-20T13:11:00.000Z",
    "grandTotal": 42.99
  }
}
```
- Redirect the user to `data.checkoutUrl`.
- Coins are **locked** while Stripe payment is pending, **debited** when payment succeeds, or **released** automatically if the session expires/is superseded.

---

## Step 5: Direct "Buy Now" Flow (Single Product Without Cart)

When the user clicks **Buy Now** directly on a product page, pass `productId` and `quantity` instead of `items[]`:

### 5A. Preview Redemption (`previewCoinRedemption`)
Compute `subtotal = unitPrice * quantity` on the product page:

#### Request Payload
```json
{
  "subtotal": 29.99,
  "deliveryFee": 4.99,
  "promoDiscount": 5.0,
  "hasPromoCode": true
}
```

#### Response Example
```json
{
  "success": true,
  "data": {
    "canRedeem": true,
    "reason": null,
    "availableBalance": 350,
    "maxRedeemableCoins": 350,
    "coinsToRedeem": 350,
    "coinDiscountAmount": 3.5,
    "currencyPerCoin": 0.01,
    "estimatedEarnCoins": 42,
    "coinName": "Super Coins",
    "currency": "EUR"
  }
}
```

### 5B. Direct Buy Now — Cash on Delivery (`placeOrder`)
#### Request Payload
```json
{
  "productId": "prod_1",
  "quantity": 1,
  "deliveryAddress": {
    "fullName": "Aravind",
    "phone": "+491234567",
    "addressLine": "Main St 1",
    "city": "Frankfurt",
    "postalCode": "60311"
  },
  "promoCode": "SAVE10",
  "useCoins": true,
  "coinsToRedeem": 200
}
```

#### Response Example
```json
{
  "success": true,
  "message": "Order placed successfully.",
  "data": {
    "orderId": "ORD-1044",
    "orderDocId": "doc_direct_1",
    "totalAmount": 27.98,
    "discount": 5.0,
    "promoCode": "SAVE10",
    "promoCodeId": "promo_1",
    "deliveryFee": 4.99
  }
}
```

### 5C. Direct Buy Now — Online Payment (`createStripeCheckoutSession`)
#### Request Payload
```json
{
  "productId": "prod_1",
  "quantity": 1,
  "deliveryAddress": {
    "fullName": "Aravind",
    "phone": "+491234567",
    "addressLine": "Main St 1",
    "city": "Frankfurt",
    "postalCode": "60311"
  },
  "promoCode": "SAVE10",
  "useCoins": true,
  "coinsToRedeem": 200
}
```

#### Response Example
```json
{
  "success": true,
  "data": {
    "alreadyPaid": false,
    "checkoutId": "chk_direct_1",
    "sessionId": "cs_test_direct_1",
    "checkoutUrl": "https://checkout.stripe.com/c/pay/cs_test_direct_1",
    "expiresAt": "2026-12-20T13:11:00.000Z",
    "grandTotal": 27.98
  }
}
```

---

## Step 6: Order Details & Post-Delivery

On the user's **Order Details** page, read these fields from `orders/{orderId}`:
- `coinsRedeemed` & `coinDiscountAmount`: Show *"Super Coins Redeemed: -€2.00 (200 coins)"* if `> 0`.
- `coinsEarned` & `coinsAwardedAt`:
  - When status becomes `delivered` (and `Paid`), the backend sets `coinsEarned` & `coinsAwardedAt` and credits the user's wallet.
  - If `status === "cancelled"` and `coinsReversedAt` is set, redeemed coins are refunded (or earned coins clawed back).
