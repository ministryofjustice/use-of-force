import moment, { Moment } from 'moment'
import { addWeeks, endOfDay, isWithinInterval, startOfDay, subDays } from 'date-fns'
import config from '../../config'
import type { DraftReportClient } from '../../data'
import type SubmitDraftReportService from './submitDraftReportService'
import type { FoundUserResult, LoggedInUser } from '../../@types/uof'
import type UserService from '../userService'
import type { DraftReport, NoDraftReport, DuplicateReport } from '../../data/draftReportClientTypes'
import { check as getReportStatus, isReportComplete } from './reportStatusChecker'
import UpdateDraftReportService from './updateDraftReportService'
import DraftNotCurrentError from './draftNotCurrentError'
import LocationService from '../locationService'

import {
  DraftInvolvedStaffService,
  DraftInvolvedStaff,
  DraftInvolvedStaffWithPrison,
} from './draftInvolvedStaffService'
import AuthService from '../authService'
import type OffenderService from '../offenderService'
import { isInCaseLoads } from '../highProfilePrisonerService'

const REASONS_FOR_USE_OF_FORCE_FORM = 'reasonsForUseOfForce'

export enum AddStaffResult {
  SUCCESS = 'success',
  SUCCESS_UNVERIFIED = 'unverified',
  MISSING = 'missing',
  ALREADY_EXISTS = 'already-exists',
  NO_EXACT_MATCH = 'no-exact-match',
}

export default class DraftReportService {
  constructor(
    private readonly draftReportClient: DraftReportClient,
    private readonly draftInvolvedStaffService: DraftInvolvedStaffService,
    private readonly updateDraftReport: UpdateDraftReportService,
    private readonly submitDraftReport: SubmitDraftReportService,
    private readonly userService: UserService,
    private readonly locationService: LocationService,
    private readonly authService: AuthService,
    private readonly offenderService: OffenderService,
  ) {}

  /**
   * The prison number for an old address that used a booking. A booking the user already has a report on is checked
   * first, as that covers reports started on an earlier booking, which Prisoner Search does not know.
   */
  public async findPrisonNumberForBooking(userId: string, bookingId: number): Promise<string | undefined> {
    return (
      (await this.draftReportClient.getPrisonNumber(userId, bookingId)) ??
      this.offenderService.getPrisonNumber(bookingId, userId)
    )
  }

  /** The ID of the draft that saving a form would change, or undefined if saving it would start a new report. */
  public async getEditableDraftId(userId: string, prisonNumber: string): Promise<number | undefined> {
    const { id } = await this.getCurrentEditableDraft(userId, prisonNumber)
    return id
  }

  /** The prison number a draft is on now, or undefined if it is no longer the user's current draft for the prisoner. */
  public async findPrisonNumberForDraft(userId: string, draftId: number): Promise<string | undefined> {
    return this.draftReportClient.getPrisonNumberForDraft(userId, draftId)
  }

  public isIncidentDateWithinSubmissionWindow(incidentDate: Date, today = new Date()): boolean {
    if (!incidentDate) {
      return true
    }
    const incidentStartDate = startOfDay(new Date(incidentDate))
    const todayEnd = endOfDay(today)

    const submissionWindowEndDate = endOfDay(
      subDays(addWeeks(incidentStartDate, config.maxWeeksFromIncidentDateToSubmitOrEditReport), 1),
    )

    return isWithinInterval(todayEnd, {
      start: incidentStartDate,
      end: submissionWindowEndDate,
    })
  }

  public async getCurrentDraft(userId: string, prisonNumber: string): Promise<DraftReport | NoDraftReport> {
    return this.draftReportClient.get(userId, prisonNumber)
  }

  /**
   * The draft to carry on with when starting or resuming a report. A locked draft is not returned, so the user starts
   * a new report instead of being taken back to one they can no longer submit.
   */
  public async getCurrentEditableDraft(userId: string, prisonNumber: string): Promise<DraftReport | NoDraftReport> {
    const draft = await this.getCurrentDraft(userId, prisonNumber)
    return draft.locked ? {} : draft
  }

  public async getInvolvedStaff(token: string, username: string, prisonNumber: string): Promise<DraftInvolvedStaff[]> {
    return this.draftInvolvedStaffService.getInvolvedStaff(token, username, prisonNumber)
  }

