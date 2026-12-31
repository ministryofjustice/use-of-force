import { addDays, startOfDay, subWeeks } from 'date-fns'
import { QueryPerformer } from './dataAccess/db'
import { ReportStatus } from '../config/types'
import { DraftReport, NoDraftReport, StaffDetails, OffenderReport } from './draftReportClientTypes'
import type { AgencyId, DateRange } from '../@types/uof'
import ReportLogClient from './reportLogClient'
import config from '../config'

// The user's latest report for the prisoner, whichever booking it was started on. Deleted reports count too. An earlier
// draft is not used once there is a later report.
const latestReportForPrisoner =
  '(select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)'

// The date that decides whether a draft is locked: the incident date or, if there is none yet, when it was last changed
const lockingDate = 'COALESCE(r.incident_date, r.updated_date, r.created_date)'

/**
 * The start of the earliest incident day for which a draft can still be submitted. A draft with an earlier incident
 * date is locked: it can no longer be edited or submitted. The user can still view it, and can start a new report
 * from the incident details page, which closes it. A draft with no incident date is locked once it has not been changed
 * since that day.
 * Gives the same answer as DraftReportService.isIncidentDateWithinSubmissionWindow. It is passed to the database as a
 * point in time, not a date, so the day starts at local midnight whatever time zone the database session uses.
 */
export const firstSubmittableIncidentDate = (today: Date = new Date()): Date =>
  startOfDay(addDays(subWeeks(today, config.maxWeeksFromIncidentDateToSubmitOrEditReport), 1))

export default class DraftReportClient {
  constructor(
    private readonly query: QueryPerformer,
    private readonly reportLogClient: ReportLogClient,
  ) {}

  /** The prison number on the user's own reports for a booking, or undefined if they have none. */
  async getPrisonNumber(userId: string, bookingId: number): Promise<string | undefined> {
    const results = await this.query({
      text: `select offender_no "offenderNo" from v_report where user_id = $1 and booking_id = $2 order by id desc limit 1`,
      values: [userId, bookingId],
    })
    return results.rows[0]?.offenderNo
  }

  /**
   * The prison number a draft is on now, which changes if the prisoner's records are merged. Undefined if it is not the
   * user's current draft for the prisoner, for example because it has been submitted, deleted or replaced.
   */
  async getPrisonNumberForDraft(userId: string, draftId: number): Promise<string | undefined> {
    const results = await this.query({
      text: `select offender_no "offenderNo" from v_report r
              where r.id = $1
              and r.user_id = $2
              and r.status = $3
              and r.id = ${latestReportForPrisoner}`,
      values: [draftId, userId, ReportStatus.IN_PROGRESS.value],
    })
    return results.rows[0]?.offenderNo
  }

  async create(
    { userId, bookingId, agencyId, reporterName, offenderNo, incidentDate, formResponse },
    query: QueryPerformer = this.query,
  ): Promise<number> {
    // Counts deleted reports too, so that a sequence number is never used twice for a booking
    const nextSequence = `(select COALESCE(MAX(sequence_no), 0) + 1 from report where booking_id = $5 and user_id = $2)`
    const result = await query({
      text: `insert into report (form_response, user_id, reporter_name, offender_no, booking_id, agency_id, status, incident_date, sequence_no, created_date)
              values ($1, CAST($2 AS VARCHAR), $3, $4, $5, $6, $7, $8, ${nextSequence}, CURRENT_TIMESTAMP)
              returning id`,
      values: [
        formResponse,
        userId,
        reporterName,
        offenderNo,
        bookingId,
        agencyId,
        ReportStatus.IN_PROGRESS.value,
        incidentDate,
      ],
    })
    return result.rows[0].id
  }

  /**
   * Returns false, having changed nothing, if the report is no longer the user's current draft: already submitted,
   * deleted, or replaced by a later one.
   */
  async submit(reportId: number, userId: string, submittedDate: Date, query: QueryPerformer): Promise<boolean> {
    const { rowCount } = await query({
      text: `update v_report r
            set status = $1
            ,   submitted_date = $2
            ,   updated_date = now()
          where r.id = $3
          and r.user_id = $4
          and r.status = $5
          and r.id = ${latestReportForPrisoner}`,
      values: [ReportStatus.SUBMITTED.value, submittedDate, reportId, userId, ReportStatus.IN_PROGRESS.value],
    })
    if (!rowCount) {
      return false
    }
    await this.reportLogClient.insert(query, userId, reportId, 'REPORT_SUBMITTED')
    return true
  }

  async get(
    userId: string,
    prisonNumber: string,
    query: QueryPerformer = this.query,
    today: Date = new Date(),
  ): Promise<DraftReport | NoDraftReport> {
    const results = await query({
      text: `select id, incident_date "incidentDate", form_response "form", agency_id "agencyId", ${lockingDate} "lockingDate" from v_report r
          where r.user_id = $1
          and r.offender_no = $2
          and r.status = $3
          and r.id = ${latestReportForPrisoner}`,
      values: [userId, prisonNumber, ReportStatus.IN_PROGRESS.value],
    })
    if (!results.rows[0]) {
      return {}
    }
    const { lockingDate: date, ...draft } = results.rows[0]
    return { ...draft, locked: new Date(date) < firstSubmittableIncidentDate(today) }
  }

