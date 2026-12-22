import type { AuditService, PageViewEventDetails } from '@ministryofjustice/hmpps-audit-client'
import type { RequestHandler } from 'express'

import logger from '../../log'

type RenderCallback = (err: Error, html: string) => void
type ResRender = (view: string, options?: object, callback?: RenderCallback) => void

type AuditPageViewEvent = 'VIEW_USE_OF_FORCE_PAGE_ATTEMPT' | 'VIEW_USE_OF_FORCE_PAGE_SUCCESS'

/**
 * Requests that are not page views. `/api/` serves the prisoner photo shown on report pages, so
 * auditing it would double-count each of those pages.
 */
const notPageViews = [/^\/api\//]

/**
 * Audits page views to HMPPS Audit.
 *
 * Emits VIEW_USE_OF_FORCE_PAGE_ATTEMPT once the response closes – covering redirects, errors and
 * requests refused by the authorisation middleware or a route's role checks – and
 * VIEW_USE_OF_FORCE_PAGE_SUCCESS when a page renders successfully.
 *
 * The event names are service-specific (VIEW_<SERVICE>_PAGE_*), as HMPPS Audit asked.
 *
 * Most pages are addressed by report or statement ID, and the pages that create a report by prison
 * number. The subject is not set; the page address, which holds those IDs, is recorded in the details.
 *
 * Mount after the current user is known but before authorisation, so that refused requests are still
 * recorded as attempts. Health checks, static resources and the sign-in routes are mounted earlier in
 * app.ts so never reach here.
 */
export default function auditPageView(auditService: Pick<AuditService, 'logAuditEvent'>): RequestHandler {
  return (req, res, next) => {
    const who = res.locals.user?.username
    const isIgnoredPath = notPageViews.some(pattern => pattern.test(req.originalUrl))
    if (!who || isIgnoredPath) {
      next()
      return
    }

    const auditEvent: PageViewEventDetails = {
      who,
      correlationId: req.id,
      subjectType: 'NOT_APPLICABLE',
      details: { pageUrl: req.originalUrl },
    }

    res.prependOnceListener('close', () => {
      logPageView(auditService, auditEvent, 'VIEW_USE_OF_FORCE_PAGE_ATTEMPT')
    })

    const resRender = res.render as ResRender
    res.render = ((view: string, options?: object | RenderCallback, callback?: RenderCallback) => {
      // callers that handle the rendered html themselves are not sending a page, so are not audited
      if (typeof options === 'function' || callback) {
        resRender.call(res, view, options as object, callback)
        return
      }
      resRender.call(res, view, options, (err: Error, html: string) => {
        if (err) {
          next(err)
          return
        }
        // send the page first: auditing must never delay or break rendering
        res.send(html)
        // error and forbidden pages are rendered too, but are not successful page views
        if (res.statusCode < 400) {
          logPageView(auditService, auditEvent, 'VIEW_USE_OF_FORCE_PAGE_SUCCESS')
        }
      })
    }) as typeof res.render

    next()
  }
}

function logPageView(
  auditService: Pick<AuditService, 'logAuditEvent'>,
  auditEvent: PageViewEventDetails,
  what: AuditPageViewEvent,
): void {
  // auditing must not be able to break page rendering, so never throw
  auditService.logAuditEvent({ ...auditEvent, what }, { throwOnError: false, logOnError: true }).catch(error => {
    logger.error(error, 'Failed to audit page view')
  })
}
