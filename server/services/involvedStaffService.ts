import moment from 'moment'
import logger from '../../log'
import { ReportStatus } from '../config/types'
import type { IncidentClient, StatementsClient } from '../data'
import type { InTransaction } from '../data/dataAccess/db'
import UserService from './userService'
import { InvolvedStaff } from '../data/incidentClientTypes'
import { RemovalRequest } from '../data/statementsClientTypes'
import type { FuzzySearchFoundUserResponse } from '../@types/uof'
import ManageUsersApiClient from '../data/manageUsersApiClient'

export enum AddStaffResult {
  SUCCESS = 'success',
  SUCCESS_UNVERIFIED = 'unverified',
  MISSING = 'missing',
  ALREADY_EXISTS = 'already-exists',
}

export class InvolvedStaffService {
  constructor(
    private readonly incidentClient: IncidentClient,
    private readonly statementsClient: StatementsClient,
    private readonly userService: UserService,
    private readonly inTransaction: InTransaction,
    private readonly notificationService,
    private readonly manageUsersClient: ManageUsersApiClient,
  ) {}

  public getInvolvedStaff(reportId: number): Promise<InvolvedStaff[]> {
    return this.incidentClient.getInvolvedStaff(reportId)
  }

  public async getInvolvedStaffRemovalRequest(statementId: number): Promise<RemovalRequest> {
    const removalRequest = await this.statementsClient.getRemovalRequest(statementId)
    return removalRequest
  }

  public async loadInvolvedStaff(reportId: number, statementId: number): Promise<InvolvedStaff> {
    const involvedStaff = await this.incidentClient.getInvolvedStaff(reportId)
    const found = involvedStaff.find(staff => staff.statementId === statementId)
    if (!found) {
      throw new Error(`Staff with id: ${statementId}, does not exist on report: '${reportId}'`)
    }
    return found
  }

  public async loadInvolvedStaffByUsername(reportId: number, username: string): Promise<InvolvedStaff> {
    const involvedStaff = await this.incidentClient.getInvolvedStaff(reportId)
    const found = involvedStaff.find(staff => staff.userId === username)
    if (!found) {
      throw new Error(`Staff with username: ${username}, does not exist on report: '${reportId}'`)
    }
    return found
  }

  /**
   * Adds a pending statement for the person, reopening the report if it was complete. Any edit history entry given is
   * saved in the same transaction, and only if the person was added.
   */
  public async addInvolvedStaff(
    token: string,
    reportId: number,
    username: string,
    edits?: Parameters<IncidentClient['insertReportEdit']>[0],
  ): Promise<AddStaffResult> {
    logger.info(`Adding involved staff with username: ${username} to report: '${reportId}'`)

    const foundUser = await this.userService.getUser(token, username)

    if (!foundUser.exists) {
      return AddStaffResult.MISSING
    }

    logger.info(`found staff: '${foundUser}'`)

    const report = await this.incidentClient.getReportForReviewer(reportId)
    if (!report) {
      throw new Error(`Report: '${reportId}' does not exist`)
    }

    return this.inTransaction(async client => {
      // The status may have changed since the report was read, so use the one held under the lock.
      const reportStatus = await this.incidentClient.lockReportForStatusChange(reportId, client)
      if (!reportStatus) {
        throw new Error(`Report: '${reportId}' does not exist`)
      }
      if (await this.statementsClient.isStatementPresentForUser(reportId, foundUser.username, client)) {
        return AddStaffResult.ALREADY_EXISTS
      }
      await this.statementsClient.createStatements(
        reportId,
        null,
        moment(report.submittedDate).add(3, 'day').toDate(),
        [foundUser],
        client,
      )

      if (reportStatus === ReportStatus.COMPLETE.value) {
        logger.info(`There are now pending statements on : ${reportId}, moving from 'COMPLETE' to 'SUBMITTED'`)
        // TODO provide real username
        await this.incidentClient.changeStatus(
          reportId,
          'SYSTEM',
          ReportStatus.COMPLETE,
          ReportStatus.SUBMITTED,
          client,
        )
      }
      if (edits) {
        await this.updateReportEditWithInvolvedStaff(edits, client)
      }
      return foundUser.verified ? AddStaffResult.SUCCESS : AddStaffResult.SUCCESS_UNVERIFIED
    })
  }

  public async removeInvolvedStaff(reportId: number, statementId: number): Promise<void> {
    logger.info(`Removing statement: ${statementId} from report: ${reportId}`)

    const involvedStaff = await this.statementsClient.getInvolvedStaffToRemove(statementId)

    await this.inTransaction(async client => {
      await this.incidentClient.lockReportForStatusChange(reportId, client)
      const pendingStatementBeforeDeletion = await this.statementsClient.getNumberOfPendingStatements(reportId, client)

      await this.statementsClient.deleteStatement({
        statementId,
        query: client,
      })

      if (pendingStatementBeforeDeletion !== 0) {
        const pendingStatementCount = await this.statementsClient.getNumberOfPendingStatements(reportId, client)

        if (pendingStatementCount === 0) {
          // TODO provide real username
          logger.info(`All statements complete on : ${reportId}, marking as complete`)
          await this.incidentClient.changeStatus(
            reportId,
            'SYSTEM',
            ReportStatus.SUBMITTED,
            ReportStatus.COMPLETE,
            client,
          )
        }
      }
    })

    const { submittedDate, email, name: involvedName } = involvedStaff
    const incidentDate = moment(involvedStaff.incidentDate).toDate()
    const context = { reportId, statementId }

    await this.notificationService.sendInvolvedStaffRemovedFromReport(
      email,
      { involvedName, incidentDate, submittedDate },
      context,
    )
  }

