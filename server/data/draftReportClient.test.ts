import moment from 'moment'
import DraftReportClient, { firstSubmittableIncidentDate } from './draftReportClient'
import DraftReportService from '../services/drafts/draftReportService'
import { ReportStatus } from '../config/types'
import ReportLogClient from './reportLogClient'

jest.mock('./reportLogClient')

let draftReportClient: DraftReportClient
const query = jest.fn()
const transactionalQuery = jest.fn()
const reportLogClient = new ReportLogClient() as jest.Mocked<ReportLogClient>

beforeEach(() => {
  jest.resetAllMocks()
  draftReportClient = new DraftReportClient(query, reportLogClient)
  query.mockResolvedValue({ rows: [] })
})

describe('get', () => {
  test('it should call query on db', () => {
    draftReportClient.get('user1', 'A1234AA')
    expect(query).toHaveBeenCalledTimes(1)
  })

  test('it should pass om the correct sql', () => {
    draftReportClient.get('user1', 'A1234AA')

    expect(query).toHaveBeenCalledWith({
      text: `select id, incident_date "incidentDate", form_response "form", agency_id "agencyId", COALESCE(r.incident_date, r.updated_date, r.created_date) "lockingDate" from v_report r
          where r.user_id = $1
          and r.offender_no = $2
          and r.status = $3
          and r.id = (select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)`,
      values: ['user1', 'A1234AA', ReportStatus.IN_PROGRESS.value],
    })
  })

  test('returns an empty object when there is no draft', async () => {
    query.mockResolvedValue({ rows: [] })

    expect(await draftReportClient.get('user1', 'A1234AA')).toEqual({})
  })

  test.each([
    ['on the first day', new Date('2026-09-15T00:00:00'), false],
    ['before the first day', new Date('2026-09-14T23:59:00'), true],
  ])('marks a draft dated %s of the submission window as locked: %s', async (_, lockingDate, locked) => {
    const incidentDate = null
    query.mockResolvedValue({ rows: [{ id: 1, incidentDate, form: {}, agencyId: 'MDI', lockingDate }] })

    const draft = await draftReportClient.get('user1', 'A1234AA', undefined, new Date('2026-12-14T10:00:00'))

    expect(draft).toEqual({ id: 1, incidentDate, form: {}, agencyId: 'MDI', locked })
  })
})

test('getPrisonNumber', async () => {
  query.mockResolvedValue({ rows: [{ offenderNo: 'A1234AA' }] })

  expect(await draftReportClient.getPrisonNumber('user1', 1)).toEqual('A1234AA')
  expect(query).toHaveBeenCalledWith({
    text: `select offender_no "offenderNo" from v_report where user_id = $1 and booking_id = $2 order by id desc limit 1`,
    values: ['user1', 1],
  })
})

test('getPrisonNumber returns nothing when the user has no report for the booking', async () => {
  expect(await draftReportClient.getPrisonNumber('user1', 1)).toBeUndefined()
})

test('getPrisonNumberForDraft', async () => {
  query.mockResolvedValue({ rows: [{ offenderNo: 'A1234AA' }] })

  expect(await draftReportClient.getPrisonNumberForDraft('user1', 12)).toEqual('A1234AA')
  expect(query).toHaveBeenCalledWith({
    text: `select offender_no "offenderNo" from v_report r
              where r.id = $1
              and r.user_id = $2
              and r.status = $3
              and r.id = (select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)`,
    values: [12, 'user1', ReportStatus.IN_PROGRESS.value],
  })
})

test('getPrisonNumberForDraft returns nothing when the draft is no longer in progress', async () => {
  query.mockResolvedValue({ rows: [] })

  expect(await draftReportClient.getPrisonNumberForDraft('user1', 12)).toBeUndefined()
})

