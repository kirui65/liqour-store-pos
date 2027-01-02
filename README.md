# Jay POS Ltd

A general point of sale built with React, TypeScript, and Supabase for retail shops, butcheries, liquor stores, bars, cosmetics shops, and veterinary shops. Each business type gets relevant categories, product defaults, and sales labels within the existing responsive theme. All prices, receipts, reports, and documents display Kenyan shillings (KSh).

### Landing page, idle lock, and demo cleanup

Signed-out visitors now see a responsive white landing page with violet pill actions, self-hosted Poppins typography, pastel feature cards, and an interactive preview for six business types. All preview sales and team data are illustrative. **Sign in** opens `/login`; the onboarding buttons use the existing business WhatsApp contact. The dashboard artwork is explicitly illustrative, not live sales data. Existing password setup and password reset flows remain available. Public navigation uses clean paths; old fragment bookmarks are normalized and section controls scroll without changing the URL. Run `python3 scripts/verify-navigation.py --url http://127.0.0.1:4173` against a running site to check routes, refreshes, browser history, and keyboard access.

Authenticated sessions lock after **five minutes of inactivity**, not two. Pointer movement, clicks, scrolling, touch, and keyboard input count as activity. Returning after sleep checks elapsed time. Locking retains the existing session-lock and reauthentication flow rather than discarding the working session.

Apply `supabase/migrations/20270102000000_demo_cleanup.sql` after all earlier migrations, **before publishing this frontend**. All existing businesses and accounts default to **Live**, and applying the migration does not delete any business data. Only active platform owners can manage demo status, from the business cards and staff table in the Businesses dashboard:

1. Choose **Mark as demo** and confirm that this is test data. Demo status does not waive billing, activate a suspended business, or change permissions.
2. **Delete demo** becomes available. Type the exact business or account name to confirm permanent deletion. **Mark as live** restores deletion protection.
3. Business deletion atomically removes that business's operational data and all attached staff Auth accounts, even if those staff accounts were not individually marked as demos. Pending Lipwa payments block cleanup. Shared platform payment credentials and other businesses remain intact.
4. Individual demo accounts can be deleted only when they have no operational or audit history. Otherwise deactivate the account, or delete its entire demo business. Platform owners, the root owner, and the current account are protected. Failed deletion rolls back the entire operation.

Demo status changes and completed deletions leave a platform-owner-readable `demo_management_audit` trail. The database enforces these restrictions independently of the UI. No production migration or deletion is run automatically by the frontend.

Verification: `npm test -- --maxWorkers=2`, `npm run build`, `npx tsc --noEmit -p tsconfig.app.json`, `npm run lint`, and `python3 scripts/verify-database.py`. Database checks create a disposable local cluster, including demo permissions, typed confirmation, Auth cleanup, history protection, pending payments, suspended businesses, and tenant isolation; they never connect to production.

### Business types and fresh setup

The platform owner selects the business type during onboarding. Retail uses ordinary product sales; butcheries default to prices per kg with fractional stock; bars use table bills; liquor stores expose bottle details and age checks; cosmetics and veterinary shops emphasize brands, batches, and expiry dates. Age verification remains available for individually restricted products in every business type.

Business types also have distinct working tools:

| Business type | Selling workflow | Catalog and stock tools |
| --- | --- | --- |
| Retail | Scan an exact barcode or SKU and press Enter; sell single items or configured packs | Items per pack and reorder-stock filters |
| Butchery | Enter gross weight and packaging tare, or enter a customer's budget to calculate net weight | Cut/preparation, storage instructions, weighted-stock filter, and a three-day batch expiry watch |
| Liquor store | Choose individual bottles/cans or full cases; case quantities use the single-item price and stock units | Bottles per case, brand filter, bottle size, ABV, and product age verification |
| Bar | Table board with live unpaid bill totals, empty tables, saved orders, and customer bills | Serving/portion descriptions alongside the drinks and food catalog |
| Cosmetics | Search shades and skin/hair types; filter by brand | Separate SKUs for shade/size stock, beauty batch records, and a 30-day expiry watch |
| Veterinary | Browse by animal species and search product registration references | Species, registration number, label storage instructions, medicine/feed batches, and a 30-day expiry watch |

