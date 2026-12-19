CREATE TABLE IF NOT EXISTS public.gateway_api_keys (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  plant_id uuid REFERENCES public.plants(id) ON DELETE SET NULL,
  gateway_id varchar(100),
  name varchar(150) NOT NULL,
  key_hash varchar(128) NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gateway_api_keys_tenant ON public.gateway_api_keys(tenant_id);
