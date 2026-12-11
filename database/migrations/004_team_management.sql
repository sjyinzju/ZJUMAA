BEGIN;

ALTER TABLE members
    ADD COLUMN removed_at timestamptz,
    ADD CHECK (removed_at IS NULL OR NOT enabled);

ALTER TABLE users
    DROP CONSTRAINT users_state_check,
    ADD CONSTRAINT users_state_check CHECK (state IN ('pending', 'active', 'disabled', 'rejected'));

COMMIT;