  async getInvolvedStaff(
    username: string,
    prisonNumber: string,
    query: QueryPerformer = this.query,
  ): Promise<StaffDetails[]> {
    const results = await query({
      text: `select form_response "form" from v_report r
              where r.offender_no = $1
              and r.user_id = $2
              and r.status = $3
              and r.id = ${latestReportForPrisoner}`,
      values: [prisonNumber, username, ReportStatus.IN_PROGRESS.value],
    })

    if (results.rows.length) {
      const { form: { involvedStaff = [] } = {} } = results.rows[0]
      return involvedStaff
    }
    return []
  }

  /**
   * Saves a draft, by ID. Returns false, having changed nothing, if it is no longer the user's current draft: it was
   * submitted, deleted or replaced after it was read.
   */
  async update(
    reportId: number,
    userId: string,
    incidentDate: Date | null,
    formResponse: unknown | null,
  ): Promise<boolean> {
    const { rowCount } = await this.query({
      text: `update v_report r
            set form_response = COALESCE($1,   r.form_response)
            ,   incident_date = COALESCE($2,   r.incident_date)
            ,   updated_date = now()
          where r.id = $3
          and r.user_id = $4
          and r.status = $5
          and r.id = ${latestReportForPrisoner}`,
      values: [formResponse, incidentDate, reportId, userId, ReportStatus.IN_PROGRESS.value],
    })
    return rowCount > 0
  }

  /**
   * Changes the prison on a draft and clears the location, which is in the old prison, in one update. The other answers
   * stay as they are stored. Returns false, having changed nothing, if it is no longer the user's current draft for the
   * prisoner.
   */
  async updateAgencyId(agencyId: AgencyId, username: string, prisonNumber: string, draftId: number): Promise<boolean> {
    const { rowCount } = await this.query({
      text: `update v_report r
                  set agency_id = COALESCE($1,   r.agency_id)
                  ,   form_response = jsonb_set(r.form_response #- '{incidentDetails,locationId}', '{incidentDetails,incidentLocationId}', 'null'::jsonb)
                  ,   updated_date = now()
                  where r.user_id = $2
                  and r.offender_no = $3
                  and r.status = $4
                  and r.id = ${latestReportForPrisoner}
                  and r.id = $5`,
      values: [agencyId, username, prisonNumber, ReportStatus.IN_PROGRESS.value, draftId],
    })
    return rowCount > 0
  }

  /**
   * Closes the user's locked drafts for this prisoner, so that starting a new report leaves one report in progress.
   * Returns the ids of the drafts closed.
   */
  async closeLockedDrafts(
    userId: string,
    prisonNumber: string,
    query: QueryPerformer,
    today: Date = new Date(),
  ): Promise<number[]> {
    const results = await query({
      text: `update v_report r
              set deleted = now()
              where r.user_id = $1
              and r.offender_no = $2
              and r.status = $3
              and ${lockingDate} < $4
              returning id`,
      values: [userId, prisonNumber, ReportStatus.IN_PROGRESS.value, firstSubmittableIncidentDate(today)],
    })
    const ids: number[] = results.rows.map(row => row.id)
    for (const id of ids) {
      // eslint-disable-next-line no-await-in-loop
      await this.reportLogClient.insert(query, userId, id, 'REPORT_DELETED', { reason: 'LOCKED_DRAFT_REPLACED' })
    }
    return ids
  }

  async getDuplicateReports(prisonNumber: string, [startDate, endDate]: DateRange): Promise<OffenderReport[]> {
    const results = await this.query({
      text: `select r.incident_date date
              ,   r.form_response -> 'incidentDetails' ->> 'incidentLocationId' "incidentLocationId"
              ,   r.reporter_name reporter
              ,   r.status status
              ,   r.agency_id "agencyId"
              from v_report r
              where r.offender_no = $1
              and r.incident_date >= $2
              and r.incident_date <= $3
              and r.status != $4
              order by date asc`,
      values: [prisonNumber, startDate, endDate, ReportStatus.IN_PROGRESS.value],
    })
    return results.rows
  }

  /**
   * Deletes the user's current draft for the prisoner. Any earlier draft is left as it is. If a draft ID is given, it
   * must be that draft. Returns false if there was no such draft to delete.
   */
  async deleteReport(userId: string, prisonNumber: string, draftId?: number, now: Date = new Date()): Promise<boolean> {
    const { rowCount } = await this.query({
      text: `update v_report r
              set deleted = $1
              where r.user_id = $2
              and r.offender_no = $3
              and r.status = $4
              and r.id = ${latestReportForPrisoner}
              and r.id = COALESCE($5, r.id)`,
      values: [now, userId, prisonNumber, ReportStatus.IN_PROGRESS.value, draftId ?? null],
    })
    return rowCount > 0
  }
}
