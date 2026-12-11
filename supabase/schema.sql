CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin', 'staff', 'farmer')),
  email TEXT,
  phone TEXT UNIQUE,
  phone_normalized TEXT UNIQUE,
  farmer_id TEXT UNIQUE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text)
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx
  ON public.users (LOWER(email))
  WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.wards (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  lga TEXT NOT NULL DEFAULT 'Ushongo',
  state TEXT NOT NULL DEFAULT 'Benue',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS public.farmers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  phone_normalized TEXT NOT NULL UNIQUE,
  community TEXT NOT NULL,
  farm_location TEXT NOT NULL,
  farm_size DOUBLE PRECISION NOT NULL,
  farming_type TEXT NOT NULL,
  crops_json TEXT NOT NULL,
  verification TEXT NOT NULL DEFAULT 'Not verified',
  joined TEXT NOT NULL,
  ward TEXT,
  registration_source TEXT DEFAULT 'self-registration',
  cooperative_id TEXT,
  cooperative_name TEXT,
  gender TEXT,
  is_test_record INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS public.farmer_verifications (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  verification_type TEXT NOT NULL DEFAULT 'Manual review',
  status TEXT NOT NULL,
  note TEXT,
  officer_id TEXT,
  officer_email TEXT,
  created_at TEXT NOT NULL,
  evidence_ref TEXT,
  cooperative_confirmation TEXT
);
CREATE INDEX IF NOT EXISTS farmer_verifications_farmer_idx
  ON public.farmer_verifications (farmer_id);

CREATE TABLE IF NOT EXISTS public.sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx
  ON public.sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.communities (
  id TEXT PRIMARY KEY,
  ward_name TEXT NOT NULL REFERENCES public.wards(name) ON DELETE CASCADE,
  name TEXT NOT NULL,
  UNIQUE (ward_name, name)
);

CREATE TABLE IF NOT EXISTS public.cooperatives (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  ward TEXT NOT NULL,
  community TEXT NOT NULL,
  leader_name TEXT NOT NULL,
  leader_phone TEXT,
  member_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active'
    CHECK (status IN ('Active', 'Pending Review', 'Suspended')),
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.programmes (
  name TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT 'Coming soon',
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Pending Authorization', 'Published', 'Active', 'Closing soon', 'Closed', 'Suspended', 'Completed')),
  budget DOUBLE PRECISION,
  beneficiary_limit INTEGER,
  description TEXT,
  eligibility_rules TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.applications (
  reference TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  programme TEXT NOT NULL,
  stage TEXT NOT NULL
    CHECK (stage IN ('Draft', 'Submitted', 'Under Review', 'Recommended', 'Returned for Correction', 'Approved', 'Rejected', 'Waitlisted', 'Withdrawn', 'Officer review', 'Awaiting decision', 'Returned')),
  submitted TEXT NOT NULL,
  decision_reason TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  requested_item TEXT,
  requested_quantity TEXT,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS applications_farmer_idx
  ON public.applications (farmer_id);

CREATE TABLE IF NOT EXISTS public.beneficiaries (
  id TEXT PRIMARY KEY,
  application_reference TEXT UNIQUE REFERENCES public.applications(reference) ON DELETE CASCADE,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  programme TEXT NOT NULL,
  approved TEXT NOT NULL,
  entitlement TEXT NOT NULL DEFAULT 'Programme entitlement',
  distribution TEXT NOT NULL DEFAULT 'Awaiting distribution'
    CHECK (distribution IN ('Awaiting distribution', 'Scheduled', 'Received', 'Disputed')),
  farmer_confirmed INTEGER NOT NULL DEFAULT 0,
  farmer_note TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS beneficiaries_farmer_idx
  ON public.beneficiaries (farmer_id);

CREATE TABLE IF NOT EXISTS public.distribution_batches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  programme TEXT NOT NULL,
  location TEXT NOT NULL,
  beneficiaries INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Planned'
    CHECK (status IN ('Planned', 'In progress', 'Completed', 'Cancelled')),
  date TEXT,
  officer TEXT,
  notes TEXT,
  evidence_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id TEXT PRIMARY KEY,
  programme TEXT NOT NULL,
  authorized_amount DOUBLE PRECISION NOT NULL,
  proposed_allocation DOUBLE PRECISION NOT NULL DEFAULT 0,
  approved_allocation DOUBLE PRECISION NOT NULL DEFAULT 0,
  committed DOUBLE PRECISION NOT NULL DEFAULT 0,
  disbursed DOUBLE PRECISION NOT NULL DEFAULT 0,
  remaining DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Proposed', 'Approved', 'Active', 'Closed')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.complaints (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  farmer_id TEXT REFERENCES public.farmers(id) ON DELETE SET NULL,
  complainant TEXT NOT NULL,
  subject TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL
    CHECK (category IN ('Application decision', 'Distribution', 'Officer conduct', 'Programme rules', 'Fraud', 'Other')),
  priority TEXT NOT NULL DEFAULT 'Medium'
    CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
  status TEXT NOT NULL DEFAULT 'Open'
    CHECK (status IN ('Open', 'Assigned', 'Under Investigation', 'Resolved', 'Escalated', 'Closed')),
  assigned_to TEXT,
  resolution TEXT,
  submitted TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.farmer_notifications (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS farmer_notifications_farmer_idx
  ON public.farmer_notifications (farmer_id);

CREATE TABLE IF NOT EXISTS public.staff_notifications (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  link TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  resource_id TEXT,
  detail TEXT,
  ip_address TEXT,
  "timestamp" TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.uploads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL
    CHECK (category IN ('Announcement', 'Programme guide', 'Distribution schedule', 'Eligibility circular', 'Form / Template', 'Other')),
  programme TEXT,
  description TEXT,
  file_name TEXT,
  stored_name TEXT,
  mime_type TEXT,
  size_bytes BIGINT,
  sha256_hash TEXT,
  visible_to_farmers INTEGER NOT NULL DEFAULT 1,
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.blockchain_anchors (
  id TEXT PRIMARY KEY,
  reference_type TEXT NOT NULL
    CHECK (reference_type IN ('Programme', 'Allocation', 'Beneficiary', 'DistributionBatch')),
  reference_id TEXT NOT NULL,
  programme TEXT,
  ref_hash TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  canonical_payload TEXT NOT NULL,
  encoded_calldata TEXT NOT NULL,
  record_version INTEGER NOT NULL DEFAULT 1,
  network TEXT NOT NULL,
  chain_id BIGINT NOT NULL,
  contract_address TEXT,
  tx_hash TEXT,
  block_number BIGINT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  failure_reason TEXT,
  anchored_by TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (reference_type, reference_id, record_version)
);
CREATE INDEX IF NOT EXISTS blockchain_anchors_ref_idx
  ON public.blockchain_anchors (reference_type, reference_id);

CREATE TABLE IF NOT EXISTS public.blockchain_verification_checks (
  id TEXT PRIMARY KEY,
  anchor_id TEXT REFERENCES public.blockchain_anchors(id) ON DELETE CASCADE,
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  result TEXT NOT NULL,
  expected_hash TEXT,
  stored_hash TEXT,
  details TEXT,
  checked_by TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.field_officers (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  assigned_wards_json TEXT NOT NULL DEFAULT '[]',
  assigned_communities_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'Active'
    CHECK (status IN ('Active', 'Inactive')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.field_visits (
  id TEXT PRIMARY KEY,
  officer_id TEXT NOT NULL REFERENCES public.field_officers(id) ON DELETE CASCADE,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  farm_id TEXT,
  visit_type TEXT NOT NULL DEFAULT 'Verification inspection',
  outcome TEXT NOT NULL,
  follow_up_action TEXT,
  notes TEXT,
  visited_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS field_visits_farmer_idx
  ON public.field_visits (farmer_id);

CREATE TABLE IF NOT EXISTS public.duplicate_candidates (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  matched_farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  match_reason TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'Medium'
    CHECK (confidence IN ('High', 'Medium', 'Low')),
  status TEXT NOT NULL DEFAULT 'Pending Review'
    CHECK (status IN ('Pending Review', 'Confirmed Separate', 'Merged', 'Dismissed')),
  reviewed_by TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  UNIQUE (farmer_id, matched_farmer_id)
);

CREATE TABLE IF NOT EXISTS public.farms (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  ward TEXT NOT NULL,
  community TEXT NOT NULL,
  size_hectares DOUBLE PRECISION NOT NULL,
  farming_type TEXT NOT NULL,
  crops_json TEXT NOT NULL DEFAULT '[]',
  season TEXT NOT NULL DEFAULT '2026 Wet Season',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  land_ownership TEXT DEFAULT 'Family / Community land',
  verification_status TEXT NOT NULL DEFAULT 'Not verified',
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS farms_farmer_idx
  ON public.farms (farmer_id);

CREATE TABLE IF NOT EXISTS public.crop_livestock_records (
  id TEXT PRIMARY KEY,
  farm_id TEXT NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  record_type TEXT NOT NULL CHECK (record_type IN ('Crop', 'Livestock')),
  item_name TEXT NOT NULL,
  season TEXT NOT NULL DEFAULT '2026 Wet Season',
  quantity_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'hectares',
  expected_yield TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS crop_livestock_farm_idx
  ON public.crop_livestock_records (farm_id);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  contact_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  ward TEXT NOT NULL,
  categories_json TEXT NOT NULL DEFAULT '[]',
  verification_status TEXT NOT NULL DEFAULT 'Pending Verification'
    CHECK (verification_status IN ('Pending Verification', 'Verified', 'Suspended')),
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  warehouse_location TEXT NOT NULL,
  programme TEXT,
  supplier_id TEXT REFERENCES public.suppliers(id) ON DELETE SET NULL,
  quantity_received DOUBLE PRECISION NOT NULL DEFAULT 0,
  quantity_allocated DOUBLE PRECISION NOT NULL DEFAULT 0,
  quantity_issued DOUBLE PRECISION NOT NULL DEFAULT 0,
  current_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  reorder_level DOUBLE PRECISION NOT NULL DEFAULT 25,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id TEXT PRIMARY KEY,
  inventory_id TEXT NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL
    CHECK (movement_type IN ('Stock Received', 'Programme Allocation', 'Issued / Distributed', 'Adjustment', 'Returned')),
  quantity DOUBLE PRECISION NOT NULL,
  source_or_destination TEXT NOT NULL,
  reference TEXT,
  reason TEXT,
  recorded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inventory_movements_item_idx
  ON public.inventory_movements (inventory_id);

CREATE TABLE IF NOT EXISTS public.allocations (
  id TEXT PRIMARY KEY,
  beneficiary_id TEXT NOT NULL REFERENCES public.beneficiaries(id) ON DELETE CASCADE,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  programme TEXT NOT NULL,
  inventory_id TEXT REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  allocated_quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  distribution_point TEXT NOT NULL,
  supplier_or_officer TEXT NOT NULL,
  expected_date TEXT,
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Partially Collected', 'Collected', 'Uncollected', 'Cancelled', 'Disputed')),
  override_reason TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS allocations_farmer_idx
  ON public.allocations (farmer_id);

CREATE TABLE IF NOT EXISTS public.collection_records (
  id TEXT PRIMARY KEY,
  allocation_id TEXT NOT NULL REFERENCES public.allocations(id) ON DELETE CASCADE,
  beneficiary_id TEXT NOT NULL REFERENCES public.beneficiaries(id) ON DELETE CASCADE,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  collected_quantity DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  confirmation_method TEXT NOT NULL
    CHECK (confirmation_method IN ('Farmer Portal', 'Officer Sign-off', 'Paper Receipt', 'Cooperative Representative')),
  receipt_reference TEXT NOT NULL UNIQUE,
  collected_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Collected'
    CHECK (status IN ('Collected', 'Partial', 'Disputed', 'Corrected')),
  notes TEXT,
  recorded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS collection_records_alloc_idx
  ON public.collection_records (allocation_id);

CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id TEXT PRIMARY KEY,
  farmer_id TEXT REFERENCES public.farmers(id) ON DELETE SET NULL,
  recipient TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('in-app', 'email', 'sms')),
  template_type TEXT NOT NULL DEFAULT 'general',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'accepted', 'simulated', 'failed')),
  provider_ref TEXT,
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notification_deliveries_farmer_idx
  ON public.notification_deliveries (farmer_id);

CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES public.farmers(id) ON DELETE CASCADE,
  cooperative_id TEXT REFERENCES public.cooperatives(id) ON DELETE SET NULL,
  seller_display_name TEXT NOT NULL,
  ward TEXT NOT NULL,
  community TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity_available DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  price_ngn DOUBLE PRECISION NOT NULL,
  availability_status TEXT NOT NULL DEFAULT 'Available'
    CHECK (availability_status IN ('Available', 'Limited', 'Sold Out')),
  moderation_status TEXT NOT NULL DEFAULT 'Pending Review'
    CHECK (moderation_status IN ('Pending Review', 'Approved', 'Rejected', 'Flagged')),
  moderation_note TEXT,
  moderated_by TEXT,
  image_key TEXT DEFAULT 'yam',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS marketplace_moderation_idx
  ON public.marketplace_listings (moderation_status);

CREATE TABLE IF NOT EXISTS public.marketplace_inquiries (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES public.marketplace_listings(id) ON DELETE CASCADE,
  buyer_name TEXT NOT NULL,
  buyer_contact TEXT NOT NULL,
  requested_quantity TEXT NOT NULL,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'Open'
    CHECK (status IN ('Open', 'Forwarded', 'Closed')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.email_otps (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'farmer_registration',
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS email_otps_email_idx
  ON public.email_otps (email, purpose);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'wards', 'farmers', 'farmer_verifications', 'sessions',
    'communities', 'cooperatives', 'programmes', 'applications', 'beneficiaries',
    'distribution_batches', 'budgets', 'complaints', 'farmer_notifications',
    'staff_notifications', 'audit_logs', 'uploads', 'blockchain_anchors',
    'blockchain_verification_checks', 'field_officers', 'field_visits',
    'duplicate_candidates', 'farms', 'crop_livestock_records', 'suppliers',
    'inventory_items', 'inventory_movements', 'allocations', 'collection_records',
    'notification_deliveries', 'marketplace_listings', 'marketplace_inquiries',
    'email_otps'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END
$$;
