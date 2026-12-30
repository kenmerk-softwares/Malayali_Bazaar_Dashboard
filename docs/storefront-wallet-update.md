# Storefront Update Guide — Super Coins Wallet Additions (Step-by-Step)

> **Company:** AsianAvenue &nbsp;|&nbsp; **Owner:** Anoop T Sunny &nbsp;|&nbsp; **Copyright:** © 2026 AsianAvenue. All Rights Reserved.

Since `placeOrder` and `createStripeCheckoutSession` are already set up on the storefront, this guide covers **only the new wallet calls and the additional payload/UI fields** needed for Super Coins.

All Cloud Functions run in region **`europe-west1`** (`httpsCallable`) and require the user to be signed in with Firebase Auth.

---

## Step 1: Load Wallet & Settings (`getMyWallet`) — *New Call*

### What to Do
1. Call `getMyWallet` on user login / app load (for the header coin badge and global settings) and when opening the **My Wallet** page.
2. **UI changes needed:**
   - **Global gate:** Hide the header coin badge, **My Wallet** section, and checkout coin toggle if `data.settings.enabled === false`.
   - **Dynamic labels & rules:** Use `data.settings.coinName` and `data.settings.currency` for labels. Respect `data.settings.earnRules.earnEnabled` (hide earn banners when `false`) and `data.settings.redeemRules.redeemEnabled` (hide/disable checkout redemption when `false`).
   - **Balances:** Display `data.wallet.availableBalance` and `data.wallet.availableCurrencyValue` (plus `lifetimeEarned` and `lifetimeRedeemed`).
   - **Locked coins:** If `data.wallet.lockedBalance > 0`, show a note that those coins are reserved in an active Stripe checkout.
   - **Transactions:** Render `data.transactions` with `+` (credit) / `-` (debit), `note`, `balanceAfter`, and friendly labels for `type` (`earn_order`, `redeem_order`, `refund_order`, `clawback_cancel`, `admin_credit`, `admin_debit`, `bonus_signup`, `bonus_first_order`, `expiry`).
   - *(Optional)* Listen to Firestore `wallets/{uid}` and `wallet_transactions` (`where("userId", "==", uid)`, `orderBy("createdAt", "desc")`) with `onSnapshot` for live updates.

### Request Payload
```json
{
  "limit": 25
}
```
*(Optional; send `{}` for default `25`, max `100`.)*

---

## Step 2: Preview Coin Redemption (`previewCoinRedemption`) — *New Call*

### What to Do
1. Add a **Use Super Coins** toggle/box below the Promo Code box on both **Cart Checkout** and **Direct Buy Now Checkout** (plus an optional custom coin input/slider).
2. Call `previewCoinRedemption` whenever:
   - The checkout screen loads (`subtotal` and `deliveryFee` are ready).
   - Item quantity or `deliveryType` changes.
   - A promo code is applied or removed (`promoDiscount` / `hasPromoCode` changes).
   - The user changes the custom coin input/slider (`requestedCoins`).
3. **UI changes needed:**
   - If `data.canRedeem === true`: enable the toggle, display the savings (`data.coinsToRedeem` coins = `data.coinDiscountAmount`, using `data.coinName` and `data.currency`), and subtract `data.coinDiscountAmount` from the displayed Total Payable when toggled ON.
   - If `data.canRedeem === false`: force the toggle OFF, disable it, and display `data.reason`. (You can also check `data.settings.deliveryMethods?.[deliveryType] === false` or `hasPromoCode && data.settings.allowWithPromoCode === false` from `getMyWallet`.)
   - If `data.estimatedEarnCoins > 0`: show *"You will earn +{data.estimatedEarnCoins} {data.coinName} when this order is delivered."*

### What Is Needed in the Payload
- `subtotal` (number, required): Gross item subtotal before discounts (for Direct Buy Now: `unitPrice * quantity`).
- `deliveryFee` (number, required): Current delivery fee (`0` if free delivery applies).
- `promoDiscount` (number, required): Currency discount from the applied promo code (`0` if none).
- `hasPromoCode` (boolean, required): `true` if a promo code is applied, otherwise `false`.
- `requestedCoins` (integer or `null`, optional): Send `null` for automatic max redeemable coins, or an integer for a custom amount.
- *(Note: You do **not** need to pass `deliveryType` — the backend automatically resolves it from `users/{uid}.placeId` → `delivery_places/{placeId}.deliveryType`, or defaults to `"courier"` if no `placeId` is set.)*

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

---

## Step 3: Add Wallet Fields to `placeOrder` & `createStripeCheckoutSession`

### What to Do
1. **Cash on Delivery (`placeOrder`) & Online Payment (`createStripeCheckoutSession`):** Keep your existing payloads (Cart or Direct Buy Now) and merge the two optional wallet fields below when the **Use Super Coins** toggle is ON (omit them or set `useCoins: false` when OFF).
2. **Error handling:** If the user's available balance or eligibility changed before submit, catch the error, show a toast, and re-run `previewCoinRedemption`.

### Additional Payload Fields
- `useCoins` (boolean, optional): `true` when the **Use Super Coins** toggle is ON, `false` (or omitted) when OFF.
- `coinsToRedeem` (integer `0–10000000`, optional): Value from `previewCoinRedemption` (`data.coinsToRedeem`). Omit when `useCoins: true` to let the server auto-redeem the maximum eligible coins.

```json
{
  "useCoins": true,
  "coinsToRedeem": 350
}
```

---

## Step 4: Order Details & History UI (`orders/{orderId}`) — *UI Additions*

### What to Do
Read these additional fields on each order document in `orders/{orderId}` and update the order details UI:
1. **Coins Redeemed:** If `Number(order.coinsRedeemed || 0) > 0`, show `Super Coins Redeemed (${order.coinsRedeemed} coins): -€${order.coinDiscountAmount.toFixed(2)}` in the price breakdown.
2. **Coins Earned:**
   - If `order.coinsAwardedAt` is set and `Number(order.coinsEarned || 0) > 0`, show `+${order.coinsEarned} Super Coins Credited`.
   - If `order.status !== "delivered"` and `order.status !== "cancelled"`, optionally show *"Super Coins will be credited upon delivery."*
3. **Cancelled Orders:** If `order.status === "cancelled"`, `order.coinsReversedAt` is set, and `order.coinsRedeemed > 0`, show *"Redeemed Super Coins have been refunded to your wallet."*
