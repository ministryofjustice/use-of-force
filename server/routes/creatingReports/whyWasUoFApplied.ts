import type { Request, RequestHandler, Response } from 'express'
import reportSummary from '../../services/reportSummary'
import type DraftReportService from '../../services/drafts/draftReportService'
import { UofReasons } from '../../config/types'
import { paths } from '../../config/incident'
import AuthService from '../../services/authService'
import OffenderService from '../../services/offenderService'
import { carryAnswers, takeCarriedAnswers } from './carriedAnswers'

const FORM = 'reasonsForUseOfForce'

enum SubmitType {
  SAVE_AND_CONTINUE = 'save-and-continue',
  SAVE_AND_RETURN = 'save-and-return',
}

export default class WhyWasUoFAppliedRoutes {
  constructor(
    private readonly authService: AuthService,
    private readonly draftReportService: DraftReportService,
    private readonly offenderService: OffenderService,
  ) {}

  public view() {
    return async (req: Request, res: Response): Promise<void> => {
      const { prisonNumber } = req.params
      const offenderDetail = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)
      const { isComplete, reasons } = await this.draftReportService.getUoFReasonState(req.user.username, prisonNumber)

      const selectedReasons = req.flash('clearingOutReasons')?.length ? [] : reasons

      const { form, incidentDate, locked } = await this.draftReportService.getCurrentDraft(
        req.user.username,
        prisonNumber,
      )

      if (locked) {
        return res.render('pages/draftReportViewOnly/index.njk', {
          data: reportSummary(form, offenderDetail, null, null, null, null),
          pageTitle: 'Use of force details',
          pageId: 'useOfForceDetails',
          hasIncidentDate: Boolean(incidentDate),
        })
      }

      return res.render('formPages/incident/select-uof-reasons', {
        errors: req.flash('errors'),
        data: { offenderDetail, prisonNumber, UofReasons, reasons: selectedReasons },
        editMode: isComplete,
      })
    }
  }

  public submit(): RequestHandler {
    return async (req, res) => {
      const { prisonNumber } = req.params
      const { reasons, submitType } = req.body

      if (!reasons) {
        req.flash('clearingOutReasons', true)
        req.flash('errors', [{ href: '#reasons', text: 'Select the reasons why use of force was applied' }])
        return res.redirect(req.originalUrl)
      }

      if (submitType === SubmitType.SAVE_AND_RETURN) {
        await this.draftReportService.process(
          res.locals.user,
          prisonNumber,
          FORM,
          { reasons },
          null,
          res.locals.draftId,
        )
        return res.redirect(paths.reportUseOfForce(prisonNumber))
      }

      if (reasons.length === 1) {
        await this.draftReportService.process(
          res.locals.user,
          prisonNumber,
          FORM,
          { reasons },
          null,
          res.locals.draftId,
        )
        return res.redirect(paths.useOfForceDetails(prisonNumber))
      }

      carryAnswers(req, res, 'reasons', reasons)
      return res.redirect(paths.whatWasPrimaryReasonForUoF(prisonNumber))
    }
  }

  public viewPrimarySelection() {
    return async (req: Request, res: Response): Promise<void> => {
      const { prisonNumber } = req.params

      const { primaryReason, reasons } = await this.draftReportService.getUoFReasonState(
        req.user.username,
        prisonNumber,
      )

      const errors = req.flash('errors')
      const reasonsToUse = takeCarriedAnswers<string[]>(req, res, 'reasons') ?? reasons

      if (reasonsToUse.length === 1) {
        return res.redirect(paths.whyWasUofApplied(prisonNumber))
      }

      const selectedReasons = Object.values(UofReasons).filter(({ value }) => reasonsToUse.includes(value))

      return res.render('formPages/incident/select-primary-uof-reason', {
        errors,
        data: { prisonNumber, reasons: selectedReasons, primaryReason },
      })
    }
  }

  public submitPrimarySelection(): RequestHandler {
    return async (req, res) => {
      const { prisonNumber } = req.params
      const { reasons, primaryReason } = req.body

      if (!primaryReason) {
        carryAnswers(req, res, 'reasons', reasons)
        req.flash('errors', [
          { href: '#primaryReason', text: 'Select the primary reason why use of force was applied' },
        ])
        return res.redirect(req.originalUrl)
      }

      await this.draftReportService.process(
        res.locals.user,
        prisonNumber,
        FORM,
        { reasons, primaryReason },
        null,
        res.locals.draftId,
      )

      return res.redirect(paths.useOfForceDetails(prisonNumber))
    }
  }
}
