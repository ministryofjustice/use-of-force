import http from 'http'
import type { AddressInfo } from 'net'
import request from 'supertest'
import { appWithAllRoutes } from '../__test/appSetup'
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
  draftReportService.getCurrentEditableDraft.mockResolvedValue({})
  offenderService.getOffenderDetails.mockResolvedValue({})
  authService.getSystemClientToken.mockResolvedValue('user1-system-token')
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('addresses that use a booking', () => {
  it('sends a page on to the same page for the prisoner', () => {
    draftReportService.findPrisonNumberForBooking.mockResolvedValue('A1234AA')

    return request(app)
      .get('/report/1001/report-use-of-force')
      .expect(302)
      .expect('Location', '/report/A1234AA/report-use-of-force')
      .expect(() => {
        expect(draftReportService.findPrisonNumberForBooking).toHaveBeenCalledWith('user1', 1001)
        expect(offenderService.getOffenderDetails).not.toHaveBeenCalled()
      })
  })

  it('keeps the rest of the address', () => {
    draftReportService.findPrisonNumberForBooking.mockResolvedValue('A1234AA')

    return request(app)
      .get('/report/1001/report-may-already-exist?submission=save-and-continue')
      .expect(302)
      .expect('Location', '/report/A1234AA/report-may-already-exist?submission=save-and-continue')
  })

  it('sends a form on with its answers', () => {
    draftReportService.findPrisonNumberForBooking.mockResolvedValue('A1234AA')

    return request(app)
      .post('/report/1001/incident-details')
      .send({ submitType: 'save-and-return' })
      .expect(307)
      .expect('Location', '/report/A1234AA/incident-details')
      .expect(() => {
        expect(draftReportService.process).not.toHaveBeenCalled()
      })
  })

  it.each([
    ['in capitals', '/REPORT/1001/report-use-of-force'],
    ['percent-encoded', '/report/%31%30%30%31/report-use-of-force'],
  ])('sends an address written %s to the prisoner page, not back to itself', (_, address) => {
    draftReportService.findPrisonNumberForBooking.mockResolvedValue('A1234AA')

    return request(app).get(address).expect(302).expect('Location', '/report/A1234AA/report-use-of-force')
  })

  it('stays on this site when the request names another site', async () => {
    draftReportService.findPrisonNumberForBooking.mockResolvedValue('A1234AA')
    const server = app.listen(0)
    try {
      const { port } = server.address() as AddressInfo
      // a request line can give a whole address, which Express routes by its path
      const location = await new Promise<string>((resolve, reject) => {
        http
          .get({ host: 'localhost', port, path: 'http://evil.example/report/1001/report-use-of-force' }, res => {
            res.resume()
            resolve(res.headers.location)
          })
          .on('error', reject)
      })
      expect(location).toEqual('/report/A1234AA/report-use-of-force')
    } finally {
      server.close()
    }
  })

  it.each(['/report/1001', '/report/A1234AA'])('is not found when no page is given: %s', address => {
    return request(app).get(address).expect(404)
  })

  it('is not found for a number too long to be a booking', () => {
    return request(app)
      .get('/report/1234567890123456/report-use-of-force')
      .expect(404)
      .expect(() => {
        expect(draftReportService.findPrisonNumberForBooking).not.toHaveBeenCalled()
      })
  })

  it('is not found when no prisoner has the booking', () => {
    draftReportService.findPrisonNumberForBooking.mockResolvedValue(undefined)

    return request(app)
      .get('/report/1001/report-use-of-force')
      .expect(404)
      .expect(() => {
        expect(offenderService.getOffenderDetails).not.toHaveBeenCalled()
      })
  })
})

describe('addresses that use a prison number', () => {
  it('shows the page without looking up a booking', () => {
    return request(app)
      .get('/report/A1234AA/report-use-of-force')
      .expect(200)
      .expect(() => {
        expect(draftReportService.findPrisonNumberForBooking).not.toHaveBeenCalled()
      })
  })

  it.each(['a1234aa', 'A1234', 'A1234AA1', '1001A', '-35'])('is not found for %s', value => {
    return request(app)
      .get(`/report/${value}/report-use-of-force`)
      .expect(404)
      .expect(() => {
        expect(draftReportService.findPrisonNumberForBooking).not.toHaveBeenCalled()
        expect(offenderService.getOffenderDetails).not.toHaveBeenCalled()
      })
  })
})
