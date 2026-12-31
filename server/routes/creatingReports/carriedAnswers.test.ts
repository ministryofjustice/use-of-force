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
  type Draft = { id: number; agencyId: string; form: { incidentDetails?: Record<string, unknown> } }

  const NO_ANSWERS = { plannedUseOfForce: undefined, authorisedBy: undefined, witnesses: undefined }
  let drafts: Record<string, Draft>
  const draft = (id: number, incidentDetails?: Record<string, unknown>): Draft => ({
    id,
    agencyId: 'MDI',
    form: { incidentDetails },
  })

  const enterDetails = (submitType: string) =>
    request(app)
      .post('/report/A1234AA/incident-details')
      .send({
        submitType,
        plannedUseOfForce: 'true',
        authorisedBy: 'Eric Bloodaxe',
        draftId: String(drafts.A1234AA?.id ?? ''),
      })
      .expect(302)
  const choosePrison = (prisonNumber: string) =>
    request(app)
      .post(`/report/${prisonNumber}/prison-of-incident`)
      .send({ agencyId: 'LEI', submit: 'save-and-continue', draftId: String(drafts[prisonNumber]?.id ?? '') })
      .expect(302)
  const viewDetails = async (prisonNumber: string) =>
    (await request(app).get(`/report/${prisonNumber}/incident-details`).expect(200)).text

  beforeEach(() => {
    drafts = {}
    const current = (prisonNumber: string) => drafts[prisonNumber] ?? {}
    draftReportService.getCurrentEditableDraft.mockImplementation(async (_, prisonNumber) => current(prisonNumber))
    draftReportService.getEditableDraftId.mockImplementation(async (_, prisonNumber) => drafts[prisonNumber]?.id)
    draftReportService.findPrisonNumberForDraft.mockImplementation(async (_, id) =>
      Object.keys(drafts).find(prisonNumber => drafts[prisonNumber].id === id),
    )
    draftReportService.process.mockImplementation(async (_, prisonNumber, _formName, answers) => {
      drafts[prisonNumber] ??= draft(FIRST_DRAFT)
      drafts[prisonNumber].form = { incidentDetails: answers as Record<string, unknown> }
      return drafts[prisonNumber].id
    })
  })

  // The first page is opened before there is a draft. Changing prison saves it, which starts one. Continuing does not,
  // as some answers are missing.
  describe.each([
    ['before there is a draft', undefined],
    ['for a draft', FIRST_DRAFT],
  ])('entered %s', (_, id) => {
    beforeEach(() => {
      if (id) drafts.A1234AA = draft(id)
    })

    it('are kept when the prison is changed', async () => {
      await enterDetails('save-and-change-prison')
      await choosePrison('A1234AA')

      expect(drafts.A1234AA.form.incidentDetails).toEqual({
        ...NO_ANSWERS,
        plannedUseOfForce: true,
        authorisedBy: 'Eric Bloodaxe',
      })
    })

    it.each(['save-and-change-prison', 'save-and-continue'])(
      'are not used for another prisoner, after %s',
      async submitType => {
        await enterDetails(submitType)
        expect(await viewDetails('B2345BB')).not.toContain('Eric Bloodaxe')

        await enterDetails(submitType)
        await choosePrison('B2345BB')
        expect(drafts.B2345BB.form.incidentDetails).toEqual(NO_ANSWERS)
      },
    )

    it('are not used if another draft replaces this one as soon as they are saved', async () => {
      const save = draftReportService.process.getMockImplementation()
      draftReportService.process.mockImplementationOnce(async (...args) => {
        const saved = await save(...args)
        drafts.A1234AA = draft(REPLACEMENT_DRAFT, { authorisedBy: 'Someone Else' })
        return saved
      })
      await enterDetails('save-and-change-prison')
      expect(await viewDetails('A1234AA')).toContain('Someone Else')

      await choosePrison('A1234AA')
      expect(drafts.A1234AA.form.incidentDetails).toEqual({ ...NO_ANSWERS, authorisedBy: 'Someone Else' })
    })

    it('are shown again with errors, for the same prisoner', async () => {
      await enterDetails('save-and-continue')
      expect(await viewDetails('A1234AA')).toContain('Eric Bloodaxe')
    })
  })

  it('are not shown again with errors for a different draft', async () => {
    drafts.A1234AA = draft(FIRST_DRAFT)
    await enterDetails('save-and-continue')
    drafts.A1234AA = draft(REPLACEMENT_DRAFT)

    expect(await viewDetails('A1234AA')).not.toContain('Eric Bloodaxe')
  })
})
