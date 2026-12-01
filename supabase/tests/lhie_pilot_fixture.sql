CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT permission = 'orders.create' OR actor = '10000000-0000-4000-8000-000000000003'::uuid;
$$;
CREATE FUNCTION public.setting_int(text, bigint) RETURNS bigint LANGUAGE sql AS $$ SELECT $2 $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, full_name text, email text);
CREATE TABLE stores (id uuid PRIMARY KEY, name text, status text, owner_id uuid, is_platform boolean);
CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, slug text NOT NULL UNIQUE,
  kind text NOT NULL DEFAULT 'product', is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0, deleted_at timestamptz
);
CREATE TABLE digital_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid, name text, slug text UNIQUE,
  short_description text, description text, thumbnail_url text, currency text NOT NULL DEFAULT 'IDR',
  status text DEFAULT 'published', moderation_status text DEFAULT 'approved',
  deleted_at timestamptz, store_id uuid, delivery_mode text DEFAULT 'code', code_kind text DEFAULT 'code',
  available_stock integer DEFAULT 0, price bigint DEFAULT 30000, discount_price bigint,
  version text DEFAULT 'v1', download_limit integer, validity_days integer, search_vector tsvector, updated_at timestamptz DEFAULT now()
);
CREATE FUNCTION public.build_product_search_vector(_name text, _short_description text, _description text) RETURNS tsvector LANGUAGE sql IMMUTABLE AS $$
  SELECT to_tsvector('indonesian', coalesce(_name, '') || ' ' || coalesce(_short_description, '') || ' ' || coalesce(_description, ''));
$$;
CREATE FUNCTION public.trg_update_product_search_vector() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector := build_product_search_vector(NEW.name, NEW.short_description, NEW.description);
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_product_search_vector BEFORE INSERT OR UPDATE OF name, short_description, description ON public.digital_products FOR EACH ROW EXECUTE FUNCTION public.trg_update_product_search_vector();
CREATE TABLE product_variants (id uuid PRIMARY KEY, product_id uuid, name text, price bigint, discount_price bigint, is_active boolean);
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_number text DEFAULT gen_random_uuid()::text, user_id uuid,
  order_type text, status text, subtotal bigint, admin_fee bigint, total bigint, customer_note text,
  expired_at timestamptz, paid_at timestamptz, completed_at timestamptz,
  credit_used bigint DEFAULT 0, amount_due bigint
);
CREATE TABLE order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_type text, product_id uuid, store_id uuid,
  store_name_snapshot text, name_snapshot text, sku_snapshot text, unit_price bigint, quantity integer, total bigint, metadata jsonb
);
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, user_id uuid, provider text, method text,
  status text, expected_amount bigint, idempotency_key text UNIQUE, created_at timestamptz DEFAULT now(),
  expired_at timestamptz, paid_amount bigint, paid_at timestamptz, external_transaction_id text
);
CREATE TABLE invoices (order_id uuid, customer_snapshot jsonb, currency text, subtotal bigint, admin_fee bigint,
  total bigint, status text, due_at timestamptz, paid_at timestamptz);
CREATE TABLE order_status_histories (order_id uuid, previous_status text, new_status text, actor_id uuid,
  actor_type text, public_note text, internal_note text);
CREATE TABLE notifications (recipient_id uuid, type text, title text, message text, related_type text, related_id uuid);
CREATE TABLE audit_logs (actor_id uuid, actor_role text, action text, entity_type text, entity_id uuid, before_json jsonb,
  after_json jsonb, reason text, ip text, trace_id text);
CREATE FUNCTION public.write_audit_log(text, text, uuid, jsonb, jsonb, text, text, text) RETURNS void
LANGUAGE sql AS $$ INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,after_json) VALUES (auth.uid(),$1,$2,$3,$5) $$;
CREATE TABLE user_roles (user_id uuid, role text);
CREATE TABLE service_order_details (order_id uuid, academic_category_id uuid);
CREATE TABLE manual_payment_proofs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid, customer_id uuid,
  status text, amount_claimed bigint, submitted_at timestamptz DEFAULT now(), file_path text);
CREATE TABLE payment_verifications (payment_id uuid, proof_id uuid, verifier_id uuid, previous_status text,
  new_status text, decision text, reason text);
CREATE TABLE credit_ledger (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, direction text, amount bigint,
  source_type text, source_id uuid, reference text, note text, created_by uuid, idempotency_key text UNIQUE);
CREATE FUNCTION public.get_credit_balance(_user_id uuid) RETURNS bigint LANGUAGE sql AS $$
  SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount ELSE -amount END), 0)::bigint
  FROM public.credit_ledger WHERE user_id = _user_id;
$$;
CREATE TABLE refunds (order_id uuid, status text);
CREATE TABLE digital_entitlements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_item_id uuid UNIQUE,
  order_id uuid, product_id uuid, user_id uuid, file_version text, download_limit integer, revoked_at timestamptz, valid_until timestamptz);
CREATE TABLE digital_order_receipts (order_id uuid PRIMARY KEY, status text DEFAULT 'pending',
  accepted_by uuid, accepted_at timestamptz);
CREATE TABLE product_stock_codes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid, assigned_entitlement_id uuid,
  status text, code text, expires_at timestamptz, assigned_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE digital_product_files (product_id uuid, assigned_entitlement_id uuid, is_active boolean, storage_path text, created_at timestamptz);
CREATE TABLE storage.objects (bucket_id text, name text, metadata jsonb);
CREATE TABLE admin_tasks (task_type text, source_type text, source_id uuid, title text, description text,
  priority text, status text DEFAULT 'open', completed_at timestamptz, note text);
CREATE UNIQUE INDEX admin_task_dedup ON admin_tasks(task_type,source_type,source_id) WHERE status IN ('open','in_progress','blocked');
CREATE FUNCTION public.assign_unique_files_for_order(_order_id uuid) RETURNS integer LANGUAGE plpgsql AS $$
BEGIN RETURN public.assign_stock_codes_for_order(_order_id); END; $$;
