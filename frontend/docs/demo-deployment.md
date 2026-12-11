# Public demo deployment

The public demo uses the frontend's built-in sample data and one-click demo personas; it does not connect to the backend or a database. The repository's [`render.yaml`](../../render.yaml) supports a Render Blueprint deployment. For cPanel, upload the prepared `fidelity-demo-cpanel.zip` bundle to the site's document root.

## Deploy on Render

1. Push the repository and the demo deployment commit to GitHub.
2. In Render, choose **New → Blueprint**, connect this repository, and select the branch to deploy.
3. Confirm the `fidelity-funeral-demo` static site from `render.yaml` and deploy it.
4. Open the generated `onrender.com` URL and try the demo persona buttons on the sign-in page.

The blueprint sets `VITE_API_MODE=mock` and `VITE_DEMO_MODE=true`. The demo flag is required for a production build to use mock mode; ordinary production builds still reject mock mode. The rewrite in the blueprint supports direct navigation to app routes.

## Upload to cPanel

1. Sign in to cPanel directly, then open **Domains** and confirm the document root for the target demo domain.
2. Open **File Manager** and navigate to that document root. Back up or move any existing site files before replacing them.
3. Upload `fidelity-demo-cpanel.zip` and extract it in the document root. The archive contains `index.html`, `assets/`, brand images, and `.htaccess` at its top level; do not leave them nested in an extra folder.
4. If `.htaccess` is not visible, enable **Show Hidden Files (dotfiles)** in File Manager and confirm it was extracted.
5. Visit the site's HTTPS URL, open the sign-in page, and select a demo persona. Test a direct app route by refreshing it; `.htaccess` should route it back to the app.

## Hosted demo with the real API

This variant runs the real backend and a PostgreSQL database holding made-up records, with skip-sign-in buttons on the login page.

1. Create an isolated database and user. It must never hold real records.
2. In `backend/`, set `DEMO_SIGNIN_ENABLED=true`, `NODE_ENV=production`, `ALERTS_ENABLED=false`, `FRONTEND_ORIGIN` (the public site URL), a strong `JWT_SECRET` and `MFA_ENCRYPTION_KEY`, and the database URL. Configure no SMS, WhatsApp or payment credentials.
3. Run `npm run build`, `npx prisma migrate deploy`, then `npm run demo:seed` (it refuses to run unless `DEMO_SIGNIN_ENABLED=true` and the database has no users). Start `dist/server.js` and run `npm run demo:seed -- --memorial http://127.0.0.1:PORT`. Memorials are held in the API's memory, so repeat that last step after every API restart.
4. Build the frontend with `VITE_API_MODE=live VITE_API_BASE_URL=/api VITE_HOSTED_DEMO=true` and serve it with `/api` forwarded to the API on the same origin.
5. Make sure any cache in front of the API does not store `/api` responses. The API sends `Cache-Control: no-store`; a host-level nginx that ignores cookies will otherwise serve one visitor's session to another.

`/api/demo` signs a visitor in as the all-roles staff user, `/api/demo/client` as the customer, and `/api/demo/users` lists every persona. Anyone with the URL can use them, so treat the whole deployment as public.

## Demo boundaries

- All sample records and edits are held in the visitor's browser storage. There is no shared server-side demo state; clearing site data resets the visitor's demo.
- Anyone with the public URL can choose any demo persona, including administrator personas. This is for fabricated data only and is not an authentication or access-control example.
- Do not add real customer information, production API URLs, credentials, or live messaging/payment integrations to this public demo.
- This static deployment does not exercise backend-only workflows. If reviewers need shared records, backend persistence, or realistic authentication, deploy a separate isolated demo API and database with seeded fake data, and keep messaging and payment integrations disabled.

## Next steps after publishing

1. Verify the home page, sign-in persona buttons, and representative customer and staff routes using the Render URL.
2. Confirm browser storage starts empty for a new visitor and changes remain local to that browser.
3. Share the public demo URL together with the above limitations.
4. For a backend-connected reviewer environment, decide on a reset schedule and isolated seeded database before adding API services.
