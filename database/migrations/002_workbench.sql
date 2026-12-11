BEGIN;

CREATE TABLE uid_counters (
    scope text PRIMARY KEY CHECK (scope IN ('visitor', 'member')),
    last_number integer NOT NULL
);
INSERT INTO uid_counters VALUES ('visitor', 0), ('member', 100000);

CREATE TABLE members (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    uid text NOT NULL UNIQUE CHECK (uid ~ '^1[0-9]{5}$' AND uid <> '100000'),
    name text NOT NULL,
    department text NOT NULL,
    cohort text NOT NULL,
    status text NOT NULL CHECK (status IN ('formal', 'intern')),
    role text NOT NULL DEFAULT 'volunteer' CHECK (role IN ('volunteer', 'admin')),
    enabled boolean NOT NULL DEFAULT true,
    source_number integer UNIQUE,
    source_data jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX members_identity_idx ON members (name, department, cohort);

ALTER TABLE users RENAME COLUMN role TO registration_role;
ALTER TABLE users
    ALTER COLUMN email DROP NOT NULL,
    ADD COLUMN visitor_uid text UNIQUE CHECK (visitor_uid ~ '^0[0-9]{5}$' AND visitor_uid <> '000000'),
    ADD COLUMN username text,
    ADD COLUMN password_hash text,
    ADD COLUMN state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'active', 'disabled')),
    ADD COLUMN member_id bigint UNIQUE REFERENCES members(id),
    ADD COLUMN requested_department text,
    ADD COLUMN requested_cohort text;
CREATE UNIQUE INDEX users_username_idx ON users (lower(username));
CREATE INDEX users_name_idx ON users (display_name);

CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE member_invitations (
    member_id bigint PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL
);

CREATE TABLE roster_issues (
    fingerprint text PRIMARY KEY,
    reason text NOT NULL,
    source_data jsonb NOT NULL,
    resolved_at timestamptz
);

CREATE TABLE activities (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type text NOT NULL CHECK (type IN ('assessment', 'guide', 'duty')),
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    location text NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz,
    signup_until timestamptz,
    published boolean NOT NULL DEFAULT false,
    created_by bigint REFERENCES users(id) ON DELETE SET NULL,
    CHECK (ends_at IS NULL OR ends_at > starts_at),
    CHECK (signup_until IS NULL OR signup_until <= starts_at)
);
CREATE INDEX activities_published_time_idx ON activities (starts_at) WHERE published;

CREATE TABLE registrations (
    activity_id bigint NOT NULL REFERENCES activities(id),
    member_id bigint NOT NULL REFERENCES members(id),
    status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'cancelled')),
    attendance text NOT NULL DEFAULT 'pending' CHECK (attendance IN ('pending', 'attended', 'absent')),
    result text NOT NULL DEFAULT '',
    registered_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (activity_id, member_id)
);
CREATE INDEX registrations_member_idx ON registrations (member_id);

CREATE TABLE folders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    parent_id bigint REFERENCES folders(id),
    owner_member_id bigint REFERENCES members(id),
    name text NOT NULL
);
CREATE UNIQUE INDEX folders_member_root_idx ON folders (owner_member_id) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX folders_team_root_idx ON folders ((1)) WHERE parent_id IS NULL AND owner_member_id IS NULL;
CREATE INDEX folders_parent_idx ON folders (parent_id);
INSERT INTO folders (name) VALUES ('团队知识库');

ALTER TABLE documents
    ADD COLUMN folder_id bigint REFERENCES folders(id),
    ADD COLUMN source jsonb,
    ADD COLUMN revision integer NOT NULL DEFAULT 1,
    ALTER COLUMN body DROP DEFAULT;
ALTER TABLE documents ALTER COLUMN body TYPE jsonb
    USING jsonb_build_object('ops', jsonb_build_array(jsonb_build_object('insert', body || E'\n')));
ALTER TABLE documents ALTER COLUMN body SET DEFAULT '{"ops":[{"insert":"\n"}]}'::jsonb;
UPDATE documents SET folder_id = (SELECT id FROM folders WHERE parent_id IS NULL AND owner_member_id IS NULL);
ALTER TABLE documents ALTER COLUMN folder_id SET NOT NULL;
CREATE INDEX documents_folder_idx ON documents (folder_id);

CREATE TABLE attachments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    folder_id bigint NOT NULL REFERENCES folders(id),
    storage_key uuid NOT NULL UNIQUE,
    name text NOT NULL,
    media_type text NOT NULL,
    size_bytes integer NOT NULL CHECK (size_bytes > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachments_folder_idx ON attachments (folder_id);

CREATE TABLE public_content (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type text NOT NULL CHECK (type IN ('collection', 'exhibition', 'introduction')),
    slug text NOT NULL UNIQUE,
    title text NOT NULL,
    summary text NOT NULL DEFAULT '',
    assets jsonb NOT NULL DEFAULT '[]'::jsonb,
    related_exhibition_id bigint REFERENCES public_content(id),
    published_at timestamptz
);

COMMIT;
