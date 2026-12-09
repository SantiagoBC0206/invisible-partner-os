-- Hotmart exposes PARTIALLY_REFUNDED as a purchase status.
-- Keep this enum change isolated so PostgreSQL commits it before later migrations use it.
alter type sale_status add value if not exists 'partially_refunded';
