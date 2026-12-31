import request from 'supertest'
import { Prison } from '../../data/prisonClientTypes'
import { appWithAllRoutes, user } from '../__test/appSetup'
import LocationService from '../../services/locationService'
import DraftReportService from '../../services/drafts/draftReportService'
import AuthService from '../../services/authService'
import DraftNotCurrentError from '../../services/drafts/draftNotCurrentError'

jest.mock('../../services/drafts/draftReportService')
jest.mock('../../services/authService')
jest.mock('../../services/locationService')

const locationService = new LocationService(null, null) as jest.Mocked<LocationService>
const draftReportService = new DraftReportService(
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
) as jest.Mocked<DraftReportService>
const authService = new AuthService(null) as jest.Mocked<AuthService>

let app
const flash = jest.fn()

beforeEach(() => {
  flash.mockReturnValue([])
  app = appWithAllRoutes({ locationService, draftReportService, authService }, undefined, false, flash)
  draftReportService.getCurrentEditableDraft.mockResolvedValue({})
  draftReportService.process.mockResolvedValue(1)
  locationService.getPrisons.mockResolvedValue([
    {
      agencyId: 'BXI',
      description: 'Brixton',
    } as Prison,
  ])
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('GET /prison-of-incident', () => {
  test('should render content', () => {
    return request(app)
      .get(`/report/A1234AA/prison-of-incident`)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('What prison did the use of force take place in?')
        expect(res.text).toContain('Brixton')
      })
  })
})
describe('POST /prison-of-incident', () => {
  it('should redirect to incident-details page', () => {
    return request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ agencyId: 'MDI', submit: 'save-and-continue' })
      .expect(302)
      .expect('Location', '/report/A1234AA/incident-details')
  })

  it('Not selecting a prison but selecting Continue should redirect to current page', () => {
    return request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ submit: 'save-and-continue' })
      .expect(302)
      .expect('Location', '/report/A1234AA/prison-of-incident')
  })

  it('Selecting a prison followed by Continue should call the location service', () => {
    return request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ agencyId: 'MDI', submit: 'save-and-continue' })
      .expect(302)
      .expect(() => {
        expect(draftReportService.updateAgencyId).toHaveBeenCalledWith('MDI', 'user1', 'A1234AA', 1)
      })
  })

  it('Cancel should not call the location service', () => {
    return request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ agencyId: 'MDI', submit: 'cancel' })
      .expect(302)
      .expect(() => {
        expect(draftReportService.updateAgencyId).not.toHaveBeenCalled()
      })
  })

  it('Cancel should return to incident details when the report has a prison', () => {
    draftReportService.getCurrentEditableDraft.mockResolvedValue({ id: 1, agencyId: 'MDI' })

    return request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ submit: 'cancel' })
      .expect(302)
      .expect('Location', '/report/A1234AA/incident-details')
  })

  it.each([undefined, null, 'TRN', 'OUT'])(
    'Cancel should return to the task list when the prison of the report is %s, as incident details needs one',
    agencyId => {
      draftReportService.getCurrentEditableDraft.mockResolvedValue({ id: 1, agencyId })

      return request(app)
        .post('/report/A1234AA/prison-of-incident')
        .send({ submit: 'cancel' })
        .expect(302)
        .expect('Location', '/report/A1234AA/report-use-of-force')
    },
  )

  it('Should keep saved answers when the incident details form did not send the user here', async () => {
    const saved = { plannedUseOfForce: true, authorisedBy: 'the authoriser', witnesses: [{ name: 'Tom' }] }
    draftReportService.getCurrentEditableDraft.mockResolvedValue({
      id: 1,
      agencyId: null,
      form: { incidentDetails: { ...saved, incidentLocationId: 'location-1' } },
    })

    await request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ agencyId: 'MDI', submit: 'save-and-continue' })
      .expect(302)

    // only to the draft they were read from
    expect(draftReportService.process).toHaveBeenCalledWith(user, 'A1234AA', 'incidentDetails', saved, null, 1)
    expect(draftReportService.updateAgencyId).toHaveBeenCalledWith('MDI', 'user1', 'A1234AA', 1)
  })

  it('Should set the prison on the draft it starts when there was none, even if another replaces it', async () => {
    draftReportService.process.mockImplementation(async () => {
      draftReportService.getCurrentEditableDraft.mockResolvedValue({ id: 13 })
      return 12
    })
    draftReportService.updateAgencyId.mockRejectedValue(new DraftNotCurrentError(12))

    const res = await request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ agencyId: 'MDI', submit: 'save-and-continue' })
      .expect(409)

    expect(draftReportService.updateAgencyId).toHaveBeenCalledTimes(1)
    expect(draftReportService.updateAgencyId).toHaveBeenCalledWith('MDI', 'user1', 'A1234AA', 12)
    expect(res.text).toContain('Your changes have not been saved')
  })

  it('Should not use answers left behind by the incident details form', async () => {
    flash.mockReturnValue([{ prisonNumber: 'A1234AA', answers: { authorisedBy: 'not saved' } }])

    await request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ agencyId: 'MDI', submit: 'save-and-continue' })
      .expect(302)

    expect(flash).toHaveBeenCalledWith('userInputForIncidentDetails')
    expect(draftReportService.process).toHaveBeenCalledWith(
      user,
      'A1234AA',
      'incidentDetails',
      { plannedUseOfForce: undefined, authorisedBy: undefined, witnesses: undefined },
      null,
      undefined,
    )
  })
})
