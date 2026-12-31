import { Request, Response, RequestHandler } from 'express'
import moment from 'moment'
import type DraftReportService from '../../services/drafts/draftReportService'
import type OffenderService from '../../services/offenderService'
import AuthService from '../../services/authService'

export default class ReportMayAlreadyExistRoutes {
  constructor(
    private readonly authService: AuthService,
    private readonly draftReportService: DraftReportService,
    private readonly offenderService: OffenderService,
  ) {}

  public view: RequestHandler = async (req: Request, res: Response): Promise<void> => {
    const { prisonNumber } = req.params
    const offenderDetail = await this.offenderService.getOffenderDetails(prisonNumber, res.locals.user)
    const { displayName: offenderName } = offenderDetail

    const { id: formId, incidentDate } = await this.draftReportService.getCurrentDraft(req.user.username, prisonNumber)

    if (!formId) {
      return res.redirect(`/report/${prisonNumber}/report-has-been-deleted`)
    }

    const reports = await this.draftReportService.getPotentialDuplicates(
      prisonNumber,
      moment(incidentDate),
      res.locals.user,
      Boolean(offenderDetail.isRestricted),
    )

    const data = {
      offenderName,
      reports,
      prisonNumber,
      offenderDetail,
      errors: req.flash('errors'),
    }

    return res.render('formPages/incident/report-may-already-exist', data)
  }

  public submit: RequestHandler = async (req: Request, res: Response) => {
    const { cancelReport } = req.body
    const { prisonNumber } = req.params
    const { submission } = req.query

    if (!cancelReport) {
      req.flash('errors', {
        text: 'Select yes if this incident has already been reported',
        href: '#cancel-report-yes',
      })
      return res.redirect(req.originalUrl)
    }

    if (cancelReport === 'true') {
      await this.draftReportService.deleteReport(res.locals.user.username, prisonNumber, res.locals.draftId)

      return res.redirect(`/report/${prisonNumber}/report-cancelled`)
    }
    const nextPath = submission === 'save-and-continue' ? 'staff-involved' : 'report-use-of-force'

    return res.redirect(`/report/${prisonNumber}/${nextPath}`)
  }
}
