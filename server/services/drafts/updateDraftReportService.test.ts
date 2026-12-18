import { PrisonClient, DraftReportClient, IncidentClient } from '../../data'
import { InmateDetail } from '../../data/prisonClientTypes'
import ReportLogClient from '../../data/reportLogClient'
import { LoggedInUser } from '../../@types/uof'
import UpdateDraftReportService from './updateDraftReportService'
import AuthService from '../authService'
import HighProfilePrisonerService from '../highProfilePrisonerService'

jest.mock('../../data')
jest.mock('../authService')
jest.mock('../highProfilePrisonerService')
jest.mock('../prisonerSearchService')

const draftReportClient = new DraftReportClient(null, null) as jest.Mocked<DraftReportClient>
const incidentClient = new IncidentClient(null, null, null) as jest.Mocked<IncidentClient>
const prisonClient = new PrisonClient() as jest.Mocked<PrisonClient>
const reportLogClient = new ReportLogClient() as jest.Mocked<ReportLogClient>
const authService = new AuthService(null) as jest.Mocked<AuthService>
const highProfilePrisonerService = new HighProfilePrisonerService(null) as jest.Mocked<HighProfilePrisonerService>

const currentUser = { username: 'user1', displayName: 'Bob Smith' } as LoggedInUser
const incidentDate = new Date()
const transactionalClient = jest.fn()
const inTransaction = callback => callback(transactionalClient)

let service: UpdateDraftReportService

beforeEach(() => {
  authService.getSystemClientToken.mockResolvedValue('system-token-1')
  service = new UpdateDraftReportService(
    draftReportClient,
    incidentClient,
    reportLogClient,
    inTransaction,
    prisonClient,
    authService,
    highProfilePrisonerService,
  )
  highProfilePrisonerService.isRestricted.mockResolvedValue(false)
  draftReportClient.get.mockResolvedValue({ id: 1, a: 'b', incidentDate: 'today' })
  draftReportClient.closeLockedDrafts.mockResolvedValue([])
  prisonClient.getOffenderDetails.mockResolvedValue({ offenderNo: 'AA123ABC', agencyId: 'MDI' } as InmateDetail)
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('updateAgencyId', () => {
  it('draftReportClient.updateAgencyId should be called', async () => {
    await service.updateAgencyId('BXI', 'CA user', 1)
    expect(draftReportClient.updateAgencyId).toHaveBeenCalledWith('BXI', 'CA user', 1)
  })
})

describe('updateLocationId', () => {
  it('incidentClient.update should be called', async () => {
    await service.updateLocationId(1, incidentDate, {})
    expect(incidentClient.update).toHaveBeenCalledWith(1, incidentDate, {})
  })
})

describe('update', () => {
  test('should call update and pass in the form when form id is present', async () => {
    const formObject = { decision: 'Yes', followUp1: 'County', followUp2: 'Town' }

    await service.process(currentUser, 1, 'form', formObject, incidentDate)

    expect(incidentClient.update).toHaveBeenCalledTimes(1)
    expect(incidentClient.update).toHaveBeenCalledWith(1, incidentDate, { form: formObject })
  })

  test('doesnt call update if neither form or incident present', async () => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: { incidentDetails: {} } })

    await service.process(currentUser, 1, 'incidentDetails', {})

    expect(incidentClient.update).not.toHaveBeenCalled()
  })

  test('Still call update if form is present but incident date isnt', async () => {
    const formObject = { decision: 'Yes', followUp1: 'County', followUp2: 'Town' }

    await service.process(currentUser, 1, 'form', formObject)

    expect(incidentClient.update).toHaveBeenCalledTimes(1)
    expect(incidentClient.update).toHaveBeenCalledWith(1, undefined, { form: formObject })
  })

  test('Still call update if incident date is present but form object isnt', async () => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: { incidentDetails: {} } })

    await service.process(currentUser, 1, 'incidentDetails', {}, incidentDate)

    expect(incidentClient.update).toHaveBeenCalledWith(1, incidentDate, null)
  })

  test('Still call update if incident date is present when form object isnt', async () => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: {} })

    await service.process(currentUser, 1, 'incidentDetails', {}, incidentDate)

    expect(incidentClient.update).toHaveBeenCalledWith(1, incidentDate, { incidentDetails: {} })
  })
})

