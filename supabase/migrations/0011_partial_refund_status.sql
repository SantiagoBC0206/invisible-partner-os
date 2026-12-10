-- Hotmart exposes PARTIALLY_REFUNDED as a purchase status.
-- Keep this enum addition in its own transaction so PostgreSQL commits it
-- before later migrations and functions reference the new value.
alter type sale_status add value if not exists 'partially_refunded';
