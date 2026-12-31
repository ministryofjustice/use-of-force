import { Request, Response } from 'express'
import { isNilOrEmpty } from '../../utils/utils'
import * as types from '../../config/types'
import { processInput } from '../../services/validation'
import { nextPaths, paths, full, partial } from '../../config/incident'
import type DraftReportService from '../../services/drafts/draftReportService'
import { isReportComplete } from '../../services/drafts/reportStatusChecker'
import OffenderService from '../../services/offenderService'
import reportSummary from '../../services/reportSummary'
import { carryAnswers, takeCarriedAnswers } from './carriedAnswers'

enum SubmitType {
  SAVE_AND_CONTINUE = 'save-and-continue',
  SAVE_AND_RETURN = 'save-and-return',
}

export default class CreateReport {
  constructor(
    private readonly draftReportService: DraftReportService,
    private readonly offenderService: OffenderService,
  ) {}

  private async loadForm(req) {
    const { prisonNumber } = req.params
    const { form = {} } = await this.draftReportService.getCurrentDraft(req.user.username, prisonNumber)
    return { form, isComplete: isReportComplete(form) }
  }

  private async getSubmitRedirectLocation(
    req: Request,
    formName: string,
    prisonNumber: string,
    submitType: SubmitType,
  ) {
    const { username } = req.user

    if (await this.draftReportService.isDraftComplete(username, prisonNumber)) {
      return paths.checkYourAnswers(prisonNumber)
    }

    const nextPath = nextPaths[formName](prisonNumber)

    return submitType === SubmitType.SAVE_AND_CONTINUE ? nextPath : paths.reportUseOfForce(prisonNumber)
  }

  public view(formName: string) {
    return async (req, res: Response): Promise<void> => {
      const { prisonNumber } = req.params
      const offenderDetail = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)
      const { form, isComplete } = await this.loadForm(req)

      const { incidentDate, locked } = await this.draftReportService.getCurrentDraft(req.user.username, prisonNumber)

      if (locked) {
        let pageTitle
        let pageId

        switch (formName) {
          case 'useOfForceDetails':
            pageTitle = 'Use of force details'
            pageId = 'useOfForceDetails'
            break
          case 'relocationAndInjuries':
            pageTitle = 'Relocation and injuries'
            pageId = 'relocationAndInjuries'
            break
          default:
            pageTitle = 'Evidence'
            pageId = 'evidence'
        }

        return res.render('pages/draftReportViewOnly/index.njk', {
          data: reportSummary(form, offenderDetail, null, null, null, null),
          pageTitle,
          pageId,
          hasIncidentDate: Boolean(incidentDate),
        })
      }

      const errors = req.flash('errors')
      const pageData = takeCarriedAnswers<Record<string, unknown>>(req, res, 'userInput') || form[formName]
      return res.render(`formPages/incident/${formName}`, {
        data: { offenderDetail, prisonNumber, ...pageData, types },
        formName,
        errors,
        editMode: isComplete,
      })
    }
  }

  public submit(formName: string) {
    return async (req, res: Response): Promise<void> => {
      const { prisonNumber } = req.params
      const { submitType } = req.body

      const fullValidation = submitType === SubmitType.SAVE_AND_CONTINUE

      const { payloadFields: updatedSection, errors } = processInput({
        validationSpec: fullValidation ? full[formName] : partial[formName],
        input: req.body,
      })

      if (!isNilOrEmpty(errors)) {
        req.flash('errors', errors)
        carryAnswers(req, res, 'userInput', updatedSection)
        return res.redirect(req.originalUrl)
      }

      await this.draftReportService.process(
        res.locals.user,
        prisonNumber,
        formName,
        updatedSection,
        null,
        res.locals.draftId,
      )

      const location = await this.getSubmitRedirectLocation(req, formName, prisonNumber, submitType)
      return res.redirect(location)
    }
  }
}
