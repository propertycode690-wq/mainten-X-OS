-- Remove column defaults that invented business data or bypassed QA (D3).
-- Existing rows are not changed; only values for future inserts that omit these columns.
ALTER TABLE public.inventory_lots ALTER COLUMN status SET DEFAULT 'QUARANTINED';
ALTER TABLE public.finished_goods ALTER COLUMN qa_status SET DEFAULT 'QA Pending';
ALTER TABLE public.shipment_orders ALTER COLUMN carrier DROP DEFAULT;
ALTER TABLE public.wms_receiving ALTER COLUMN carrier DROP DEFAULT;
ALTER TABLE public.skus ALTER COLUMN shelf_life_days DROP DEFAULT;
