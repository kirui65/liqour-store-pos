# Jay POS Ltd

A point of sale for retail shops, butcheries, liquor stores, bars, cosmetics shops and veterinary shops, built with React, TypeScript and Supabase. All prices, receipts, reports and documents use Kenyan shillings (KSh).

**Live website:** https://jaypos.co.ke  
**Owner and developer:** Aron Kipkorir Kirui (Haruna)

## Business types

The platform owner picks the type during onboarding.

| Type | Selling | Catalog and stock |
| --- | --- | --- |
| Retail | Barcode/SKU scan, singles or packs | Pack sizes, reorder filters |
| Butchery | Gross weight and tare, or customer budget; price per kg | Cut, storage notes, 3-day expiry watch |
| Liquor store | Bottles or full cases, age check | Case size, brand, volume, ABV |
| Bar | Table board, unpaid bills, saved orders | Serving and portion descriptions |
| Cosmetics | Search by shade, skin or hair type | Shade SKUs, batches, 30-day expiry watch |
| Veterinary | Browse by animal species | Registration numbers, label instructions, 30-day expiry watch |

Pack stock is counted as single items. Expiry watches flag stock for review; they do not remove it or block checkout.

## Features

- **Sales:** multiple tabs, drafts, discounts, M-Pesa, cash and bank payments, printed receipts and bills.
- **Inventory:** products, batches, weighted and non-stock items, low-stock alerts, suppliers and purchase orders.
- **Customers:** records, purchase history and credit limits.
- **Operations:** cashier shifts, till reconciliation, reports, analytics and PDF export.
- **Accounts:** isolated data per business, role-based access, idle lock after 5 minutes.

## Roles

| Role | Can do |
| --- | --- |
| Platform Owner | Onboard, suspend and resume businesses; create staff. Cannot sell |
| Business Manager | Manage admins and cashiers |
| Business Admin | Create cashiers only |
| Cashier | Sell, signing in with phone number and 6-digit PIN |

Deactivated staff are kept so sales history stays attributed. Public sign-up is disabled.

## Setup

Requires Node.js 20.19+ or 22.12+ (Node 24 for the scale connector) and a Supabase project.

```bash
git clone https://github.com/YOUR_USER/YOUR_REPO jay-pos
cd jay-pos
npm install
```

Create `.env.local` (public anon key only, never the service-role key):

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

### Database

1. Run `supabase_init.sql` in the Supabase SQL editor.
2. In Authentication → Users, create the root platform owner `pkor2003@gmail.com`. The migrations require this account.
3. Set the Edge Function secrets `RESEND_API_KEY`, `RESEND_FROM_EMAIL` and `LIPWA_CREDENTIALS_ENCRYPTION_KEY`.
4. Push migrations, Auth settings and functions:

```bash
supabase db push --remote=<project-ref>
supabase config push
supabase functions deploy --remote=<project-ref> --use-api
```

For existing deployments, apply new migrations **before** publishing the matching frontend. `supabase/migrations/` is the source of truth.

Then start the app with `npm run dev`, sign in as the platform owner and create each business with its first manager.

## Deployment (Render Static Site)

- Project: Jay Pos Ltd, Production (`prj-dcqe73nb9u1s73cgbvf0`)
- Static site: `srv-dcqe80lg1s2s73837keg`, branch `main`, auto-deploy on push
- Build command: `npm ci --include=dev && npm run build`
- Publish directory: `dist`
- Environment: `SKIP_INSTALL_DEPS=true`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- Rewrite: `/*` to `/index.html`
- Custom domain: `jaypos.co.ke` (add it in Render and in the Supabase Auth redirect allowlist)

## Password recovery

Admins, managers and the platform owner use **Forgot password?** to receive a six-digit email code. Codes last 10 minutes, work once and lock after five wrong attempts. Limits are one request per minute and five per hour. Cashier PINs are managed by administrators.

## Demo cleanup

Only active platform owners can mark a business or account as demo. Deletion requires typing the exact name and is permanent. Deleting a demo business also removes its staff accounts. Pending Lipwa payments block it, and accounts with history cannot be deleted individually. Changes are audited.

## Butchery scales

Managers create counters under **Business counter scales** and must test and approve each one before sales.

- **Connections:** RS-232/USB serial, Bluetooth Classic, BLE (text weight notifications) or Ethernet through the local connector. Use Chrome or Brave on desktop for serial.
- **Safety:** only fresh, stable or cashier-confirmed readings can be captured. One session can lease a counter at a time, so internet access is required.
- **Limits:** the app does not calibrate scales or certify legal-for-trade use. The ADLER TMA-30 is not yet verified on a physical unit.

For Ethernet, run the connector on the POS computer (Bash):

```bash
export SCALE_BUSINESS_ID='<business-uuid>'
export SCALE_COUNTER_ID='<counter-uuid>'
export SCALE_PAIRING_TOKEN="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))")"
export SCALE_ALLOWED_ORIGINS='https://jaypos.co.ke'
SCALE_HOST='<private-scale-ip>' SCALE_PORT='<weight-port>' npm run scale:bridge
```

Enter the token in the POS and keep the address `http://127.0.0.1:17860`. Never commit or share the token. Optional settings: `SCALE_BRIDGE_PORT`, `SCALE_READ_COMMAND`, `SCALE_POLL_MS`, `SCALE_IDLE_MS`.

## Security

Supabase Auth and row-level security isolate each business. Prices, discounts, age checks and stock are verified in the database, and sales commit together with stock updates. Cashier PIN attempts are rate-limited.

## Testing

```bash
npm test -- --maxWorkers=2
npm run build
npx tsc --noEmit -p tsconfig.app.json
npm run lint
python3 scripts/verify-database.py
python3 scripts/verify-navigation.py --url http://127.0.0.1:4173
```

The database check uses a disposable local PostgreSQL cluster, never production. Set `PG_BIN` if PostgreSQL tools are not in `/usr/lib/postgresql/16/bin`.

## License and credits

Jay POS is developed by HARUNA DIGITAL SOLUTIONS
 Commercial use, paid services or redistribution for profit require the author's prior written consent. Licensing: pkor2003@gmail.com or whatsapp +254725510204
