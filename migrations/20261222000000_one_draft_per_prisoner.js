/*
 * IR-2157: a user has at most one report in progress for a prisoner, the one they carry on with whichever booking it
 * was started on. 20261221000000_close_older_drafts.js closed the extra drafts and the application no longer creates
 * them, so this makes the database enforce it.
 *
 * Any draft that is not the user's latest report for the prisoner is closed again first, with the same rule as
 * 20261221000000_close_older_drafts.js, in case one was made between the two releases. The log entries name this
 * migration, so that rolling back the earlier one leaves these drafts closed. The prisoner merge listener in
 * hmpps-uof-data-api closes drafts the same way before it moves reports, so it must be released first.
 *
 * Down drops the index only. Drafts closed here stay closed: they are duplicates the application cannot reach.
 */
const INDEX_NAME = 'report_one_draft_per_user_and_prisoner'
const LOG_DETAILS = `'{"reason": "OLDER_DRAFT_CLOSED", "migration": "20261222000000_one_draft_per_prisoner"}'::jsonb`

exports.up = async knex => {
  // Holds back changes to reports, but not reads, until the index is in place, so no duplicate can be added in between
  await knex.raw('LOCK TABLE report IN SHARE ROW EXCLUSIVE MODE;')
  await knex.raw(`
    WITH closed AS (
      UPDATE report r
      SET deleted = now()
      WHERE r.status = 'IN_PROGRESS'
      AND r.deleted IS NULL
      AND EXISTS (
        SELECT 1 FROM report later
        WHERE later.user_id = r.user_id
        AND later.offender_no = r.offender_no
        AND later.id > r.id
      )
      RETURNING r.id
    )
    INSERT INTO report_log (username, report_id, action, details, timestamp)
    SELECT 'SYSTEM', id, 'REPORT_DELETED', ${LOG_DETAILS}, CURRENT_TIMESTAMP FROM closed;
  `)
  await knex.raw(`
    CREATE UNIQUE INDEX ${INDEX_NAME} ON report (user_id, offender_no)
    WHERE status = 'IN_PROGRESS' AND deleted IS NULL;
  `)
  await knex.raw(`
    COMMENT ON INDEX ${INDEX_NAME} IS 'A user has at most one report in progress for a prisoner (IR-2157). Deleted reports are not counted.';
  `)
}

exports.down = knex => knex.raw(`DROP INDEX IF EXISTS ${INDEX_NAME};`)
