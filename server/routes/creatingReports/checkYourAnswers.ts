import { Request, Response } from 'express'
import LocationService from '../../services/locationService'
import OffenderService from '../../services/offenderService'
import DraftReportService from '../../services/drafts/draftReportService'
import { properCaseFullName } from '../../utils/utils'
import reportSummary from '../../services/reportSummary'
import AuthService from '../../services/authService'

export default class CheckAnswerRoutes {
  constructor(
    private readonly draftReportService: DraftReportService,
    private readonly offenderService: OffenderService,
    private readonly authService: AuthService,
    private readonly locationService: LocationService,
  ) {}

  public view = async (req: Request, res: Response): Promise<void> => {
    const token = await this.authService.getSystemClientToken(res.locals.user.username)
    const { prisonNumber } = req.params
    const {
      form = {},
      incidentDate,
      agencyId: prisonId,
      locked,
    } = await this.draftReportService.getCurrentDraft(req.user.username, prisonNumber)

    if (locked) {
      // A locked report can no longer be submitted.
      return res.redirect(`/report/${prisonNumber}/report-use-of-force`)
    }

    const { complete } = this.draftReportService.getReportStatus(form)

    if (!complete) {
      // User should not be on this page if form is not complete.
      return res.redirect(`/`)
    }

    if (!prisonId) {
      // The prison is not filled in for the user when the prisoner's current prison is hidden from them
      return res.redirect(`/report/${prisonNumber}/prison-of-incident`)
    }

    const offenderDetail = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)

    const locationDescription = await this.locationService.getLocation(token, form.incidentDetails.incidentLocationId)

    const draftInvolvedStaff = await this.draftReportService.getInvolvedStaffOnDraft(token, req.user.username, {
      form,
    })

    const involvedStaff = draftInvolvedStaff.map(staff => ({
      name: properCaseFullName(staff.name),
      username: staff.username,
    }))

    const prison = await this.locationService.getPrisonById(token, prisonId)

    const summary = reportSummary(form, offenderDetail, prison, locationDescription, involvedStaff, incidentDate)

    return res.render('pages/check-your-answers', { data: { summary, offenderDetail }, prisonNumber })
  }

  public submit = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber } = req.params

    const reportId = await this.draftReportService.submit(res.locals.user, prisonNumber, res.locals.draftId)
    const location = reportId ? `/${reportId}/report-sent` : `/`
    return res.redirect(location)
  }

  public viewReportSent = (req: Request, res: Response): void => {
    return res.render('pages/report-sent', { data: res.locals.formObject, reportId: req.params.reportId })
  }
}
