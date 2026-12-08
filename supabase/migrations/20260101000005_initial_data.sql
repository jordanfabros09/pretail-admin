-- =====================================================================
-- Migration 5: the three organizations and default settings (safe to re-run)
-- =====================================================================
insert into public.organizations (short_code, name, description) values
  ('EL', 'Electronics', 'Consumer electronics, computing and accessories'),
  ('CL', 'Clothing',    'Apparel, knitwear and outerwear'),
  ('FU', 'Furniture',   'Living, dining and office furniture')
on conflict (short_code) do nothing;

insert into public.system_settings (key, value, category) values
  ('company_name',            '"P Retail Company"',        'general'),
  ('support_email',           '"support@pretail.co"',      'general'),
  ('contact_phone',           '"+1 312 555 0100"',         'general'),
  ('require_2fa',             'true',                      'security'),
  ('complex_passwords',       'true',                      'security'),
  ('session_timeout_minutes', '30',                        'security'),
  ('password_expiry_days',    '90',                        'security'),
  ('require_manager_approval','true',                      'roles'),
  ('restrict_cross_org_data', 'true',                      'roles'),
  ('quarterly_access_review', 'true',                      'roles'),
  ('notify_low_stock',        'true',                      'notifications'),
  ('notify_txn_exceptions',   'true',                      'notifications'),
  ('notify_security_alerts',  'true',                      'notifications'),
  ('weekly_summary',          'true',                      'notifications'),
  ('delivery_email',          '""',                        'notifications'),
  ('currency',                '"USD"',                     'preferences'),
  ('date_format',             '"MMM D, YYYY"',             'preferences'),
  ('language',                '"en-US"',                   'preferences'),
  ('timezone',                '"America/Chicago"',         'preferences'),
  ('low_stock_default_threshold', '10',                    'preferences')
on conflict (key) do nothing;
