import { PassThrough } from 'stream'
import OffenderService from './offenderService'
import { PrisonClient, PrisonerSearchClient } from '../data'
import { InmateDetail } from '../data/prisonClientTypes'
import AuthService from './authService'
import HighProfilePrisonerService from './highProfilePrisonerService'
import config from '../config'
import type { PrisonerSearchApiPrisoner } from '../@types/prisonerSearchApi/prisonerSearchTypes'

const token = 'token-1'
jest.mock('../data')
jest.mock('../services/authService')
jest.mock('./highProfilePrisonerService')

const prisonClient = new PrisonClient() as jest.Mocked<PrisonClient>
const prisonerSearchClient = new PrisonerSearchClient() as jest.Mocked<PrisonerSearchClient>
const authService = new AuthService(null) as jest.Mocked<AuthService>
const highProfilePrisonerService = new HighProfilePrisonerService(null) as jest.Mocked<HighProfilePrisonerService>
const user = { username: 'user1', activeCaseLoadId: 'LEI', caseLoadIds: ['LEI'] }

let service: OffenderService

beforeEach(() => {
  authService.getSystemClientToken.mockResolvedValue(token)
  highProfilePrisonerService.isRestricted.mockResolvedValue(false)
  service = new OffenderService(prisonClient, authService, prisonerSearchClient, highProfilePrisonerService)
})

afterEach(() => {
  prisonClient.getOffenderDetails.mockReset()
  prisonClient.getOffenderImage.mockReset()
  prisonerSearchClient.getPrisonerNames.mockReset()
  prisonerSearchClient.getPrisonerDetails.mockReset()
  highProfilePrisonerService.isRestricted.mockReset()
})

describe('getOffenderDetails', () => {
  it('should format display name', async () => {
    const details: Partial<InmateDetail> = { firstName: 'SAM', lastName: 'SMITH', dateOfBirth: new Date('1980-12-31') }
    prisonClient.getOffenderDetails.mockResolvedValue(details)
    const result = await service.getOffenderDetails(12345678, user)

    expect(result).toEqual({
      ...details,
      dateOfBirth: '1980-12-31',
      displayName: 'Sam Smith',
    })
  })

  it('should use the token', async () => {
    const details: Partial<InmateDetail> = { firstName: 'SAM', lastName: 'SMITH' }
    prisonClient.getOffenderDetails.mockResolvedValue(details)
    await service.getOffenderDetails(12345, user)

    expect(prisonClient.getOffenderDetails).toHaveBeenCalledWith(12345, token)
  })

  describe('prison and cell', () => {
    const details = {
      offenderNo: 'A1234AA',
      firstName: 'SAM',
      lastName: 'SMITH',
      agencyId: 'MDI',
      assignedLivingUnitId: 123,
      assignedLivingUnit: { agencyId: 'MDI', agencyName: 'Moorland (HMP & YOI)', description: '1-1-001' },
    } as InmateDetail

    beforeEach(() => {
      prisonClient.getOffenderDetails.mockResolvedValue(details)
    })

    it('are hidden for a restricted prisoner, keeping the name and prison number', async () => {
      highProfilePrisonerService.isRestricted.mockResolvedValue(true)

      const result = await service.getOffenderDetails(12345, user)

      expect(result).toEqual(
        expect.objectContaining({
          displayName: 'Sam Smith',
          offenderNo: 'A1234AA',
          isRestricted: true,
          assignedLivingUnit: { agencyName: 'Restricted', description: 'Restricted' },
        }),
      )
      expect(JSON.stringify(result)).not.toMatch(/MDI|Moorland|1-1-001|123,/)
      expect(highProfilePrisonerService.isRestricted).toHaveBeenCalledWith(
        { prisonerNumber: 'A1234AA', prisonId: 'MDI' },
        user,
      )
    })

    it('are shown for other prisoners', async () => {
      const result = await service.getOffenderDetails(12345, user)

      expect(result).toEqual(
        expect.objectContaining({ agencyId: 'MDI', assignedLivingUnit: details.assignedLivingUnit }),
      )
    })
  })
})

describe('getPrisonerDetails', () => {
  const prisoner = { offenderNo: 'A1234AA', bookingId: 1001 }

  it('looks the prisoner up in Prisoner Search by prison number', async () => {
    prisonerSearchClient.getPrisonerDetails.mockResolvedValue({
      prisonerNumber: 'A1234AA',
      bookingId: '2002',
      firstName: 'SAM',
      lastName: 'SMITH',
      dateOfBirth: '1980-12-31',
      status: 'ACTIVE IN',
      prisonId: 'MDI',
      prisonName: 'Moorland (HMP & YOI)',
      cellLocation: '1-1-001',
    } as PrisonerSearchApiPrisoner)

    const result = await service.getPrisonerDetails(prisoner, 'user1')

    expect(prisonerSearchClient.getPrisonerDetails).toHaveBeenCalledWith('A1234AA', token)
    expect(prisonClient.getOffenderDetails).not.toHaveBeenCalled()
    expect(result).toEqual({
      displayName: 'Sam Smith',
      firstName: 'SAM',
      lastName: 'SMITH',
      offenderNo: 'A1234AA',
      dateOfBirth: '1980-12-31',
      status: 'ACTIVE IN',
      agencyId: 'MDI',
      assignedLivingUnit: { agencyId: 'MDI', agencyName: 'Moorland (HMP & YOI)', description: '1-1-001' },
    })
  })

  it('falls back to the booking when Prisoner Search does not know the prison number', async () => {
    prisonerSearchClient.getPrisonerDetails.mockRejectedValue({ status: 404 })
    prisonClient.getOffenderDetails.mockResolvedValue({ offenderNo: 'A9999ZZ', firstName: 'SAM', lastName: 'SMITH' })

    const result = await service.getPrisonerDetails(prisoner, 'user1')

    expect(prisonClient.getOffenderDetails).toHaveBeenCalledWith(1001, token)
    expect(result).toEqual(expect.objectContaining({ offenderNo: 'A9999ZZ', displayName: 'Sam Smith' }))
  })

  it('does not fall back for other errors', async () => {
    prisonerSearchClient.getPrisonerDetails.mockRejectedValue({ status: 500 })

    await expect(service.getPrisonerDetails(prisoner, 'user1')).rejects.toEqual({ status: 500 })
    expect(prisonClient.getOffenderDetails).not.toHaveBeenCalled()
  })
})