test('create', async () => {
  query.mockReturnValue({ rows: [{ id: 1 }] })

  const id = await draftReportClient.create({
    userId: 'user1',
    bookingId: '1234',
    agencyId: 'LEI',
    reporterName: 'Bob Smith',
    offenderNo: 'AA11ABC',
    incidentDate: 'date-1',
    formResponse: { someData: true },
  })

  expect(id).toEqual(id)
  expect(query).toHaveBeenCalledWith({
    text: `insert into report (form_response, user_id, reporter_name, offender_no, booking_id, agency_id, status, incident_date, sequence_no, created_date)
              values ($1, CAST($2 AS VARCHAR), $3, $4, $5, $6, $7, $8, (select COALESCE(MAX(sequence_no), 0) + 1 from report where booking_id = $5 and user_id = $2), CURRENT_TIMESTAMP)
              returning id`,
    values: [
      { someData: true },
      'user1',
      'Bob Smith',
      'AA11ABC',
      '1234',
      'LEI',
      ReportStatus.IN_PROGRESS.value,
      'date-1',
    ],
  })
})

test('updateAgencyId', async () => {
  query.mockResolvedValue({ rowCount: 1 })
  await draftReportClient.updateAgencyId('agencyId', 'username', 'A1234AA', 7)

  expect(query).toHaveBeenCalledWith({
    text: `update v_report r
                  set agency_id = COALESCE($1,   r.agency_id)
                  ,   form_response = jsonb_set(r.form_response #- '{incidentDetails,locationId}', '{incidentDetails,incidentLocationId}', 'null'::jsonb)
                  ,   updated_date = now()
                  where r.user_id = $2
                  and r.offender_no = $3
                  and r.status = $4
                  and r.id = (select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)
                  and r.id = $5`,
    values: ['agencyId', 'username', 'A1234AA', ReportStatus.IN_PROGRESS.value, 7],
  })
})

test('update', async () => {
  const date = new Date()
  query.mockResolvedValue({ rowCount: 1 })

  expect(await draftReportClient.update(1, 'user1', date, { some: 'form' })).toBe(true)

  expect(query).toHaveBeenCalledWith({
    text: `update v_report r
            set form_response = COALESCE($1,   r.form_response)
            ,   incident_date = COALESCE($2,   r.incident_date)
            ,   updated_date = now()
          where r.id = $3
          and r.user_id = $4
          and r.status = $5
          and r.id = (select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)`,
    values: [{ some: 'form' }, date, 1, 'user1', ReportStatus.IN_PROGRESS.value],
  })
})

test.each([
  ['update', () => draftReportClient.update(1, 'user1', null, {})],
  ['updateAgencyId', () => draftReportClient.updateAgencyId('MDI', 'user1', 'A1234AA', 1)],
  ['deleteReport', () => draftReportClient.deleteReport('user1', 'A1234AA', 1)],
])('%s reports whether there was a draft to change', async (_, change) => {
  query.mockResolvedValue({ rowCount: 1 })
  expect(await change()).toBe(true)

  query.mockResolvedValue({ rowCount: 0 })
  expect(await change()).toBe(false)
})

test('submit', async () => {
  const date = new Date()
  transactionalQuery.mockResolvedValue({ rowCount: 1 })

  expect(await draftReportClient.submit(1, 'user1', date, transactionalQuery)).toBe(true)

  expect(transactionalQuery).toHaveBeenCalledWith({
    text: `update v_report r
            set status = $1
            ,   submitted_date = $2
            ,   updated_date = now()
          where r.id = $3
          and r.user_id = $4
          and r.status = $5
          and r.id = (select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)`,
    values: [ReportStatus.SUBMITTED.value, date, 1, 'user1', ReportStatus.IN_PROGRESS.value],
  })
  expect(reportLogClient.insert).toHaveBeenCalledWith(transactionalQuery, 'user1', 1, 'REPORT_SUBMITTED')
})

test('submit does not record a submission if the report is no longer in progress', async () => {
  transactionalQuery.mockResolvedValue({ rowCount: 0 })

  expect(await draftReportClient.submit(1, 'user1', new Date(), transactionalQuery)).toBe(false)
  expect(reportLogClient.insert).not.toHaveBeenCalled()
})

test('getInvolvedStaff', async () => {
  const expected = [
    {
      form: {
        involvedStaff: [
          {
            name: 'AAA User',
          },
          {
            name: 'BBB User',
          },
        ],
      },
    },
  ]
  query.mockReturnValue({ rows: expected })

  const result = await draftReportClient.getInvolvedStaff('user-1', 'A1234AA')

  expect(result).toEqual([{ name: 'AAA User' }, { name: 'BBB User' }])
  expect(query).toHaveBeenCalledWith({
    text: `select form_response "form" from v_report r
              where r.offender_no = $1
              and r.user_id = $2
              and r.status = $3
              and r.id = (select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)`,
    values: ['A1234AA', 'user-1', ReportStatus.IN_PROGRESS.value],
  })
})

