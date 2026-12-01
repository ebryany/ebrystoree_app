CREATE OR REPLACE FUNCTION public.build_product_search_vector(
  _name text,
  _short_description text,
  _description text
) RETURNS tsvector
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT
    setweight(to_tsvector('indonesian', coalesce(_name, '')), 'A') ||
    setweight(to_tsvector('indonesian', coalesce(_short_description, '')), 'B') ||
    setweight(to_tsvector('indonesian', coalesce(_description, '')), 'C');
$$;

CREATE OR REPLACE FUNCTION public.trg_update_product_search_vector()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.search_vector := public.build_product_search_vector(
    NEW.name, NEW.short_description, NEW.description
  );
  RETURN NEW;
END;
$$;
