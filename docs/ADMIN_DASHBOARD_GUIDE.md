# AsianAvenue Admin Dashboard — Complete User Guide & Operational Guidelines

> **Company:** AsianAvenue &nbsp;|&nbsp; **Owner:** Anoop T Sunny &nbsp;|&nbsp; **Copyright:** © 2026 AsianAvenue. All Rights Reserved.  
> **Proprietary Notice:** Confidential proprietary documentation of AsianAvenue. See [LICENSE](../LICENSE).

This guide provides step-by-step instructions and operational guidelines for administrators using the **AsianAvenue Admin Dashboard**. It covers every module across **Main**, **Management**, and **System** navigation.

---

## 1. Navigation, Shortcuts & Access Control

The dashboard uses a role-based navigation shell (`AppBar`). Only the routes and menu items permitted for your admin role are displayed.

### Sidebar & Top Bar
- **Main:** `Dashboard`, `All Orders`, `Pending Payments`
- **Management:** `Product` (View Products, Add Products, Stock Management, Price Management, Categories, Brands, Schemes), `Promocode`, `Section Management`, `Banner`, `Users`, `Customer Ledger`, `Vendors`, `Purchase Bills`, `Batch Stock Out`, `Stock Transfers`, `Delivery Charges`, `Website Management` (Footer, Privacy Policy, Term & Conditions, Shipping Policy, Common Section), `Settings` (Admin Users, Admin Settings, Company & App Info, Audit Logs), `Notifications` (Notifications, Notification Template, Send Notification)
- **System:** `Reports`, `Analytics`

### Keyboard Shortcuts & Header Tools
| Control / Shortcut | Action |
| :--- | :--- |
| `Cmd + K` / `Ctrl + K` | Open the **Command Palette** to jump directly to any permitted page |
| `Cmd + B` / `Ctrl + B` | Toggle the sidebar open/closed (when enabled in sidebar settings) |
| `Esc` | Close open dropdowns, notification popovers, or the Command Palette |
| **Notification Bell** | View live unread badge count and recent alerts from `admin_notification` |

---

## 2. Main Operations

### 2.1 Executive Dashboard (`/dashboard`)
Use `/dashboard` for a live store snapshot:
- **KPIs & Growth:** Total orders, users, products, revenue, items sold, net profit, cost of goods, total paid, receivables, and month-over-month (MoM) growth comparisons.
- **Inventory & Vendor Health:** Low-stock count, inventory cost vs. retail value, and total vendor payables.
- **Operational Lists:** Most-ordered products, low-stock alerts, and top customer debtors.

---

### 2.2 All Orders (`/orders` & `/orders/view/:id`)

Orders follow a **5-step delivery workflow**:
1. `New Order` → 2. `Processing` → 3. `Dispatch` → 4. `Out of Delivery` → 5. `Delivered` (plus `Cancelled`).

#### Managing Orders List (`/orders`)
1. **Filter by Step:** Click any delivery step tab (`New Order`, `Processing`, `Dispatch`, `Out of Delivery`, `Delivered`, `Cancelled`, `All`) — each tab shows live server counts.
2. **Search & Refine:** Search by Order ID, customer name, phone, or email; filter by date range (`Start`/`End`), **Delivery Type** (`normal`, `monthly_van`, `courier`), or **Payment Status** (`Pending`, `Partial`, `Paid`, `Failed`).
3. **Quick Advance:** Click `Step X →` on a row to move an order to the next delivery step immediately.
4. **Update Status & Payment Modal:** Click the **Sliders** icon on a row to:
   - Keep the current step, advance to the next step, or **Cancel Order** (cancelling restores stock after confirmation).
   - Update **Payment Status** (`Pending`, `Partial`, `Paid`, `Failed`), **Paid Amount (€)**, and **Admin / Delivery Note**.
5. **Bulk Actions:** Select checkboxes on multiple rows to **Advance to Next Step** or **Cancel Order(s)** in bulk.
6. **Export / Print:** Click **Export Data** for CSV (`orders_YYYY-MM-DD.csv`) or the **Printer** icon on any row for a receipt.

