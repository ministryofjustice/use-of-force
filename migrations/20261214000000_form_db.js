/*
 * IR-2145: let a coordinator record that a statement will not be given ("No statement").
 *
 * statement_status gains a third value, NIL. The reason, who recorded it and when are kept on the
 * statement so the Analytical Platform can report on them. v_statement is a SELECT * view, which
 * Postgres freezes at creation, so it is recreated here to pick up the new columns, and the column
 * comments are copied onto it again (see 20260904000000_schema_comments.js).
 */
const COMMENTS = `
COMMENT ON COLUMN statement.statement_status IS 'PENDING, SUBMITTED or NIL. NIL means a coordinator recorded that the statement will not be given; see no_statement_reason. See reference-data.csv. [Sensitivity: NONE]';
COMMENT ON COLUMN statement.no_statement_reason IS 'Why the statement will not be given, entered by the coordinator who set statement_status to NIL, for example that the officer has left the service. Null unless the status is NIL. Tagged STAFF, but it is free text about a member of staff and can carry health, absence or disciplinary detail - handle it with the same care as a special category column. [Sensitivity: STAFF]';
COMMENT ON COLUMN report_log.action IS 'What happened: REPORT_CREATED, REPORT_MODIFIED, REPORT_DELETED, REPORT_SUBMITTED, REPORT_STATUS_CHANGED, REPORT_COMPLETED, NO_STATEMENT_RECORDED or NO_STATEMENT_UNDONE. See reference-data.csv. [Sensitivity: NONE]';
COMMENT ON COLUMN statement.no_statement_by IS 'HMPPS username of the coordinator who set statement_status to NIL. Null unless the status is NIL. [Sensitivity: STAFF]';
COMMENT ON COLUMN statement.no_statement_date IS 'When statement_status was set to NIL. Null unless the status is NIL. [Sensitivity: NONE]';
`

const COPY_COMMENTS_TO_V_STATEMENT = `
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT va.attname, col_description(bc.oid, ba.attnum) AS comment
    FROM pg_class vc
    JOIN pg_attribute va ON va.attrelid = vc.oid AND va.attnum > 0 AND NOT va.attisdropped
    JOIN pg_class bc ON bc.relname = 'statement' AND bc.relnamespace = 'public'::regnamespace
    JOIN pg_attribute ba ON ba.attrelid = bc.oid AND ba.attname = va.attname
                        AND ba.attnum > 0 AND NOT ba.attisdropped
    WHERE vc.relname = 'v_statement' AND vc.relnamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('COMMENT ON COLUMN v_statement.%I IS %L', c.attname, c.comment);
  END LOOP;
END $$;
`

exports.up = async knex => {
  await knex.schema.alterTable('statement', table => {
    table.text('no_statement_reason').nullable()
    table.string('no_statement_by').nullable()
    table.timestamp('no_statement_date').nullable()
  })

  await knex.raw(`CREATE OR REPLACE VIEW v_statement AS SELECT * FROM statement WHERE deleted IS NULL;`)
  await knex.raw(COMMENTS)
  await knex.raw(COPY_COMMENTS_TO_V_STATEMENT)
}

exports.down = async knex => {
  // The version before this one cannot submit or undo a NIL statement, and dropping the columns would lose why it was
  // recorded. Deleted statements count too, as their reason would also be lost.
  const { rows } = await knex.raw(`SELECT count(*)::int AS total FROM statement WHERE statement_status = 'NIL'`)
  if (rows[0].total > 0) {
    throw new Error(
      `Cannot roll back: ${rows[0].total} statement(s) are recorded as not being given (NIL). Undo these first.`,
    )
  }

  // A view cannot lose columns through CREATE OR REPLACE, so it is dropped and recreated.
  await knex.raw(`DROP VIEW v_statement;`)
  await knex.schema.alterTable('statement', table => {
    table.dropColumn('no_statement_reason')
    table.dropColumn('no_statement_by')
    table.dropColumn('no_statement_date')
  })
  await knex.raw(`CREATE VIEW v_statement AS SELECT * FROM statement WHERE deleted IS NULL;`)
  await knex.raw(
    `COMMENT ON COLUMN statement.statement_status IS 'PENDING or SUBMITTED. See reference-data.csv. [Sensitivity: NONE]';`,
  )
  await knex.raw(
    `COMMENT ON COLUMN report_log.action IS 'What happened: REPORT_CREATED, REPORT_MODIFIED, REPORT_DELETED, REPORT_SUBMITTED, REPORT_STATUS_CHANGED or REPORT_COMPLETED. See reference-data.csv. [Sensitivity: NONE]';`,
  )
  await knex.raw(
    `COMMENT ON VIEW v_statement IS 'Live statements: statement filtered to deleted IS NULL, auto-updatable, and the path the application uses. Columns are as per statement.';`,
  )
  await knex.raw(COPY_COMMENTS_TO_V_STATEMENT)
}
