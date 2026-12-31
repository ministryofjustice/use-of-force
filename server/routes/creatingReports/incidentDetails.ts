import moment from 'moment'
import { Request, Response } from 'express'
import { addDays, format, subWeeks } from 'date-fns'
import { isNilOrEmpty } from '../../utils/utils'
import * as types from '../../config/types'
import { processInput } from '../../services/validation'
import { nextPaths, full, partial } from '../../config/incident'
import type OffenderService from '../../services/offenderService'
import type LocationService from '../../services/locationService'
import type DraftReportService from '../../services/drafts/draftReportService'
import type { ParsedDate } from '../../utils/dateSanitiser'
import { isReportComplete } from '../../services/drafts/reportStatusChecker'
import AuthService from '../../services/authService'
import getIncidentDate from '../../utils/getIncidentDate'
import reportSummary from '../../services/reportSummary'
import config from '../../config'
import { carryAnswers, takeCarriedAnswersIfSameDraft } from './carriedAnswers'

const formName = 'incidentDetails'

const SubmitType = {
  SAVE_AND_CONTINUE: 'save-and-continue',
  SAVE_AND_RETURN: 'save-and-return',
  SAVE_AND_CHANGE_PRISON: 'save-and-change-prison',
}

export default class IncidentDetailsRoutes {
  constructor(
    private readonly draftReportService: DraftReportService,
    private readonly offenderService: OffenderService,
    private readonly authService: AuthService,
    private readonly locationService: LocationService,
  ) {}

  private loadForm = async req => {
    const { prisonNumber } = req.params
    const {
      id: formId,
      incidentDate,
      form = {},
      agencyId,
    } = await this.draftReportService.getCurrentEditableDraft(req.user.username, prisonNumber)
    return { formId, incidentDate, form, persistedAgencyId: agencyId, isComplete: isReportComplete(form) }
  }

  private async getSubmitRedirectLocation(req: Request, prisonNumber: string, submitType) {
    if (submitType === SubmitType.SAVE_AND_CHANGE_PRISON) {
      return `/report/${prisonNumber}/prison-of-incident`
    }

    if (await this.draftReportService.isDraftComplete(req.user.username, prisonNumber)) {
      return `/report/${prisonNumber}/check-your-answers`
    }

    const nextPath = nextPaths.incidentDetails(prisonNumber)

    return submitType === SubmitType.SAVE_AND_CONTINUE ? nextPath : `/report/${prisonNumber}/report-use-of-force`
  }

  public view = async (req, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const { form, incidentDate, persistedAgencyId, isComplete } = await this.loadForm(req)

    const token = await this.authService.getSystemClientToken(res.locals.user.username)
    const offenderDetail = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)

    // If report has been created, use persisted agency Id which is robust against offender moving establishments
    const prisonId = persistedAgencyId || offenderDetail.agencyId

    // if prisoner is currently being transferred, has left the prison, or their current prison is hidden from this user,
    // redirect user to select prison where the incident occured
    if (!prisonId || prisonId === 'TRN' || prisonId === 'OUT') {
      return res.redirect(`/report/${prisonNumber}/prison-of-incident`)
    }

    const locations = await this.locationService.getIncidentLocations(token, prisonId)

    const { displayName, offenderNo } = offenderDetail

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const input = takeCarriedAnswersIfSameDraft<any>(req, res, 'userInputForIncidentDetails')

    const pageData = input || form[formName]

    const prison = await this.locationService.getPrisonById(token, prisonId)

    const currentDate = format(new Date(), 'dd/MM/yyyy')

    const earliestIncidentDate = format(
      addDays(subWeeks(new Date(), config.maxWeeksFromIncidentDateToSubmitOrEditReport), 1),
      'dd/MM/yyyy',
    )

    const data = {
      prisonNumber,
      ...pageData,
      displayName,
      offenderNo,
      incidentDate: getIncidentDate(incidentDate, input?.incidentDate),
      locations,
      prison,
      types,
      offenderDetail,
      currentDate,
      earliestIncidentDate,
      maxWeeks: config.maxWeeksFromIncidentDateToSubmitOrEditReport,
    }

    let isWithinSubmissionWindow = true

    if (incidentDate) {
      isWithinSubmissionWindow = this.draftReportService.isIncidentDateWithinSubmissionWindow(new Date(incidentDate))
    }

    if (!isWithinSubmissionWindow) {
      const locationDescription = await this.locationService.getLocation(token, form.incidentDetails.incidentLocationId)

      return res.render('pages/draftReportViewOnly/index.njk', {
        data: reportSummary(form, offenderDetail, prison, locationDescription, null, incidentDate),
        pageTitle: 'Incident details',
        pageId: 'incidentDetails',
        hasIncidentDate: true,
      })
    }

    return res.render(`formPages/incident/${formName}`, {
      data,
      formName,
      errors: req.flash('errors'),
      editMode: isComplete,
    })
  }

  public submit = async (req, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const { submitType } = req.body

    const fullValidation = submitType === SubmitType.SAVE_AND_CONTINUE

    const { payloadFields, extractedFields, errors } = processInput({
      validationSpec: fullValidation ? full[formName] : partial[formName],
      input: req.body,
    })

    const { incidentDate }: { incidentDate: ParsedDate } = extractedFields

    const updatedSection = payloadFields

    const answers = { ...payloadFields, incidentDate } // merge all fields back together!

    if (!isNilOrEmpty(errors)) {
      carryAnswers(req, res, 'userInputForIncidentDetails', answers)
      req.flash('errors', errors)
      return res.redirect(req.originalUrl)
    }

    await this.draftReportService.process(
      res.locals.user,
      prisonNumber,
      formName,
      updatedSection,
      incidentDate?.value || null,
      res.locals.draftId,
    )

    // these answers are now saved, so any carried earlier are out of date
    req.flash('userInputForIncidentDetails')

    if (submitType === SubmitType.SAVE_AND_CHANGE_PRISON) {
      // Saving the first page starts a draft, so look up its ID. Otherwise answers left behind on the 'change prison' page
      // could be used in a later report for the same prisoner.
      res.locals.draftId ??= await this.draftReportService.getEditableDraftId(res.locals.user.username, prisonNumber)
      carryAnswers(req, res, 'userInputForIncidentDetails', answers)
    } else if (incidentDate) {
      const { isRestricted } = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)
      const duplicates = await this.draftReportService.getPotentialDuplicates(
        prisonNumber,
        moment(incidentDate.value),
        res.locals.user,
        Boolean(isRestricted),
      )

      if (duplicates.length) {
        return res.redirect(`/report/${prisonNumber}/report-may-already-exist?submission=${submitType}`)
      }
    }
    const location = await this.getSubmitRedirectLocation(req, prisonNumber, submitType)
    return res.redirect(location)
  }
}
