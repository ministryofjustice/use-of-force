import StatementService from './statementService'
import { StatementStatus, ReportStatus } from '../config/types'
import IncidentClient from '../data/incidentClient'
import StatementsClient from '../data/statementsClient'
import ReportLogClient from '../data/reportLogClient'
import { PageResponse } from '../utils/page'
import { Statement, StatementUpdate } from '../data/statementsClientTypes'

jest.mock('../data/incidentClient')
jest.mock('../data/statementsClient')
jest.mock('../data/reportLogClient')

const incidentClient = new IncidentClient(null, null, null) as jest.Mocked<IncidentClient>
const statementsClient = new StatementsClient(jest.fn()) as jest.Mocked<StatementsClient>
const reportLogClient = new ReportLogClient() as jest.Mocked<ReportLogClient>

const client = 'client-1'
const inTransaction = fn => fn(client)

let service: StatementService

describe('statmentService', () => {
  beforeEach(() => {
    service = new StatementService(statementsClient, incidentClient, inTransaction, reportLogClient)
  })

  afterEach(() => {
    jest.resetAllMocks()
  })

  describe('markNoStatement', () => {
    beforeEach(() => {
      incidentClient.lockReportForStatusChange.mockResolvedValue(ReportStatus.SUBMITTED.value)
    })

    test('locks the report, records the reason and completes the report when nothing else is pending', async () => {
      statementsClient.markNoStatement.mockResolvedValue(true)
      statementsClient.getNumberOfPendingStatements.mockResolvedValue(0)

      await expect(service.markNoStatement('COORDINATOR', 1, 2, '  Left the service ')).resolves.toBe(true)

      expect(incidentClient.lockReportForStatusChange).toHaveBeenCalledWith(1, client)
      expect(statementsClient.markNoStatement).toHaveBeenCalledWith(2, 1, 'Left the service', 'COORDINATOR', client)
      expect(reportLogClient.insert).toHaveBeenCalledWith(client, 'COORDINATOR', 1, 'NO_STATEMENT_RECORDED', {
        statementId: 2,
        reason: 'Left the service',
      })
      expect(incidentClient.changeStatus).toHaveBeenCalledWith(
        1,
        'COORDINATOR',
        ReportStatus.SUBMITTED,
        ReportStatus.COMPLETE,
        client,
      )
    })

    test('leaves the report open while other statements are pending', async () => {
      statementsClient.markNoStatement.mockResolvedValue(true)
      statementsClient.getNumberOfPendingStatements.mockResolvedValue(1)

      await service.markNoStatement('COORDINATOR', 1, 2, 'Left the service')

      expect(reportLogClient.insert).toHaveBeenCalled()
      expect(incidentClient.changeStatus).not.toHaveBeenCalled()
    })

    test.each(['', '   ', undefined])('refuses an empty reason (%p) without touching the database', async reason => {
      await expect(service.markNoStatement('COORDINATOR', 1, 2, reason)).rejects.toThrow('A reason is required')

      expect(incidentClient.lockReportForStatusChange).not.toHaveBeenCalled()
      expect(statementsClient.markNoStatement).not.toHaveBeenCalled()
    })

    test('refuses a report that does not exist', async () => {
      incidentClient.lockReportForStatusChange.mockResolvedValue(undefined)

      await expect(service.markNoStatement('COORDINATOR', 1, 2, 'Left the service')).rejects.toThrow(
        "Report: '1' does not exist",
      )
      expect(statementsClient.markNoStatement).not.toHaveBeenCalled()
    })

    test('returns false for a statement that is not pending, changing nothing else', async () => {
      statementsClient.markNoStatement.mockResolvedValue(false)

      await expect(service.markNoStatement('COORDINATOR', 1, 2, 'Left the service')).resolves.toBe(false)

      expect(reportLogClient.insert).not.toHaveBeenCalled()
      expect(incidentClient.changeStatus).not.toHaveBeenCalled()
    })
  })

  describe('undoNoStatement', () => {
    test('locks the report, reopens the statement and moves a completed report back to not completed', async () => {
      incidentClient.lockReportForStatusChange.mockResolvedValue(ReportStatus.COMPLETE.value)
      statementsClient.undoNoStatement.mockResolvedValue(true)

      await expect(service.undoNoStatement('COORDINATOR', 1, 2)).resolves.toBe(true)

      expect(incidentClient.lockReportForStatusChange).toHaveBeenCalledWith(1, client)
      expect(statementsClient.undoNoStatement).toHaveBeenCalledWith(2, 1, client)
      expect(reportLogClient.insert).toHaveBeenCalledWith(client, 'COORDINATOR', 1, 'NO_STATEMENT_UNDONE', {
        statementId: 2,
      })
      expect(incidentClient.changeStatus).toHaveBeenCalledWith(
        1,
        'COORDINATOR',
        ReportStatus.COMPLETE,
        ReportStatus.SUBMITTED,
        client,
      )
    })

    test('leaves a report that is still not completed as it is', async () => {
      incidentClient.lockReportForStatusChange.mockResolvedValue(ReportStatus.SUBMITTED.value)
      statementsClient.undoNoStatement.mockResolvedValue(true)

      await service.undoNoStatement('COORDINATOR', 1, 2)

      expect(reportLogClient.insert).toHaveBeenCalled()
      expect(incidentClient.changeStatus).not.toHaveBeenCalled()
    })

    test('returns false for a statement that is not marked as no statement', async () => {
      incidentClient.lockReportForStatusChange.mockResolvedValue(ReportStatus.COMPLETE.value)
      statementsClient.undoNoStatement.mockResolvedValue(false)

      await expect(service.undoNoStatement('COORDINATOR', 1, 2)).resolves.toBe(false)
      expect(reportLogClient.insert).not.toHaveBeenCalled()
      expect(incidentClient.changeStatus).not.toHaveBeenCalled()
    })

    test('refuses a report that does not exist', async () => {
      incidentClient.lockReportForStatusChange.mockResolvedValue(undefined)

      await expect(service.undoNoStatement('COORDINATOR', 1, 2)).rejects.toThrow("Report: '1' does not exist")
      expect(statementsClient.undoNoStatement).not.toHaveBeenCalled()
    })
  })

  describe('saveAdditionalComment', () => {
    test('save a new comment', async () => {
      await service.saveAdditionalComment(50, 'A new comment')
      expect(statementsClient.saveAdditionalComment).toHaveBeenCalledWith(50, 'A new comment')
    })
  })

  describe('getStatements', () => {
    test('retrieve  details', async () => {
      const statement = {
        id: 1,
        reporterName: 'BOB',
        inProgress: false,
        isOverdue: false,
        isRemovalRequested: false,
        name: 'bob',
        status: StatementStatus.PENDING.value,
        incidentDate: new Date(),
        offenderNo: 'AA1234A',
      }

      const pageResponse = new PageResponse({ min: 0, max: 1, totalCount: 1, totalPages: 1, page: 1 }, [statement])

      statementsClient.getStatements.mockResolvedValue(pageResponse)

      const output = await service.getStatements('user1', 1)

      expect(output).toEqual(pageResponse)
      expect(statementsClient.getStatements).toHaveBeenCalledWith('user1', 1)
    })
  })

  describe('getStatementForUser', () => {
    test('retrieve details when user is involved', async () => {
      const date = new Date('2019-03-05 01:03:28')

      const statement = {
        id: 1,
        bookingId: 12,
        offenderNo: 'A1234AA',
        incidentDate: date,
        lastTrainingMonth: 1,
        lastTrainingYear: 2009,
        jobStartYear: 2012,
        statement: 'My statement',
        submittedDate: date,
        name: 'bob',
        reporterName: 'BOB',
      }

      const comment = 'Some additional text'
      statementsClient.getStatementForUser.mockResolvedValue(statement)
      statementsClient.getAdditionalComments.mockResolvedValue([
        {
          additionalComment: comment,
          dateSubmitted: date,
        },
      ])

      const output = await service.getStatementForUser('BOB', 1, StatementStatus.PENDING)

      expect(output).toEqual({
        ...statement,
        additionalComments: [
          {
            additionalComment: comment,
            dateSubmitted: date,
          },
        ],
      })

      expect(statementsClient.getStatementForUser).toHaveBeenCalledWith('BOB', 1, StatementStatus.PENDING)
    })

    test('retrieve details when statement is not present', async () => {
      statementsClient.getStatementForUser.mockReturnValue(undefined)

      await expect(service.getStatementForUser('BOB', 1, StatementStatus.PENDING)).rejects.toThrow(
        new Error("Report: '1' does not exist"),
      )

      expect(statementsClient.getStatementForUser).toHaveBeenCalledWith('BOB', 1, StatementStatus.PENDING)
    })
  })

  test('findPendingStatement only looks for a pending statement', async () => {
    statementsClient.getStatementForUser.mockResolvedValue(undefined)

    await expect(service.findPendingStatement('BOB', 1)).resolves.toBeUndefined()

    expect(statementsClient.getStatementForUser).toHaveBeenCalledWith('BOB', 1, StatementStatus.PENDING)
  })

  describe('getReasonNotPending', () => {
    test.each([
      ['submitted', { status: 'SUBMITTED', isDeleted: false }, 'SUBMITTED'],
      ['marked as not needed', { status: 'NIL', isDeleted: false }, 'NOT_NEEDED'],
      ['pending when it was deleted', { status: 'PENDING', isDeleted: true }, 'NOT_NEEDED'],
      ['submitted, then deleted', { status: 'SUBMITTED', isDeleted: true }, 'NOT_NEEDED'],
      ['never on the report', undefined, 'NOT_FOUND'],
    ])('%s', async (_, state, expected) => {
      statementsClient.getStatementState.mockResolvedValue(state)

      await expect(service.getReasonNotPending('BOB', 1)).resolves.toEqual(expected)

      expect(statementsClient.getStatementState).toHaveBeenCalledWith('BOB', 1)
    })
  })

  test('should call save', async () => {
    const statement = {} as StatementUpdate
    statementsClient.saveStatement.mockResolvedValue(true)

    await expect(service.save('user1', 1, statement)).resolves.toBe(true)

    expect(statementsClient.saveStatement).toHaveBeenCalledTimes(1)
    expect(statementsClient.saveStatement).toHaveBeenCalledWith('user1', 1, statement)
  })

  describe('submitStatement', () => {
    beforeEach(() => {
      statementsClient.submitStatement.mockResolvedValue(true)
    })

    test('locks the report before changing the statement', async () => {
      await expect(service.submitStatement('user1', 1)).resolves.toBe(true)

      expect(incidentClient.lockReportForStatusChange).toHaveBeenCalledWith(1, client)
      expect(incidentClient.lockReportForStatusChange.mock.invocationCallOrder[0]).toBeLessThan(
        statementsClient.submitStatement.mock.invocationCallOrder[0],
      )
    })

    test('does not complete the report when the statement was no longer pending', async () => {
      statementsClient.submitStatement.mockResolvedValue(false)
      statementsClient.getNumberOfPendingStatements.mockResolvedValue(0)

      await expect(service.submitStatement('user1', 1)).resolves.toBe(false)

      expect(incidentClient.changeStatus).not.toHaveBeenCalled()
    })

    test('does not mark report as complete if still pending statements', async () => {
      statementsClient.getNumberOfPendingStatements.mockResolvedValue(1)
      await service.submitStatement('user1', 1)

      expect(statementsClient.submitStatement).toHaveBeenCalledTimes(1)
      expect(statementsClient.submitStatement).toHaveBeenCalledWith('user1', 1, client)
      expect(incidentClient.changeStatus).not.toHaveBeenCalled()
    })

    test('marks report as complete if no pending statements', async () => {
      statementsClient.getNumberOfPendingStatements.mockResolvedValue(0)

      await service.submitStatement('user1', 1)

      expect(statementsClient.submitStatement).toHaveBeenCalledTimes(1)
      expect(statementsClient.submitStatement).toHaveBeenCalledWith('user1', 1, client)

      expect(incidentClient.changeStatus).toHaveBeenCalledWith(
        1,
        'user1',
        ReportStatus.SUBMITTED,
        ReportStatus.COMPLETE,
        client,
      )
    })
  })

  describe('validateSavedStatement', () => {
    test('valid statement', async () => {
      const date = new Date()
      statementsClient.getStatementForUser.mockResolvedValue({
        id: 1223,
        bookingId: 19,
        offenderNo: 'A1234AA',
        incidentDate: date,
        lastTrainingMonth: 1,
        lastTrainingYear: 2000,
        jobStartYear: 1998,
        statement: 'A statement',
        submittedDate: date,
        name: 'bob',
        reporterName: 'BOB',
      })

      const errors = await service.validateSavedStatement('user-1', 1)
      expect(errors).toEqual([])
    })

    test('statement that is no longer pending', async () => {
      statementsClient.getStatementForUser.mockResolvedValue(undefined)

      await expect(service.validateSavedStatement('user-1', 1)).resolves.toBeUndefined()
      expect(statementsClient.getStatementForUser).toHaveBeenCalledWith('user-1', 1, StatementStatus.PENDING)
    })

    test('invalid statement', async () => {
      statementsClient.getStatementForUser.mockResolvedValue({} as Statement)

      const errors = await service.validateSavedStatement('user-1', 1)
      expect(errors.map(error => error.href)).toEqual(
        expect.arrayContaining(['#lastTrainingYear', '#jobStartYear', '#statement']),
      )
    })
  })

  describe('requestStatementRemoval', () => {
    test('request statement removal', async () => {
      await service.requestStatementRemoval(1, 'request reason')
      expect(statementsClient.requestStatementRemoval).toHaveBeenCalledWith(1, 'request reason')
    })
  })

  describe('refuseRequest', () => {
    test('calls statment client correctly', async () => {
      const date = new Date()
      statementsClient.getStatementForReviewer.mockResolvedValue({
        id: 1,
        bookingId: 19,
        offenderNo: 'A1234AA',
        reportId: 1223,
        userId: 'user1',
        isOverdue: false,
        isSubmitted: false,
        isNoStatement: false,
        isRemovalRequested: true,
        incidentDate: date,
        lastTrainingMonth: 1,
        lastTrainingYear: 2000,
        jobStartYear: 1998,
        statement: 'A statement',
        submittedDate: date,
        name: 'bob',
      })

      await service.refuseRequest(1)
      expect(statementsClient.refuseStatementRemoval).toHaveBeenCalledWith(1)
    })
  })
})
