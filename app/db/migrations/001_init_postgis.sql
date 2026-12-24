-- PostgreSQL + PostGIS schema for LABOR-HUB
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS employers (
    id              VARCHAR(64) PRIMARY KEY,
    phone           VARCHAR(24) UNIQUE NOT NULL,
    name            VARCHAR(120) NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workers (
    id                  VARCHAR(64) PRIMARY KEY,
    phone               VARCHAR(24) UNIQUE,
    name                VARCHAR(120) NOT NULL DEFAULT '',
    primary_trade       VARCHAR(64) NOT NULL,
    lat                 DOUBLE PRECISION NOT NULL,
    lon                 DOUBLE PRECISION NOT NULL,
    geom                GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (
                            ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography
                        ) STORED,
    completion_rate     DOUBLE PRECISION NOT NULL DEFAULT 0.85,
    completed_jobs      INTEGER NOT NULL DEFAULT 0,
    expected_daily_wage DOUBLE PRECISION NOT NULL,
    is_available        BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workers_geom ON workers USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_workers_trade ON workers (primary_trade);

CREATE TABLE IF NOT EXISTS jobs (
    id                  VARCHAR(64) PRIMARY KEY,
    employer_id         VARCHAR(64) REFERENCES employers(id),
    raw_text            TEXT NOT NULL,
    predicted_trade     VARCHAR(64) NOT NULL,
    lat                 DOUBLE PRECISION NOT NULL,
    lon                 DOUBLE PRECISION NOT NULL,
    offered_wage        DOUBLE PRECISION NOT NULL,
    legitimacy_score    DOUBLE PRECISION NOT NULL DEFAULT 0.9,
    status              VARCHAR(32) NOT NULL DEFAULT 'posted',
    assigned_worker_id  VARCHAR(64) REFERENCES workers(id),
    rating              INTEGER CHECK (rating BETWEEN 1 AND 5),
    rating_comment      TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS offers (
    id          SERIAL PRIMARY KEY,
    job_id      VARCHAR(64) NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    worker_id   VARCHAR(64) NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    status      VARCHAR(24) NOT NULL DEFAULT 'offered',
    token_hash  VARCHAR(128),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (job_id, worker_id)
);

CREATE TABLE IF NOT EXISTS events (
    id          SERIAL PRIMARY KEY,
    job_id      VARCHAR(64) REFERENCES jobs(id) ON DELETE SET NULL,
    worker_id   VARCHAR(64) REFERENCES workers(id) ON DELETE SET NULL,
    event_type  VARCHAR(48) NOT NULL,
    payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS edge_case_logs (
    id               SERIAL PRIMARY KEY,
    raw_text         TEXT NOT NULL,
    normalized_text  TEXT NOT NULL,
    nb_trade         VARCHAR(64),
    nb_confidence    DOUBLE PRECISION,
    final_trade      VARCHAR(64) NOT NULL,
    final_confidence DOUBLE PRECISION NOT NULL,
    source           VARCHAR(64) NOT NULL,
    low_confidence   BOOLEAN NOT NULL DEFAULT FALSE,
    overridden       BOOLEAN NOT NULL DEFAULT FALSE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
