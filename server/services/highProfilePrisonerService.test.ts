import config from '../config'
import logger from '../../log'
import HighProfilePrisonerService from './highProfilePrisonerService'

jest.mock('../../log')

const permissionsService = { checkHighProfilePrisonerStatuses: jest.fn() }
const service = new HighProfilePrisonerService(permissionsService)

const user = { username: 'user1', activeCaseLoadId: 'MDI', caseLoadIds: ['MDI', 'LEI'] }

const inCaseLoad = { prisonerNumber: 'A1111AA', prisonId: 'LEI' }
const outsideCaseLoad = { prisonerNumber: 'B2222BB', prisonId: 'BXI' }
const alsoOutsideCaseLoad = { prisonerNumber: 'C3333CC', prisonId: 'WWI' }

describe('highProfilePrisonerService', () => {
  const wasEnabled = config.featureFlagHighProfilePrisonersEnabled

  beforeEach(() => {
    jest.resetAllMocks()
    config.featureFlagHighProfilePrisonersEnabled = true
    permissionsService.checkHighProfilePrisonerStatuses.mockResolvedValue(new Set())
  })

  afterAll(() => {
    config.featureFlagHighProfilePrisonersEnabled = wasEnabled
  })

  it('restricts only high-profile prisoners outside the caseloads of the user', async () => {
    permissionsService.checkHighProfilePrisonerStatuses.mockResolvedValue(new Set(['B2222BB']))

    const result = await service.getRestrictedPrisonerNumbers([inCaseLoad, outsideCaseLoad, alsoOutsideCaseLoad], user)

    expect(result).toEqual(new Set(['B2222BB']))
    expect(permissionsService.checkHighProfilePrisonerStatuses).toHaveBeenCalledTimes(1)
    expect(permissionsService.checkHighProfilePrisonerStatuses).toHaveBeenCalledWith(['B2222BB', 'C3333CC'])
  })

  it('checks each prisoner once', async () => {
    await service.getRestrictedPrisonerNumbers([outsideCaseLoad, outsideCaseLoad], user)

    expect(permissionsService.checkHighProfilePrisonerStatuses).toHaveBeenCalledWith(['B2222BB'])
  })

  it.each(['MDI', 'LEI', 'TRN', 'OUT', undefined])('does not check a prisoner whose prison is %s', async prisonId => {
    const result = await service.isRestricted({ prisonerNumber: 'A1111AA', prisonId }, user)

    expect(result).toBe(false)
    expect(permissionsService.checkHighProfilePrisonerStatuses).not.toHaveBeenCalled()
  })

  it('treats every prisoner outside the caseloads as restricted if the check fails', async () => {
    const error = new Error('Permissions API is down')
    permissionsService.checkHighProfilePrisonerStatuses.mockRejectedValue(error)

    const result = await service.getRestrictedPrisonerNumbers([inCaseLoad, outsideCaseLoad, alsoOutsideCaseLoad], user)

    expect(result).toEqual(new Set(['B2222BB', 'C3333CC']))
    expect(logger.error).toHaveBeenCalledWith(error, expect.stringContaining('High-profile prisoner check failed'))
  })

  describe('when the list of caseloads is not known', () => {
    const userWithoutList = { username: 'user1', activeCaseLoadId: 'MDI' }

    beforeEach(() => {
      permissionsService.checkHighProfilePrisonerStatuses.mockResolvedValue(new Set(['A1111AA']))
    })

    it('uses the active caseload', async () => {
      expect(await service.isRestricted({ prisonerNumber: 'A1111AA', prisonId: 'MDI' }, userWithoutList)).toBe(false)
      expect(await service.isRestricted({ prisonerNumber: 'A1111AA', prisonId: 'LEI' }, userWithoutList)).toBe(true)
    })

    it('treats every prison as outside the caseloads if there is no active caseload either', async () => {
      const userWithNothing = { username: 'user1', activeCaseLoadId: undefined }

      expect(await service.isRestricted({ prisonerNumber: 'A1111AA', prisonId: 'MDI' }, userWithNothing)).toBe(true)
    })
  })

  it('restricts nobody and makes no call when switched off', async () => {
    config.featureFlagHighProfilePrisonersEnabled = false

    expect(await service.isRestricted(outsideCaseLoad, user)).toBe(false)
    expect(permissionsService.checkHighProfilePrisonerStatuses).not.toHaveBeenCalled()
  })
})
