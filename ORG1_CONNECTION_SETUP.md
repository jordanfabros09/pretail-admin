# Organization 1 secure connection

Organization 1 (`P Retail Co. - Electronics`) is a separate Supabase project. Operational data is now retrieved through a Vercel serverless API rather than directly from the browser.

See [ORG1_BACKEND_SETUP.md](./ORG1_BACKEND_SETUP.md) for required server environment variables and deployment steps.

Keep the existing public Super Admin frontend variables:

```env
VITE_SUPABASE_URL=YOUR_SUPER_ADMIN_PROJECT_URL
VITE_SUPABASE_ANON_KEY=YOUR_SUPER_ADMIN_PUBLISHABLE_OR_LEGACY_ANON_KEY
```

Do not add an Organization 1 service-role key or any other secret to a `VITE_` variable. The old `VITE_ORG1_SUPABASE_URL` and `VITE_ORG1_SUPABASE_ANON_KEY` direct-browser configuration is no longer used by the updated dashboard.

The Organization 1 API validates the Super Admin session against the Super Admin project and only reads records belonging to Organization ID `11111111-1111-4111-8111-111111111111`.
