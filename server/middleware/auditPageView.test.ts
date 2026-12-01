import express from 'express'
import request from 'supertest'

import { AuditService } from '@ministryofjustice/hmpps-audit-client'

import auditPageView from './auditPageView'

jest.mock('@ministryofjustice/hmpps-audit-client')

let auditService: jest.Mocked<AuditService>

const renderedHtml = '<html lang="en">page</html>'

/**
 * Minimal app mirroring app.ts’ ordering: user first, then the audit middleware, then routes.
 *
 * `res.render` is stubbed *before* the audit middleware so that the middleware wraps the stub,
 * exactly as it wraps the real nunjucks renderer in the running app.
 */
function appWithAuditing({
  username = 'user1',
  renderFails = false,
}: { username?: string | null; renderFails?: boolean } = {}): express.Express {
  const app = express()

  app.use((req, res, next) => {
    req.id = 'request123'
    res.locals.user = username ? ({ username } as Express.Response['locals']['user']) : undefined
    res.render = ((_view: string, _options?: object, callback?: (err: Error, html: string) => void) => {
      const error = renderFails ? new Error('render failed') : null
      if (callback) {
        callback(error, renderedHtml)
      } else if (error) {
        next(error)
      } else {
        res.send(renderedHtml)
      }
    }) as typeof res.render
    next()
  })

  app.get('*', auditPageView(auditService))

  app.get('/your-statements', (_req, res) => res.render('pages/your-statements'))
  app.get('/:reportId/view-report', (_req, res) => res.render('pages/view-report'))
  app.get('/api/offender/:bookingId/image', (_req, res) => res.send('image'))
  app.get('/forbidden', (_req, res) => res.status(403).render('pages/errors/403'))
  app.get('/redirects', (_req, res) => res.redirect('/your-statements'))
  app.get('/rendered-for-someone-else', (_req, res) => {
    res.render('pages/fragment', {}, (_err: Error, html: string) => res.send(`wrapped ${html}`))
  })
  app.post('/your-statements', (_req, res) => res.render('pages/your-statements'))

  app.use((_error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).render('pages/errors/generic')
  })

  return app
}

const reportPage = '/123/view-report'

/** audit events logged, in the order the audit service saw them */
function loggedEvents() {
  return auditService.logAuditEvent.mock.calls.map(([event]) => event.what)
}

beforeEach(() => {
  auditService = new AuditService(null) as jest.Mocked<AuditService>
  auditService.logAuditEvent.mockResolvedValue(undefined)
})

describe('auditPageView', () => {
  it('logs a page view and an access attempt when a page renders', async () => {
    await request(appWithAuditing()).get(reportPage).expect(200).expect(renderedHtml)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_SUCCESS', 'VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('passes the username, correlation id and page url, and nothing else, to the audit service', async () => {
    await request(appWithAuditing()).get(`${reportPage}?page=2`).expect(200)

    expect(auditService.logAuditEvent).toHaveBeenCalledWith(
      {
        what: 'VIEW_USE_OF_FORCE_PAGE_SUCCESS',
        who: 'user1',
        correlationId: 'request123',
        subjectType: 'NOT_APPLICABLE',
        details: { pageUrl: `${reportPage}?page=2` },
      },
      { throwOnError: false, logOnError: true },
    )
  })

  it('does not audit the prisoner photo, which report pages request', async () => {
    await request(appWithAuditing()).get('/api/offender/1234/image').expect(200)

    expect(auditService.logAuditEvent).not.toHaveBeenCalled()
  })

  it('logs only an attempt when a request does not render a page', async () => {
    await request(appWithAuditing()).get('/no/such/page').expect(404)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('logs only an attempt when a request is redirected', async () => {
    await request(appWithAuditing()).get('/redirects').expect(302)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('logs only an attempt when a forbidden page is rendered', async () => {
    await request(appWithAuditing()).get('/forbidden').expect(403)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('does not audit when there is no signed-in user', async () => {
    await request(appWithAuditing({ username: null }))
      .get(reportPage)
      .expect(200)

    expect(auditService.logAuditEvent).not.toHaveBeenCalled()
  })

  it('does not audit form submissions', async () => {
    await request(appWithAuditing()).post('/your-statements').expect(200)

    expect(auditService.logAuditEvent).not.toHaveBeenCalled()
  })

  it('leaves renders with their own callback alone, auditing only the attempt', async () => {
    await request(appWithAuditing()).get('/rendered-for-someone-else').expect(200).expect(`wrapped ${renderedHtml}`)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })

  it('still serves the page when auditing fails', async () => {
    auditService.logAuditEvent.mockRejectedValue(new Error('SQS is down'))

    await request(appWithAuditing()).get(reportPage).expect(200).expect(renderedHtml)
  })

  it('passes render errors to the error handler and does not log a page view', async () => {
    await request(appWithAuditing({ renderFails: true }))
      .get(reportPage)
      .expect(500)

    expect(loggedEvents()).toEqual(['VIEW_USE_OF_FORCE_PAGE_ATTEMPT'])
  })
})