describe('create', () => {
  test('should call create when form id not present', async () => {
    draftReportClient.get.mockResolvedValue({ id: null, form: {} })

    const formObject = { decision: 'Yes', followUp1: 'County', followUp2: 'Town' }

    await service.process(currentUser, 1, 'form', formObject, incidentDate)

    expect(draftReportClient.create).toHaveBeenCalledTimes(1)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      {
        userId: 'user1',
        bookingId: 1,
        agencyId: 'MDI',
        offenderNo: 'AA123ABC',
        reporterName: 'Bob Smith',
        formResponse: { form: formObject },
        incidentDate,
      },
      transactionalClient,
    )
  })

  test('does not save the current prison of a restricted prisoner', async () => {
    draftReportClient.get.mockResolvedValue({ id: null, form: {} })
    highProfilePrisonerService.isRestricted.mockResolvedValue(true)

    await service.process(currentUser, 1, 'form', {}, incidentDate)

    expect(highProfilePrisonerService.isRestricted).toHaveBeenCalledWith(
      { prisonerNumber: 'AA123ABC', prisonId: 'MDI' },
      currentUser,
    )
    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({ agencyId: null, offenderNo: 'AA123ABC' }),
      transactionalClient,
    )
  })

  test('closes any locked drafts for the prisoner in the same transaction before creating the new one', async () => {
    draftReportClient.get.mockResolvedValue({ id: null, form: {} })
    draftReportClient.closeLockedDrafts.mockResolvedValue([5])

    await service.process(currentUser, 1, 'form', {}, incidentDate)

    expect(draftReportClient.closeLockedDrafts).toHaveBeenCalledWith('user1', 1, transactionalClient)
    expect(draftReportClient.closeLockedDrafts.mock.invocationCallOrder[0]).toBeLessThan(
      draftReportClient.create.mock.invocationCallOrder[0],
    )
  })

  test('does not close drafts when updating the current draft', async () => {
    await service.process(currentUser, 1, 'incidentDetails', {}, incidentDate)

    expect(draftReportClient.closeLockedDrafts).not.toHaveBeenCalled()
  })
})

describe('when the current draft is locked', () => {
  const lockedForm = { incidentDetails: { witnesses: [] }, involvedStaff: [{ username: 'STAFF_1' }] }

  beforeEach(() => {
    draftReportClient.get.mockResolvedValue({
      id: 9,
      incidentDate: new Date('2026-01-01T10:00:00'),
      form: lockedForm,
      agencyId: 'MDI',
      locked: true,
    })
  })

  test.each(['involvedStaff', 'useOfForceDetails', 'reasonsForUseOfForce', 'relocationAndInjuries', 'evidence'])(
    'saving %s neither changes the locked draft nor starts a new report',
    async formName => {
      const result = await service.process(currentUser, 1, formName, { some: 'answer' })

      expect(result).toBeNull()
      expect(incidentClient.update).not.toHaveBeenCalled()
      expect(draftReportClient.create).not.toHaveBeenCalled()
      expect(draftReportClient.closeLockedDrafts).not.toHaveBeenCalled()
    },
  )

  test('saving incident details starts a new report with only that section and closes the locked draft', async () => {
    const incidentDetails = { plannedUseOfForce: true }

    await service.process(currentUser, 1, 'incidentDetails', incidentDetails, incidentDate)

    expect(incidentClient.update).not.toHaveBeenCalled()
    expect(draftReportClient.closeLockedDrafts).toHaveBeenCalledWith('user1', 1, transactionalClient)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({ formResponse: { incidentDetails }, incidentDate }),
      transactionalClient,
    )
  })

  test('saving incident details without a date (prisoner in transfer or out) still starts a new report', async () => {
    const incidentDetails = { plannedUseOfForce: undefined, authorisedBy: undefined, witnesses: undefined }

    await service.process(currentUser, 1, 'incidentDetails', incidentDetails, null)

    expect(draftReportClient.closeLockedDrafts).toHaveBeenCalledWith('user1', 1, transactionalClient)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({ formResponse: { incidentDetails }, incidentDate: null }),
      transactionalClient,
    )
  })
})