#### Single Order View (`/orders/view/:id`)
1. Review the **5-step visual progress bar** and financial summary (`Order Total`, `Already Paid`, `Balance Due`).
2. **Record Payment / Extra Discount:**
   - Choose a status action (`Keep`, `Next Step`, or `Cancel Order`).
   - Enter **Pay Now (€)** (or click **Fill Balance** to auto-fill remaining due and set status to `Paid`).
   - Optionally apply an **Extra / Special Discount** (`€` or `%`) and **Admin Note**, then click **Update Order**.
3. **Inspect Details:** Switch between **Order Details** (customer info, delivery logistics, promo/COGS/net profit summary) and **Product List** (itemized SKUs, tax, scheme info, Stripe gateway details if paid online).
4. Click **Print Receipt** in the header to print.

---

### 2.3 Pending Payments (`/pending-payments`)
Use this page to track and collect unpaid, partial, or failed order balances.

1. **KPIs:** Monitor `Total Balance Due`, `Pending Orders`, `Partial Payments`, and `Failed Payments`.
2. **Direct Customer Query:** Search and select a customer from the customer dropdown (or enter an exact User ID) to filter to their orders; click **Open Ledger** to jump to `/customer-ledger/view/:id`.
3. **Filter & Sort:** Filter by Payment Status (`Pending Only`, `Unpaid`, `Partial Only`, `Failed Only`, `All`), Payment Method, and Date Range; sort by Date, Highest Due, or Highest Order Total.
4. **Collect Payment:**
   - Click **Paid** on a row to mark the full order total as `Paid` (with confirmation).
   - Click **Update Payment** to open the modal, choose `Pending` / `Partial` / `Paid` / `Failed`, enter **Paid Amount** (or click **Fill Full Total**), add a **Payment Note**, and click **Save Payment**.
5. Click **Export CSV** to download `pending-payments-YYYY-MM-DD.csv`.

---

## 3. Catalog & Storefront Management

### 3.1 Products (`/products`)
- **Browse & Search:** Search by product name, SKU, or Product ID; filter by **Category**.
- **Reorder Within a Category:** Select a specific category from the dropdown, then drag-and-drop product cards to set display order.
- **Quick Toggles:** Use each card's **Active/Inactive** and **Visible/Hidden** switches.
- **Clone / Edit:** Click **Add Similar Product** (`CopyPlus` icon) to pre-fill a new product, or **Edit** (`Edit` icon) to modify an existing product.
- **Bulk Operations:**
  - **Bulk Upload:** Upload a `.csv` file; if any rows fail validation, a `failed-products.csv` file downloads automatically.
  - **Export Excel:** Downloads `products.csv`.
- **Product Types Modal:** Click **Product Type** in the header to add, edit, toggle status, or drag-reorder product types.

### 3.2 Add / Edit Product (`/products/add`)
1. **General Information:** Enter Product Name, SKU, Product Type, Category, Subcategory, Brand, and select at least one **Product Category** (delivery channel). Optionally add Description, Shelf Life, Storage Instructions, Ingredients, **Related Products**, and toggle **Active**, **Tax Applicable** (+ Tax %), and **Visibility**.
2. **Product Media:** Upload a **Primary Thumbnail** and **Product Gallery** images (**each image must be under 50 KB**).
3. **Inventory & Identifiers:** Enter Code Letters, Code Number, and optional HSN Code.
4. **Pricing & Stock:** Set Quantity, Unit (`piece`, `kg`, `g`, `litre`, `ml`, `box`, `pack`, `set`), Stock, Distributor Price (or view read-only **Next FIFO Cost** and **Active FIFO Purchase Batches** on batch-managed products), **MRP**, and **Offer Price** (`<= MRP`).
5. **Scheme Offers:** Select a Scheme, enter an Offer Price (`<= MRP`), and click **Add**.
6. Click **Add Product** / **Save Changes**.

### 3.3 Stock Management (`/products/stock`)
- View **Low Stock Products**, **Out of Stock**, and **In Stock** counts.
- Switch between `All`, `Low Stock`, `Out of Stock`, and `In Stock` tabs, search by product/SKU/category, and click **Export CSV** (`stock-inventory.csv`).

