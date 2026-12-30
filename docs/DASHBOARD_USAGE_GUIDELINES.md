# AsianAvenue Admin Dashboard — Usage Guidelines & Standard Operating Procedures

> **Company:** AsianAvenue &nbsp;|&nbsp; **Owner:** Anoop T Sunny &nbsp;|&nbsp; **Copyright:** © 2026 AsianAvenue. All Rights Reserved.  
> **Proprietary Notice:** Confidential proprietary documentation of AsianAvenue. See [LICENSE](../LICENSE).

This document defines the **operational usage guidelines, guardrails, and daily standard operating procedures (SOPs)** for staff and administrators using the **AsianAvenue Admin Dashboard**.

* For step-by-step UI instructions per screen, see [ADMIN_DASHBOARD_GUIDE.md](./ADMIN_DASHBOARD_GUIDE.md).
* For technical architecture and backend details, see [SYSTEM_DOCUMENTATION.md](./SYSTEM_DOCUMENTATION.md).

---

## 1. Access, Security & Role Hygiene

1. **Principle of Least Privilege:** Assign every staff member only the routes required for their job under **Settings → Admin Settings** (`/admin/settings`). Avoid granting `/admin/settings`, `/admin/users`, or `/admin/wallet-settings` to general operations staff.
2. **Individual Accounts Only:** Never share admin credentials. Create separate accounts in **Settings → Admin Users** (`/admin/users`) so every action is accurately attributed in **Audit Logs** (`/admin/logs`).
3. **Offboarding:** Immediately remove or reassign permissions for any staff member who leaves or changes roles.
4. **Browser Pop-ups:** Allow pop-ups for the dashboard origin so receipt and invoice print windows open reliably from `/orders`, `/orders/view/:id`, `/customer-ledger/view/:id`, and `/reports`.
5. **Navigation Efficiency:** Use `Cmd + K` / `Ctrl + K` to jump directly to permitted pages via the Command Palette, and `Cmd + B` / `Ctrl + B` to toggle the sidebar.

---

## 2. Daily Operational Cadence

| Shift / Cadence | Recommended Actions | Routes |
| :--- | :--- | :--- |
| **Start of Day** | Review live KPIs, low-stock alerts, and top customer debtors; check unread system alerts. | `/dashboard`, `/notification` |
| **Continuous / Fulfillment** | Process `New Order` → `Processing` → `Dispatch` → `Out of Delivery` → `Delivered`; verify payment status before dispatch. | `/orders`, `/orders/view/:id` |
| **Purchasing & Receiving** | Record incoming supplier stock via **Purchase Bills** before making items available for sale. | `/purchase-bills/add`, `/vendors` |
| **End of Day** | Reconcile **Pending Payments** and **Customer Ledger** receipts; review **Batch Stock Out** and **Audit Logs** for anomalies or server errors. | `/pending-payments`, `/customer-ledger`, `/batch-stock-out`, `/admin/logs` |
| **Weekly / Monthly** | Audit margins in **Price Management**, review **Unsold Inventory Batch Aging**, and export **Financial Reports** & **Analytics**. | `/products/price-management`, `/reports`, `/analytics` |

---

## 3. Order & Payment Handling Guidelines

### 3.1 Order Workflow Discipline
Orders follow a 5-step delivery workflow: `New Order` → `Processing` → `Dispatch` → `Out of Delivery` → `Delivered` (or `Cancelled`).
- **Verify Before Advancing:** Confirm stock availability and payment method (`Online` vs. `Cash on Delivery` / `Pending`) before moving an order to `Dispatch`.
- **Cancellations:** Only cancel an order when the customer requests it or stock cannot be fulfilled. Cancelling restores product stock—double-check bulk selections before confirming **Cancel Order(s)**.
- **Extra / Special Discounts:** When applying an extra discount (`€` or `%`) on `/orders/view/:id`, always record the reason in **Admin Note**.

### 3.2 Payment Collection & Reconciliation
- **Use Invoice-Linked Payments First:** When a customer pays for a specific order, record it on `/orders/view/:id`, `/pending-payments`, or via the **Credit Card** icon on that invoice row in `/customer-ledger/view/:id`. Reserve general **Record Payment** on the ledger for lump-sum settlements across multiple bills.
- **Mandatory Payment Reference:** Always enter a **Note / Reference** (e.g., UPI transaction ID, bank transfer reference, cheque number) for non-cash settlements.
- **Overpayments:** Excess amounts recorded in **Customer Ledger** automatically become customer credit (**Payable / Advance**); verify the **Payment preview** box before clicking **Confirm Payment**.
- **Online (Stripe) Payments:** Do not manually override a Stripe-paid order's payment status unless reconciling a verified bank/gateway discrepancy.

---

## 4. Inventory, FIFO Batches & Vendor Purchasing Guidelines

### 4.1 Purchase Bills & FIFO Integrity
- **Record Bills Before Selling:** Always log supplier deliveries in **Purchase Bills** (`/purchase-bills/add`) so FIFO unit costs, margins, and batch aging remain accurate.
- **Editing Consumed Batches:** Once units from a purchase bill batch have been sold, the vendor, bill date, unit cost, and row removal for consumed lines are locked. Do not attempt to work around this by deleting bills—use **Stock Transfers** or credit/adjustment entries instead.
- **Deleting Bills:** Deleting a purchase bill reverts unconsumed FIFO batches and vendor balances, and is blocked if stock from the bill has already been sold or adjusted.

