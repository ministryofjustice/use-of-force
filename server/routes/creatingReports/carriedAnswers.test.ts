import request from 'supertest'
import { appWithAllRoutes } from '../__test/appSetup'
import OffenderService from '../../services/offenderService'
import AuthService from '../../services/authService'
import LocationService from '../../services/locationService'
import DraftReportService from '../../services/drafts/draftReportService'
import { UofReasons } from '../../config/types'

jest.mock('../../services/offenderService')
jest.mock('../../services/authService')
jest.mock('../../services/locationService')
jest.mock('../../services/drafts/draftReportService')

const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>
const authService = new AuthService(null) as jest.Mocked<AuthService>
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

const FIRST_DRAFT = 12
const REPLACEMENT_DRAFT = 13

let app
let messages: Record<string, unknown[]>

// Keeps messages between requests, as connect-flash does
const flash = (name: string, value?: unknown): unknown => {
  if (value === undefined) {
    const found = messages[name] ?? []
    delete messages[name]
    return found
  }
  messages[name] = [...(messages[name] ?? []), ...(Array.isArray(value) ? value : [value])]
  return messages[name].length
}

beforeEach(() => {
  messages = {}
  app = appWithAllRoutes(
    { draftReportService, offenderService, authService, locationService },
    undefined,
    undefined,
    flash as never,
  )
  draftReportService.findPrisonNumberForDraft.mockResolvedValue('A1234AA')
  draftReportService.getEditableDraftId.mockResolvedValue(FIRST_DRAFT)
  draftReportService.getCurrentDraft.mockResolvedValue({ agencyId: 'MDI' })
  draftReportService.getCurrentEditableDraft.mockResolvedValue({ agencyId: 'MDI', form: {} })
  draftReportService.getUoFReasonState.mockResolvedValue({ isComplete: false, reasons: [] })
  draftReportService.isIncidentDateWithinSubmissionWindow.mockReturnValue(true)
  draftReportService.findUsers.mockResolvedValue([])
  offenderService.getOffenderDetails.mockResolvedValue({ agencyId: 'MDI' })
  locationService.getIncidentLocations.mockResolvedValue([])
  locationService.getPrisonById.mockResolvedValue({ description: 'Moorland' } as never)
})

afterEach(() => {
  jest.resetAllMocks()
})

const reasons = [UofReasons.ASSAULT_ON_ANOTHER_PRISONER.value, UofReasons.HOSTAGE_NTRG.value]
const post = (page: string, body: Record<string, unknown>) =>
  request(app)
    .post(`/report/A1234AA/${page}`)
    .send({ ...body, draftId: String(FIRST_DRAFT) })
    .expect(302)

describe('answers carried to the next page', () => {
  it.each([
    ['reasons', 'why-was-uof-applied', { reasons }, 'what-was-the-primary-reason-of-uof', 'Hostage'],
    [
      'reasons, after an error',
      'what-was-the-primary-reason-of-uof',
      { reasons },
      'what-was-the-primary-reason-of-uof',
      'Hostage',
    ],
    [
      'evidence, after an error',
      'evidence',
      { submitType: 'save-and-continue', baggedEvidence: 'true' },
      'evidence',
      'There is a problem',
    ],
    ['a name, after an error', 'staff-member-name', { firstName: 'Bobby' }, 'staff-member-name', 'Bobby'],
    [
      'a name to select from, after an error',
      'select-staff-member',
      { firstName: 'Bobby', lastName: 'Smith' },
      'select-staff-member',
      'Select the staff member you want to add',
    ],
  ])('%s: shown for the same draft but not for its replacement', async (_, page, body, nextPage, shown) => {
    await post(page, body)
    const sameDraft = await request(app).get(`/report/A1234AA/${nextPage}`).expect(200)
    expect(sameDraft.text).toContain(shown)

    await post(page, body)
    draftReportService.getEditableDraftId.mockResolvedValue(REPLACEMENT_DRAFT)
    const replaced = await request(app).get(`/report/A1234AA/${nextPage}`).expect(409)
    expect(replaced.text).toContain('Your changes have not been saved')

    // the answers and errors are not left behind for the next page
    expect(messages).toEqual({})
  })

  it('tells the user if there is no longer a draft', async () => {
    await post('why-was-uof-applied', { reasons })
    draftReportService.getEditableDraftId.mockResolvedValue(undefined)

    await request(app).get('/report/A1234AA/what-was-the-primary-reason-of-uof').expect(409)
  })
})

describe('incident details, which can be left behind when the user goes to another report', () => {
  const details = { submitType: 'save-and-change-prison', plannedUseOfForce: 'true', authorisedBy: 'Eric Bloodaxe' }
  const choosePrison = (draftId: number) =>
    request(app)
      .post('/report/A1234AA/prison-of-incident')
      .send({ agencyId: 'MDI', submit: 'save-and-continue', draftId: String(draftId) })
      .expect(302)
  const savedDetails = () => draftReportService.process.mock.calls.at(-1)[3]

  it('are used when the prison is chosen for the same draft', async () => {
    await post('incident-details', details)
    await choosePrison(FIRST_DRAFT)

    expect(savedDetails()).toEqual(expect.objectContaining({ authorisedBy: 'Eric Bloodaxe' }))
  })

  it('are not saved to a different draft when the prison is chosen', async () => {
    await post('incident-details', details)
    await choosePrison(REPLACEMENT_DRAFT)

    expect(savedDetails()).toEqual(expect.objectContaining({ authorisedBy: undefined }))
  })

  it('are only shown for the same draft', async () => {
    await post('incident-details', details)
    const sameDraft = await request(app).get('/report/A1234AA/incident-details').expect(200)
    expect(sameDraft.text).toContain('Eric Bloodaxe')

    await post('incident-details', details)
    draftReportService.getEditableDraftId.mockResolvedValue(REPLACEMENT_DRAFT)
    const replaced = await request(app).get('/report/A1234AA/incident-details').expect(200)
    expect(replaced.text).not.toContain('Eric Bloodaxe')
  })
})