### 3.4 Price Management (`/products/price-management`)
Spreadsheet-style inline pricing editor:
1. Search by product name, SKU, or ID (or click **Load more products**).
2. Inspect live **FIFO Cost (€)** (next FIFO cost, average cost, and active batch tooltip) and live margin % / below-cost warnings.
3. Edit **MRP (€)**, **Offer Price (€)**, or any attached **Scheme (€)** column inline (modified rows highlight amber).
4. Click **Update** on a single row (or **Reset** to discard), or click **Save All Modified (N)** in the header to save all edited rows.
5. Click **Export CSV** for `product-price-management.csv`.

### 3.5 Categories (`/products/category`) & Brands (`/products/brand`)
- **Categories:** Click **Add Category** or **Edit** on a card to set Category Name, Status, optional Image (`< 50 KB`), and manage **Sub Categories** (at least 1 required; reorder with arrows, toggle Active/Inactive). Drag-and-drop cards or use arrows to reorder categories when search is empty.
- **Brands:** Add, edit (Name, Status, Image `< 50 KB`), and drag-and-drop or arrow-reorder brand cards.

### 3.6 Schemes (`/product/scheme`)
- Click **Add Scheme** to create a pricing tier (`Scheme Name`, `Status`, `Default Scheme`).
- Use **ArrowUp / ArrowDown** to reorder, the **Star** icon to set the default scheme, **Eye** to view details, or **Edit** to update.

### 3.7 Promo Codes (`/promocode`)
1. Click **Add Promo Code** (or **Edit** on a row).
2. Configure **Promo Code Name**, **Promo Code** (auto-uppercased), **Description**, **Discount Type** (`percentage` or `fixed`), **Discount Value**, **Start / Expiration Dates**, **Minimum Order Value (€)**, **Maximum Discount Value (€)** (for percentage), **Usage Limit**, and **Usage Per User**.
3. Set **Promocode Type** (`common`, delivery type, or `customers_only` with searchable **Eligible Customers** multi-select) and toggles (`Status`, `Visibility Status`, `Single Use Only`).
4. Click **Save Promo Code** / **Update Promo Code**, or **Trash** to delete.

### 3.8 Section Management (`/section` & `/section/view/:id`)
- **Sections List (`/section`):** Click **Add Section** to create a homepage/app section, edit its name/status, drag-and-drop or use arrows to reorder, or **Trash** to delete.
- **Manage Linked Products (`/section/view/:id`):** Click the **Eye** icon on a section → use the **Product Autocomplete** search box to select a product → click **Add Product** → drag-and-drop or use arrows to reorder linked products, or **Trash** to remove one.

### 3.9 Banners (`/banner`)
Banners are grouped by **Banner Section** (`Banner 1`, `Banner 2`, `Banner 3`) and **Platform** (`Website`, `App`):
1. Click **Add Banner** (or **Edit** on a card).
2. Upload an image (`< 50 KB`); optionally click **Crop** to adjust aspect ratio (`Desktop 4.5:1`, `Mobile 21:9`, `Square 1:1`) and **Zoom** (`100%–300%`).
3. Fill **Title**, **Subtitle**, **Date / Info**, **Link Text**, **Type** (`blank`, `link`, or `whatsapp` with number/message), **Platform**, and **Banner Section**.
4. Click **Save Banner** / **Update Banner**. Drag-and-drop cards within the same Section + Platform group to reorder, or flip the card's status switch.

---

## 4. Customers & Ledgers