  /** The staff on a draft that has already been read, so that they cannot come from a different one. */
  public async getInvolvedStaffOnDraft(
    token: string,
    username: string,
    { form }: DraftReport | NoDraftReport,
  ): Promise<DraftInvolvedStaff[]> {
    return this.draftInvolvedStaffService.withReporter(token, username, form?.involvedStaff ?? [])
  }

  public async getUoFReasonState(
    userId: string,
    prisonNumber: string,
  ): Promise<{ isComplete: boolean; primaryReason?: string; reasons: string[] }> {
    const { form } = await this.getCurrentDraft(userId, prisonNumber)
    const reasonForm = form?.[REASONS_FOR_USE_OF_FORCE_FORM]
    const isComplete = isReportComplete(form || {})
    return { isComplete, reasons: reasonForm?.reasons || [], primaryReason: reasonForm?.primaryReason }
  }

  public async getInvolvedStaffWithPrisons(
    token: string,
    username: string,
    prisonNumber: string,
  ): Promise<DraftInvolvedStaffWithPrison[]> {
    return this.draftInvolvedStaffService.getInvolvedStaffWithPrisons(token, username, prisonNumber)
  }

  public async findUsers(
    token: string,
    agencyId: string,
    firstName: string,
    lastName: string,
  ): Promise<FoundUserResult[]> {
    return this.userService.findUsersWithPrisons(token, agencyId, firstName, lastName)
  }

  private async handleAddStaff(
    token: string,
    user: LoggedInUser,
    prisonNumber: string,
    foundUsers: FoundUserResult[],
    draftId?: number,
  ): Promise<AddStaffResult> {
    const currentDraftStaff = await this.getInvolvedStaff(token, user.username, prisonNumber)

    const users = foundUsers.filter(fu => !currentDraftStaff.some(cu => fu.username === cu.username))

    if (!users.length) {
      // if we have found users but no users after removing current users, then at least one user with that name has previously been added
      return foundUsers.length ? AddStaffResult.ALREADY_EXISTS : AddStaffResult.MISSING
    }
    if (users.length > 1) {
      return AddStaffResult.NO_EXACT_MATCH
    }
    const [newUser] = users

    const userAlreadyExists = currentDraftStaff.find(staff => staff.username === newUser.username)
    if (userAlreadyExists) {
      return AddStaffResult.ALREADY_EXISTS
    }

    const newInvolvedStaff = [...currentDraftStaff.filter(staff => !staff.isReporter), newUser]

    await this.process(user, prisonNumber, 'involvedStaff', newInvolvedStaff, null, draftId)

    return AddStaffResult.SUCCESS
  }

  public async addDraftStaffByName(
    user: LoggedInUser,
    prisonNumber: string,
    firstName: string,
    lastName: string,
    draftId?: number,
  ): Promise<AddStaffResult> {
    const token = await this.authService.getSystemClientToken(user.username)
    const users = await this.userService.findUsers(token, firstName, lastName)
    return this.handleAddStaff(token, user, prisonNumber, users, draftId)
  }

  public async addDraftStaffByUsername(
    user: LoggedInUser,
    prisonNumber: string,
    username: string,
    draftId?: number,
  ): Promise<AddStaffResult> {
    const token = await this.authService.getSystemClientToken(user.username)
    const userToAdd = await this.userService.getUser(token, username)
    return this.handleAddStaff(token, user, prisonNumber, [userToAdd], draftId)
  }

  /**
   * Other reports for the prisoner on the same day. A report made at another prison would show where a restricted
   * prisoner is held, so for them only reports from the user's own prisons are returned.
   */
  async getPotentialDuplicates(
    prisonNumber: string,
    incidentDate: Moment,
    user: LoggedInUser,
    isPrisonerRestricted: boolean,
  ): Promise<Partial<DuplicateReport[] | []>> {
    const startDate = moment(incidentDate).startOf('day')
    const endDate = moment(incidentDate).endOf('day')
    const allReports = await this.draftReportClient.getDuplicateReports(prisonNumber, [startDate, endDate])
    const reports = isPrisonerRestricted
      ? allReports.filter(({ agencyId }) => isInCaseLoads(agencyId, user))
      : allReports
    const token = await this.authService.getSystemClientToken(user.username)
    return Promise.all(
      reports.map(async r => {
        const location = await this.locationService.getLocation(token, r.incidentLocationId)
        return {
          reporter: r.reporter,
          date: moment(r.date),
          location,
        }
      }),
    )
  }

