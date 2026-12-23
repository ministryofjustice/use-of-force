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

  async search(user: UserWithCaseLoads, form: SearchForm): Promise<PrisonerSearchApiPrisoner[]> {
    if (!isFormComplete(form)) {
      return []
    }
    const token = await this.authService.getSystemClientToken(user.username)
    const results = await this.prisonerSearchClient.search(form, token)
    const prisonNameLookup = await this.createPrisonNameLookup(token)
    const restrictedPrisonerNumbers = await this.highProfilePrisonerService.getRestrictedPrisonerNumbers(results, user)

    return results.map(prisoner => ({
      name: properCaseFullName(`${prisoner.lastName}, ${prisoner.firstName}`),
      prisonNumber: prisoner.prisonerNumber,
      prison: restrictedPrisonerNumbers.has(prisoner.prisonerNumber) ? RESTRICTED : prisonNameLookup(prisoner.prisonId),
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
