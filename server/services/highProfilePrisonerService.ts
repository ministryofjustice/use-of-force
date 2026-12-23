import type { PermissionsService } from '@ministryofjustice/hmpps-prison-permissions-lib'

import logger from '../../log'
import config from '../config'
import type { LoggedInUser } from '../@types/uof'

/** Shown in place of the prison and cell of a restricted prisoner */
export const RESTRICTED = 'Restricted'

export type UserWithCaseLoads = Pick<LoggedInUser, 'username' | 'activeCaseLoadId' | 'caseLoadIds'>

export type PrisonerWithPrison = {
  prisonerNumber: string
  prisonId?: string
}

const notInPrison = ['TRN', 'OUT']

/**
 * The caseload list comes from the front end components. If it is missing, only the active caseload is known to belong
 * to the user, so every other prison is treated as outside their caseloads.
 */
export const isInCaseLoads = (prisonId: string, user: UserWithCaseLoads): boolean =>
  (user.caseLoadIds ?? [user.activeCaseLoadId]).includes(prisonId)

/**
 * Same rule as the high-profile prisoner check in hmpps-prison-permissions-lib: a prisoner who is being transferred
 * or has left prison is not treated as being outside the user's caseloads
 */
const isInPrisonOutsideCaseLoads = ({ prisonId }: PrisonerWithPrison, user: UserWithCaseLoads): boolean =>
  Boolean(prisonId) && !notInPrison.includes(prisonId) && !isInCaseLoads(prisonId, user)

/**
 * Finds the high-profile prisoners whose photo, prison and cell must be hidden from a user who does not have the
 * prisoner's current prison in their caseloads
 */
export default class HighProfilePrisonerService {
  constructor(private readonly permissionsService: Pick<PermissionsService, 'checkHighProfilePrisonerStatuses'>) {}

  /**
   * If the check fails, every prisoner outside the user's caseloads is treated as restricted, so that a fault cannot
   * reveal where a high-profile prisoner is held
   */
  async getRestrictedPrisonerNumbers(prisoners: PrisonerWithPrison[], user: UserWithCaseLoads): Promise<Set<string>> {
    if (!config.featureFlagHighProfilePrisonersEnabled) {
      return new Set()
    }

    const prisonerNumbers = new Set(
      prisoners
        .filter(prisoner => isInPrisonOutsideCaseLoads(prisoner, user))
        .map(({ prisonerNumber }) => prisonerNumber),
    )
    if (prisonerNumbers.size === 0) {
      return new Set()
    }

    try {
      return await this.permissionsService.checkHighProfilePrisonerStatuses([...prisonerNumbers])
    } catch (error) {
      logger.error(error, 'High-profile prisoner check failed: hiding details of all prisoners outside caseloads')
      return prisonerNumbers
    }
  }

  async isRestricted(prisoner: PrisonerWithPrison, user: UserWithCaseLoads): Promise<boolean> {
    const restrictedPrisonerNumbers = await this.getRestrictedPrisonerNumbers([prisoner], user)
    return restrictedPrisonerNumbers.has(prisoner.prisonerNumber)
  }
}
