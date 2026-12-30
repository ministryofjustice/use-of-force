import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type DraftReportService from '../../services/drafts/draftReportService'
import { samePageForPrisoner } from './bookingAddresses'
import logger from '../../../log'

const DRAFT_ID = /^\d{1,9}$/ // within the range of a report ID in the database

/**
 * Makes sure a form is only saved to the draft it was opened for. Drafts are found by prisoner, so without this a form
 * left open could be saved to a different draft for the same prisoner.
 *
 * Each form holds the ID of its draft (partials/draftId.html). When it is sent:
 * - if the draft has moved to another prison number, because the prisoner's records were merged, the form follows it
 * - if the draft has been submitted, deleted or replaced, nothing is saved and the user is told
 * - if there was no draft when the form was opened, it is saved as usual. This allows the first page to be sent twice,
 *   for example after using the back button.
 */
export default function sameDraft(draftReportService: DraftReportService): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { prisonNumber } = req.params
      const { username } = res.locals.user

      if (req.method === 'GET') {
        res.locals.draftId = await draftReportService.getEditableDraftId(username, prisonNumber)
        return next()
      }

      const draftId = req.body?.draftId
      if (!draftId) {
        return next()
      }

      const currentPrisonNumber =
        typeof draftId === 'string' && DRAFT_ID.test(draftId)
          ? await draftReportService.findPrisonNumberForDraft(username, Number(draftId))
          : undefined
      if (!currentPrisonNumber) {
        logger.warn(`Did not save a form for user: ${username} because its draft is no longer in progress`)
        res.status(409)
        return res.render('formPages/incident/changes-not-saved')
      }
      if (currentPrisonNumber !== prisonNumber) {
        return res.redirect(307, samePageForPrisoner(req, currentPrisonNumber))
      }
      return next()
    } catch (error) {
      return next(error)
    }
  }
}
