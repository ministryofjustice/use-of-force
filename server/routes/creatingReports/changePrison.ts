import { Request, RequestHandler, Response } from 'express'
import LocationService from '../../services/locationService'
import DraftReportService from '../../services/drafts/draftReportService'
import AuthService from '../../services/authService'
import { takeCarriedAnswersIfSameDraft } from './carriedAnswers'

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

      const userInput = takeCarriedAnswersIfSameDraft<Record<string, unknown>>(req, res, 'userInputForIncidentDetails')
      const { form } = await this.draftReportService.getCurrentEditableDraft(username, prisonNumber)
      // there is no input to carry over if the user was not sent here by the incident details form
      const incidentDetails = userInput ?? form?.incidentDetails

      // this will create a new report record if it doesn't exist already
      await this.draftReportService.process(
        res.locals.user,
        prisonNumber,
        'incidentDetails',
        {
          plannedUseOfForce: incidentDetails?.plannedUseOfForce,
          authorisedBy: incidentDetails?.authorisedBy,
          witnesses: incidentDetails?.witnesses,
        },
        null,
        res.locals.draftId,
      )

      await this.draftReportService.updateAgencyId(agencyId, username, prisonNumber, res.locals.draftId)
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