Shared accounting, staff permissions, shifts, inventory, purchasing, reports, and payment controls remain available. Pack stock is always counted as single items, and pack quantities pass through the same cart and database stock checks as individual sales. Budget sales round weight down to 0.001 unit so the calculated total does not exceed the budget. Expiry indicators use recorded batch dates and quantities; staff review affected stock using the inventory filters. They do not automatically remove stock or prevent checkout.

Existing deployments must apply `supabase/migrations/20270101010000_business_workflow_details.sql` before publishing the updated frontend. It adds optional product attributes and extends the existing atomic product-save RPC while retaining tenant and role restrictions. Existing products, prices, batches, and sales are preserved. Configure pack sizes and specialty fields by editing products in the relevant business.

Fresh installations start with general retail defaults and KSh settings. There is no automatic liquor-store profile or demo discount data. Initialize the base schema, create the root owner Auth account, and apply all tracked migrations using the setup sequence below.

Deploy all Edge Functions, configure the email and payment secrets, and build the frontend using the new project URL and public anon key. The shared business profiles are bundled with the functions.

### Butchery weighing scale connection

The butchery selling screen includes **Business counter scales**. An active business admin or manager creates a named counter, records the manufacturer/exact model, selects a supported protocol and connection, and saves it centrally. Other manufacturers can use the custom profile when their documented protocol matches a supported text adapter. The ADLER entry is explicitly configuration-required, not a verified manufacturer preset. No model is labelled physically tested without evidence. Binary/undocumented protocols need a reviewed code adapter; profiles cannot contain scripts, commands, remote driver URLs, or credentials.

Apply `supabase/migrations/20270101020000_secure_scale_counters.sql` before publishing this version. This additive migration creates tenant-scoped profiles, manager-only configuration/installation RPCs, audit history and exclusive counter leases. Existing product/sales data and old local preferences are not deleted. Legacy unscoped scale preferences are deliberately not auto-imported; a manager must create and check each counter. Upgrade the local Ethernet connector alongside the frontend: older unpaired connectors are not accepted.

Each browser account remembers only its selected counter ID under a business-and-user-scoped key. Settings come from the authorised business profile; physical device permission remains local. Staff must choose the correct physical serial/Bluetooth scale: browser permission is not proof of hardware identity or business ownership. The panel distinguishes disconnected, connected/waiting, stable, unstable, unconfirmed, overload, invalid output, and stale readings. The integration does not calibrate the scale.

- **RS-232:** Connect through the computer's serial port or a USB-to-RS-232 adapter. Set baud rate, data bits, parity, and stop bits to match the scale. **Reconnect permitted device** only reopens a port explicitly selected for this counter in the current account session. After a page reload, account change or selecting a different counter, choose the device again; a website-wide permitted port is never silently assigned to another counter.
- **Bluetooth Classic:** Pair the scale in the operating system first, then choose **Bluetooth Classic (paired serial)** and its serial port.
- **Bluetooth Low Energy:** Choose BLE and enter the manufacturer's service and weight notification characteristic UUIDs. Keep the default CR/LF/ETX framing to assemble fragmented notifications safely. Select one-record-per-notification framing only when the vendor confirms that guarantee. This adapter accepts text weight notifications, not vendor-specific binary Bluetooth packets.
- **Ethernet:** Run the included local TCP connector on the same computer as the browser. Enter the scale's IP address and its documented TCP live-weight port; do not use a product-upload port unless it also provides live weight. The browser connects to the local connector, rather than opening a TCP socket directly to the scale.

For Ethernet, use the repository's pinned Node.js 24 version. In Bash:

```bash
export SCALE_BUSINESS_ID='<business-uuid-from-counter-panel>'
export SCALE_COUNTER_ID='<counter-uuid-from-counter-panel>'
export SCALE_PAIRING_TOKEN="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))")"
SCALE_HOST='<private-scale-ip-address>' SCALE_PORT='<live-weight-tcp-port>' npm run scale:bridge
```

In Windows PowerShell:

