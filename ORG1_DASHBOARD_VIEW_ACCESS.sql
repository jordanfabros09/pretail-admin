-- Organization 1 demo: allow the Super Admin frontend to read only the
-- aggregate dashboard views used to match the Organization 1 Admin metrics.
-- This does not grant anon access to customers, staff, or operational tables.

GRANT SELECT ON public.v_dashboard_summary TO anon;
GRANT SELECT ON public.v_top_products TO anon;
