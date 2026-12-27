-- Integrity guards that Prisma cannot model. Idempotent: safe to run repeatedly.
-- Apply after `prisma db push` / `prisma migrate deploy` (npm run db:indexes).

-- One ambulance can never hold two live dispatches (last line of defence for races).
CREATE UNIQUE INDEX IF NOT EXISTS one_live_dispatch_per_ambulance
  ON dispatches ("ambulanceId")
  WHERE status IN ('PENDING', 'ACCEPTED', 'ACTIVE');

-- A request has at most one live dispatch at a time.
CREATE UNIQUE INDEX IF NOT EXISTS one_live_dispatch_per_request
  ON dispatches ("requestId")
  WHERE status IN ('PENDING', 'ACCEPTED', 'ACTIVE');

-- A request can be paid only once.
CREATE UNIQUE INDEX IF NOT EXISTS one_paid_payment_per_request
  ON payments ("requestId")
  WHERE status = 'PAID';

-- Hot paths: waiting queue ordering and the dispatch-timeout sweep.
CREATE INDEX IF NOT EXISTS idx_requests_queued
  ON emergency_requests ("priorityScore" DESC, "createdAt")
  WHERE status = 'QUEUED';

CREATE INDEX IF NOT EXISTS idx_dispatch_pending_assigned
  ON dispatches ("assignedAt")
  WHERE status = 'PENDING';

-- Capacity counters can never go negative, even if application code has a bug.
DO $$ BEGIN
  ALTER TABLE hospitals ADD CONSTRAINT hospitals_capacity_non_negative
    CHECK ("availableBeds" >= 0 AND "icuBeds" >= 0 AND "emergencyBays" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE emergency_requests ADD CONSTRAINT emergency_requests_rating_range
    CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
