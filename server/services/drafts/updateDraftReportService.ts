import * as R from 'ramda'
import type { LoggedInUser } from '../../@types/uof'

import logger from '../../../log'
import { DraftReportClient } from '../../data'
import ReportLogClient from '../../data/reportLogClient'
import { InTransaction } from '../../data/dataAccess/db'
import type OffenderService from '../offenderService'
import DraftNotCurrentError from './draftNotCurrentError'

const UNIQUE_VIOLATION = '23505'

export default class UpdateDraftReportService {
  constructor(
    private readonly draftReportClient: DraftReportClient,
    private readonly reportLogClient: ReportLogClient,
    private readonly inTransaction: InTransaction,
    private readonly offenderService: OffenderService,
  ) {}

  /**
   * Saves a section of the user's current draft for the prisoner, starting a report if there is none. If the ID of the
   * draft the form was opened for is given, it is only ever saved to that draft.
   */
  public async process(
    currentUser: LoggedInUser,
    prisonNumber: string,
    formName: string,
    updatedSection: unknown,
    incidentDate?: Date | null,
    draftId?: number,
  ): Promise<void> {
    return this.retryIfDraftStarted(currentUser, prisonNumber, () =>
      this.save(currentUser, prisonNumber, formName, updatedSection, incidentDate, draftId),
    )
  }

  /**
   * Two requests at once, such as a double click, can both find no draft and both start one. The database allows one
   * report in progress per user and prisoner, so the second fails; it is run again, and finds the draft the first made.
   */
  private async retryIfDraftStarted(
    currentUser: LoggedInUser,
    prisonNumber: string,
    change: () => Promise<void>,
  ): Promise<void> {
    try {
      return await change()
    } catch (error) {
      if (error?.code !== UNIQUE_VIOLATION) {
        throw error
      }
      logger.info(
        `Another request started a draft report for user: ${currentUser.username} for prisoner: ${prisonNumber}, saving to that one`,
      )
      return change()
    }
  }

  private async save(
    currentUser: LoggedInUser,
    prisonNumber: string,
    formName: string,
    updatedSection: unknown,
    incidentDate?: Date | null,
    draftId?: number,
  ): Promise<void> {
    const {
      id: formId,
      form: existingReport = {},
      locked,
    } = await this.draftReportClient.get(currentUser.username, prisonNumber)

    if (draftId && (formId !== draftId || locked)) {
      throw new DraftNotCurrentError(draftId)
    }

    if (locked) {
      // Only the incident details page starts a report. Saving it replaces the locked draft with a new report holding
      // just this section; startNewReport closes the locked draft in the same transaction. Any other section of a
      // locked draft is read only, so nothing is saved.
      if (formName !== 'incidentDetails') {
        logger.warn(
          `Ignored a change to ${formName} on locked draft report ${formId} for user: ${currentUser.username} for prisoner: ${prisonNumber}`,
        )
        return null
      }
      return this.startNewReport(prisonNumber, currentUser, incidentDate, { [formName]: updatedSection })
    }

    const updatedPayload = this.getUpdatedReport(existingReport, formName, updatedSection)

    if (updatedPayload || incidentDate) {
      return formId
        ? this.updateReport(formId, prisonNumber, currentUser, incidentDate, updatedPayload || null)
        : this.startNewReport(prisonNumber, currentUser, incidentDate, updatedPayload || {})
    }
    return null
  }

  private getUpdatedReport(
    existingReport: Record<string, unknown>,
    formName: string,
    updatedSection,
  ): Record<string, unknown> | false {
    const updatedFormObject = {
      ...existingReport,
      [formName]: updatedSection,
    }

    const payloadChanged = !R.equals(existingReport, updatedFormObject)
    return payloadChanged ? updatedFormObject : false
  }

  private async updateReport(
    formId: number,
    prisonNumber: string,
    currentUser: LoggedInUser,
    incidentDateValue,
    formValue,
  ): Promise<void> {
    const { username } = currentUser
    if (incidentDateValue || formValue) {
      if (!(await this.draftReportClient.update(formId, username, incidentDateValue, formValue))) {
        throw new DraftNotCurrentError(formId)
      }
      logger.info(`Updated report with id: ${formId} for user: ${username} for prisoner: ${prisonNumber}`)
    }
  }

  private async startNewReport(
    prisonNumber: string,
    currentUser: LoggedInUser,
    incidentDateValue,
    formObject,
    incidentAgencyId?: string,
  ): Promise<void> {
    const { username: userId, displayName: reporterName } = currentUser
    // The incident details page shows the prison saved here. For a restricted prisoner there is no agencyId, so it is
    // left empty and the user is asked which prison the incident happened in
    // The report keeps the prisoner's latest booking, which is still used to number a user's reports for a booking.
    const { offenderNo, agencyId, bookingId } = await this.offenderService.getOffenderDetails(prisonNumber, currentUser)

    return this.inTransaction(async client => {
      // A locked draft (past the submission window) would otherwise stay in progress alongside the new one
      const closedIds = await this.draftReportClient.closeLockedDrafts(userId, offenderNo, client)
      if (closedIds.length) {
        logger.info(
          `Closed locked draft report(s) ${closedIds.join(', ')} for user: ${userId} for prisoner: ${prisonNumber}`,
        )
      }

      const id = await this.draftReportClient.create(
        {
          userId,
          reporterName,
          bookingId: bookingId ?? -1, // the column's default, for a prisoner with no booking
          agencyId: incidentAgencyId ?? agencyId ?? null,
          offenderNo,
          incidentDate: incidentDateValue,
          formResponse: formObject,
        },
        client,
      )
      await this.reportLogClient.create(client, userId, id)

      logger.info(`Created new report with id: ${id} for user: ${userId} for prisoner: ${prisonNumber}`)
    })
  }

  /**
   * Sets the prison the incident happened in and clears the location, which is in the old prison. The other answers are
   * kept. If there is no draft, one is started with this prison.
   *
   * The draft is found once and only that draft is changed, so answers in one that replaces it cannot be lost.
   */
  public async changePrison(
    currentUser: LoggedInUser,
    prisonNumber: string,
    agencyId: string,
    draftId?: number,
  ): Promise<void> {
    return this.retryIfDraftStarted(currentUser, prisonNumber, () =>
      this.savePrison(currentUser, prisonNumber, agencyId, draftId),
    )
  }

  private async savePrison(
    currentUser: LoggedInUser,
    prisonNumber: string,
    agencyId: string,
    draftId?: number,
  ): Promise<void> {
    const { username } = currentUser
    const { id, locked } = await this.draftReportClient.get(username, prisonNumber)

    if (draftId && (id !== draftId || locked)) {
      throw new DraftNotCurrentError(draftId)
    }

    if (!id || locked) {
      await this.startNewReport(
        prisonNumber,
        currentUser,
        null,
        { incidentDetails: { incidentLocationId: null } },
        agencyId,
      )
      return
    }

    logger.info(`username: ${username} updating agencyId for prisoner: ${prisonNumber} to ${agencyId}`)
    if (!(await this.draftReportClient.updateAgencyId(agencyId, username, prisonNumber, id))) {
      throw new DraftNotCurrentError(id)
    }
  }
}
