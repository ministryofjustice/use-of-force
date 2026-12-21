import { IncidentClient, StatementsClient, ManageUsersApiClient } from '../data'
import ReviewService, { IncidentSummary, ReportQuery } from './reviewService'
import { Report, ReportEdit, ReportSummary } from '../data/incidentClientTypes'
import { PageResponse } from '../utils/page'
import OffenderService from './offenderService'
import { EmailResult } from '../data/manageUsersApiClient'
import { ReviewerStatement } from '../data/statementsClientTypes'
import AuthService from './authService'

jest.mock('../data')
jest.mock('./offenderService')
jest.mock('./authService')

const incidentClient = new IncidentClient(null, null, null) as jest.Mocked<IncidentClient>
const statementsClient = new StatementsClient(null) as jest.Mocked<StatementsClient>
const manageUsersApiClient = new ManageUsersApiClient() as jest.Mocked<ManageUsersApiClient>
const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>
const authService = new AuthService(null) as jest.Mocked<AuthService>

let service: ReviewService

describe('reviewService', () => {
  beforeEach(() => {
    authService.getSystemClientToken.mockResolvedValue('userName-system-token')
    service = new ReviewService(statementsClient, incidentClient, manageUsersApiClient, offenderService, authService)
  })

  afterEach(() => {
    jest.resetAllMocks()
  })

  test('getStatements', async () => {
    manageUsersApiClient.getEmail
      .mockResolvedValueOnce({ verified: false } as EmailResult)
      .mockResolvedValueOnce({ verified: true } as EmailResult)
    statementsClient.getStatementsForReviewer.mockResolvedValue([{ id: 1 }, { id: 2 }] as ReviewerStatement[])

    const statements = await service.getStatements('token-1', 1)

    expect(statements).toEqual([
      { id: 1, isVerified: false },
      { id: 2, isVerified: true },
    ])
    expect(statementsClient.getStatementsForReviewer).toHaveBeenCalledWith(1)
  })

  test('getStatements treats a member of staff with no account as not verified', async () => {
    manageUsersApiClient.getEmail
      .mockRejectedValueOnce(Object.assign(new Error('Not Found'), { status: 404 }))
      .mockResolvedValueOnce({ verified: true } as EmailResult)
    statementsClient.getStatementsForReviewer.mockResolvedValue([{ id: 1 }, { id: 2 }] as ReviewerStatement[])

    await expect(service.getStatements('token-1', 1)).resolves.toEqual([
      { id: 1, isVerified: false },
      { id: 2, isVerified: true },
    ])
  })

  test('getStatements still fails when the email lookup fails for another reason', async () => {
    manageUsersApiClient.getEmail.mockRejectedValue(Object.assign(new Error('Unavailable'), { status: 503 }))
    statementsClient.getStatementsForReviewer.mockResolvedValue([{ id: 1 }] as ReviewerStatement[])

    await expect(service.getStatements('token-1', 1)).rejects.toThrow('Unavailable')
  })

  describe('getStatement', () => {
    test('success', async () => {
      const date = new Date('2019-03-05 01:03:28')
      statementsClient.getStatementForReviewer.mockResolvedValue({ userId: 'USER_1', id: 2 } as ReviewerStatement)
      manageUsersApiClient.getEmail.mockResolvedValue({ verified: true } as EmailResult)
      statementsClient.getAdditionalComments.mockResolvedValue([
        {
          additionalComment: 'comment1',
          dateSubmitted: date,
        },
      ])

      const output = await service.getStatement('token-1', 1)

      expect(output).toEqual({
        id: 2,
        userId: 'USER_1',
        isVerified: true,
        additionalComments: [
          {
            additionalComment: 'comment1',
            dateSubmitted: date,
          },
        ],
      })

      expect(manageUsersApiClient.getEmail).toHaveBeenCalledWith('USER_1', 'token-1')
      expect(statementsClient.getStatementForReviewer).toHaveBeenCalledWith(1)
    })

    test('failed as no statement', async () => {
      statementsClient.getStatementForReviewer.mockReturnValue(null)

      await expect(service.getStatement('token-1', 1)).rejects.toThrow("Statement: '1' does not exist")
    })
  })

  describe('findStatement', () => {
    test('returns the statement without looking up comments or email', async () => {
      statementsClient.getStatementForReviewer.mockResolvedValue({ userId: 'USER_1', id: 2 } as ReviewerStatement)

      expect(await service.findStatement(2)).toEqual({ userId: 'USER_1', id: 2 })
      expect(statementsClient.getStatementForReviewer).toHaveBeenCalledWith(2)
      expect(manageUsersApiClient.getEmail).not.toHaveBeenCalled()
      expect(statementsClient.getAdditionalComments).not.toHaveBeenCalled()
    })

    test('returns undefined when there is no statement', async () => {
      statementsClient.getStatementForReviewer.mockResolvedValue(undefined)

      expect(await service.findStatement(2)).toBeUndefined()
    })
  })

  describe('getReport', () => {
    test('it should call query on db', async () => {
      incidentClient.getReportForReviewer.mockResolvedValue({ id: 2 } as Report)
      await service.getReport(1)
      expect(incidentClient.getReportForReviewer).toHaveBeenCalledTimes(1)
      expect(incidentClient.getReportForReviewer).toHaveBeenCalledWith(1)
    })

    test('report not present', async () => {
      incidentClient.getReportForReviewer.mockReturnValue(null)

      await expect(service.getReport(1)).rejects.toThrow("Report: '1' does not exist")
    })
  })

  describe('getPrisonerIdentifiers', () => {
    it('returns the prison number and booking for the report', async () => {
      incidentClient.getPrisonerIdentifiers.mockResolvedValue({ offenderNo: 'A1234AA', bookingId: 12345 })
      const result = await service.getPrisonerIdentifiers(1)
      expect(incidentClient.getPrisonerIdentifiers).toHaveBeenCalledWith(1)
      expect(result).toEqual({ offenderNo: 'A1234AA', bookingId: 12345 })
    })

    it('throws if the report does not exist', async () => {
      incidentClient.getPrisonerIdentifiers.mockResolvedValue(undefined)
      await expect(service.getPrisonerIdentifiers(1)).rejects.toThrow("Report: '1' does not exist")
    })
  })
  describe('getReportEdits', () => {
    test('it should call query on db', async () => {
      incidentClient.getReportEdits.mockResolvedValue([{ id: 1, reportId: 1 }] as ReportEdit[])
      await service.getReportEdits(1)
      expect(incidentClient.getReportEdits).toHaveBeenCalledTimes(1)
    })

    test('no edits present', async () => {
      incidentClient.getReportEdits.mockResolvedValue([] as ReportEdit[])
      const result = await service.getReportEdits(1)
      expect(result).toEqual([])
    })

    test('one edit present', async () => {
      const reportEdit = [
        {
          id: 1,
          editDate: new Date('2025-05-13 10:30:43.122'),
          editorUserId: 'TOM_ID',
          editorName: 'TOM',
          reportId: 1,
          changes: { pava: { oldValue: 'true', newValue: 'false' } },
          reason: 'chose wrong answer',
          reasonText: '',
          additionalComments: '',
          reportOwnerChanged: false,
        },
      ] as ReportEdit[]

      incidentClient.getReportEdits.mockResolvedValue(reportEdit)
      const result = await service.getReportEdits(1)
      expect(result).toEqual(reportEdit)
    })
  })

  describe('getIncompletedReports', () => {
    const reportSummary = (id: number): ReportSummary => ({
      id,
      bookingId: id + 1,
      reporterName: `reporter-${id}`,
      offenderNo: `offender-${id}`,
      incidentDate: new Date(id),
    })

    const incidentSummary = (id: number): IncidentSummary => ({
      id,
      bookingId: id + 1,
      incidentdate: new Date(id),
      staffMemberName: `reporter-${id}`,
      isOverdue: false,
      isRemovalRequested: false,
      offenderName: `Prisoner prisoner-${id}`,
      offenderNo: `offender-${id}`,
    })

    test('retrieve and include offender names', async () => {
      const query: ReportQuery = { prisonNumber: 'AA1234A' }

      incidentClient.getIncompleteReportsForReviewer.mockResolvedValue([reportSummary(1), reportSummary(2)])

      offenderService.getOffenderNames.mockResolvedValue({
        'offender-1': 'Prisoner prisoner-1',
        'offender-2': 'Prisoner prisoner-2',
      })

      const expected = new PageResponse(
        {
          min: 1,
          max: 2,
          page: 1,
          totalCount: 2,
          totalPages: 1,
          nextPage: null,
          previousPage: null,
        },
        [incidentSummary(1), incidentSummary(2)],
      )

      const result = await service.getIncompleteReports('userName', 'agency-1', query, 1)
      expect(result).toEqual(expected)
      expect(incidentClient.getIncompleteReportsForReviewer).toHaveBeenCalledWith('agency-1', query)
      expect(offenderService.getOffenderNames).toHaveBeenCalledWith('userName-system-token', [
        'offender-1',
        'offender-2',
      ])
    })

    test('it can filter on prisoner name, counting only the matches', async () => {
      const query: ReportQuery = { prisonerName: 'OnER-2' }

      incidentClient.getIncompleteReportsForReviewer.mockResolvedValue([reportSummary(1), reportSummary(2)])

      offenderService.getOffenderNames.mockResolvedValue({
        'offender-1': 'Prisoner prisoner-1',
        'offender-2': 'Prisoner prisoner-2',
      })

      const result = await service.getIncompleteReports('userName', 'agency-1', query, 1)
      expect(result).toEqual(
        new PageResponse(
          { min: 1, max: 1, page: 1, totalCount: 1, totalPages: 1, nextPage: null, previousPage: null },
          [incidentSummary(2)],
        ),
      )
      expect(incidentClient.getIncompleteReportsForReviewer).toHaveBeenCalledWith('agency-1', query)
    })

    test('it pages through the reports left after filtering on prisoner name', async () => {
      const ids = Array.from({ length: 50 }, (_, i) => i + 1)
      incidentClient.getIncompleteReportsForReviewer.mockResolvedValue(ids.map(reportSummary))
      offenderService.getOffenderNames.mockResolvedValue(
        Object.fromEntries(ids.map(id => [`offender-${id}`, id % 2 ? 'Smith, Norman' : 'Jones, June'])),
      )

      const result = await service.getIncompleteReports('userName', 'agency-1', { prisonerName: 'jones' }, 2)

      expect(result.metaData).toEqual({
        min: 21,
        max: 25,
        page: 2,
        totalCount: 25,
        totalPages: 2,
        nextPage: null,
        previousPage: 1,
      })
      expect(result.items.map(({ id }) => id)).toEqual([42, 44, 46, 48, 50])
    })
  })

  describe('getCompletedReports', () => {
    const reportSummary = (id: number): ReportSummary => ({
      id,
      bookingId: id + 1,
      reporterName: `reporter-${id}`,
      offenderNo: `offender-${id}`,
      incidentDate: new Date(id),
    })

    const incidentSummary = (id: number): IncidentSummary => ({
      id,
      bookingId: id + 1,
      incidentdate: new Date(id),
      staffMemberName: `reporter-${id}`,
      isOverdue: false,
      isRemovalRequested: false,
      offenderName: `Prisoner prisoner-${id}`,
      offenderNo: `offender-${id}`,
    })

    test('when not filtering on prisoner name', async () => {
      const query: ReportQuery = { prisonNumber: 'AA1234A' }

      incidentClient.getCompletedReportsForReviewer.mockResolvedValue(
        new PageResponse({ min: 1, max: 2, page: 1, totalCount: 2, totalPages: 1 }, [
          reportSummary(1),
          reportSummary(2),
        ]),
      )
      offenderService.getOffenderNames.mockResolvedValue({
        'offender-1': 'Prisoner prisoner-1',
        'offender-2': 'Prisoner prisoner-2',
      })

      const result = await service.getCompletedReports('userName', 'agency-1', query, 1)
      expect(result).toEqual(
        new PageResponse({ min: 1, max: 2, page: 1, totalCount: 2, totalPages: 1 }, [
          incidentSummary(1),
          incidentSummary(2),
        ]),
      )
      expect(incidentClient.getCompletedReportsForReviewer).toHaveBeenCalledWith('agency-1', query, 1)
      expect(offenderService.getOffenderNames).toHaveBeenCalledWith('userName-system-token', [
        'offender-1',
        'offender-2',
      ])
    })

    test('it can filter on prisoner name', async () => {
      const query = { prisonerName: 'OnER-2' }

      incidentClient.getAllCompletedReportsForReviewer.mockResolvedValue([reportSummary(1), reportSummary(2)])

      offenderService.getOffenderNames.mockResolvedValue({
        'offender-1': 'Prisoner prisoner-1',
        'offender-2': 'Prisoner prisoner-2',
      })

      const result = await service.getCompletedReports('userName', 'agency-1', query, 1)
      expect(result).toEqual(
        new PageResponse(
          { min: 1, max: 1, page: 1, totalCount: 1, totalPages: 1, nextPage: null, previousPage: null },
          [incidentSummary(2)],
        ),
      )
      expect(incidentClient.getAllCompletedReportsForReviewer).toHaveBeenCalledWith('agency-1', query)
      expect(offenderService.getOffenderNames).toHaveBeenCalledWith('userName-system-token', [
        'offender-1',
        'offender-2',
      ])
    })

    test('escapes regex characters when filtering by prisoner name', async () => {
      const query = { prisonerName: 'b.a[?d' }

      incidentClient.getAllCompletedReportsForReviewer.mockResolvedValue([reportSummary(1), reportSummary(2)])

      offenderService.getOffenderNames.mockResolvedValue({
        'offender-1': 'Prisoner prisoner-1',
        'offender-2': 'Prisoner prisoner-2',
      })

      const result = await service.getCompletedReports('userName', 'agency-1', query, 1)
      expect(result).toEqual(new PageResponse({ min: 0, max: 0, page: 1, totalCount: 0, totalPages: 0 }, []))
    })
  })
})
