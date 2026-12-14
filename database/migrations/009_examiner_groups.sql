ALTER TABLE members
    ADD COLUMN assessment_group text NOT NULL DEFAULT '' CHECK (assessment_group IN ('','周五上午','周五下午','周六上午','周六下午','周日上午','周日下午')),
    ADD COLUMN examiner boolean NOT NULL DEFAULT false,
    ADD CHECK (NOT examiner OR assessment_group <> '');

CREATE TABLE imported_qualifications (
    member_id bigint REFERENCES members(id),
    hall text CHECK (hall IN ('一展厅','二展厅','三展厅','四展厅')),
    imported_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (member_id,hall)
);

CREATE OR REPLACE VIEW guide_qualifications AS
    SELECT member_id,hall,min(assessed_at) AS qualified_at FROM (
        SELECT member_id,hall,assessed_at FROM guide_assessments WHERE outcome <> 'failed'
        UNION ALL
        SELECT member_id,hall,imported_at FROM imported_qualifications
    ) q GROUP BY member_id,hall;