```powershell
$env:SCALE_HOST = '<scale-ip-address>'
$env:SCALE_PORT = '<live-weight-tcp-port>'
$env:SCALE_BUSINESS_ID = '<business-uuid-from-counter-panel>'
$env:SCALE_COUNTER_ID = '<counter-uuid-from-counter-panel>'
$env:SCALE_PAIRING_TOKEN = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
npm run scale:bridge
```

Replace the placeholders with the saved counter IDs and values configured on the scale. Keep the pairing token in a local protected credential store and supply it through the connector environment at startup; do not commit it, send it to support logs, or put it in a URL or cloud profile. The example creates a new token on each run; supervised installations should reuse a protected token until intentionally rotated. Enter that token in the POS's password field for the current session. Select **Ethernet via local connector** and keep the default connector address `http://127.0.0.1:17860`. Allow local-network access if requested by the browser. Use a supported desktop Chrome/Brave browser for serial access, and HTTPS or localhost. BLE availability depends on browser and operating-system support.

The connector requires a literal private IPv4 scale address (10/8, 172.16/12, 192.168/16; loopback is also accepted for testing), explicit business/counter IDs and a pairing token generated from at least 32 random bytes. Public IPs, DNS names and link-local addresses are refused. Browser profiles allow only a loopback HTTP connector address with a port from 1024–65535. Every status GET requires the token; responses must match the selected business/counter. Tokens remain only in session memory and are not sent to Supabase. The website cannot reconfigure the connector's target or issue device commands. This protects connector access, not the vendor's TCP protocol: use a trusted shop network and protect the POS operating system.

The connector listens only on `127.0.0.1`, permits the Jay POS production origins, and reconnects to the configured scale after a dropped TCP connection. `SCALE_ALLOWED_ORIGINS` adds exact comma-separated HTTPS website origins or explicit HTTP localhost development origins (no wildcards or implicit localhost access); `SCALE_BRIDGE_PORT` changes the local HTTP port. Run a separate bound connector process with a different local port and pairing token for each Ethernet scale on one computer. It cannot be reconfigured to connect to arbitrary network hosts from a webpage. For a scale that requires polling, set `SCALE_READ_COMMAND` to the vendor-documented read-weight command, with optional literal `\r`, `\n`, or `\xNN` escapes, and `SCALE_POLL_MS` to the polling interval (default 1000 ms, minimum 200 ms). No commands are sent by default.

The connector reconnects after 30 seconds without incoming data, even if read commands are still being sent. `SCALE_IDLE_MS` adjusts that receive-only timeout (200–3,600,000 ms); increase it for a vendor-confirmed manual Print/Send mode. Blocked command writes time out rather than accumulating indefinitely. Escaped commands are sent as exact single-byte values, not UTF-8 expansions. Keep the connector running for Ethernet use; configure it as a supervised operating-system service for unattended startup/restart. Closing the terminal or shutting down the POS computer stops the connector. Restart the updated connector when upgrading the POS: older responses without connection/session and reading-revision metadata are rejected safely.

The implemented text parser accepts complete weight records such as `ST,GS,+001.250kg` (stable gross), `US,NT,1.250kg` (unstable net), and an explicitly selected plain-text mode such as `1.250kg`. Serial/TCP records must end in CR, LF, or ETX. BLE uses the selected explicit framing mode; packet boundaries are never guessed. Oversized records are rejected and discarded through the next delimiter, rather than reinterpreting their truncated suffix as a weight. Units kg, g, lb, and oz are converted to the product's selling unit. Unrecognised, ambiguous multi-column, overload, zero, negative, and stale values cannot be captured for a sale. Plain records without a stability flag require the cashier to check the display and confirm stability.

Select a weighed product and use **Use scale weight** to capture the reading. Explicit net readings clear and disable packaging tare so it is not subtracted twice. A captured reading must remain fresh, stable/confirmed, connected, and unchanged until **Add to cart**; otherwise the cashier must capture again or deliberately type a manual weight. The default timeout is five seconds and is configurable from 2–60 seconds. Manual weight and customer-budget selling remain available.

