import fs from 'fs'
import path from 'path'
import request from 'supertest'
import { appWithAllRoutes, user } from '../__test/appSetup'
import OffenderService from '../../services/offenderService'
import AuthService from '../../services/authService'
import DraftReportService from '../../services/drafts/draftReportService'

jest.mock('../../services/offenderService')
jest.mock('../../services/authService')
jest.mock('../../services/drafts/draftReportService')

const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>
const authService = new AuthService(null) as jest.Mocked<AuthService>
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
let app

beforeEach(() => {
  app = appWithAllRoutes({ draftReportService, offenderService, authService })
  draftReportService.getCurrentDraft.mockResolvedValue({})
  offenderService.getOffenderDetails.mockResolvedValue({})
  authService.getSystemClientToken.mockResolvedValue('user1-system-token')
})

afterEach(() => {
  jest.resetAllMocks()
})

const answers = { submitType: 'save-and-return', baggedEvidence: 'true' }

describe('opening a form', () => {
  it('puts the ID of the draft in the form', async () => {
    draftReportService.getEditableDraftId.mockResolvedValue(12)

    const res = await request(app).get('/report/A1234AA/evidence').expect(200)

    expect(res.text).toContain('<input type="hidden" name="draftId" value="12" />')
    expect(draftReportService.getEditableDraftId).toHaveBeenCalledWith('user1', 'A1234AA')
  })

  it('leaves the ID out when there is no draft yet', async () => {
    draftReportService.getEditableDraftId.mockResolvedValue(undefined)

    const res = await request(app).get('/report/A1234AA/evidence').expect(200)

    expect(res.text).not.toContain('name="draftId"')
  })
})

describe('sending a form', () => {
  it('saves it when the draft is still in progress for the prisoner', async () => {
    draftReportService.findPrisonNumberForDraft.mockResolvedValue('A1234AA')

    await request(app)
      .post('/report/A1234AA/evidence')
      .send({ ...answers, draftId: '12' })
      .expect(302)

    expect(draftReportService.findPrisonNumberForDraft).toHaveBeenCalledWith('user1', 12)
    expect(draftReportService.process).toHaveBeenCalledWith(
      user,
      'A1234AA',
      'evidence',
      expect.not.objectContaining({ draftId: expect.anything() }),
    )
  })

  it('sends it on with its answers when the draft has moved to another prison number', async () => {
    draftReportService.findPrisonNumberForDraft.mockResolvedValue('B2222BB')

    await request(app)
      .post('/report/A1234AA/evidence')
      .send({ ...answers, draftId: '12' })
      .expect(307)
      .expect('Location', '/report/B2222BB/evidence')

    expect(draftReportService.process).not.toHaveBeenCalled()
  })

  it('does not save it when the draft is no longer in progress, and tells the user', async () => {
    draftReportService.findPrisonNumberForDraft.mockResolvedValue(undefined)

    const res = await request(app)
      .post('/report/A1234AA/evidence')
      .send({ ...answers, draftId: '12' })
      .expect(409)

    expect(res.text).toContain('Your changes have not been saved')
    expect(draftReportService.process).not.toHaveBeenCalled()
  })

  it.each(['abc', '1234567890', '1 or 1=1', ['12'], { toString: null }])(
    'does not save it for an ID that cannot be a draft: %j',
    async draftId => {
      await request(app)
        .post('/report/A1234AA/evidence')
        .send({ ...answers, draftId })
        .expect(409)

      expect(draftReportService.findPrisonNumberForDraft).not.toHaveBeenCalled()
      expect(draftReportService.process).not.toHaveBeenCalled()
    },
  )

  it('saves it when there was no draft when it was opened', async () => {
    await request(app).post('/report/A1234AA/evidence').send(answers).expect(302)

    expect(draftReportService.findPrisonNumberForDraft).not.toHaveBeenCalled()
    expect(draftReportService.process).toHaveBeenCalledTimes(1)
  })

  it('does not submit a report that is no longer in progress', async () => {
    draftReportService.findPrisonNumberForDraft.mockResolvedValue(undefined)

    await request(app).post('/report/A1234AA/check-your-answers').send({ draftId: '12' }).expect(409)

    expect(draftReportService.submit).not.toHaveBeenCalled()
  })
})

it.each([
  'formPages/formTemplate',
  'formPages/addingStaff/delete-staff-member',
  'formPages/addingStaff/select-staff-member',
  'formPages/addingStaff/staff-member-name',
  'formPages/incident/changePrison',
  'formPages/incident/report-may-already-exist',
  'pages/check-your-answers',
])('every form in %s holds the draft ID', view => {
  const html = fs.readFileSync(path.join(process.cwd(), 'server/views', `${view}.html`), 'utf8')

  expect(html.match(/partials\/draftId\.html/g)).toHaveLength(html.match(/<form /g).length)
})
