import type { Readable } from 'stream'
import moment from 'moment/moment'
import { splitEvery } from 'ramda'
import logger from '../../log'
import { firstNameLastName, isNilOrEmpty, properCaseName } from '../utils/utils'
import { PrisonClient, PrisonerSearchClient } from '../data'
import { MAX_PRISONER_NUMBERS_PER_REQUEST } from '../data/prisonerSearchClient'
import AuthService from './authService'
import HighProfilePrisonerService, { RESTRICTED, type UserWithCaseLoads } from './highProfilePrisonerService'
import config from '../config'
import type { PrisonerIdentifiers } from '../data/incidentClientTypes'

export default class OffenderService {
  constructor(
    private readonly prisonClient: PrisonClient,
    private readonly authService: AuthService,
    private readonly prisonerSearchClient: PrisonerSearchClient,
    private readonly highProfilePrisonerService: HighProfilePrisonerService,
  ) {}

  /**
   * The prisoner's details for the pages that create a report. The prison and cell are hidden if the prisoner is
   * high-profile and outside the user's caseloads, so a restricted prisoner has no agencyId
   * and has isRestricted set.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async getOffenderDetails(bookingId: number, user: UserWithCaseLoads): Promise<any> {
    const details = await this.getBookingDetails(bookingId, user.username)
    const isRestricted = await this.highProfilePrisonerService.isRestricted(
      { prisonerNumber: details.offenderNo, prisonId: details.agencyId },
      user,
    )
    return isRestricted
      ? {
          ...details,
          isRestricted: true,
          agencyId: undefined,
          assignedLivingUnitId: undefined,
          assignedLivingUnit: { agencyName: RESTRICTED, description: RESTRICTED },
        }
      : details
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async getBookingDetails(bookingId: number, username: string): Promise<any> {
    try {
      const token = await this.authService.getSystemClientToken(username)
      const result = await this.prisonClient.getOffenderDetails(bookingId, token)

      if (isNilOrEmpty(result)) {
        logger.warn(`No details found for bookingId=${bookingId}`)
        return []
      }

      const displayName = firstNameLastName(result)
      const dateOfBirth = moment(result.dateOfBirth).format('YYYY-MM-DD')
      return {
        displayName,
        ...result,
        dateOfBirth,
      }
    } catch (error) {
      logger.error(error, 'Error during getOffenderDetails')
      throw error
    }
  }

  // Looks the prisoner up by prison number for an existing report or statement. Prisoner Search drops a
  // prison number when two records are merged, and Use of Force does not yet update reports on a merge
  // (IR-2238, IR-2239), so for those reports this falls back to the booking lookup.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async getPrisonerDetails(prisoner: PrisonerIdentifiers, username: string): Promise<any> {
    const { offenderNo, bookingId } = prisoner
    const token = await this.authService.getSystemClientToken(username)
    try {
      const result = await this.prisonerSearchClient.getPrisonerDetails(offenderNo, token)
      return {
        displayName: firstNameLastName(result),
        firstName: result.firstName,
        lastName: result.lastName,
        offenderNo: result.prisonerNumber,
        dateOfBirth: result.dateOfBirth,
        status: result.status,
        agencyId: result.prisonId,
        assignedLivingUnit: {
          agencyId: result.prisonId,
          agencyName: result.prisonName,
          description: result.cellLocation,
        },
      }
    } catch (error) {
      if (error?.status === 404) {
        logger.warn(
          `Prisoner not found in Prisoner Search, using the booking instead: prisonerNumber=${offenderNo}, bookingId=${bookingId}`,
        )
        return this.getBookingDetails(bookingId, username)
      }
      logger.error(error, `Error during getPrisonerDetails: prisonerNumber=${offenderNo}`)
      throw error
    }
  }

  /**
   * The photo from the prisoner's main (latest) booking, as the banner shows their current details.
   * Returns null if the prisoner is high-profile and outside the user's caseloads.
   */
  async getOffenderImage(token: string, offenderNo: string, user: UserWithCaseLoads): Promise<Readable | null> {
    if (config.featureFlagHighProfilePrisonersEnabled) {
      const prisoner = await this.prisonerSearchClient.getPrisonerDetails(offenderNo, token)
      if (await this.highProfilePrisonerService.isRestricted(prisoner, user)) {
        return null
      }
    }
    return this.prisonClient.getOffenderImage(offenderNo, token)
  }

  private fullName({ firstName, lastName }: { firstName?: string | null; lastName?: string | null }): string {
    return `${properCaseName(lastName ?? '')}, ${properCaseName(firstName ?? '')}`.trim()
  }

  async getOffenderNames(token: string, offenderNos: string[]): Promise<{ [offenderNo: string]: string }> {
    if (offenderNos.length === 0) {
      return {}
    }
    const uniqueNos = [...new Set(offenderNos)]
    const batches = splitEvery(MAX_PRISONER_NUMBERS_PER_REQUEST, uniqueNos)
    const results = await Promise.all(batches.map(batch => this.prisonerSearchClient.getPrisonerNames(batch, token)))

    return Object.fromEntries(results.flat().map(prisoner => [prisoner.prisonerNumber, this.fullName(prisoner)]))
  }
}
