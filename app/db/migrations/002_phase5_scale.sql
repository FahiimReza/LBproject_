-- Phase 5 migration: payments escrow, disputes, worker NID & BTEB/NSDA certificates
ALTER TABLE workers
    ADD COLUMN IF NOT EXISTS nid_status VARCHAR(24) NOT NULL DEFAULT 'unverified',
    ADD COLUMN IF NOT EXISTS nid_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS certificates_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS payment_transactions (
    id               SERIAL PRIMARY KEY,
    idempotency_key  VARCHAR(128) UNIQUE NOT NULL,
    provider         VARCHAR(24) NOT NULL,
    job_id           VARCHAR(64) NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    amount_bdt       DOUBLE PRECISION NOT NULL,
    status           VARCHAR(32) NOT NULL DEFAULT 'held',
    external_ref     VARCHAR(128),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS disputes (
    id              SERIAL PRIMARY KEY,
    job_id          VARCHAR(64) NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    opened_by       VARCHAR(64) NOT NULL,
    reason          TEXT NOT NULL,
    status          VARCHAR(32) NOT NULL DEFAULT 'open',
    resolution      VARCHAR(32),
    resolution_note TEXT,
    resolved_by     VARCHAR(64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at     TIMESTAMPTZ
);
