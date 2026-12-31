import express from 'express'
import request from 'supertest'

import type { AuditService } from '@ministryofjustice/hmpps-audit-client'

import { appWithAllRoutes, user } from '../routes/__test/appSetup'
import AuthService from '../services/authService'
import OffenderService from '../services/offenderService'
import StatementService from '../services/statementService'
import { PageResponse } from '../utils/page'
import auditPageView from './auditPageView'

jest.mock('../services/authService')
jest.mock('../services/offenderService')
jest.mock('../services/statementService')

const auditService = { logAuditEvent: jest.fn() } as unknown as jest.Mocked<AuditService>
const authService = new AuthService(null) as jest.Mocked<AuthService>
const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>
const statementService = new StatementService(null, null, null, null) as jest.Mocked<StatementService>

/** The app as the route tests build it, which mounts the audit middleware as app.ts does */
const app = (userSupplier = () => user) =>
  appWithAllRoutes({ auditService, authService, offenderService, statementService }, userSupplier)

/** audit events logged, in the order the audit service saw them */
function loggedEvents() {
  return auditService.logAuditEvent.mock.calls.map(([event]) => event.what)
}

beforeEach(() => {
  jest.clearAllMocks()
  auditService.logAuditEvent.mockResolvedValue(undefined)
  authService.getSystemClientToken.mockResolvedValue('a-token')
  statementService.getStatements.mockResolvedValue(
    new PageResponse({ min: 0, max: 0, page: 1, totalCount: 0, totalPages: 1 }, []),
  )
})

describe('auditPageView', () => {
  it('logs a page view and an access attempt when a page renders', async () => {
    await request(app()).get('/your-statements').expect(200)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_SUCCESS', 'VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('passes the username, subject and page url to the audit service, never throwing', async () => {
    await request(app()).get('/your-statements?page=2').expect(200)

    // the correlation id is the request id, which app.ts sets and the test app does not
    expect(auditService.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        what: 'VIEW_USE_OF_FORCE_PAGE_SUCCESS',
        who: 'user1',
        subjectType: 'NOT_APPLICABLE',
        details: { pageUrl: '/your-statements?page=2' },
      }),
      { throwOnError: false, logOnError: true },
    )
  })

  it('does not audit the prisoner photo, which report pages request', async () => {
    offenderService.getOffenderImage.mockRejectedValue(new Error('no photo'))

    await request(app()).get('/api/offender/A1234AA/image').expect(200)

    expect(auditService.logAuditEvent).not.toHaveBeenCalled()
  })

  it('logs only an attempt when a request is redirected', async () => {
    await request(app()).get('/').expect(302)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('logs only an attempt when there is no such page', async () => {
    await request(app()).get('/no/such/page').expect(404)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('logs only an attempt when the page fails and the error page is shown', async () => {
    statementService.getStatements.mockRejectedValue(new Error('API down'))

    await request(app()).get('/your-statements').expect(500)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('does not audit when there is no signed-in user', async () => {
    await request(app(() => undefined)).get('/no/such/page')

    expect(auditService.logAuditEvent).not.toHaveBeenCalled()
  })

  it('does not audit form submissions', async () => {
    await request(app()).post('/no/such/page').expect(404)

    expect(auditService.logAuditEvent).not.toHaveBeenCalled()
  })

  it('still serves the page when auditing fails', async () => {
    auditService.logAuditEvent.mockRejectedValue(new Error('SQS is down'))

    await request(app())
      .get('/your-statements')
      .expect(200)
      .expect(res => expect(res.text).toContain('Use of force incidents'))
  })

  /**
   * No route renders with its own callback or fails inside the template engine, so these cases use a
   * minimal app whose `res.render` stub the middleware wraps, as it wraps the real renderer.
   */
  describe('wrapping res.render', () => {
    const renderedHtml = '<html lang="en">page</html>'

    const appRendering = (render: (callback: (err: Error | null, html: string) => void) => void) => {
      const minimalApp = express()
      minimalApp.use((_req, res, next) => {
        res.locals.user = user
        res.render = ((_view: string, _options?: object, callback?: (err: Error | null, html: string) => void) =>
          render(callback ?? ((err, html) => (err ? next(err) : res.send(html))))) as typeof res.render
        next()
      })
      minimalApp.get('*', auditPageView(auditService))
      return minimalApp
    }

    it('leaves renders with their own callback alone, auditing only the attempt', async () => {
      const minimalApp = appRendering(callback => callback(null, renderedHtml))
      minimalApp.get('/fragment', (_req, res) => {
        res.render('pages/fragment', {}, (_err: Error, html: string) => res.send(`wrapped ${html}`))
      })

      await request(minimalApp).get('/fragment').expect(200).expect(`wrapped ${renderedHtml}`)

      expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
    })

    it('passes render errors on and does not log a page view', async () => {
      const minimalApp = appRendering(callback => callback(new Error('render failed'), ''))
      minimalApp.get('/page', (_req, res) => res.render('pages/page'))
      minimalApp.use((_error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        res.status(500).send('error')
      })

      await request(minimalApp).get('/page').expect(500)

      expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
    })
  })
})
