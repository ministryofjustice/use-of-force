import type { RequestHandler } from 'express'
import logger from '../../log'
import type UserService from '../services/userService'

// Sets the active caseload and the list of all the user's caseloads on res.locals.user from the session. The session
// values are refreshed from the front end components response on each page (see feComponentsMiddleware). Manage Users
// is only asked when the session has no active caseload, for example when the components call failed at sign-in.
export default function setUserActiveCaseLoadId(userService: UserService): RequestHandler {
  return async (req, res, next) => {
    const { user } = res.locals
    if (!user) {
      return next()
    }

    if (!req.session.activeCaseLoadId && user.authSource === 'nomis') {
      try {
        req.session.activeCaseLoadId = await userService.getActiveCaseLoadId(user.token)
      } catch (error) {
        logger.error(error, `Failed to retrieve active caseload for: ${user.username}`)
      }
    }

    user.activeCaseLoadId = req.session.activeCaseLoadId
    user.caseLoadIds = req.session.caseLoadIds
    return next()
  }
}
