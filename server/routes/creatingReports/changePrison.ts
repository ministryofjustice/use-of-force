import { Request, RequestHandler, Response } from 'express'
import LocationService from '../../services/locationService'
import DraftReportService from '../../services/drafts/draftReportService'
import AuthService from '../../services/authService'

export default class ChangePrisonRoutes {
  constructor(
    private readonly locationService: LocationService,
    private readonly draftReportService: DraftReportService,
    private readonly authService: AuthService,
  ) {}

  public viewPrisons: RequestHandler = async (req: Request, res: Response): Promise<void> => {
    const token = await this.authService.getSystemClientToken(res.locals.user.username)
    const prisons = await this.locationService.getPrisons(token)
    const errors = req.flash('errors')
    const data = { prisons, errors }
    res.render('formPages/incident/changePrison', data)
  }

  public submit: RequestHandler = async (req, res) => {
    const { prisonNumber } = req.params
    const { agencyId, submit } = req.body
    const { username } = res.locals.user
    const saveAndContinue = submit === 'save-and-continue'

    if (saveAndContinue) {
      const error = [
        {
          text: 'What prison did the use of force take place in?',
          href: '#agencyId',
        },
      ]

      if (!agencyId) {
        req.flash('errors', error)
        return res.redirect(req.originalUrl)
      }

      // the incident details page would show these instead of what is saved here, with a location in the old prison
      req.flash('userInputForIncidentDetails')

      // The incident details form saves its answers before sending the user here. They are only saved back to the draft
      // they are read from, in case another one replaces it in between.
      const { id, form } = await this.draftReportService.getCurrentEditableDraft(username, prisonNumber)
      const draftId = res.locals.draftId ?? id
      const incidentDetails = form?.incidentDetails

      // This will create a new report record if it doesn't exist already. The prison is then set on that same one.
      const savedDraftId = await this.draftReportService.process(
        res.locals.user,
        prisonNumber,
        'incidentDetails',
        {
          plannedUseOfForce: incidentDetails?.plannedUseOfForce,
          authorisedBy: incidentDetails?.authorisedBy,
          witnesses: incidentDetails?.witnesses,
        },
        null,
        draftId,
      )

      await this.draftReportService.updateAgencyId(agencyId, username, prisonNumber, savedDraftId)
      return res.redirect(`/report/${prisonNumber}/incident-details`)
    }

    // without a prison, the incident details page would send the user straight back here
    const { agencyId: savedAgencyId } = await this.draftReportService.getCurrentEditableDraft(username, prisonNumber)
    if (!savedAgencyId || savedAgencyId === 'TRN' || savedAgencyId === 'OUT') {
      return res.redirect(`/report/${prisonNumber}/report-use-of-force`)
    }

    return res.redirect(`/report/${prisonNumber}/incident-details`)
  }
}
