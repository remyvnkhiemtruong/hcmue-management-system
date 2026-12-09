BEGIN;

ALTER TABLE activity_groups ADD COLUMN shift_id TEXT;
ALTER TABLE activity_groups ADD CONSTRAINT activity_groups_shift_id_fkey
  FOREIGN KEY (shift_id) REFERENCES activity_shifts(id) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX activity_groups_shift_id_idx ON activity_groups(shift_id);

-- Keep existing options available and preserve each member's chosen group.
CREATE TEMP TABLE shift_group_backfill ON COMMIT DROP AS
SELECT g.id AS old_id, s.id AS shift_id, 'shift_group_' || md5(g.id || ':' || s.id) AS new_id
FROM activity_groups g
JOIN activity_shifts s ON s.activity_id = g.activity_id;

INSERT INTO activity_groups (id, activity_id, shift_id, name, description, max_per_shift, created_at)
SELECT m.new_id, g.activity_id, m.shift_id, g.name, g.description, g.max_per_shift, g.created_at
FROM shift_group_backfill m
JOIN activity_groups g ON g.id = m.old_id;

UPDATE activity_shift_registrations r SET group_id = m.new_id
FROM shift_group_backfill m
WHERE r.group_id = m.old_id AND r.shift_id = m.shift_id;

-- Fail the transaction if an existing assignment cannot be moved to its own shift.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM activity_shift_registrations r JOIN activity_groups g ON g.id = r.group_id
    WHERE g.shift_id IS DISTINCT FROM r.shift_id
  ) THEN
    RAISE EXCEPTION 'A work-group assignment has no matching shift';
  END IF;
END $$;

COMMIT;
