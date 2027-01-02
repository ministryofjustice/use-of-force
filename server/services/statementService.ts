import logger from '../../log'
import { StatementStatus, ReportStatus, LabelledValue } from '../config/types'
import statementConfig from '../config/forms/statementForm'
import { processInput } from './validation'
import type { InTransaction } from '../data/dataAccess/db'
import type { StatementsClient, IncidentClient } from '../data'
import type ReportLogClient from '../data/reportLogClient'
import { PageResponse } from '../utils/page'
import { StatementWithComments, StatementSummary } from './statementServiceTypes'
import { Statement, StatementUpdate } from '../data/statementsClientTypes'

type Error = { href: string; text: string }

/**
 * SUBMITTED: it has been sent. NOT_NEEDED: a coordinator recorded that it will not be given, or removed the user from
 * the report, or the report was deleted. NOT_FOUND: the user never had a statement on the report.
 */
export type NotPendingReason = 'SUBMITTED' | 'NOT_NEEDED' | 'NOT_FOUND'

export default class StatementService {
  constructor(
    private readonly statementsClient: StatementsClient,
    private readonly incidentClient: IncidentClient,
    private readonly inTransaction: InTransaction,
    private readonly reportLogClient: ReportLogClient,
  ) {}

  getStatements(userId: string, page: number): Promise<PageResponse<StatementSummary>> {
    return this.statementsClient.getStatements(userId, page)
  }

  async getStatementForUser(userId: string, reportId: number, status: LabelledValue): Promise<StatementWithComments> {
    const statement = await this.statementsClient.getStatementForUser(userId, reportId, status)
    if (!statement) {
      throw new Error(`Report: '${reportId}' does not exist`)
    }
    const additionalComments = await this.statementsClient.getAdditionalComments(statement.id)
    return { additionalComments, ...statement }
  }

  /** Returns undefined if the user has no pending statement on the report. */
  async findPendingStatement(userId: string, reportId: number): Promise<Statement | undefined> {
    return this.statementsClient.getStatementForUser(userId, reportId, StatementStatus.PENDING)
  }

  /** Says why the user has no pending statement on the report. */
  async getReasonNotPending(userId: string, reportId: number): Promise<NotPendingReason> {
    const state = await this.statementsClient.getStatementState(userId, reportId)
    if (!state) return 'NOT_FOUND'
    return !state.isDeleted && state.status === StatementStatus.SUBMITTED.value ? 'SUBMITTED' : 'NOT_NEEDED'
  }

  /** Returns undefined if the statement is no longer pending, so there is nothing to check. */
  async validateSavedStatement(username: string, reportId: number): Promise<Error[] | undefined> {
    const statement = await this.statementsClient.getStatementForUser(username, reportId, StatementStatus.PENDING)
    if (!statement) return undefined

    const result = processInput({ validationSpec: statementConfig.complete, input: statement })
    return result.errors || []
  }

  /** Returns false, having saved nothing, if the statement is no longer pending. */
  async save(userId: string, reportId: number, statement: StatementUpdate): Promise<boolean> {
    logger.info(`Saving statement for user: ${userId} and report: ${reportId}`)
    return this.statementsClient.saveStatement(userId, reportId, statement)
  }

  /** Returns false, having submitted nothing, if the statement is no longer pending. */
  async submitStatement(userId: string, reportId: number): Promise<boolean> {
    logger.info(`Submitting statement for user: ${userId} and report: ${reportId}`)

    return this.inTransaction(async client => {
      // Every change to which statements are pending takes this lock, so the count and the report status agree.
      await this.incidentClient.lockReportForStatusChange(reportId, client)
      const submitted = await this.statementsClient.submitStatement(userId, reportId, client)
      if (!submitted) {
        logger.info(`Statement for user: ${userId} and report: ${reportId} is no longer pending, nothing submitted`)
        return false
      }

      const pendingStatementCount = await this.statementsClient.getNumberOfPendingStatements(reportId, client)

      if (pendingStatementCount === 0) {
        logger.info(`All statements complete on : ${reportId}, marking as complete`)
        await this.incidentClient.changeStatus(reportId, userId, ReportStatus.SUBMITTED, ReportStatus.COMPLETE, client)
      }
      return true
    })
  }