### 4.2 Stock Transfers vs. Purchase Bills
- Use **Stock Transfers** (`/stock-transfers`) **only** for temporary stock received from or returned to partner stores (`transfer_in` / `return_out`). Stock transfers update stock without affecting vendor balances or sales analytics.
- When creating a `return_out`, select the **Reference Original Transfer In** to keep store and item records aligned.

### 4.3 Pricing & Margin Protection
- **Check FIFO Cost Before Discounting:** Use **Price Management** (`/products/price-management`) to inspect **Next FIFO Cost (€)**, average cost, and live margin % before lowering **Offer Price (€)** or **Scheme (€)** prices.
- **Heed Below-Cost Warnings:** Avoid saving prices that trigger below-cost warnings unless intentionally running a clearance promotion.
- **Batch Depletion Monitoring:** Review **Batch Stock Out** (`/batch-stock-out`) regularly to identify fast-moving SKUs that need reordering.

---

## 5. Catalog, Media & Storefront Merchandising Guidelines

1. **50 KB Media Limit:** All uploaded images (product thumbnails, product gallery, categories, brands, banners, and footer logo) **must be under 50 KB**. Compress and resize images before uploading.
2. **Pricing Rule:** `Offer Price` (and any Scheme offer price) must always be `<= MRP`.
3. **Bulk Upload (`/products/bulk-upload`):**
   - Validate CSV headers and required fields before uploading.
   - If any rows fail, inspect the automatically downloaded `failed-products.csv`, fix only the failed rows, and re-upload those rather than re-uploading the entire catalog.
4. **Category & Section Ordering:**
   - To reorder products inside a category (`/products`), select the specific category filter first, then drag and drop.
   - To reorder categories (`/products/category`) or brands (`/products/brand`), ensure the search box is empty.
5. **Promo Codes (`/promocode`):** Always set explicit **Start / Expiration Dates**, **Usage Limit**, and **Usage Per User**. For targeted campaigns, use `customers_only` and verify the **Eligible Customers** list before activating.

---

## 6. Super Coins & Wallet Guidelines

1. **Configuration (`/admin/wallet-settings`):**
   - Changes to conversion rates, earn %, max coins per order, minimum redemption thresholds, signup/first-order bonuses, expiry days, or `allowWithPromoCode` apply immediately to storefront checkout and order rewards.
   - Test changes using the built-in **Live Calculator** (`Sample Subtotal`) on `/admin/wallet-settings` before saving.
2. **Manual Wallet Adjustments (`/users/view` → Wallet Section):**
   - Only authorized admins should issue **Admin Credit** or **Admin Debit** adjustments.
   - Enter a **positive whole coin amount** and a clear, specific **Reason / Note** (e.g., `"Compensation for damaged item on Order #1234"`).
3. **Monitoring (`/wallet-transactions`):**
   - Filter by transaction type (`earn_order`, `redeem_order`, `refund_order`, `admin_credit`, `admin_debit`, `bonus_signup`, `bonus_first_order`, `expiry`) and export CSVs for periodic loyalty liability audits.

---

## 7. Delivery, Website CMS & Notifications Guidelines

- **Delivery Charges & Germany Places (`/delivery-charges`):**
  - Keep delivery pricing rules (`normal`, `monthly_van`, `courier`) aligned with **Places of Germany** coverage.
  - When adding a place, verify the **Postal Code (PLZ)**, **Bundesland**, and **Default Scheme** (assigning a place to a customer can auto-sync their pricing scheme).
- **Website Management (`/footer`, `/privacy`, `/terms`, `/shipping`, `/common-section`):**
  - Use the **Published / Hidden** toggle on `/common-section` to draft updates before making them live.
  - Keep contact details consistent across **Company & App Info** (`/admin/company-settings`) and **Footer** (`/footer`).
- **Notifications (`/notification-templates`, `/send-notification`):**
  - Keep template titles under **100 characters** and messages under **500 characters**.
  - Before clicking **Send Notification** (especially to broad topics like `all_users`, `all_android_users`, `all_ios_users`, or `all_web_users`), verify every `{{variable}}` placeholder in the **Live Preview**.

---

## 8. Store Controls & High-Risk Maintenance Guardrails

### 8.1 Store & Checkout Controls (`/admin/settings`)
- **Pausing Orders:** Toggle **Accepting Orders** off and provide a clear **Closed / Paused Message** during planned maintenance or holidays.
- **Payment Methods:** At least one payment method (**Online Payment** or **Cash on Delivery**) must remain enabled at all times.



## 9. Troubleshooting & Escalation

| Issue | First Check | Escalation |
| :--- | :--- | :--- |
| **Access Denied on a page** | Verify the user's assigned role includes the route in `/admin/settings`. | Ask a Super Admin to update role permissions. |
| **Image upload rejected** | Confirm file size is **< 50 KB** and format is standard web image. | Compress image and retry. |
| **Print receipt/invoice doesn't open** | Check browser pop-up blocker for the dashboard URL. | Allow pop-ups and retry. |
| **Cannot edit/delete Purchase Bill** | Check if units from the bill's FIFO batch were already sold or adjusted. | Use **Stock Transfers** or contact technical support. |
| **Unexpected numbers or errors** | Check **Audit Logs** (`/admin/logs`) filtered by **Server Errors** / **Severity**. | Share the Audit Log entry details with engineering. |
