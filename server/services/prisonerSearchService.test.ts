import PrisonerSearchService from './prisonerSearchService'
import { PrisonRegisterClient, PrisonerSearchClient } from '../data'
import { Prison } from '../data/prisonClientTypes'
import AuthService from './authService'
import HighProfilePrisonerService from './highProfilePrisonerService'

jest.mock('../data')
jest.mock('../services/authService')
jest.mock('./highProfilePrisonerService')

const prisonRegisterClient = new PrisonRegisterClient() as jest.Mocked<PrisonRegisterClient>
const prisonerSearchClient = new PrisonerSearchClient() as jest.Mocked<PrisonerSearchClient>
const authService = new AuthService(null) as jest.Mocked<AuthService>
const highProfilePrisonerService = new HighProfilePrisonerService(null) as jest.Mocked<HighProfilePrisonerService>
const user = { username: 'user1', activeCaseLoadId: 'LEI', caseLoadIds: ['LEI'] }

let service: PrisonerSearchService

beforeEach(() => {
  authService.getSystemClientToken.mockResolvedValue('user1-token-1')
  highProfilePrisonerService.getRestrictedPrisonerNumbers.mockResolvedValue(new Set())
  service = new PrisonerSearchService(
    prisonerSearchClient,
    prisonRegisterClient,
    authService,
    highProfilePrisonerService,
  )
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('prisonerSearchService', () => {
  describe('search', () => {
    it('search passes down arg', async () => {
      prisonRegisterClient.getPrisons.mockResolvedValue([{ agencyId: 'MDI', description: 'HMP Moorland' } as Prison])

      prisonerSearchClient.search.mockResolvedValue([
        {
          bookingId: 1,
          firstName: 'JOHN',
          lastName: 'SMITH',
          prisonId: 'MDI',
          prisonerNumber: 'AAA122AB',
        },
      ])
      const results = await service.search(user, { prisonNumber: 'ABC123AA' })
      expect(results).toStrictEqual([
        {
          bookingId: 1,
          name: 'Smith, John',
          prison: 'HMP Moorland',
          prisonNumber: 'AAA122AB',
        },
      ])
      expect(prisonerSearchClient.search).toHaveBeenCalledWith({ prisonNumber: 'ABC123AA' }, 'user1-token-1')
    })

    it('hides the prison of restricted prisoners only, who can still be selected', async () => {
      prisonRegisterClient.getPrisons.mockResolvedValue([{ agencyId: 'MDI', description: 'HMP Moorland' } as Prison])
      const prisoners = [
        { bookingId: 1, firstName: 'JOHN', lastName: 'SMITH', prisonId: 'MDI', prisonerNumber: 'A1111AA' },
        { bookingId: 2, firstName: 'JIM', lastName: 'SMITH', prisonId: 'MDI', prisonerNumber: 'B2222BB' },
      ]
      prisonerSearchClient.search.mockResolvedValue(prisoners)
      highProfilePrisonerService.getRestrictedPrisonerNumbers.mockResolvedValue(new Set(['B2222BB']))

      const results = await service.search(user, { prisonNumber: 'A1111AA' })

      expect(results).toStrictEqual([
        { bookingId: 1, name: 'Smith, John', prison: 'HMP Moorland', prisonNumber: 'A1111AA' },
        { bookingId: 2, name: 'Smith, Jim', prison: 'Restricted', prisonNumber: 'B2222BB' },
      ])
      expect(highProfilePrisonerService.getRestrictedPrisonerNumbers).toHaveBeenCalledTimes(1)
      expect(highProfilePrisonerService.getRestrictedPrisonerNumbers).toHaveBeenCalledWith(prisoners, user)
    })

    it('leaves restricted prisoners out of a search by prison, which would show where they are', async () => {
      prisonRegisterClient.getPrisons.mockResolvedValue([{ agencyId: 'MDI', description: 'HMP Moorland' } as Prison])
      prisonerSearchClient.search.mockResolvedValue([
        { bookingId: 1, firstName: 'JOHN', lastName: 'SMITH', prisonId: 'MDI', prisonerNumber: 'A1111AA' },
        { bookingId: 2, firstName: 'JIM', lastName: 'SMITH', prisonId: 'MDI', prisonerNumber: 'B2222BB' },
      ])
      highProfilePrisonerService.getRestrictedPrisonerNumbers.mockResolvedValue(new Set(['B2222BB']))

      const results = await service.search(user, { lastName: 'Smith', agencyId: 'MDI' })

      expect(results).toStrictEqual([
        { bookingId: 1, name: 'Smith, John', prison: 'HMP Moorland', prisonNumber: 'A1111AA' },
      ])
    })
  })

  describe('getPrisons', () => {
    it('get Prisons passes down arg', async () => {
      const expected = [{ agencyId: 'MDI', description: 'HMP Moorlands' } as Prison]
      prisonRegisterClient.getPrisons.mockResolvedValue(expected)
      const results = await service.getPrisons('user1')
      expect(results).toStrictEqual(expected)
      expect(prisonRegisterClient.getPrisons).toHaveBeenCalledWith('user1-token-1')
    })

    it('sorts lists of Prisons alphabetically', async () => {
      const unsortedPrisonList = [
        { agencyId: 'RSI', description: 'HMP Risley' },
        { agencyId: 'MDI', description: 'HMP Moorlands' },
        { agencyId: 'LEI', description: 'HMP Leeds' },
      ] as Prison[]
      prisonRegisterClient.getPrisons.mockResolvedValue(unsortedPrisonList)
      const results = await service.getPrisons('user1')
      expect(results).toStrictEqual([
        { agencyId: 'LEI', description: 'HMP Leeds' },
        { agencyId: 'MDI', description: 'HMP Moorlands' },
        { agencyId: 'RSI', description: 'HMP Risley' },
      ])
    })
  })
})