  public async removeInvolvedStaffFromReport(
    username: string,
    reportId: number,
    statementId: number,
    displayName: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pageInput: any,
  ): Promise<void> {
    logger.info(`Removing statement: ${statementId} from report: ${reportId}`)

    // Normalize involvedStaff to an array of objects
    const involvedStaffRaw = await this.statementsClient.getInvolvedStaffToRemove(statementId)

    // if ! an Array wrap the Object in an array
    const involvedStaff = Array.isArray(involvedStaffRaw) ? involvedStaffRaw : [involvedStaffRaw]

    // Get current involved staff
    const oldValueRaw = await this.getInvolvedStaff(reportId)
    const oldValue = Array.isArray(oldValueRaw) ? oldValueRaw : [oldValueRaw]

    // Build oldValue string for audit
    const parsedOldValue = oldValue.map(staff => `${staff.name} (${staff.userId})`).join(', ')

    // Filter out staff where BOTH email and userId match
    const filteredStaff = oldValue.filter(
      staff => !involvedStaff.some(remove => remove.email === staff.email && remove.userId === staff.userId),
    )

    const newValue = filteredStaff.map(staff => `${staff.name} (${staff.userId})`).join(', ')

    const edits = {
      username,
      displayName,
      reportId,
      changes: {
        involvedStaff: {
          oldValue: parsedOldValue,
          newValue,
          question: 'Staff involved',
        },
      },
      reason: pageInput.reason,
      reasonText: pageInput.reason === 'anotherReasonForEdit' ? pageInput.reasonText : '',
      reasonAdditionalInfo: pageInput.reasonAdditionalInfo,
      reportOwnerChanged: false,
    }

    await this.inTransaction(async client => {
      await this.incidentClient.lockReportForStatusChange(reportId, client)
      const pendingStatementBeforeDeletion = await this.statementsClient.getNumberOfPendingStatements(reportId, client)

      await this.statementsClient.deleteStatement({ statementId, query: client })

      if (pendingStatementBeforeDeletion !== 0) {
        const pendingStatementCount = await this.statementsClient.getNumberOfPendingStatements(reportId, client)

        if (pendingStatementCount === 0) {
          logger.info(`All statements complete on : ${reportId}, marking as complete`)
          await this.incidentClient.changeStatus(
            reportId,
            'SYSTEM',
            ReportStatus.SUBMITTED,
            ReportStatus.COMPLETE,
            client,
          )
        }
      }

      await this.updateReportEditWithInvolvedStaff(edits, client)
    })

    // Notification (assuming single removal)
    const { submittedDate, email, name: involvedName, incidentDate } = involvedStaff[0]
    const context = { reportId, statementId }

    await this.notificationService.sendInvolvedStaffRemovedFromReport(
      email,
      { involvedName, incidentDate: moment(incidentDate).toDate(), submittedDate },
      context,
    )
  }

  public async updateReportEditWithInvolvedStaff(edits, query): Promise<void> {
    return this.incidentClient.insertReportEdit(edits, query)
  }

  public async findInvolvedStaffFuzzySearch(
    token: string,
    reportId: number,
    value: string,
    page: number,
  ): Promise<FuzzySearchFoundUserResponse> {
    logger.info(`Fuzzy searching for involved staff with value: ${value} on report: '${reportId}'`)

    return this.userService.findUsersFuzzySearch(token, value, page)
  }

  public async updateWithNewInvolvedStaff(
    token: string,
    reportId: number,
    username: string,
    displayName: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pageInput: any,
  ): Promise<AddStaffResult> {
    logger.info(`Updating involved staff with username: ${username} on report: '${reportId}'`)

    const oldValue = await this.getInvolvedStaff(reportId)

    const parsedOldValue = oldValue.map(staff => `${staff.name} (${staff.userId})`).join(', ')

    const { name } = await this.manageUsersClient.getUser(username, token)

    const newValue = `${parsedOldValue}, ${name} (${username})`

    const edits = {
      username,
      displayName,
      reportId,
      changes: {
        involvedStaff: {
          // need key adding in other file - which file?
          oldValue: parsedOldValue,
          newValue,
          question: 'Staff involved',
        },
      },
      reason: pageInput.reason,
      reasonText: pageInput.reason === 'anotherReasonForEdit' ? pageInput.reasonText : '',
      reasonAdditionalInfo: pageInput.reasonAdditionalInfo,
      reportOwnerChanged: false,
    }

    return this.addInvolvedStaff(token, reportId, username, edits)
  }
}