  /**
   * A coordinator records that a pending statement will not be given (IR-2145), for example because the
   * officer has left the service. The report completes once no statement is pending. Allowed at any time
   * after submission, including after the 13-week editing limit, which is when it is most needed.
   * Any open removal request on the statement is closed, as the coordinator has now decided it.
   * Returns false, having changed nothing, if the statement is no longer pending.
   */
  async markNoStatement(username: string, reportId: number, statementId: number, reason: string): Promise<boolean> {
    if (!reason?.trim()) {
      throw new Error('A reason is required to record that a statement will not be given')
    }
    logger.info(`Recording no statement for statement: ${statementId} on report: ${reportId}`)

    return this.inTransaction(async client => {
      const reportStatus = await this.incidentClient.lockReportForStatusChange(reportId, client)
      if (!reportStatus) {
        throw new Error(`Report: '${reportId}' does not exist`)
      }
      const marked = await this.statementsClient.markNoStatement(statementId, reportId, reason.trim(), username, client)
      if (!marked) {
        logger.info(`Statement: ${statementId} on report: ${reportId} is no longer pending, nothing recorded`)
        return false
      }
      await this.reportLogClient.insert(client, username, reportId, 'NO_STATEMENT_RECORDED', {
        statementId,
        reason: reason.trim(),
      })

      const pendingStatementCount = await this.statementsClient.getNumberOfPendingStatements(reportId, client)
      if (pendingStatementCount === 0 && reportStatus === ReportStatus.SUBMITTED.value) {
        logger.info(`No statements pending on : ${reportId}, marking as complete`)
        await this.incidentClient.changeStatus(
          reportId,
          username,
          ReportStatus.SUBMITTED,
          ReportStatus.COMPLETE,
          client,
        )
      }
      return true
    })
  }

  /**
   * Undoes markNoStatement: the statement is pending again, so the officer can submit it, and a
   * completed report moves back to not completed.
   * Returns false, having changed nothing, if the statement is no longer marked as no statement.
   */
  async undoNoStatement(username: string, reportId: number, statementId: number): Promise<boolean> {
    logger.info(`Undoing no statement for statement: ${statementId} on report: ${reportId}`)

    return this.inTransaction(async client => {
      const reportStatus = await this.incidentClient.lockReportForStatusChange(reportId, client)
      if (!reportStatus) {
        throw new Error(`Report: '${reportId}' does not exist`)
      }
      const reopened = await this.statementsClient.undoNoStatement(statementId, reportId, client)
      if (!reopened) {
        logger.info(`Statement: ${statementId} on report: ${reportId} is not marked as no statement, nothing undone`)
        return false
      }
      await this.reportLogClient.insert(client, username, reportId, 'NO_STATEMENT_UNDONE', { statementId })

      if (reportStatus === ReportStatus.COMPLETE.value) {
        logger.info(`There are now pending statements on : ${reportId}, moving from 'COMPLETE' to 'SUBMITTED'`)
        await this.incidentClient.changeStatus(
          reportId,
          username,
          ReportStatus.COMPLETE,
          ReportStatus.SUBMITTED,
          client,
        )
      }
      return true
    })
  }

  async saveAdditionalComment(statementId: number, additionalComment: string): Promise<void> {
    logger.info(`Saving additional comment for statement with id: ${statementId}`)
    await this.statementsClient.saveAdditionalComment(statementId, additionalComment)
  }

  /** Returns false, having recorded nothing, if the statement is no longer pending. */
  async requestStatementRemoval(statementId: number, reason: string): Promise<boolean> {
    logger.info(`Requesting removal from statement with id: ${statementId}`)
    return this.statementsClient.requestStatementRemoval(statementId, reason)
  }

  async refuseRequest(statementId: number): Promise<void> {
    logger.info(`Removal request refused for statement with id: ${statementId}`)
    await this.statementsClient.refuseStatementRemoval(statementId)
  }
}
