-- Safe, additive PostgreSQL / Supabase migration for ASMS Ushongo LGA Enhancement Plan
-- Run only after taking a database backup. Does not drop or overwrite existing tables.

-- 1. Standardised Wards & Communities
CREATE TABLE IF NOT EXISTS public.wards (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  lga TEXT NOT NULL DEFAULT 'Ushongo',
  state TEXT NOT NULL DEFAULT 'Benue',
  lat NUMERIC(9, 6) NOT NULL,
  lng NUMERIC(9, 6) NOT NULL
);

-- 2. Cooperatives & Field Officers
CREATE TABLE IF NOT EXISTS public.cooperatives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  ward TEXT NOT NULL,
  community TEXT NOT NULL,
  leader_name TEXT NOT NULL,
  leader_phone TEXT,
  member_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.field_officers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  assigned_wards JSONB NOT NULL DEFAULT '[]'::jsonb,
  assigned_communities JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.field_visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  officer_id UUID NOT NULL REFERENCES public.field_officers(id) ON DELETE CASCADE,
  farmer_id TEXT NOT NULL,
  farm_id UUID,
  visit_type TEXT NOT NULL DEFAULT 'Verification inspection',
  outcome TEXT NOT NULL,
  follow_up_action TEXT,
  notes TEXT,
  visited_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Additive columns on farmers
ALTER TABLE IF EXISTS public.farmers ADD COLUMN IF NOT EXISTS ward TEXT;
ALTER TABLE IF EXISTS public.farmers ADD COLUMN IF NOT EXISTS registration_source TEXT DEFAULT 'self-registration';
ALTER TABLE IF EXISTS public.farmers ADD COLUMN IF NOT EXISTS cooperative_id UUID;
ALTER TABLE IF EXISTS public.farmers ADD COLUMN IF NOT EXISTS is_test_record BOOLEAN NOT NULL DEFAULT false;

-- 4. Duplicate review queue
CREATE TABLE IF NOT EXISTS public.duplicate_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farmer_id TEXT NOT NULL,
  matched_farmer_id TEXT NOT NULL,
  match_reason TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'Medium',
  status TEXT NOT NULL DEFAULT 'Pending Review',
  reviewed_by TEXT,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  UNIQUE(farmer_id, matched_farmer_id)
);

-- 5. Suppliers, Inventory & Stock Movements
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  contact_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  ward TEXT NOT NULL,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  verification_status TEXT NOT NULL DEFAULT 'Pending Verification',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  warehouse_location TEXT NOT NULL,
  programme TEXT,
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  quantity_received NUMERIC(12, 2) NOT NULL DEFAULT 0,
  quantity_allocated NUMERIC(12, 2) NOT NULL DEFAULT 0,
  quantity_issued NUMERIC(12, 2) NOT NULL DEFAULT 0,
  current_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
  reorder_level NUMERIC(12, 2) NOT NULL DEFAULT 25,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id UUID NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL,
  quantity NUMERIC(12, 2) NOT NULL,
  source_or_destination TEXT NOT NULL,
  reference TEXT,
  reason TEXT,
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Allocations & Physical Collection Records
CREATE TABLE IF NOT EXISTS public.allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  beneficiary_id TEXT NOT NULL,
  farmer_id TEXT NOT NULL,
  programme TEXT NOT NULL,
  inventory_id UUID REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  allocated_quantity NUMERIC(12, 2) NOT NULL,
  unit TEXT NOT NULL,
  distribution_point TEXT NOT NULL,
  supplier_or_officer TEXT NOT NULL,
  expected_date TEXT,
  status TEXT NOT NULL DEFAULT 'Pending',
  override_reason TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.collection_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id UUID NOT NULL REFERENCES public.allocations(id) ON DELETE CASCADE,
  beneficiary_id TEXT NOT NULL,
  farmer_id TEXT NOT NULL,
  collected_quantity NUMERIC(12, 2) NOT NULL,
  unit TEXT NOT NULL,
  confirmation_method TEXT NOT NULL,
  receipt_reference TEXT NOT NULL UNIQUE,
  collected_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'Collected',
  notes TEXT,
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Moderated Marketplace (Public views expose approved listings only; zero private farmer PII)
CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farmer_id TEXT NOT NULL,
  cooperative_id UUID REFERENCES public.cooperatives(id) ON DELETE SET NULL,
  seller_display_name TEXT NOT NULL,
  ward TEXT NOT NULL,
  community TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  quantity_available NUMERIC(12, 2) NOT NULL,
  unit TEXT NOT NULL,
  price_ngn NUMERIC(12, 2) NOT NULL,
  availability_status TEXT NOT NULL DEFAULT 'Available',
  moderation_status TEXT NOT NULL DEFAULT 'Pending Review',
  moderation_note TEXT,
  moderated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Row Level Security (RLS) Baseline Policies
ALTER TABLE public.cooperatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_officers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duplicate_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_listings ENABLE ROW LEVEL SECURITY;

-- Public marketplace read policy: strictly approved, non-PII listings
DROP POLICY IF EXISTS public_read_approved_listings ON public.marketplace_listings;
CREATE POLICY public_read_approved_listings
  ON public.marketplace_listings FOR SELECT
  USING (moderation_status = 'Approved');

-- 9. Email OTP codes for farmer registration verification
CREATE TABLE IF NOT EXISTS public.email_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'farmer_registration',
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_email_otps_email_purpose ON public.email_otps(email, purpose);
ALTER TABLE public.email_otps ENABLE ROW LEVEL SECURITY;