### 4.1 Users (`/users` & `/users/view`)
#### Customer Directory (`/users`)
1. **Search & Filter:** Search by name, email, phone, place, scheme, or UID; filter by **Status** (`Active`, `Inactive`, `Blocked`), **Place**, and **Scheme**; sort by Recent, Orders, or Name.
2. **Add Customer:** Click **Add Customer**, choose registration method (`With Email` or `With Mobile`), fill Name, contact details, optional Password, Delivery Place (auto-fills city & default scheme), Pricing Scheme, Status, and Notes → click **Create Customer**.
3. **Row Actions:**
   - **Eye:** Open the 360° Customer Profile (`/users/view?uid=...`).
   - **Edit:** Update profile, place (with option to auto-apply place's default scheme), scheme, city, or status.
   - **Trash:** Delete customer record (with confirmation).
4. Click **Export CSV** to export the customer list.

#### Customer 360° Profile (`/users/view`)
- **Top Actions:** **Block / Unblock** customer, **View Ledger** (`/customer-ledger/view/:id`), or **All Orders**.
- **KPIs:** `Total Orders`, `Total Spend`, `Avg. Order Value`, `Promo Savings`.
- **5 Tabs:**
  1. `User Details & Address`: Account info, ledger balance summary, and saved/recent delivery addresses.
  2. `Orders`: Full order history table with search and **View** links.
  3. `Assign Place`: Search German places and assign/remove the customer's delivery place (optionally syncing their scheme).
  4. `Assign Scheme`: Assign or remove the customer's pricing scheme.
  5. `Promo Usage`: Summary of distinct promo codes used, orders with promos, total discount saved, and itemized tables.

---

### 4.2 Customer Ledger (`/customer-ledger` & `/customer-ledger/view/:id`)

#### Ledger List (`/customer-ledger`)
1. Monitor **Total Customers**, **Total Receivable**, **Total Paid**, and **Outstanding Balance**.
2. Search by name, mobile, or UID; filter by balance (`All`, `Due`, `Paid`); sort by `Recently updated`, `Highest outstanding`, or `Most orders`.
3. Click **Preview** (`Eye`) for a quick balance modal, or **View** to open the full Account Statement.

#### Customer Account Statement (`/customer-ledger/view/:id`)
- **Profile & KPIs:** Customer contact info plus `Total Orders`, `Total Receivable`, `Total Paid`, and `Payable Due`.
- **Invoices & Orders Tab:** Search by invoice number or product; filter by status (`All`, `Paid`, `Partial`, `Pending`). Click **Print** (allow browser pop-ups) for a formatted invoice, or click the **Credit Card** icon to record a payment against that bill.
- **Payment Receipts Tab:** Search recorded receipts by Receipt ID, invoice number, method, or note.

#### Step-by-Step: Recording a Customer Payment
1. Click **Record Payment** (top right, for a general payment) or the **Credit Card** icon on a specific invoice row.
2. Review **Receivable** (*Amount to collect*) and **Payable / Advance** (*Customer credit*).
3. Enter **Payment Amount (€)** or click **Full bill amount** / **Full receivable**.
4. Select **Payment Method** (`Cash`, `UPI`, `Bank Transfer`, `Credit Card`, `Debit Card`, `Cheque`, `Other`).
5. Enter an optional **Note / Reference** (e.g., UPI Txn ID, bank reference, cheque no).
6. Verify the **New receivable balance** in the **Payment preview** box (excess payments automatically become customer credit).
7. Click **Confirm Payment** (or press `Enter`).

---

## 5. Vendors, Purchasing & Inventory Operations

### 5.1 Vendors (`/vendors` & `/vendors/view/:id`)
- **Vendors List (`/vendors`):** View KPIs (`Total Vendors`, `Active Vendors`, `Total Purchases`, `Total Balance Due`), search/filter by `all` / `active` / `inactive`, click the **Status** pill to toggle active state, or click **Add Vendor** / **Edit** / **Delete**.
- **Vendor Profile (`/vendors/view/:id`):** View `Opening Balance`, `Total Purchases`, `Total Paid`, `Balance Due`, contact/VAT/payment terms, **Payment History**, and **Purchase Bills**. Click **Record Payment** to log a vendor settlement (`Bank Transfer`, `Cash`, `UPI`, `Credit Card`, `Debit Card`, `Cheque`, `Other` + Reference Number & Note).

### 5.2 Purchase Bills (`/purchase-bills`, `/purchase-bills/add`, `/purchase-bills/view/:id`)
Purchase bills add **FIFO inventory batches** to products and update vendor balances.
1. **Create / Edit Bill (`/purchase-bills/add`, `/purchase-bills/edit/:id`):**
   - Select an active **Vendor**, enter **Bill / Invoice No** (auto-generated if blank), **Bill Date**, and **Notes**.
   - Add line items: select **Product**, **Quantity**, and **Unit Cost (€)**; click **Add Row** for more items.
   - Click **Save Purchase Bill** / **Update Purchase Bill**.
   - *(Note: When editing a bill whose FIFO batch units have already been sold, vendor, bill date, unit cost, and row removal are locked for consumed lines.)*
2. **View / Delete Bill (`/purchase-bills/view/:id`):** Inspect vendor link, bill date, totals, and line items. Deleting a bill reverts unconsumed FIFO batches and vendor balance (blocked if stock from the bill was already sold/adjusted).

### 5.3 Batch Stock Out (`/batch-stock-out`)
- Tracks FIFO purchase batches that have reached `0` remaining stock.
- Filter by **Date Preset** (`All Dates`, `Today`, `Last 7 Days`, `Last 30 Days`, `This Month`, `Custom Range`), **Vendor**, and **Product**, or search by product/SKU/bill/order.
- Click the **Eye** icon to view the originating purchase bill, or the **Shopping Bag** icon to view the depleting order.

### 5.4 Stock Transfers (`/stock-transfers`)
Manages temporary stock **transferred in** (`transfer_in`) or **returned out** (`return_out`) without affecting vendor balances or sales analytics.
1. Click **Transfer In** or **Return Out**.
2. In `Return Out` mode, optionally select a **Reference Original Transfer In** to auto-fill store and items.
3. Enter **Source / Return To Store**, **Transfer Date**, optional **Reference No** and **Notes**, and add **Products** (Product, Qty, Cost).
4. Click **Eye** on any row to view details, or **Trash** to revert and delete a transfer.

---

## 6. Delivery & Website Management (CMS)

### 6.1 Delivery Charges & Germany Places (`/delivery-charges`)
- **Tab 1 — Delivery Pricing & Rules:**
  - Click **Add Delivery Charge** (or **Edit** on a row) for `normal`, `monthly_van`, or `courier`.
  - Configure **Delivery Charge (€)**, **Dummy Delivery Charge (€)**, **Minimum Order Amount (€)**, **Platform Fee (€)**, **Free Delivery Threshold (€)** (`0` disables), and **Status** (`Active`/`Inactive`).
  - Toggle status directly from the table pill.
- **Tab 2 — Places of Germany (5 km & Monthly Van):**
  - Filter by `All Places`, `Normal Delivery (5 km)`, or `Monthly Van`, search by city/state/PLZ, or filter by German State (`Bundesland`) and Status.
  - Click **Add Place** (or **Edit**) to set Delivery Service, City, State (auto-fills State Code), Postal Code (PLZ), Default **Scheme**, Coverage Notes, and Active Status.
  - Export via **Export CSV** (`germany_delivery_places_YYYY-MM-DD.csv`).

### 6.2 Website Management (CMS)
- **Footer (`/footer`):** Edit Company Info, upload Logo (`< 50 KB`), Contact Info, Social Media Links, and Quick Links, then click **Save Changes** (or **Reset**).
- **Legal & Policy Pages (`/privacy`, `/terms`, `/shipping`):** Edit Introduction, add/remove repeatable **Policy Sections**, update Closing Note & Contact Details, and click **Save / Update**.
- **Website Pages (`/common-section`):** Use the left sidebar to switch between **Delivery Information**, **FAQs**, **Contact Support**, **Returns**, and **About Malayali Bazar**; toggle **Published / Hidden**, edit sections/Q&As/contact details, preview live, and click **Save changes**.

---

## 7. Notifications & Settings

### 7.1 Notifications
- **Inbox (`/notification`):** Filter `All`, `Unread`, or `Read`; click **Mark read** or **Mark all as read**; click any notification to open details and jump directly to the linked order via **View Order**.
- **Templates (`/notification-templates`):** Click **Add Template**, choose a **Notification Type**, enter **Title** (max 100 chars) and **Message** (max 500 chars), click **Available Variables** chips to copy `{{variable}}` placeholders, set **Target Audience** (`Customers` / `Admins`) and **Status** (`Active` / `Inactive`), and click **Save Template**.
- **Send Notification (`/send-notification`):**
  1. Choose **Token** (specific customer) or **Topic** (`all_users`, `all_android_users`, `all_ios_users`, `all_web_users`, `normal`, `monthly_van`, `courier`).
  2. Select the recipient/topic.
  3. Select an active **Notification Template**.
  4. Fill all required `{{variable}}` inputs, verify the **Live Preview**, and click **Send Notification**.

### 7.2 Settings
- **Admin Users (`/admin/users`):** Add, edit, or remove admin accounts (`Name`, `Role`, `Email`, `Phone`, `Password`).
- **Roles & Permissions (`/admin/settings`):**
  - **Store & Checkout Controls:** Toggle `Accepting Orders` (with optional `Closed / Paused Message`), `Online Payment`, `Cash on Delivery`, and `Promo Codes` (at least one payment method must stay enabled), then click **Save Controls**.
  - **Roles Table:** Click **Add Role** (or **Edit**) to assign permitted pages from all protected routes.
  - **Maintenance Actions:** Use with caution (all require confirmation): `Migrate Product Batches`, `Seed Example Purchase Bills`, `Reset All Stock to 0`, `Reset Analytics & Orders`, `Add Sample Orders`, and `Recalculate Analytics`.
- **Company & App Info (`/admin/company-settings`):** Update App & Contact Info, Company & Legal Details (Registration No, VAT/GST/Tax ID, Address), and Bank Details (IBAN, SWIFT/BIC, UPI ID), then click **Save Settings**.
- **Audit Logs (`/admin/logs`):** Filter store CRUD activity and server errors by **Collection**, **Action** (`Created`, `Updated`, `Deleted`, `Server Errors`), **Severity**, and **Hide system syncs**; click **Details** on any row to inspect changed fields and actor info.

---

## 8. Reports & Analytics (System)

### 8.1 Financial Reports (`/reports`)
1. Select **From date** and **To date** and click **Generate**.
2. Review the 4 KPI cards and 4 numbered sections: **01 Operational overview**, **02 Revenue breakdown**, **03 Profitability summary** (margin % & COGS), and **04 Recent orders**.
3. Click **Export CSV** (`financial-report-FROM-to-TO.csv`) or **Print Report**.

### 8.2 Analytics Overview (`/analytics`)
1. Choose **Period** (`This month`, `Last 3 months`, `Last 6 months`).
2. Inspect **Primary KPIs**, **Weekly Performance** & **Monthly Performance** bar charts (Revenue vs. Profit), **Financial & Ledger Breakdown**, **Distributor, Inventory & FIFO Batch Intelligence** (including **Unsold Inventory Batch Aging** across `0–30`, `31–60`, `61–90`, `90+ Days`), **Distributor Profitability & Payables**, **Purchase Bill ROI & Batch Depletion**, and **Product-wise Sales & Profitability**.
3. Click **Export CSV** (`analytics-report-{period}.csv`) to download all analytics tables.

---

## 9. Core Admin Guidelines & Best Practices

1. **Image Size Limit:** All product, category, brand, banner, and footer logo uploads must be **under 50 KB**. Optimize/compress images before uploading.
2. **Pop-ups for Printing:** Allow browser pop-ups for the dashboard URL so invoice and receipt printing windows open cleanly.
3. **Payment Audit Trail:** Always enter a **Note / Reference** (UPI Txn ID, bank reference, cheque number) when recording customer or vendor payments, and prefer invoice-linked payments over general ledger payments when settling a specific order.
4. **FIFO & Purchase Bill Discipline:** Record supplier deliveries via **Purchase Bills** before selling stock so FIFO costs, margins, and batch aging in **Price Management** and **Analytics** stay accurate.
5. **Caution with Maintenance Tools:** Never run `Reset All Stock to 0` or `Reset Analytics & Orders` in `/admin/settings` during live operations—they are destructive maintenance utilities.
6. **Least-Privilege Access:** Grant each staff member only the routes they need via **Settings → Roles & Permissions** (`/admin/settings`).
