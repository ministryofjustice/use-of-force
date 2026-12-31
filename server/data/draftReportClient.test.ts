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
    draftReportClient.get('user1', 1)
    expect(query).toHaveBeenCalledTimes(1)
  })

  test('it should pass om the correct sql', () => {
    draftReportClient.get('user1', -1)

    expect(query).toHaveBeenCalledWith({
      text: `select id, incident_date "incidentDate", form_response "form", agency_id "agencyId" from v_report r
          where r.user_id = $1
          and r.booking_id = $2
          and r.status = $3
          and r.sequence_no = (select max(r2.sequence_no) from report r2 where r2.booking_id = r.booking_id and user_id = r.user_id)`,
      values: ['user1', -1, ReportStatus.IN_PROGRESS.value],
    })
  })

  test('returns an empty object when there is no draft', async () => {
    query.mockResolvedValue({ rows: [] })

    expect(await draftReportClient.get('user1', -1)).toEqual({})
  })

  test.each([
    ['inside the submission window', new Date('2026-09-15T00:00:00'), false],
    ['before the submission window', new Date('2026-09-14T23:59:00'), true],
    ['not yet entered', null, false],
  ])('marks a draft with an incident date %s as locked: %s', async (_, incidentDate, locked) => {
    query.mockResolvedValue({ rows: [{ id: 1, incidentDate, form: {}, agencyId: 'MDI' }] })

    const draft = await draftReportClient.get('user1', -1, undefined, new Date('2026-12-14T10:00:00'))

    expect(draft).toEqual({ id: 1, incidentDate, form: {}, agencyId: 'MDI', locked })
  })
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

test('updateAgencyId', () => {
  draftReportClient.updateAgencyId('agencyId', 'username', 1)

  expect(query).toHaveBeenCalledWith({
    text: `update v_report r
                  set agency_id = COALESCE($1,   r.agency_id)
                  ,   form_response = jsonb_set(form_Response, '{incidentDetails,incidentLocationId}', 'null'::jsonb)
                  where r.user_id = $2
                  and r.booking_id = $3
                  and r.sequence_no = (select max(r2.sequence_no) from report r2 where r2.booking_id = r.booking_id and user_id = r.user_id)`,
    values: ['agencyId', 'username', 1],
  })
})

test('submit', async () => {
  const date = new Date()
  await draftReportClient.submit(1, 'user1', date, transactionalQuery)

  expect(transactionalQuery).toHaveBeenCalledWith({
    text: `update v_report r
            set status = $1
            ,   submitted_date = $2
            ,   updated_date = now()
          where r.id = $3
          and r.status = $4`,
    values: [ReportStatus.SUBMITTED.value, date, 1, ReportStatus.IN_PROGRESS.value],
  })
  expect(reportLogClient.insert).toHaveBeenCalledWith(transactionalQuery, 'user1', 1, 'REPORT_SUBMITTED')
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

  const result = await draftReportClient.getInvolvedStaff('user-1', 1)

  expect(result).toEqual([{ name: 'AAA User' }, { name: 'BBB User' }])
  expect(query).toHaveBeenCalledWith({
    text: `select form_response "form" from v_report where booking_id = $1 and user_id = $2 and status = $3`,
    values: [1, 'user-1', ReportStatus.IN_PROGRESS.value],
  })
})

test('getDuplicateReports', () => {
  const startDate = moment('2021-07-13')
  const endDate = moment('2021-07-13')

  draftReportClient.getDuplicateReports(1, [startDate, endDate])

  expect(query).toHaveBeenCalledWith({
    text: `select r.incident_date date
              ,   r.form_response -> 'incidentDetails' ->> 'incidentLocationId' "incidentLocationId"
              ,   r.reporter_name reporter
              ,   r.status status
              ,   r.agency_id "agencyId"
              from v_report r
              where r.booking_id = $1
              and r.incident_date >= $2
              and r.incident_date <= $3
              and r.status != $4
              order by date asc`,
    values: [1, startDate, endDate, ReportStatus.IN_PROGRESS.value],
  })
})

test('deleteReport', () => {
  const now = new Date()
  const userId = 'USER-1'
  const bookingId = 1
  draftReportClient.deleteReport(userId, bookingId, now)

  expect(query).toHaveBeenCalledWith({
    text: `update v_report r
              set deleted = $1
              where r.user_id = $2
              and r.booking_id = $3
              and r.status = $4`,
    values: [now, userId, bookingId, ReportStatus.IN_PROGRESS.value],
  })
})

describe('closeLockedDrafts', () => {
  test('closes locked drafts for the user and booking and logs each one', async () => {
    transactionalQuery.mockResolvedValue({ rows: [{ id: 3 }, { id: 7 }] })

    const ids = await draftReportClient.closeLockedDrafts(
      'user1',
      1,
      transactionalQuery,
      new Date('2026-12-14T10:00:00'),
    )

    expect(ids).toEqual([3, 7])
    expect(transactionalQuery).toHaveBeenCalledWith({
      text: `update v_report r
              set deleted = now()
              where r.user_id = $1
              and r.booking_id = $2
              and r.status = $3
              and r.incident_date < $4
              returning id`,
      values: ['user1', 1, ReportStatus.IN_PROGRESS.value, new Date('2026-09-15T00:00:00')],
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

    const ids = await draftReportClient.closeLockedDrafts('user1', 1, transactionalQuery)

    expect(ids).toEqual([])
    expect(reportLogClient.insert).not.toHaveBeenCalled()
  })
})

describe('firstSubmittableIncidentDate', () => {
  const draftReportService = new DraftReportService(null, null, null, null, null, null, null)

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
