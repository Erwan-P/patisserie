-- Application data is accessed through server-side Prisma, using the postgres role.
-- NextAuth sessions do not authenticate users to the Supabase Data API.
BEGIN;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'Account', 'Session', 'User', 'RateLimit', 'VerificationToken',
    'Product', 'ProductMedia', 'Order', 'OrderItem', 'StoreSettings'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM anon, authenticated, PUBLIC', table_name);
  END LOOP;
END
$$;

-- Prevent later Prisma tables created by the same owner from inheriting API access.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated, PUBLIC;

COMMIT;