Before enabling scale sales, the manager saves a configuration and connects for diagnostics. Complete the guided empty-platform, packaging tare, unplug/reconnect/stale-reading and physical-display checks, then place a known reference weight. The application records the live reading, reference and manager-selected tolerance (at most 1% of the reference and 0.1 kg). Failed checks cannot be approved. Approval records the manager's declaration, not independent hardware certification or legal-for-trade compliance. Cashiers cannot approve or edit counters. Every configuration save clears approval and adds an audit event; stale manager edits are rejected using revision checks. Disable counters instead of deleting their history.

Only one browser session can lease a particular counter at a time, including across computers. Leases last 45 seconds and renew every 10 seconds; the client stops scale capture after at most 30 seconds without a fresh authorisation, or earlier when renewal fails. Config changes, business suspension and revoked account access invalidate renewal. Account changes, sign-out, leaving the scale screen and explicit disconnect clear readings and release access; crashed browsers recover through lease expiry. This deliberately requires internet access for ongoing authorisation even with a locally connected scale. It is not an offline scale mode. Two differently named counters can still point to the same physical device: assign each physical scale once and verify device selection during installation.

Profiles and audit reads are protected by database row-level security; configuration/approval writes are restricted RPCs that derive the business from authenticated membership. Anonymous users and the platform owner cannot access another business's hardware records. Lease tokens have no direct browser table access. No service-role key is used in the POS. Hardware readings and manual weights are not cryptographically attested; an authorised manager's installation declaration cannot prove which physical machine produced them. The existing server-side sale/stock validation remains in effect.

Capture validity is tracked outside React rendering, including brief unstable/changed readings that return to the old weight within one serial chunk or Ethernet polling interval. Reconnection starts a new session and invalidates old captures. Freshness uses wall-clock and monotonic elapsed time to guard against clock changes and sleep/wake. Recoverable serial stream errors discard partial records and resume on a replacement readable stream; repeated failures stop safely. Serial/Bluetooth unplugging or fatal errors require **Connect scale** or **Reconnect permitted device**. Ethernet resumes polling automatically. A refreshed browser tab requires reconnecting device access.

Reliability regression tests cover a simulated 24-hour shift (2,880 readings and 24 reconnects), 100 recoverable serial errors, 100 Ethernet outages, cancellation/setup races, bounded cleanup and command writes, fragmented Bluetooth records, clock changes, and local TCP recovery. Run `npm test -- src/lib/scaleConnection.test.ts src/lib/scaleProtocol.test.ts scripts/scale-bridge.test.mjs --maxWorkers=2`. These accelerated simulations do not establish physical-device accuracy or an uptime guarantee. Before rollout, verify zero/tare and certified reference weights, each intended connection, unplug/replug, idle periods, and sleep/wake on the actual counter computer.

Security regressions: run `npm test -- src/lib/scaleProfiles.test.ts src/lib/scaleCounterSession.test.ts src/lib/scaleConnection.test.ts scripts/scale-bridge.test.mjs --maxWorkers=2` and `python3 scripts/verify-database.py`. The database suite uses a disposable local cluster, never the production database, and checks anonymous/cashier/other-tenant/platform-owner denial, suspended/inactive access, audit protection, stale revisions, installation approval, exclusive leases and expiry recovery. Browser checks use simulated devices and backend fixtures. A production rollout must apply the migration, publish the frontend, and upgrade/pair each counter's connector together; these changes do not deploy themselves.

The ADLER TMA-30's actual live-weight record format, serial settings, Ethernet port/read command, and Bluetooth service identifiers must be matched to the physical unit. No undocumented ADLER command or factory setting is assumed. These paths are covered using simulated serial/Bluetooth devices and a local TCP scale; a physical ADLER scale has not been used for acceptance testing.

## 🚀 Features

