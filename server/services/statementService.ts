import logger from '../../log'
import { StatementStatus, ReportStatus, LabelledValue } from '../config/types'
import statementConfig from '../config/forms/statementForm'
import { processInput } from './validation'
import type { InTransaction } from '../data/dataAccess/db'
import type { StatementsClient, IncidentClient } from '../data'
import type ReportLogClient from '../data/reportLogClient'
import { PageResponse } from '../utils/page'
import { StatementWithComments, StatementSummary } from './statementServiceTypes'
import { StatementUpdate } from '../data/statementsClientTypes'

type Error = { href: string; text: string }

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

  async validateSavedStatement(username: string, reportId: number): Promise<Error[]> {
    const statement = await this.getStatementForUser(username, reportId, StatementStatus.PENDING)

    const result = processInput({ validationSpec: statementConfig.complete, input: statement })
    return result.errors || []
  }

  async save(userId: string, reportId: number, statement: StatementUpdate): Promise<void> {
    logger.info(`Saving statement for user: ${userId} and report: ${reportId}`)
    await this.statementsClient.saveStatement(userId, reportId, statement)
  }

  async submitStatement(userId: string, reportId: number): Promise<void> {
    logger.info(`Submitting statement for user: ${userId} and report: ${reportId}`)

    await this.inTransaction(async client => {
      await this.statementsClient.submitStatement(userId, reportId, client)

      const pendingStatementCount = await this.statementsClient.getNumberOfPendingStatements(reportId, client)

      if (pendingStatementCount === 0) {
        logger.info(`All statements complete on : ${reportId}, marking as complete`)
        await this.incidentClient.changeStatus(reportId, userId, ReportStatus.SUBMITTED, ReportStatus.COMPLETE, client)
      }
    })
  }

  /**
   * A coordinator records that a pending statement will not be given (IR-2145), for example because the
   * officer has left the service. The report completes once no statement is pending. Allowed at any time
   * after submission, including after the 13-week editing limit, which is when it is most needed.
   * Any open removal request on the statement is closed, as the coordinator has now decided it.
   */
  async markNoStatement(username: string, reportId: number, statementId: number, reason: string): Promise<void> {
    if (!reason?.trim()) {
      throw new Error('A reason is required to record that a statement will not be given')
    }
    logger.info(`Recording no statement for statement: ${statementId} on report: ${reportId}`)

    await this.inTransaction(async client => {
      // Serialises with undoNoStatement on the same report, so the report status and the pending count agree.
      const reportStatus = await this.incidentClient.lockReportForStatusChange(reportId, client)
      if (!reportStatus) {
        throw new Error(`Report: '${reportId}' does not exist`)
      }
      const marked = await this.statementsClient.markNoStatement(statementId, reportId, reason.trim(), username, client)
      if (!marked) {
        throw new Error(`Statement: '${statementId}' on report: '${reportId}' is not pending`)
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
    })
  }

  /**
   * Undoes markNoStatement: the statement is pending again, so the officer can submit it, and a
   * completed report moves back to not completed.
   */
  async undoNoStatement(username: string, reportId: number, statementId: number): Promise<void> {
    logger.info(`Undoing no statement for statement: ${statementId} on report: ${reportId}`)

    await this.inTransaction(async client => {
      const reportStatus = await this.incidentClient.lockReportForStatusChange(reportId, client)
      if (!reportStatus) {
        throw new Error(`Report: '${reportId}' does not exist`)
      }
      const reopened = await this.statementsClient.undoNoStatement(statementId, reportId, client)
      if (!reopened) {
        throw new Error(`Statement: '${statementId}' on report: '${reportId}' is not marked as no statement`)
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
    })
  }

  async saveAdditionalComment(statementId: number, additionalComment: string): Promise<void> {
    logger.info(`Saving additional comment for statement with id: ${statementId}`)
    await this.statementsClient.saveAdditionalComment(statementId, additionalComment)
  }

  async requestStatementRemoval(statementId: number, reason: string): Promise<void> {
    logger.info(`Requesting removal from statement with id: ${statementId}`)
    await this.statementsClient.requestStatementRemoval(statementId, reason)
  }

  async refuseRequest(statementId: number): Promise<void> {
    logger.info(`Removal request refused for statement with id: ${statementId}`)
    await this.statementsClient.refuseStatementRemoval(statementId)
  }
}