describe('getOffenderImage', () => {
  const wasEnabled = config.featureFlagHighProfilePrisonersEnabled
  const prisoner = { prisonerNumber: 'A1234AA', prisonId: 'MDI' } as PrisonerSearchApiPrisoner
  const image = new PassThrough()

  beforeEach(() => {
    config.featureFlagHighProfilePrisonersEnabled = true
    prisonClient.getOffenderImage.mockResolvedValue(image)
    prisonerSearchClient.getPrisonerDetails.mockResolvedValue(prisoner)
  })

  afterAll(() => {
    config.featureFlagHighProfilePrisonersEnabled = wasEnabled
  })

  it('Can retrieve image', async () => {
    expect(await service.getOffenderImage(token, 'A1234AA', user)).toBe(image)

    expect(prisonClient.getOffenderImage).toHaveBeenCalledWith('A1234AA', token)
    expect(highProfilePrisonerService.isRestricted).toHaveBeenCalledWith(prisoner, user)
  })

  it('Does not retrieve the image of a restricted prisoner', async () => {
    highProfilePrisonerService.isRestricted.mockResolvedValue(true)

    expect(await service.getOffenderImage(token, 'A1234AA', user)).toBeNull()

    expect(prisonClient.getOffenderImage).not.toHaveBeenCalled()
  })

  it('Does not retrieve the image if the prison of the prisoner cannot be found', async () => {
    prisonerSearchClient.getPrisonerDetails.mockRejectedValue({ status: 500 })

    await expect(service.getOffenderImage(token, 'A1234AA', user)).rejects.toEqual({ status: 500 })

    expect(prisonClient.getOffenderImage).not.toHaveBeenCalled()
  })

  it('Does not look up the prisoner when the high-profile prisoner check is switched off', async () => {
    config.featureFlagHighProfilePrisonersEnabled = false

    expect(await service.getOffenderImage(token, 'A1234AA', user)).toBe(image)

    expect(prisonerSearchClient.getPrisonerDetails).not.toHaveBeenCalled()
  })
})

describe('getOffenderNames', () => {
  it('retrieves prisoner names from Prisoner Search API', async () => {
    prisonerSearchClient.getPrisonerNames.mockResolvedValue([
      { prisonerNumber: 'AAA', firstName: 'SAM', lastName: 'SMITH' },
      { prisonerNumber: 'BBB', firstName: 'BEN', lastName: 'SMITH-JONES' },
    ])

    const names = await service.getOffenderNames(token, ['AAA', 'BBB', 'AAA'])

    expect(names).toEqual({ AAA: 'Smith, Sam', BBB: 'Smith-Jones, Ben' })
    expect(prisonerSearchClient.getPrisonerNames).toHaveBeenCalledTimes(1)
    expect(prisonerSearchClient.getPrisonerNames).toHaveBeenCalledWith(['AAA', 'BBB'], token)
  })

  it('Makes no call when there are no prison numbers', async () => {
    const names = await service.getOffenderNames(token, [])

    expect(names).toEqual({})
    expect(prisonerSearchClient.getPrisonerNames).not.toHaveBeenCalled()
  })

  it('Leaves out prison numbers that Prisoner Search does not return', async () => {
    prisonerSearchClient.getPrisonerNames.mockResolvedValue([
      { prisonerNumber: 'AAA', firstName: 'SAM', lastName: 'SMITH' },
    ])

    const names = await service.getOffenderNames(token, ['AAA', 'ZZZ'])

    expect(names).toEqual({ AAA: 'Smith, Sam' })
  })

  it('Splits more than 1,000 prison numbers into batches', async () => {
    const prisonNumbers = Array.from({ length: 2001 }, (_, i) => `A${i.toString().padStart(4, '0')}AA`)
    prisonerSearchClient.getPrisonerNames.mockImplementation(async batch =>
      batch.map(prisonerNumber => ({ prisonerNumber, firstName: 'SAM', lastName: 'SMITH' })),
    )

    const names = await service.getOffenderNames(token, prisonNumbers)

    expect(prisonerSearchClient.getPrisonerNames).toHaveBeenCalledTimes(3)
    expect(prisonerSearchClient.getPrisonerNames.mock.calls.map(([batch]) => batch.length)).toEqual([1000, 1000, 1])
    expect(Object.keys(names)).toHaveLength(2001)
  })
})