### Core POS Functionality
- **Multi-tab Sales Interface** - Handle multiple customers simultaneously with independent sales tabs
- **Product Grid** - Touch-friendly interface with product search, filtering, and categories
- **Shopping Cart** - Real-time cart management with discount application
- **Payment Methods** - M-Pesa, cash, and bank payments
- **Receipt Generation** - Compact receipts and customer bills formatted for printing
- **Checkout Age Check** - Record the cashier’s confirmation when a sale contains age-restricted products
- **Cashier Shifts** - Open and close tills, log cash in/out, and reconcile expected versus counted cash
- **Draft Sales** - Save incomplete transactions for later completion
- **Private Table Bills** - Each cashier sees their own unpaid tables; managers and admins can oversee all tables
- **Customer Bills** - Print an itemized bill or save it as a PDF before payment
- **Cashier Handoff** - Switch staff accounts, auto-lock after inactivity, and retain cashier attribution on order lines
- **Business Isolation** - Keep each business’s inventory, customers, sales, shifts, settings, and staff in its own tenant
- **Staff Roles** - Platform owners onboard businesses, business managers manage admins and cashiers, and admins create cashiers

### Inventory Management
- **Product Management** - Add, edit, and organize products with SKU, barcode, and categories
- **Bottle Details** - Record brand, bottle or pack volume, and alcohol by volume (ABV)
- **Age-Restricted Products** - Mark products that require an ID check at checkout
- **Stock Tracking** - Real-time inventory tracking with low-stock alerts
- **Weight-based Products** - Support for products sold by weight (kg, lb, etc.)
- **Batch Management** - Track manufacturing dates, expiry dates, and supplier information
- **Non-stock Items** - Option to disable inventory tracking for service items
- **Inventory Reports** - Track stock levels, value, and movement
- **Supplier Purchasing** - Maintain supplier contacts, create purchase orders, receive deliveries, and update weighted average costs

### Customer Management
- **Customer Database** - Store customer information and purchase history
- **Credit System** - Customer credit accounts with spending limits
- **Purchase History** - Track customer transactions and preferences
- **Customer Analytics** - Insights into customer behavior and spending patterns

### Advanced Features
- **Discount System** - Flexible discount rules with conditions and automatic application
- **User Management** - Multi-user support with role-based permissions
- **Sales Analytics** - Comprehensive reporting with charts and insights
- **Operations Dashboard** - Track gross profit, cashier and shift performance, fast/slow movers, and reorder suggestions
- **Data Export** - Export sales, transaction, inventory, customer, and shift reports as PDF files
- **Touch Interface** - Optimized for both desktop and touch devices
- **Responsive Design** - Works seamlessly on tablets, phones, and desktops

## 🛠️ Technology Stack

- **Frontend**: React 18, TypeScript, Vite
- **Backend**: Supabase (PostgreSQL database, Authentication, Real-time)
- **Styling**: Tailwind CSS
- **Charts**: Recharts
- **Icons**: Lucide React
- **Date Handling**: date-fns
- **Build Tool**: Vite
- **Package Manager**: npm

## 📦 Installation

### Prerequisites
- Node.js (v20.19+ or v22.12+)
- npm or yarn
- Supabase account

### Setup Instructions

