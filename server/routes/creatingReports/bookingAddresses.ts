import type { NextFunction, Request, Response } from 'express'
import createError from 'http-errors'
import type DraftReportService from '../../services/drafts/draftReportService'

const PRISON_NUMBER = /^[A-Z]\d{4}[A-Z]{2}$/
const BOOKING_ID = /^\d{1,15}$/ // within the range a booking ID can safely be held as a number

/** The address of the page requested, for another prison number. */
export const samePageForPrisoner = (req: Request, prisonNumber: string): string => {
  // Built from the path, never the whole request address, so the redirect always stays on this site
  const queryStart = req.originalUrl.indexOf('?')
  const query = queryStart === -1 ? '' : req.originalUrl.slice(queryStart)
  const path = `${req.baseUrl}${req.path}`.replace(/^\/report\/[^/]+\//i, `/report/${prisonNumber}/`)
  return `${path}${query}`
}

/**
 * The pages that create a report are addressed by prison number. Older addresses used a booking ID, and the prisoner
 * profile still links with one, so those are sent on to the same page for the prisoner. A form sent to an old address
 * is sent on with its answers (307). Anything else is not found.
 */
export default function prisonNumberParam(draftReportService: DraftReportService) {
  return async (req: Request, res: Response, next: NextFunction, value: string): Promise<void> => {
    try {
      if (PRISON_NUMBER.test(value)) {
        return next()
      }
      if (!BOOKING_ID.test(value)) {
        return next(createError(404, 'Not found'))
      }
      const prisonNumber = await draftReportService.findPrisonNumberForBooking(res.locals.user.username, Number(value))
      if (!prisonNumber) {
        return next(createError(404, 'Not found'))
      }
      return res.redirect(req.method === 'GET' ? 302 : 307, samePageForPrisoner(req, prisonNumber))
    } catch (error) {
      return next(error)
    }
  }
}
