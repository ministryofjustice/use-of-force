import type { Readable } from 'stream'
import moment from 'moment/moment'
import { splitEvery } from 'ramda'
import logger from '../../log'
import { isNilOrEmpty, properCaseName } from '../utils/utils'
import { PrisonClient, PrisonerSearchClient } from '../data'
import { MAX_PRISONER_NUMBERS_PER_REQUEST } from '../data/prisonerSearchClient'
import AuthService from './authService'

export default class OffenderService {
  constructor(
    private readonly prisonClient: PrisonClient,
    private readonly authService: AuthService,
    private readonly prisonerSearchClient: PrisonerSearchClient,
  ) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async getOffenderDetails(bookingId: number, username: string): Promise<any> {
    try {
      const token = await this.authService.getSystemClientToken(username)
      const result = await this.prisonClient.getOffenderDetails(bookingId, token)

      if (isNilOrEmpty(result)) {
        logger.warn(`No details found for bookingId=${bookingId}`)
        return []
      }

      const displayName = `${properCaseName(result.firstName ?? '')} ${properCaseName(result.lastName ?? '')}`.trim()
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

  async getOffenderImage(token: string, bookingId: string): Promise<Readable> {
    return this.prisonClient.getOffenderImage(bookingId, token)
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
