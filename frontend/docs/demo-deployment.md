# Public demo deployment

The repository's [`render.yaml`](../../render.yaml) deploys a static, public demo to Render. It uses the frontend's built-in sample data and one-click demo personas; it does not deploy or connect to the backend or a database.

## Deploy on Render

1. Push the repository and the demo deployment commit to GitHub.
2. In Render, choose **New → Blueprint**, connect this repository, and select the branch to deploy.
3. Confirm the `fidelity-funeral-demo` static site from `render.yaml` and deploy it.
4. Open the generated `onrender.com` URL and try the demo persona buttons on the sign-in page.

The blueprint sets `VITE_API_MODE=mock` and `VITE_DEMO_MODE=true`. The demo flag is required for a production build to use mock mode; ordinary production builds still reject mock mode. The rewrite in the blueprint supports direct navigation to app routes.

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
