import { Request, Response } from 'express'

import { properCaseFullName } from '../../utils/utils'
import { nextPaths, paths } from '../../config/incident'
import DraftReportService, { AddStaffResult } from '../../services/drafts/draftReportService'
import AuthService from '../../services/authService'
import OffenderService from '../../services/offenderService'
import reportSummary from '../../services/reportSummary'
import { carryAnswers, takeCarriedAnswers } from './carriedAnswers'

const SubmitType = {
  SAVE_AND_CONTINUE: 'save-and-continue',
  SAVE_AND_RETURN: 'save-and-return',
}

type StaffName = { firstName?: string; lastName?: string }

export default class AddInvolvedStaffRoutes {
  constructor(
    private readonly draftReportService: DraftReportService,
    private readonly authService: AuthService,
    private readonly offenderService: OffenderService,
  ) {}

  public viewStaffInvolved = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const errors = req.flash('errors')
    const token = await this.authService.getSystemClientToken(req.user.username)
    const staff = await this.draftReportService.getInvolvedStaffWithPrisons(token, req.user.username, prisonNumber)
    const offenderDetail = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)

    const complete = await this.draftReportService.isDraftComplete(req.user.username, prisonNumber)

    const { form, incidentDate, locked } = await this.draftReportService.getCurrentDraft(
      req.user.username,
      prisonNumber,
    )

    if (locked) {
      return res.render('pages/draftReportViewOnly/index.njk', {
        data: reportSummary(form, offenderDetail, null, null, staff, incidentDate),
        pageTitle: 'Staff involved',
        pageId: 'staffInvolved',
        hasIncidentDate: Boolean(incidentDate),
      })
    }
    return res.render('formPages/addingStaff/staff-involved', {
      staff,
      errors,
      editMode: complete,
      data: { staff, prisonNumber, offenderDetail },
    })
  }

  public submitStaffInvolved = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const { addMore, submitType } = req.body

    if (addMore === 'no') {
      await this.draftReportService.markInvolvedStaffComplete(res.locals.user, prisonNumber, res.locals.draftId)
    }

    if (submitType === SubmitType.SAVE_AND_RETURN) {
      return res.redirect(paths.reportUseOfForce(prisonNumber))
    }

    if (!addMore) {
      req.flash('errors', [
        {
          text: 'Select yes if you want to add another member of staff',
          href: '#confirm',
        },
      ])
      return res.redirect(paths.staffInvolved(prisonNumber))
    }

    if (addMore === 'yes') {
      return res.redirect(paths.staffMemberName(prisonNumber))
    }
    const complete = await this.draftReportService.isDraftComplete(req.user.username, prisonNumber)
    const destination = complete ? paths.checkYourAnswers(prisonNumber) : nextPaths.involvedStaff(prisonNumber)
    return res.redirect(destination)
  }

  public viewDeleteStaffMember = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber, username } = req.params
    const errors = req.flash('errors')
    const involvedStaff = await this.draftReportService.getInvolvedStaff(
      await this.authService.getSystemClientToken(req.user.username),
      req.user.username,
      prisonNumber,
    )
    const staffToDelete = involvedStaff.find(staff => staff.username === username)
    const name = properCaseFullName(staffToDelete.name)
    return res.render('formPages/addingStaff/delete-staff-member', { prisonNumber, username, name, errors })
  }

  public submitDeleteStaffMember = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber, username } = req.params
    const { confirm } = req.body

    if (!confirm) {
      req.flash('errors', [
        {
          text: 'Select yes if you want to delete this staff member',
          href: '#confirm',
        },
      ])
      return res.redirect(paths.deleteStaffMember(prisonNumber, username))
    }

    if (confirm === 'yes') {
      await this.draftReportService.deleteInvolvedStaff(res.locals.user, prisonNumber, username, res.locals.draftId)
    }

    return res.redirect(paths.staffInvolved(prisonNumber))
  }

  public async viewStaffMemberName(req: Request, res: Response): Promise<void> {
    const { prisonNumber } = req.params
    const errors = req.flash('errors')
    const { firstName, lastName } = takeCarriedAnswers<StaffName>(req, res, 'userInput') ?? {}
    return res.render('formPages/addingStaff/staff-member-name', { errors, firstName, lastName, prisonNumber })
  }

  public submitStaffMemberName = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const { firstName, lastName } = req.body

    const errors = []
    if (!firstName?.trim()) {
      errors.push({
        text: 'Enter a staff member’s first name',
        href: '#firstName',
      })
    }

    if (!lastName?.trim()) {
      errors.push({
        text: 'Enter a staff member’s last name',
        href: '#lastName',
      })
    }

    if (errors.length > 0) {
      req.flash('errors', errors)
      carryAnswers(req, res, 'userInput', { firstName, lastName })
      return res.redirect(paths.staffMemberName(prisonNumber))
    }

    const result = await this.draftReportService.addDraftStaffByName(
      res.locals.user,
      prisonNumber,
      firstName,
      lastName,
      res.locals.draftId,
    )

    switch (result) {
      case AddStaffResult.MISSING: {
        carryAnswers(req, res, 'query', { firstName, lastName })
        return res.redirect(paths.staffNotFound(prisonNumber))
      }
      case AddStaffResult.NO_EXACT_MATCH: {
        carryAnswers(req, res, 'query', { firstName, lastName })
        return res.redirect(paths.selectStaffMember(prisonNumber))
      }
      case AddStaffResult.ALREADY_EXISTS:
      case AddStaffResult.SUCCESS:
      case AddStaffResult.SUCCESS_UNVERIFIED: {
        return res.redirect(paths.staffInvolved(prisonNumber))
      }
      default:
        throw new Error(`Unexpected result: ${result}`)
    }
  }

  public async viewStaffMemberNotFound(req: Request, res: Response): Promise<void> {
    const { prisonNumber } = req.params
    const query = takeCarriedAnswers<StaffName>(req, res, 'query')
    if (!query) {
      return res.redirect(paths.staffInvolved(prisonNumber))
    }
    const { firstName, lastName } = query
    const name = properCaseFullName(`${firstName} ${lastName}`)
    return res.render('formPages/addingStaff/staff-member-not-found', { prisonNumber, name })
  }

  public viewSelectStaffMember = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const errors = req.flash('errors')
    const query = takeCarriedAnswers<StaffName>(req, res, 'query')
    if (!query) {
      return res.redirect(paths.staffInvolved(prisonNumber))
    }
    const { firstName, lastName } = query
    const { agencyId } = await this.draftReportService.getCurrentDraft(res.locals.user.username, prisonNumber)

    const staff = await this.draftReportService.findUsers(
      await this.authService.getSystemClientToken(req.user.username),
      agencyId,
      firstName,
      lastName,
    )
    return res.render('formPages/addingStaff/select-staff-member', {
      prisonNumber,
      firstName,
      lastName,
      staff,
      errors,
    })
  }

  public submitSelectStaffMember = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const { selectedStaffUsername, firstName, lastName } = req.body

    if (!selectedStaffUsername) {
      const errors = [
        {
          text: 'Select the staff member you want to add',
          href: '#user-1',
        },
      ]
      carryAnswers(req, res, 'query', { firstName, lastName })
      req.flash('errors', errors)
      return res.redirect(paths.selectStaffMember(prisonNumber))
    }

    const result = await this.draftReportService.addDraftStaffByUsername(
      res.locals.user,
      prisonNumber,
      selectedStaffUsername,
      res.locals.draftId,
    )

    switch (result) {
      case AddStaffResult.ALREADY_EXISTS:
      case AddStaffResult.SUCCESS:
      case AddStaffResult.SUCCESS_UNVERIFIED: {
        return res.redirect(paths.staffInvolved(prisonNumber))
      }
      default:
        throw new Error(`Unexpected result: ${result}`)
    }
  }
}
