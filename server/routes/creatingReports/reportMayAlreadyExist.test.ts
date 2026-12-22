import request from 'supertest'
import { appWithAllRoutes, user } from '../__test/appSetup'
import DraftReportService from '../../services/drafts/draftReportService'
import AuthService from '../../services/authService'
import OffenderService from '../../services/offenderService'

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
  offenderService.getOffenderDetails.mockResolvedValue({})
  draftReportService.getCurrentDraft.mockResolvedValue(null)
  authService.getSystemClientToken.mockResolvedValue('user1-system-token')
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('/report-may-already-exist', () => {
  describe('GET', () => {
    it('should get offender name', () => {
      return request(app)
        .get('/report/A1234AA/report-may-already-exist')
        .expect('Content-Type', /html/)
        .expect(() => {
          expect(offenderService.getOffenderDetails).toHaveBeenCalledTimes(1)
          expect(offenderService.getOffenderDetails).toHaveBeenCalledWith('A1234AA', user)
        })
    })

    it('should get current draft report', () => {
      return request(app)
        .get('/report/A1234AA/report-may-already-exist')
        .expect('Content-Type', /html/)
        .expect(() => {
          expect(draftReportService.getCurrentDraft).toHaveBeenCalledTimes(1)
          expect(draftReportService.getCurrentDraft).toHaveBeenCalledWith('user1', 'A1234AA')
        })
    })

    it.each([
      [true, { isRestricted: true }],
      [false, {}],
    ])(
      'should say whether the prisoner is restricted when looking for duplicates: %s',
      async (isRestricted, details) => {
        offenderService.getOffenderDetails.mockResolvedValue(details)
        draftReportService.getCurrentDraft.mockResolvedValue({ id: 1, incidentDate: '2026-12-01T10:00:00' })
        draftReportService.getPotentialDuplicates.mockResolvedValue([])

        await request(app).get('/report/A1234AA/report-may-already-exist').expect(200)

        expect(draftReportService.getPotentialDuplicates).toHaveBeenCalledWith(
          'A1234AA',
          expect.anything(),
          user,
          isRestricted,
        )
      },
    )

    it('should redirect if no current draft report', () => {
      draftReportService.getCurrentDraft.mockResolvedValue({ id: null })
      return request(app)
        .get('/report/A1234AA/report-may-already-exist')
        .expect(302)
        .expect('Location', '/report/A1234AA/report-has-been-deleted')
    })
  })

  describe('POST', () => {
    it('should redirect to same page as user not selected either radio', () => {
      return request(app)
        .post('/report/A1234AA/report-may-already-exist')
        .send({ cancelReport: undefined })
        .expect(302)
        .expect('Location', '/report/A1234AA/report-may-already-exist')
    })
    it('should redirect to report-cancelled', () => {
      return request(app)
        .post('/report/A1234AA/report-may-already-exist')
        .send({ cancelReport: 'true' })
        .expect(302)
        .expect('Location', '/report/A1234AA/report-cancelled')
    })

    it('should redirect to tasklist as user did not select save-and-continue button', () => {
      return request(app)
        .post('/report/A1234AA/report-may-already-exist')
        .send({ cancelReport: 'false' })
        .expect(302)
        .expect('Location', '/report/A1234AA/report-use-of-force')
    })
  })
})
