import { SearchForm } from '../data/prisonerSearchClient'
import { properCaseFullName } from '../utils/utils'
import { PrisonRegisterClient, PrisonerSearchClient } from '../data'
import type { PrisonerSearchApiPrisoner } from '../@types/prisonerSearchApi/prisonerSearchTypes'
import AuthService from './authService'
import HighProfilePrisonerService, { RESTRICTED, type UserWithCaseLoads } from './highProfilePrisonerService'

export type Prison = {
  agencyId: string
  description: string
}

export type SearchResult = {
  name: string
  prisonNumber: string
  prison: string
  bookingNumber: number
}

const isFormComplete = (form: SearchForm): boolean =>
  Boolean(form.prisonNumber || form.firstName || form.lastName || form.agencyId)

export default class PrisonerSearchService {
  constructor(
    private readonly prisonerSearchClient: PrisonerSearchClient,
    private readonly prisonRegisterClient: PrisonRegisterClient,
    private readonly authService: AuthService,
    private readonly highProfilePrisonerService: HighProfilePrisonerService,
  ) {}

  private async getPrisonsUsing(token: string): Promise<Prison[]> {
    const prisons = await this.prisonRegisterClient.getPrisons(token)
    return prisons
      .map(({ agencyId, description }) => ({ agencyId, description }))
      .sort((a, b) => a.description.localeCompare(b.description))
  }

  private async createPrisonNameLookup(token: string): Promise<(agencyId: string) => string> {
    const prisons = await this.getPrisonsUsing(token)
    return (agencyId: string): string => {
      const found = prisons.find(prison => prison.agencyId === agencyId)
      return (found && found.description) || agencyId
    }
  }

  /**
   * A search by prison leaves restricted prisoners out: finding one there would show which prison they are in. They can
   * still be found by prison number, where their prison is shown as restricted.
   */
  async search(user: UserWithCaseLoads, form: SearchForm): Promise<PrisonerSearchApiPrisoner[]> {
    if (!isFormComplete(form)) {
      return []
    }
    const token = await this.authService.getSystemClientToken(user.username)
    const results = await this.prisonerSearchClient.search(form, token)
    const prisonNameLookup = await this.createPrisonNameLookup(token)
    const restrictedPrisonerNumbers = await this.highProfilePrisonerService.getRestrictedPrisonerNumbers(results, user)

    const isRestricted = (prisoner: PrisonerSearchApiPrisoner) => restrictedPrisonerNumbers.has(prisoner.prisonerNumber)

    return results
      .filter(prisoner => !(form.agencyId && isRestricted(prisoner)))
      .map(prisoner => ({
        name: properCaseFullName(`${prisoner.lastName}, ${prisoner.firstName}`),
        prisonNumber: prisoner.prisonerNumber,
        prison: isRestricted(prisoner) ? RESTRICTED : prisonNameLookup(prisoner.prisonId),
        bookingId: prisoner.bookingId,
      }))
  }

  async getPrisons(username: string): Promise<Prison[]> {
    return this.getPrisonsUsing(await this.authService.getSystemClientToken(username))
  }

  async getPrisonerDetails(identifier: string, token: string): Promise<PrisonerSearchApiPrisoner> {
    return this.prisonerSearchClient.getPrisonerDetails(identifier, token)
  }
}
