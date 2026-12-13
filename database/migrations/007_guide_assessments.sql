CREATE TABLE guide_assessments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES members(id),
    examiner_id bigint NOT NULL REFERENCES members(id),
    assessed_at timestamptz NOT NULL,
    hall text NOT NULL CHECK (hall IN ('一展厅','二展厅','三展厅','四展厅')),
    scores smallint[] NOT NULL CHECK (
        cardinality(scores) = 5 AND array_position(scores,NULL) IS NULL
        AND 1 <= ALL(scores) AND 10 >= ALL(scores)
    ),
    outcome text NOT NULL CHECK (outcome IN ('failed','expand','practice','passed')),
    CHECK (member_id <> examiner_id)
);

CREATE INDEX guide_assessments_member_idx ON guide_assessments (member_id,hall,assessed_at DESC);
CREATE VIEW guide_qualifications AS
    SELECT member_id,hall,min(assessed_at) AS qualified_at
    FROM guide_assessments WHERE outcome <> 'failed'
    GROUP BY member_id,hall;
