/*
 * IR-2157: drafts are now found by prison number. A user's latest report for a prisoner is the one they carry on with,
 * whichever booking it was started on, and an earlier draft can no longer be reached. This closes every report in
 * progress that is not the user's latest report for the prisoner: older drafts where there is a newer one, and drafts
 * followed by a report that was sent or deleted. A closed draft is marked as deleted and logged, not removed.
 * Deleted reports count when finding the latest, as they do in the application (see draftReportClient.ts).
 *
 * Down reopens only the drafts closed here. The log entries name this migration, because drafts are also closed for the
 * same reason by 20261222000000_one_draft_per_prisoner.js and by the prisoner merge listener in hmpps-uof-data-api.
 */
const LOG_DETAILS = `'{"reason": "OLDER_DRAFT_CLOSED", "migration": "20261221000000_close_older_drafts"}'::jsonb`

exports.up = knex =>
  knex.raw(`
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

exports.down = knex =>
  knex.raw(`
    WITH reopened AS (
      DELETE FROM report_log
      WHERE username = 'SYSTEM' AND action = 'REPORT_DELETED' AND details = ${LOG_DETAILS}
      RETURNING report_id
    )
    UPDATE report SET deleted = NULL WHERE id IN (SELECT report_id FROM reopened);
  `)
