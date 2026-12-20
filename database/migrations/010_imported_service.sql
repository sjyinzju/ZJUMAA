CREATE TABLE imported_service (
    member_id bigint REFERENCES members(id),
    location text CHECK (location IN ('一展厅','二展厅','三展厅','四展厅','坐班')),
    times integer NOT NULL CHECK (times >= 0),
    PRIMARY KEY (member_id,location)
);

CREATE VIEW imported_service_totals AS
    SELECT member_id,
           sum(CASE WHEN location <> '坐班' THEN times ELSE 0 END)::int AS guide,
           sum(CASE WHEN location = '坐班' THEN times ELSE 0 END)::int AS duty
    FROM imported_service GROUP BY member_id;
