# QuoteMaister 2.0 — isolated demo site

A static export of the `/v2` preview (Owner, Worker and Client portals) that can be hosted without any login.

- No environment variables, no API routes, no Supabase client, no secrets — only sample data from `lib/v2`.
- Build (from the repository root): `npm ci && cd demo-site && npx next build` → static files in `demo-site/out/`.
- As a separate Vercel project: Root Directory `demo-site`, Install Command `cd .. && npm ci`,
  Build Command `npm run build`, Output `out`, **no environment variables**, Deployment Protection off for this project only.
- The main project (`quotecraftai-app`) keeps its protection and is not touched.

## What the export check proves — and what it does not

`node scripts/v2-export-check.mjs` (run in CI after the export) checks that the Worker and Client pages — their HTML,
RSC payload and every script they load — contain no owner data, and that the export has no production SDK, key, host
or API call.

A static site has no login: every file of the export is public to anyone who knows its URL, including the Owner
portal's scripts. That is fine here because all data is invented. In the real app the Owner, Worker and Client pages
are served only after the server has verified the session or portal link, and each gets its own DTO.