  public async deleteReport(userId: string, prisonNumber: string, draftId?: number): Promise<void> {
    const deleted = await this.draftReportClient.deleteReport(userId, prisonNumber, draftId)
    if (draftId && !deleted) {
      throw new DraftNotCurrentError(draftId)
    }
  }

  public async deleteInvolvedStaff(
    user: LoggedInUser,
    prisonNumber: string,
    userToDelete: string,
    draftId?: number,
  ): Promise<void> {
    const token = await this.authService.getSystemClientToken(user.username)

    const currentDraftStaff = await this.getInvolvedStaff(token, user.username, prisonNumber)

    const newInvolvedStaff = currentDraftStaff.filter(staff => !staff.isReporter && staff.username !== userToDelete)

    await this.process(user, prisonNumber, 'involvedStaff', newInvolvedStaff, null, draftId)
  }

  public async markInvolvedStaffComplete(user: LoggedInUser, prisonNumber: string, draftId?: number): Promise<void> {
    const { id, form = {} } = await this.getCurrentDraft(user.username, prisonNumber)

    if (draftId && id !== draftId) {
      throw new DraftNotCurrentError(draftId)
    }

    if (form.involvedStaff) {
      return
    }

    /*
     * TODO: completeness will need to be tracked as a separate field.
     * involved staff should only be complete when a user explicitly say so.
     * At the moment we consider complete once any staff have been added or if they say no once.
     */
    await this.process(user, prisonNumber, 'involvedStaff', [], null, draftId)
  }

  public async isDraftComplete(username: string, prisonNumber: string): Promise<boolean> {
    return this.isComplete(await this.getCurrentDraft(username, prisonNumber))
  }

  private isComplete({ form = {}, agencyId }: DraftReport | NoDraftReport): boolean {
    const { complete } = getReportStatus(form)
    return complete && Boolean(agencyId)
  }

  getReportStatus(report) {
    return getReportStatus(report)
  }

  /** Returns the ID of the draft that was saved. */
  public async process(
    currentUser: LoggedInUser,
    prisonNumber: string,
    formName: string,
    updatedSection: unknown,
    incidentDate?: Date | null,
    draftId?: number,
  ): Promise<number | undefined> {
    return this.updateDraftReport.process(currentUser, prisonNumber, formName, updatedSection, incidentDate, draftId)
  }

  public async updateAgencyId(
    agencyId: string,
    username: string,
    prisonNumber: string,
    draftId: number,
  ): Promise<void> {
    return this.updateDraftReport.updateAgencyId(agencyId, username, prisonNumber, draftId)
  }

  /**
   * Submits the user's current draft for the prisoner. The draft is read once, so the draft that is checked, the staff
   * asked for statements and the draft that is submitted are always the same one. Looking it up again could find a
   * different draft, if the prisoner's records are merged in between.
   * Returns false, having sent nothing, if there is no draft that can be submitted: it is locked, or it has already been
   * submitted or closed, even if that happened after it was read. If the ID of the draft the user checked is given, only
   * that draft is submitted, and it is an error if it cannot be.
   */
  public async submit(currentUser: LoggedInUser, prisonNumber: string, draftId?: number): Promise<number | false> {
    const draft = await this.getCurrentDraft(currentUser.username, prisonNumber)
    const { id, incidentDate, locked } = draft
    if (draftId && (id !== draftId || locked)) {
      throw new DraftNotCurrentError(draftId)
    }
    if (!id || locked) {
      return false
    }
    if (!this.isComplete(draft)) {
      throw new Error('Report is not complete')
    }
    const token = await this.authService.getSystemClientToken(currentUser.username)
    const involvedStaff = await this.getInvolvedStaffOnDraft(token, currentUser.username, draft)
    const reportId = await this.submitDraftReport.submit(currentUser, { id, incidentDate }, involvedStaff)
    if (draftId && !reportId) {
      throw new DraftNotCurrentError(draftId)
    }
    return reportId
  }
}
