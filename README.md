# Fidelity Funeral Services

A digital home for families in Zimbabwe and the diaspora when they lose someone. It brings funeral planning, cover, burial arrangements, remembrance and aftercare into one place, so a grieving family has one place to go instead of many phone calls.

![New Landing page of Fidelity Funeral Services](https://github.com/rose-aiia/-fidelity-funeral-services-system/blob/main/frontend/docs/screenshots/cuirrenthomepage.png)

## Who it is for

- **Families who need help now**: someone has just passed away and they need to know what to do next.
- **People planning ahead**: comparing funeral plans for themselves or their family.
- **Policyholders**: checking their cover and asking for help, such as making a claim.
- **Relatives and friends**: remembering a loved one and leaving a tribute, wherever they live.
- **Funeral professionals**: managing the services they deliver for families.

## What families can do

### Start a funeral case or request cover

At `/funeral-support`, a policyholder or relative can enter a policy number, review the matched sample policy and covered members, then submit funeral details for Fidelity review. A request to discuss new funeral cover is a separate consultation and is not a cash funeral case. In Funeral Operations, cash walk-ins without a policy follow the showroom quotation path; policy-covered cases follow the funeral claim form path. Staff can record either path for a client visiting a Fidelity office.

### Get help straight away

The first thing on the page is a way to reach a funeral care adviser. Urgent arrangements, transport, repatriation questions and cemetery guidance all start from here.

### Choose a funeral plan

Compare three plans (**Essential**, **Comfort** and **Legacy**), see what each one covers, and request a quote that fits the family's size and wishes.

### Find a burial place

Search cemeteries by town or area, compare plot guidance and send an enquiry about a grave.

### Bring someone home

Repatriation support for families abroad: an overview of the journey, transport and the documents needed to arrange a funeral across borders.

### Remember a loved one

Create an online memorial with their life story and photographs. Keep it private until it is ready, then publish and share the link. Visitors can leave flowers, light a candle and write a tribute, and the family reads every tribute before it is shown.

### Arrange everything else

A marketplace of trusted partners for what a funeral needs: headstones and plaques, wreaths, marquee and seating hire, programmes and stationery, and memorial video tributes.

### Stay supported afterwards

Aftercare does not stop at the funeral. Families get guidance on next steps, estate help and ideas for remembrance, including AI-assisted suggestions.

## Your account

Customers sign in with their mobile number and a one-time code, with no password to remember. From their account they can:

- **Link their policy** and see who is covered and for how much.
- **Ask for help**, for example "a loved one has passed away" or "make a claim", choose how they want to be contacted (phone call, WhatsApp or SMS) and follow the request from *received* to *complete*.
- **Manage memorials** they have created: story, photos, tributes and sharing.
- **Keep their profile** up to date.

## For the team behind it

A staff portal at `/provider-portal` for administrators and funeral service providers. What each person sees depends on who they are:

- **Administrators** see every family and every request. Urgent requests (a bereavement nobody has taken on) are at the top. They assign a request to a funeral service provider, follow orders, look up any customer, add or switch off providers, and read an activity log of every change.
- **Funeral providers** (a funeral director, for example) see only the requests handed to them, and accept, decline or complete each one. The family sees the progress, but never the internal note an administrator wrote.
- **Marketplace vendors** (a florist, a stonemason) see only the orders that include their products, and confirm, prepare and deliver them. An order shared with another vendor is coordinated by an administrator.

Switching a provider off stops new requests going to them and hides their products from the marketplace.

### Funeral quotations and invoices

The staff portal's **Services & products** catalogue is the showroom price list. Authorized staff maintain the available item, category, unit, description and Fidelity-approved unit price. Cash funeral cases use **Quotes & payments** to prepare an itemized quotation from active, priced catalogue items. Totals are calculated from server prices, and each saved quotation keeps its original unit-price snapshot. Staff can issue and print the quotation, record the customer's acceptance, then create and print an invoice. Policy-covered cases use the funeral claim form and do not enter the cash showroom quotation path.

Apply the quotation catalogue migration and regenerate Prisma Client before using this module: run `npm run db:migrate` and `npm run db:generate` in `backend`. Add the actual approved Fidelity prices before issuing quotes; the scanned quotation form contains service names but no prices. This module covers quotation and invoice records, not payment processing.

### Official funeral forms

Open a case and select **Official forms** to complete, save as draft, mark completed, record signed paper copies, and print the case forms. The digital fields follow the supplied death claim, body removal, body identification and receipt, mortuary/items sign-off, service form, vehicle checklist, and client feedback forms. The service form prints its client/funeral details as the front and its taken/returned equipment, security handover, vehicle comments and feedback as the reverse. The quotation/estimate is created and printed from **Quotes & payments** using the approved catalogue rather than entering prices into a free-form document. Staff must enter approved catalogue prices; the supplied quotation scan does not contain prices.

Operational form data is stored on the case record. Completing a form marks its corresponding case-document entries as received, but never auto-verifies them. A recorded “signed” status is an administrative record of the signatory names and paper-copy check; it is not a cryptographic electronic signature. Apply the operational-forms database migration before deploying this case form storage. Demo catalogue entries are unpriced until authorized staff add Fidelity-approved prices.

## Run the application

For a local demonstration, run `cd backend && npm run demo`. It starts a throwaway database, live demo API, web app and role picker with no SMS or WhatsApp sending. The frontend also defaults to built-in mock/demo data in local development (`VITE_API_MODE=mock`). Use `VITE_API_MODE=live` only with a configured database and services. Do not use sample policy or demo identity information in a production deployment.

Development and deployment requirements are in [frontend/docs/development.md](frontend/docs/development.md).

To publish the static public demo on Render, follow [frontend/docs/demo-deployment.md](frontend/docs/demo-deployment.md). It uses browser-local sample data only and is not a production service.

## Policy workbook imports

Administrators can upload approved Excel policy workbooks using either supported layout. Signed-in customers can register policy-covered funeral cases or request walk-in coverage consultations; Fidelity administrators can assign coordinators. With explicit reporter consent, the WhatsApp bridge creates a private group for the verified contact and adds assigned Fidelity staff. Customers can invite relatives only after confirming their consent. Cases, assignments, group status, participant consent and audit events are stored server-side.

The after-funeral survey is ready to send as soon as a case reaches Completed or Closed in Funeral Operations and its stages and tasks are finished. The WhatsApp bridge sends the invitation to the active, consented case group. The link accepts feedback for seven days after sending. Admins can review the status and responses under Survey results in the Case Workspace or expand the survey section in Funeral cases.

To enable live invitations, apply the survey migration, rebuild and run the API and WhatsApp bridge, and set `FRONTEND_ORIGIN` to the family's public HTTPS app origin. Keep the application's signing secret consistent across both processes. Cases without a verified group wait for an active link to a group before any invitation is sent.

Apply the Prisma migrations, provision the first administrator using the guarded `backend` `npm run admin:provision` command and the required `ADMIN_PHONE`, `ADMIN_FIRST_NAME`, `ADMIN_LAST_NAME`, and `ALLOW_ADMIN_PROVISIONING=I_UNDERSTAND` environment values, and configure live SMS before enabling customer access. WhatsApp group creation also requires a connected bridge paired to a dedicated Fidelity-owned number and an enabled sending setting. The bridge uses Baileys, an unofficial WhatsApp Web client; obtain explicit compliance approval before production deployment. Real groups are created only after the reporter's consent is recorded.

### Fidelity Life catalogue in WhatsApp group descriptions

The WhatsApp bridge adds a link to [Fidelity Life’s Our Solutions page](https://fidelitylife.co.zw/our-solutions/) in active funeral coordination group descriptions. Group members can open the catalogue when they choose. The bridge preserves existing description text. Apply the catalogue description migration before restarting the API and WhatsApp bridge.

### Funeral livestream coverage (CR-02)

Customers request coverage from a registered funeral case and confirm they have the family's permission for a public broadcast. The assigned coordinator opens the request from **Funeral coordinator**. A coordinator with streaming edit access for the case’s branch can prepare a private RTMPS feed and verify the video and audio in OBS or another encoder. **Approve and go live** starts Facebook and YouTube. The existing WhatsApp bridge posts both watch links to the consented case group after both platforms report that the broadcast is live.

Apply `npm run db:migrate` and `npm run db:generate` in `backend` before rolling out the API and WhatsApp bridge. Set the `FUNERAL_LIVE_*` backend environment variables listed in `backend/.env.example`. Use a Cloudflare Stream account with a Stream Write token, a Facebook Page ID and authorized Page token for `FidelityFuneral`, and OAuth credentials with offline access to the live-enabled `@flazimbabwe7256` YouTube channel. Enable the YouTube Data API v3 and use the `https://www.googleapis.com/auth/youtube` scope. Keep provider credentials in the deployment secret store. The configured WhatsApp bridge must be running with sending enabled and the family group active. Customers can submit requests while the platform connections are pending.

## Project layout

| Folder | What it is |
| --- | --- |
| `frontend/` | The web app (Vite + React). Run with `npm run dev` on port 5173. |
| `backend/` | The API (Express + Prisma). Copy `.env.example` to `.env`, then `npm run dev` on port 4000. |

![Old Landing page of Fidelity Funeral Services](frontend/docs/screenshots/landing-page.png)