1. **Clone the repository**
   ```bash
   git clone https://github.com/iamchandira/nextera-pos-system
   cd nextera-pos-system
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Environment Configuration**
   Create a `.env.local` file in the root directory:
   ```env
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   ```

   Use only the public anon/publishable key in browser configuration. Never add a service-role key to a `VITE_` variable; the app provisions staff accounts through a server-side Supabase Edge Function.

4. **Database Setup**
   
   **Option A: Initialize a new database**
   
   For a new database, run these steps in order:

   1. Run the complete content of `supabase_init.sql` in the Supabase SQL editor.
   2. Create the Auth user for `pkor2003@gmail.com` in Authentication → Users. The platform-owner migration requires this account before it runs.
   3. Link the project and run `supabase db push --remote=<project-ref>` to apply every tracked migration, including the general POS migration.
   4. Configure `RESEND_API_KEY` and `RESEND_FROM_EMAIL` as Edge Function secrets for email sign-in. Configure `LIPWA_CREDENTIALS_ENCRYPTION_KEY` before connecting Lipwa.
   5. Deploy all functions with `supabase functions deploy --remote=<project-ref> --use-api`.

   The tracked migrations add spotchecks, cashier accounts, role enforcement, PIN throttling, atomic sale/inventory rules, business tenancy, and the six business profiles.

   This script will:
   - Create all required tables with proper structure
   - Set up indexes for optimal performance
   - Configure Row Level Security (RLS) policies
   - Insert KSh settings and general retail categories
   - Create necessary functions and triggers
   
   **Option B: Manual Database Setup**
   
   If you prefer manual setup, run these essential commands in your Supabase SQL editor:
   ```sql
   -- Enable required extensions
   CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
   CREATE EXTENSION IF NOT EXISTS "pgcrypto";
   
   -- Create core tables (see supabase_init.sql for full schema)
   -- Then add required columns and indexes:
   ALTER TABLE products 
   ADD COLUMN IF NOT EXISTS track_inventory BOOLEAN DEFAULT true;
   
   -- Create performance indexes
   CREATE INDEX IF NOT EXISTS idx_products_active ON products(active);
   CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
   CREATE INDEX IF NOT EXISTS idx_sales_timestamp ON sales(created_at);
   CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
   ```

   **Existing database:** Apply the tracked migrations in order. The tenancy migration puts existing records into a legacy business and assigns existing users to it. With the Supabase CLI, link the project and run:
   ```bash
   supabase db push --remote=<project-ref>
   ```
   This includes tenant-scoped RLS, role-based staff controls, cashier-private tabs and sales, server-validated checkout, atomic stock deductions, shift and purchase controls, PIN lockouts, and card-data cleanup. The standalone migration copies above predate the latest security migration; use the tracked `supabase/migrations/` sequence as the source of truth.

   Push the Auth settings and deploy the account functions after applying the migration:
   ```bash
   supabase config push
   supabase functions deploy --remote=<project-ref> --use-api
   ```
   The cashier PIN function checks the cashier’s confirmed phone and PIN through Supabase Auth and rate-limits repeated attempts. Staff and business provisioning functions use the server-side service role secret; never expose that secret in a `VITE_` variable.

5. **Initial Application Setup**
   
   The migrations activate `pkor2003@gmail.com` as the root platform owner. Create that Auth account before applying the migrations. Other staff accounts are created from the application.

   Sign in as the root owner, open **Businesses**, and create each business with its first manager and selected business type. Share the manager’s temporary password directly with them.

   The role hierarchy is:
   - **Platform Owner**: uses a separate control center to onboard businesses, create manager/admin/cashier accounts, and stop or resume a business POS. Platform owners cannot sell or create orders. Platform owner status is assigned manually, not through staff management.
   - **Business Manager**: creates business admins; promotes, edits, deactivates, or reactivates admins and cashiers. A manager cannot create another manager.
   - **Business Admin**: creates cashier accounts only. Admins cannot edit, promote, deactivate, or delete staff accounts.
   - **Cashier**: uses the POS with a phone number and six-digit PIN.

   Deactivation preserves sales and shift history. Staff accounts are not hard-deleted so historical records retain their attribution.

   After onboarding, configure the store and inventory from the business account:
   ```bash
   # Start the development server
   npm run dev
   ```
   
   Navigate to the application and:
   1. **Configure Store Settings**: Go to Settings → Store Information
   2. **Add Initial Products**: Go to Inventory → Add Product
   3. **Create Staff Accounts**: A manager creates business admins and cashiers; an admin can create cashier accounts only.
   4. Cashiers sign in with their phone number and PIN. Admins and managers use their email and password. Public self-sign-up is disabled.

6. **Build for Production**
   ```bash
   npm run build
   ```

7. **Run checks**
   ```bash
   npm test
   npm run lint
   ```

### Password recovery with email codes

Admins, managers, and the platform owner can select **Forgot password?** on the admin sign-in tab. Enter the registered email, request a six-digit code, and enter that code together with the new password and its confirmation on the password reset page. After a successful reset, sign in with the new password and complete the usual email sign-in verification. Password reset emails contain a code, without a recovery link. Cashiers continue to use their administrator-managed phone and PIN.

Codes expire after 10 minutes, are single-use, and lock after five incorrect attempts. Resending replaces the previous code. Delivery is limited to one request per minute and five per hour per email, independently of sign-in verification. The page gives the same request confirmation for unknown or ineligible accounts. Only active platform owners and active admin/manager memberships can reset passwords; email delivery is checked against the account's Supabase Auth email.

For an existing deployment, apply `supabase/migrations/20270101000000_password_reset_otp.sql`, deploy the `password-reset` and `create-platform-owner` Edge Functions, and rebuild/deploy the frontend. The old owner-only recovery-link endpoint is retired. The new `password-reset` function must use `verify_jwt = false` from `supabase/config.toml` so signed-out users can recover their accounts. It uses the existing `RESEND_API_KEY` and `RESEND_FROM_EMAIL` secrets. No Supabase Auth email-template change is required.

### Render website deployment

Deploy this repository as a Render Static Site in the **Jay Pos Ltd** project and **Production** environment. The database, authentication, and Edge Functions run on the existing Supabase project.

Live website: https://jay-pos-ltd.onrender.com

Render project: `prj-dcqe73nb9u1s73cgbvf0`. Static site: `srv-dcqe80lg1s2s73837keg`.

- Branch: `main`
- Build command: `npm ci --include=dev && npm run build`
- Publish directory: `dist`
- Build environment: `SKIP_INSTALL_DEPS=true`, `VITE_SUPABASE_URL`, and the public `VITE_SUPABASE_ANON_KEY`
- Node.js version: pinned by `.node-version`
- Rewrite: `/*` to `/index.html`

Store build variables in Render environment settings. Keep `.env.local` outside Git and keep service-role credentials in Supabase Edge Function secrets. Add the deployed website origin to the Supabase Auth redirect allowlist. Automatic deployment follows pushes to the connected `main` branch.

## 🏗️ Project Structure

```
src/
├── components/           # React components
│   ├── auth/            # Authentication components
│   ├── customers/       # Customer management
│   ├── discounts/       # Discount management
│   ├── inventory/       # Product and inventory management
│   ├── layout/          # Layout components (Header, etc.)
│   ├── pos/            # Core POS interface
│   ├── purchasing/      # Suppliers, purchase orders, and stock receiving
│   ├── reports/        # Analytics and reporting
│   ├── shifts/         # Cashier till shifts and reconciliation
│   ├── settings/       # Application settings
│   └── transactions/   # Transaction history
├── context/            # React Context providers
├── lib/               # Utilities and services
├── types/             # TypeScript type definitions
├── main.tsx          # Application entry point
├── supabase_init.sql  # Database initialization script
├── supabase_liquor_store_migration.sql  # Liquor product and age-check migration
└── supabase_pos_operations_migration.sql  # Shifts, purchasing, and reporting data
```

## 🗄️ Database Files

- **`supabase_init.sql`** - Creates the database tables, indexes, policies, triggers, and general retail defaults for a new database.
- **`supabase_liquor_store_migration.sql`** - Adds bottle metadata and age-check fields to an existing database.
- **`supabase_pos_operations_migration.sql`** - Adds shift reconciliation and supplier purchase order tables and procedures to an existing database.

## 🔧 Configuration

### Database Schema
The application requires several tables in Supabase:
- `products` - Product catalog with inventory
- `customers` - Customer information
- `sales` - Transaction records
- `discounts` - Discount rules and promotions
- `users` - User accounts and permissions
- `app_settings` - Application configuration
- `sales_tabs` - Multi-tab sales sessions
- `product_batches` - Batch tracking information

### Environment Variables
- `VITE_SUPABASE_URL` - Your Supabase project URL
- `VITE_SUPABASE_ANON_KEY` - Your Supabase anonymous key

## 📱 Usage

### Getting Started
1. **Initial Setup**: Configure store information in Settings
2. **Add Products**: Use Inventory Management to add your product catalog
3. **Create Users**: Set up user accounts for cashiers and managers
4. **Start Selling**: Use the POS terminal to process sales

### Key Workflows

**Making a Sale:**
1. Select products from the product grid
2. Adjust quantities in the shopping cart
3. Apply discounts if applicable
4. Select customer (optional)
5. Choose payment method
6. Complete transaction

**Managing Inventory:**
1. Navigate to Inventory Management
2. Add new products with details
3. Set stock levels and minimum thresholds
4. Configure weight-based or standard products
5. Enable/disable inventory tracking as needed

**Viewing Reports:**
1. Go to Reports & Analytics
2. Select date range
3. View sales trends, top products, and performance metrics
4. Export a PDF report for sharing or printing

## 🎨 Customization

### Interface Modes
- **Desktop Mode**: Optimized for mouse and keyboard
- **Touch Mode**: Larger buttons and touch-friendly interface

### Currency and Localization
- Configurable currency symbol and format
- Tax rate configuration
- Invoice number formatting


## 🔒 Security

- **Authentication**: Handled by Supabase Auth
- **Authorization**: Database RLS limits cashiers to their own sales, shifts, and unpaid tables; admins and managers can review store-wide activity
- **Checkout integrity**: Product prices, discount rules, age checks, and stock are verified in the database; sale and stock updates commit together
- **Payment methods**: Sales are recorded as M-Pesa, cash, or bank
- **PIN protection**: Cashier PIN attempts are serialized and temporarily locked after repeated failures
- **Data Protection**: All data encrypted in transit and at rest
- **Environment Variables**: Sensitive data stored securely

## 🧪 Testing

### Running Tests
```bash
npm run test
```

### Test Coverage
- Unit tests for utilities and services
- Server-rendered component checks for authentication, business types, and manual payment controls
- Billing Edge Function request tests with Auth and database calls stubbed

Run migration and database authorization checks with PostgreSQL server tools installed:

```bash
python3 scripts/verify-database.py
```

The script creates an isolated local cluster, applies the base schema and every tracked migration, and tests manual billing, retry safety, duplicate references, subscription access, product permissions, tenant privacy, and sale cost snapshots. It stops the test server afterward and keeps its temporary diagnostic files. Set `PG_BIN` if PostgreSQL tools are outside `/usr/lib/postgresql/16/bin` and your `PATH`. The test cluster emulates the Auth SQL interfaces; deployed sign-in and Edge gateway behavior require separate checks.

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/new-feature`
3. Commit changes: `git commit -am 'Add new feature'`
4. Push to branch: `git push origin feature/new-feature`
5. Submit a Pull Request

### Code Style
- Use TypeScript for all new code
- Follow ESLint configuration
- Use Prettier for code formatting
- Write tests for new features

## 📋 Requirements

### System Requirements
- **Browser**: Modern browser with ES6+ support
- **Screen Resolution**: Minimum 1024x768 (responsive design)
- **Internet**: Required for Supabase connectivity

### Hardware Recommendations
- **Touch Screen**: For optimal touch interface experience
- **Receipt Printer**: Thermal printer compatible with web printing
- **Barcode Scanner**: USB HID scanner for product lookup

## 🆘 Troubleshooting

### Common Issues

**Database Connection Errors:**
- Verify Supabase URL and API key in environment variables
- Check Supabase project status
- Ensure database tables are created

**Build Errors:**
- Clear node_modules and reinstall: `rm -rf node_modules && npm install`
- Update Node.js to latest LTS version
- Check for TypeScript errors: `npm run type-check`

**Performance Issues:**
- Enable caching in production
- Optimize images and assets
- Check database query performance

### Support
For technical support or questions:
1. Check the GitHub Issues page
2. Review documentation
3. Contact developer

## 📄 License

**License Terms:**

This software is provided free of charge for personal, non-commercial use.

Commercial use, including but not limited to use in proprietary software, services for a fee, or redistribution for profit, is not permitted without prior written consent from the author.

To inquire about commercial licensing, please contact: **info@iamchandira.com**

### Permitted Uses:
- Personal learning and development
- Educational purposes
- Non-profit organizations
- Open source projects (with attribution)

### Restricted Uses:
- Commercial deployment without license
- Resale or redistribution for profit
- Integration into paid software or services
- Use in proprietary business applications

For questions about licensing terms or to request commercial usage rights, please reach out to **info@iamchandira.com**.

## 🙏 Acknowledgments

- Built with [React](https://reactjs.org/)
- Powered by [Supabase](https://supabase.com/)
- Styled with [Tailwind CSS](https://tailwindcss.com/)
- Charts by [Recharts](https://recharts.org/)
- Icons from [Lucide](https://lucide.dev/)

---

**Version**: 1.0.0  
**Last Updated**: August 2025  
**Developed by**: Chandira Ekanayaka  
**Contact**: info@iamchandira.com