test('getDuplicateReports', () => {
  const startDate = moment('2021-07-13')
  const endDate = moment('2021-07-13')

  draftReportClient.getDuplicateReports('A1234AA', [startDate, endDate])

  expect(query).toHaveBeenCalledWith({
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
    values: ['A1234AA', startDate, endDate, ReportStatus.IN_PROGRESS.value],
  })
})

test('deleteReport', async () => {
  query.mockResolvedValue({ rowCount: 1 })
  const now = new Date()
  const userId = 'USER-1'
  const prisonNumber = 'A1234AA'
  await draftReportClient.deleteReport(userId, prisonNumber, undefined, now)

  expect(query).toHaveBeenCalledWith({
    text: `update v_report r
              set deleted = $1
              where r.user_id = $2
              and r.offender_no = $3
              and r.status = $4
              and r.id = (select max(r2.id) from report r2 where r2.offender_no = r.offender_no and r2.user_id = r.user_id)
              and r.id = COALESCE($5, r.id)`,
    values: [now, userId, prisonNumber, ReportStatus.IN_PROGRESS.value, null],
  })
})

describe('closeLockedDrafts', () => {
  test('closes locked drafts for the user and prisoner and logs each one', async () => {
    transactionalQuery.mockResolvedValue({ rows: [{ id: 3 }, { id: 7 }] })

    const ids = await draftReportClient.closeLockedDrafts(
      'user1',
      'A1234AA',
      transactionalQuery,
      new Date('2026-12-14T10:00:00'),
    )

    expect(ids).toEqual([3, 7])
    expect(transactionalQuery).toHaveBeenCalledWith({
      text: `update v_report r
              set deleted = now()
              where r.user_id = $1
              and r.offender_no = $2
              and r.status = $3
              and COALESCE(r.incident_date, r.updated_date, r.created_date) < $4
              returning id`,
      values: ['user1', 'A1234AA', ReportStatus.IN_PROGRESS.value, new Date('2026-09-15T00:00:00')],
    })
    expect(reportLogClient.insert).toHaveBeenCalledTimes(2)
    expect(reportLogClient.insert).toHaveBeenCalledWith(transactionalQuery, 'user1', 3, 'REPORT_DELETED', {
      reason: 'LOCKED_DRAFT_REPLACED',
    })
    expect(reportLogClient.insert).toHaveBeenCalledWith(transactionalQuery, 'user1', 7, 'REPORT_DELETED', {
      reason: 'LOCKED_DRAFT_REPLACED',
    })
  })

  test('logs nothing when there are no locked drafts', async () => {
    transactionalQuery.mockResolvedValue({ rows: [] })

    const ids = await draftReportClient.closeLockedDrafts('user1', 'A1234AA', transactionalQuery)

    expect(ids).toEqual([])
    expect(reportLogClient.insert).not.toHaveBeenCalled()
  })
})

describe('firstSubmittableIncidentDate', () => {
  const draftReportService = new DraftReportService(null, null, null, null, null, null, null, null)

  test.each([
    ['2026-12-14T00:00:00', '2026-09-15T00:00:00'],
    ['2026-12-14T23:59:59', '2026-09-15T00:00:00'],
    ['2026-03-30T09:00:00', '2025-12-30T00:00:00'],
  ])('on %s the earliest submittable incident date starts at %s local time', (today, expected) => {
    expect(firstSubmittableIncidentDate(new Date(today))).toEqual(new Date(expected))
  })

  test.each(['2026-12-14T10:00:00', '2026-03-29T10:00:00', '2026-10-25T10:00:00', '2027-01-01T00:30:00'])(
    'on %s agrees with the submission window used by the create journey',
    today => {
      const todayDate = new Date(today)
      const cutOff = firstSubmittableIncidentDate(todayDate)
      const lastMinuteBefore = new Date(cutOff.getTime() - 60 * 1000)

      expect(draftReportService.isIncidentDateWithinSubmissionWindow(cutOff, todayDate)).toBe(true)
      expect(draftReportService.isIncidentDateWithinSubmissionWindow(lastMinuteBefore, todayDate)).toBe(false)
    },
  )
})
