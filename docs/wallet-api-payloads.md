# Super Coins & Wallet — API Payloads & Responses

> **Company:** AsianAvenue &nbsp;|&nbsp; **Owner:** Anoop T Sunny &nbsp;|&nbsp; **Copyright:** © 2026 AsianAvenue. All Rights Reserved.

Region: `europe-west1`  
Auth: Firebase Auth required on all endpoints (Admin endpoints additionally require an active `adminUsers` record).

---

## 1. `getMyWallet` (User-End)

### Request
```json
{
  "limit": 25
}
```

### Response (Success — User has coins & history)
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
        "fixedCoinsPerOrder": 0,
        "earnOnDeliveryFee": false,
        "earnOnCoinDiscountedAmount": false,
        "minOrderAmountToEarn": 10,
        "maxCoinsPerOrder": 500,
        "awardOnStatus": "delivered",
        "requirePaidStatus": true
      },
      "redeemRules": {
        "redeemEnabled": true,
        "minOrderAmountToRedeem": 15,
        "minCoinsToRedeem": 100,
        "maxRedeemPercentOfOrder": 20,
        "maxRedeemCoinsPerOrder": 2000,
        "allowRedeemOnDeliveryFee": false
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
        "userId": "uid_123",
        "type": "earn_order",
        "direction": "credit",
        "amount": 40,
        "balanceAfter": 450,
        "currencyValue": 0.4,
        "orderId": "ORD-1042",
        "checkoutId": null,
        "note": "Earned 40 Super Coins on delivered order ORD-1042",
        "createdBy": "system",
        "createdAt": { "_seconds": 1766230000, "_nanoseconds": 0 }
      },
      {
        "id": "redeem_order:ord_prev1",
        "userId": "uid_123",
        "type": "redeem_order",
        "direction": "debit",
        "amount": -200,
        "balanceAfter": 410,
        "currencyValue": 2.0,
        "orderId": "ORD-1039",
        "checkoutId": "chk_987",
        "note": "Redeemed 200 Super Coins on order ORD-1039",
        "createdBy": "system",
        "createdAt": { "_seconds": 1766140000, "_nanoseconds": 0 }
      }
    ]
  }
}
```

### Response (New User — Empty Wallet)
```json
{
  "success": true,
  "data": {
    "wallet": {
      "userId": "uid_new",
      "balance": 0,
      "lockedBalance": 0,
      "availableBalance": 0,
      "availableCurrencyValue": 0,
      "lifetimeEarned": 0,
      "lifetimeRedeemed": 0,
      "lifetimeExpired": 0
    },
    "settings": { "...": "..." },
    "transactions": []
  }
}
```

---

## 2. `previewCoinRedemption` (User-End Cart / Checkout)

### Case A: Auto-Calculate Maximum Redeemable Coins
#### Request
```json
{
  "subtotal": 50.0,
  "deliveryFee": 4.99,
  "promoDiscount": 5.0,
  "hasPromoCode": true,
  "requestedCoins": null
}
```

#### Response (Eligible)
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

### Case B: User Enters Custom Coin Amount
#### Request
```json
{
  "subtotal": 50.0,
  "deliveryFee": 4.99,
  "promoDiscount": 0,
  "hasPromoCode": false,
  "requestedCoins": 200
}
```

#### Response
```json
{
  "success": true,
  "data": {
    "canRedeem": true,
    "reason": null,
    "availableBalance": 350,
    "maxRedeemableCoins": 1000,
    "coinsToRedeem": 200,
    "coinDiscountAmount": 2.0,
    "currencyPerCoin": 0.01,
    "estimatedEarnCoins": 96,
    "coinName": "Super Coins",
    "currency": "EUR"
  }
}
```

### Case C: Ineligible (Below Minimum Order Amount)
#### Request
```json
{
  "subtotal": 10.0,
  "deliveryFee": 4.99,
  "promoDiscount": 0,
  "hasPromoCode": false,
  "requestedCoins": null
}
```

#### Response
```json
{
  "success": true,
  "data": {
    "canRedeem": false,
    "reason": "Minimum order amount of €15.00 required to redeem coins.",
    "availableBalance": 350,
    "maxRedeemableCoins": 0,
    "coinsToRedeem": 0,
    "coinDiscountAmount": 0,
    "currencyPerCoin": 0.01,
    "estimatedEarnCoins": 20,
    "coinName": "Super Coins",
    "currency": "EUR"
  }
}
```

### Case D: Ineligible (Promo Stacking Disabled in Settings)
#### Response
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

---

## 3. `placeOrder` (User-End Cash on Delivery)

### Case A: COD Order Redeeming Max Available Coins + Promo Code
#### Request
```json
{
  "items": [
    { "productId": "prod_1", "quantity": 2 }
  ],
  "deliveryType": "normal",
  "deliveryAddress": {
    "fullName": "Aravind",
    "phone": "+491234567",
    "addressLine": "Main St 1",
    "city": "Frankfurt",
    "postalCode": "60311",
    "country": "Germany"
  },
  "paymentMethod": "Cash on Delivery",
  "promoCode": "SAVE10",
  "useCoins": true,
  "notes": "Ring bell"
}
```

### Case B: COD Order Redeeming Specific Coin Count
#### Request
```json
{
  "items": [
    { "productId": "prod_1", "quantity": 2 }
  ],
  "deliveryType": "normal",
  "deliveryAddress": {
    "fullName": "Aravind",
    "phone": "+491234567",
    "addressLine": "Main St 1",
    "city": "Frankfurt",
    "postalCode": "60311",
    "country": "Germany"
  },
  "paymentMethod": "Cash on Delivery",
  "useCoins": true,
  "coinsToRedeem": 200,
  "notes": ""
}
```

### Response (Success)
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

## 4. `createStripeCheckoutSession` (User-End Online Payment)

### Request (With Super Coins)
```json
{
  "items": [
    { "productId": "prod_1", "quantity": 2 }
  ],
  "deliveryType": "normal",
  "deliveryAddress": {
    "fullName": "Aravind",
    "phone": "+491234567",
    "addressLine": "Main St 1",
    "city": "Frankfurt",
    "postalCode": "60311",
    "country": "Germany"
  },
  "promoCode": "SAVE10",
  "useCoins": true,
  "coinsToRedeem": 200,
  "platform": "web",
  "notes": ""
}
```

### Response (Success)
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

---

## 5. Admin Endpoints

### `manageWalletSettings` — Get Settings
#### Request
```json
{
  "action": "get"
}
```

### `manageWalletSettings` — Update Settings
#### Request
```json
{
  "action": "update",
  "fields": {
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
      "maxCoinsPerOrder": 500,
      "requirePaidStatus": true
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
  }
}
```

### `adminAdjustWallet` — Credit / Debit Coins
#### Request (Credit)
```json
{
  "userId": "uid_123",
  "direction": "credit",
  "amount": 250,
  "note": "Goodwill compensation for delayed delivery"
}
```

#### Request (Debit)
```json
{
  "userId": "uid_123",
  "direction": "debit",
  "amount": 100,
  "note": "Correction for duplicate credit"
}
```

#### Response
```json
{
  "success": true,
  "message": "Customer wallet updated successfully.",
  "data": {
    "applied": true,
    "balanceAfter": 600
  }
}
```
