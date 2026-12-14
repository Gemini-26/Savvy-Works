-- Purchase orders keep their own copy of the supplier's details.
--
-- Picking a supplier on a PO fills these in from the suppliers list; the
-- person can then change any of them for this one order (a different
-- contact, a branch address…) without touching the supplier itself. The
-- PO page and PDF print these, so an old PO still shows what it was sent
-- with even after the supplier's details change.

alter table purchase_orders
  add column if not exists supplier_contact_name text,
  add column if not exists supplier_address      text,
  add column if not exists supplier_city         text,
  add column if not exists supplier_county       text,
  add column if not exists supplier_postcode     text,
  add column if not exists supplier_phone        text,
  add column if not exists supplier_mobile       text,
  add column if not exists supplier_email        text;

-- POs made before this: copy in what their supplier has now.
update purchase_orders po
set supplier_contact_name = coalesce(po.supplier_contact_name, s.contact_name),
    supplier_address      = coalesce(po.supplier_address, s.address),
    supplier_city         = coalesce(po.supplier_city, s.city),
    supplier_county       = coalesce(po.supplier_county, s.county),
    supplier_postcode     = coalesce(po.supplier_postcode, s.postcode),
    supplier_phone        = coalesce(po.supplier_phone, s.phone),
    supplier_mobile       = coalesce(po.supplier_mobile, s.mobile),
    supplier_email        = coalesce(po.supplier_email, s.email)
from suppliers s
where s.id = po.supplier_id;
