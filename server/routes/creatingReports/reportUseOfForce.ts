import type DraftReportService from '../../services/drafts/draftReportService'
import type OffenderService from '../../services/offenderService'
import AuthService from '../../services/authService'

export default class ReportUseOfForceRoutes {
  constructor(
    private readonly authService: AuthService,
    private readonly draftReportService: DraftReportService,
    private readonly offenderService: OffenderService,
  ) {}

  public view = async (req, res) => {
    const { prisonNumber } = req.params
    const { form = {}, incidentDate } = await this.draftReportService.getCurrentEditableDraft(
      req.user.username,
      prisonNumber,
    )

    let submissionAllowed = true

    if (incidentDate) {
      submissionAllowed = this.draftReportService.isIncidentDateWithinSubmissionWindow(new Date(incidentDate))
    }

    const status = this.draftReportService.getReportStatus(form)
    const offenderDetail = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)
    const { displayName, offenderNo, dateOfBirth } = offenderDetail
    res.render('pages/report-use-of-force', {
      data: { ...res.locals.formObject, offenderDetail, displayName, offenderNo, dateOfBirth },
      prisonNumber: req.params.prisonNumber,
      status,
      renderViewMode: !submissionAllowed,
    })
  }
}
