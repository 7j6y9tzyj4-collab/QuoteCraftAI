# QuoteMaister 2.0 — isolated demo site

A static export of the `/v2` preview (Owner, Worker and Client portals) that can be hosted without any login.

- No environment variables, no API routes, no Supabase client, no secrets — only sample data from `lib/v2`.
- Build (from the repository root): `npm ci && cd demo-site && npx next build` → static files in `demo-site/out/`.
- As a separate Vercel project: Root Directory `demo-site`, Install Command `cd .. && npm ci`,
  Build Command `npm run build`, Output `out`, **no environment variables**, Deployment Protection off for this project only.
- The main project (`quotecraftai-app`) keeps its protection and is not touched.
