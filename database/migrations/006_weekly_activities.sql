ALTER TABLE activities ADD COLUMN closed boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX activities_shift_idx ON activities (signup_until, starts_at, type, location)
    WHERE type IN ('guide', 'duty');
