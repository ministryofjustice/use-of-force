import type { RequestHandler } from 'express'
import logger from '../../log'

export default function getFrontendComponents(feComponentsService): RequestHandler {
  return async (req, res, next) => {
    try {
      const { header, footer, meta } = await feComponentsService.getFeComponents(
        ['header', 'footer'],
        res.locals.user.token,
      )
      res.locals.feComponents = {
        header: header.html,
        footer: footer.html,
        cssIncludes: [...header.css, ...footer.css],
        jsIncludes: [...header.javascript, ...footer.javascript],
      }
      // The components response is the source of truth for the user's caseloads, so they are always copied to
      // the session, including when the user no longer has any. This picks up a prison switch elsewhere in
      // DPS or a caseload removed in NOMIS. The active caseload is only kept when meta is missing or the call
      // fails. The full list is cleared instead, as it decides who can see where high-profile prisoners are held.
      if (meta) {
        req.session.activeCaseLoadId = meta.activeCaseLoad?.caseLoadId
      }
      req.session.caseLoadIds = meta?.caseLoads?.map(({ caseLoadId }) => caseLoadId)
      return next()
    } catch (error) {
      logger.error(error, 'Failed to retrieve front end components')
      req.session.caseLoadIds = undefined
      return next()
    }
  }
}
