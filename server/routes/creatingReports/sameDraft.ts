import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express'
import type DraftReportService from '../../services/drafts/draftReportService'
import DraftNotCurrentError from '../../services/drafts/draftNotCurrentError'
import { samePageForPrisoner } from './bookingAddresses'
import logger from '../../../log'

const DRAFT_ID = /^\d{1,9}$/ // within the range of a report ID in the database

const parseDraftId = (draftId: unknown): number | undefined =>
  typeof draftId === 'string' && DRAFT_ID.test(draftId) ? Number(draftId) : undefined

const changesNotSaved = (res: Response): void => {
  logger.warn(`Did not save a form for user: ${res.locals.user.username} because its draft is no longer in progress`)
  res.status(409)
  res.render('formPages/incident/changes-not-saved')
}

/**
 * Makes sure a form is only saved to the draft it was opened for. Drafts are found by prisoner, so without this a form
 * left open could be saved to a different draft for the same prisoner.
 *
 * Each form holds the ID of its draft (partials/draftId.html). When it is sent:
 * - if the draft has moved to another prison number, because the prisoner's records were merged, the form follows it
 * - if the draft has been submitted, deleted or replaced, nothing is saved and the user is told
 * - if there was no draft when the form was opened, it is saved as usual. This allows the first page to be sent twice,
 *   for example after using the back button.
 *
 * The draft can still change after this check, so the page passes res.locals.draftId on when it saves. If that draft is
 * no longer the current one by then, nothing is saved and draftNotCurrent responds.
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

      if (!req.body?.draftId) {
        return next()
      }

      const draftId = parseDraftId(req.body.draftId)
      const currentPrisonNumber = draftId && (await draftReportService.findPrisonNumberForDraft(username, draftId))
      if (!currentPrisonNumber) {
        return changesNotSaved(res)
      }
      if (currentPrisonNumber !== prisonNumber) {
        return res.redirect(307, samePageForPrisoner(req, currentPrisonNumber))
      }
      res.locals.draftId = draftId
      return next()
    } catch (error) {
      return next(error)
    }
  }
}

/**
 * Responds when the draft stopped being the current one between the check in sameDraft and the form being saved, or
 * before the page that answers were carried to (carriedAnswers.ts) was opened.
 */
export function draftNotCurrent(draftReportService: DraftReportService): ErrorRequestHandler {
  return async (error: Error, req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!(error instanceof DraftNotCurrentError)) {
      return next(error)
    }
    try {
      const { draftId, user } = res.locals
      // A form can follow its draft. Answers carried to a page cannot, as they have already been taken by this request.
      const currentPrisonNumber =
        req.method === 'POST' && draftId && (await draftReportService.findPrisonNumberForDraft(user.username, draftId))
      if (currentPrisonNumber && currentPrisonNumber !== req.params.prisonNumber) {
        return res.redirect(307, samePageForPrisoner(req, currentPrisonNumber))
      }
      return changesNotSaved(res)
    } catch (lookupError) {
      return next(lookupError)
    }
  }
}
