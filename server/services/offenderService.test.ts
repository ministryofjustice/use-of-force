import { PassThrough } from 'stream'
import OffenderService from './offenderService'
import { PrisonClient, PrisonerSearchClient } from '../data'
import { InmateDetail } from '../data/prisonClientTypes'
import AuthService from './authService'
import type { PrisonerSearchApiPrisoner } from '../@types/prisonerSearchApi/prisonerSearchTypes'

const token = 'token-1'
jest.mock('../data')
jest.mock('../services/authService')

const prisonClient = new PrisonClient() as jest.Mocked<PrisonClient>
const prisonerSearchClient = new PrisonerSearchClient() as jest.Mocked<PrisonerSearchClient>
const authService = new AuthService(null) as jest.Mocked<AuthService>

let service

beforeEach(() => {
  authService.getSystemClientToken.mockResolvedValue(token)
  service = new OffenderService(prisonClient, authService, prisonerSearchClient)
})

afterEach(() => {
  prisonClient.getOffenderDetails.mockReset()
  prisonClient.getOffenderImage.mockReset()
  prisonerSearchClient.getPrisonerNames.mockReset()
  prisonerSearchClient.getPrisonerDetails.mockReset()
})

describe('getOffenderDetails', () => {
  it('should format display name', async () => {
    const details: Partial<InmateDetail> = { firstName: 'SAM', lastName: 'SMITH', dateOfBirth: new Date('1980-12-31') }
    prisonClient.getOffenderDetails.mockResolvedValue(details)
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    const result = await service.getOffenderDetails('12345678', token)

    expect(result).toEqual({
      ...details,
      dateOfBirth: '1980-12-31',
      displayName: 'Sam Smith',
    })
  })

  it('should use the token', async () => {
    const details: Partial<InmateDetail> = { firstName: 'SAM', lastName: 'SMITH' }
    prisonClient.getOffenderDetails.mockResolvedValue(details)
    await service.getOffenderDetails('12345', 'user1')

    expect(prisonClient.getOffenderDetails).toHaveBeenCalledWith('12345', token)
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
      bookingId: 1001,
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
  it('Can retrieve image', () => {
    const image = new PassThrough()
    prisonClient.getOffenderImage.mockResolvedValue(image)
    service.getOffenderImage(token, 'A1234AA')

    expect(prisonClient.getOffenderImage).toHaveBeenCalledWith('A1234AA', token)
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
