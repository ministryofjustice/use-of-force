import { DraftReportClient } from '../../data'
import ReportLogClient from '../../data/reportLogClient'
import { LoggedInUser } from '../../@types/uof'
import UpdateDraftReportService from './updateDraftReportService'
import OffenderService from '../offenderService'
import DraftNotCurrentError from './draftNotCurrentError'

jest.mock('../../data')
jest.mock('../offenderService')
jest.mock('../prisonerSearchService')

const draftReportClient = new DraftReportClient(null, null) as jest.Mocked<DraftReportClient>
const reportLogClient = new ReportLogClient() as jest.Mocked<ReportLogClient>
const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>

const currentUser = { username: 'user1', displayName: 'Bob Smith' } as LoggedInUser
const incidentDate = new Date()
const transactionalClient = jest.fn()
const inTransaction = callback => callback(transactionalClient)

let service: UpdateDraftReportService

beforeEach(() => {
  service = new UpdateDraftReportService(draftReportClient, reportLogClient, inTransaction, offenderService)
  draftReportClient.get.mockResolvedValue({ id: 1, a: 'b', incidentDate: 'today' })
  draftReportClient.closeLockedDrafts.mockResolvedValue([])
  draftReportClient.update.mockResolvedValue(true)
  offenderService.getOffenderDetails.mockResolvedValue({ offenderNo: 'AA123ABC', bookingId: 1001, agencyId: 'MDI' })
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('changePrison', () => {
  const answers = { plannedUseOfForce: true, incidentLocationId: 'location-1' }

  beforeEach(() => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: { incidentDetails: answers } })
    draftReportClient.updateAgencyId.mockResolvedValue(true)
    draftReportClient.create.mockResolvedValue(2)
  })

  test.each([
    ['the form was opened for', 1],
    ['found when the form was opened before there was one', undefined],
  ])('changes the draft %s in one update', async (_, draftId) => {
    await service.changePrison(currentUser, 'AA123ABC', 'BXI', draftId)

    expect(draftReportClient.get).toHaveBeenCalledTimes(1)
    expect(draftReportClient.updateAgencyId).toHaveBeenCalledTimes(1)
    expect(draftReportClient.updateAgencyId).toHaveBeenCalledWith('BXI', 'user1', 'AA123ABC', 1)
    expect(draftReportClient.update).not.toHaveBeenCalled()
    expect(draftReportClient.create).not.toHaveBeenCalled()
  })

  test.each([
    ['there is no draft', {}],
    ['the current draft is locked', { id: 9, locked: true, form: { incidentDetails: answers } }],
  ])('starts a report with the chosen prison when %s, and changes no other', async (_, current) => {
    draftReportClient.get.mockResolvedValue(current)

    await service.changePrison(currentUser, 'AA123ABC', 'BXI')

    expect(draftReportClient.create).toHaveBeenCalledTimes(1)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({
        agencyId: 'BXI',
        offenderNo: 'AA123ABC',
        incidentDate: null,
        formResponse: { incidentDetails: { incidentLocationId: null } },
      }),
      transactionalClient,
    )
    expect(draftReportClient.update).not.toHaveBeenCalled()
    expect(draftReportClient.updateAgencyId).not.toHaveBeenCalled()
  })

  test.each([
    ['another draft is current', { id: 2, form: { incidentDetails: answers } }],
    ['the draft has gone', {}],
    ['the draft is locked', { id: 1, locked: true, form: {} }],
  ])('is refused, and changes nothing, when the form was opened for a draft and %s', async (_, current) => {
    draftReportClient.get.mockResolvedValue(current)

    await expect(service.changePrison(currentUser, 'AA123ABC', 'BXI', 1)).rejects.toThrow(DraftNotCurrentError)

    expect(draftReportClient.update).not.toHaveBeenCalled()
    expect(draftReportClient.updateAgencyId).not.toHaveBeenCalled()
    expect(draftReportClient.create).not.toHaveBeenCalled()
  })

  test.each([undefined, 1])('is refused if the draft is replaced after it is read (draft ID %s)', async draftId => {
    draftReportClient.updateAgencyId.mockResolvedValue(false)

    await expect(service.changePrison(currentUser, 'AA123ABC', 'BXI', draftId)).rejects.toThrow(DraftNotCurrentError)
  })
})

describe('update', () => {
  test('should call update and pass in the form when form id is present', async () => {
    const formObject = { decision: 'Yes', followUp1: 'County', followUp2: 'Town' }

    await service.process(currentUser, 'AA123ABC', 'form', formObject, incidentDate)

    expect(draftReportClient.update).toHaveBeenCalledTimes(1)
    expect(draftReportClient.update).toHaveBeenCalledWith(1, 'user1', incidentDate, { form: formObject })
  })

  test('doesnt call update if neither form or incident present', async () => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: { incidentDetails: {} } })

    await service.process(currentUser, 'AA123ABC', 'incidentDetails', {})

    expect(draftReportClient.update).not.toHaveBeenCalled()
  })

  test('Still call update if form is present but incident date isnt', async () => {
    const formObject = { decision: 'Yes', followUp1: 'County', followUp2: 'Town' }

    await service.process(currentUser, 'AA123ABC', 'form', formObject)

    expect(draftReportClient.update).toHaveBeenCalledTimes(1)
    expect(draftReportClient.update).toHaveBeenCalledWith(1, 'user1', undefined, { form: formObject })
  })

  test('Still call update if incident date is present but form object isnt', async () => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: { incidentDetails: {} } })

    await service.process(currentUser, 'AA123ABC', 'incidentDetails', {}, incidentDate)

    expect(draftReportClient.update).toHaveBeenCalledWith(1, 'user1', incidentDate, null)
  })

  test('Still call update if incident date is present when form object isnt', async () => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: {} })

    await service.process(currentUser, 'AA123ABC', 'incidentDetails', {}, incidentDate)

    expect(draftReportClient.update).toHaveBeenCalledWith(1, 'user1', incidentDate, { incidentDetails: {} })
  })
})

describe('a form opened for a draft', () => {
  const save = () => service.process(currentUser, 'AA123ABC', 'incidentDetails', { some: 'answer' }, incidentDate, 1)

  const expectNothingSaved = () => {
    expect(draftReportClient.update).not.toHaveBeenCalled()
    expect(draftReportClient.closeLockedDrafts).not.toHaveBeenCalled()
    expect(draftReportClient.create).not.toHaveBeenCalled()
  }

  test('is saved to that draft', async () => {
    await save()

    expect(draftReportClient.update).toHaveBeenCalledWith(1, 'user1', incidentDate, {
      incidentDetails: { some: 'answer' },
    })
  })

  test('is not saved to another draft', async () => {
    draftReportClient.get.mockResolvedValue({ id: 2, form: {} })

    await expect(save()).rejects.toThrow(DraftNotCurrentError)
    expectNothingSaved()
  })

  test('does not start a new report when the draft has gone', async () => {
    draftReportClient.get.mockResolvedValue({})

    await expect(save()).rejects.toThrow(DraftNotCurrentError)
    expectNothingSaved()
  })

  test('does not replace the draft when it has since been locked', async () => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: {}, locked: true })

    await expect(save()).rejects.toThrow(DraftNotCurrentError)
    expectNothingSaved()
  })
})

test('it is an error if the draft stops being the current one after it is read', async () => {
  draftReportClient.update.mockResolvedValue(false)

  await expect(service.process(currentUser, 'AA123ABC', 'form', { some: 'answer' })).rejects.toThrow(
    DraftNotCurrentError,
  )
})

describe('create', () => {
  test('should call create when form id not present', async () => {
    draftReportClient.get.mockResolvedValue({ id: null, form: {} })

    const formObject = { decision: 'Yes', followUp1: 'County', followUp2: 'Town' }

    await service.process(currentUser, 'AA123ABC', 'form', formObject, incidentDate)

    expect(draftReportClient.create).toHaveBeenCalledTimes(1)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      {
        userId: 'user1',
        bookingId: 1001,
        agencyId: 'MDI',
        offenderNo: 'AA123ABC',
        reporterName: 'Bob Smith',
        formResponse: { form: formObject },
        incidentDate,
      },
      transactionalClient,
    )
  })

  test('records the prisoner with no booking using the column default', async () => {
    draftReportClient.get.mockResolvedValue({ id: null, form: {} })
    offenderService.getOffenderDetails.mockResolvedValue({ offenderNo: 'AA123ABC', agencyId: 'MDI' })

    await service.process(currentUser, 'AA123ABC', 'form', {}, incidentDate)

    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: -1, offenderNo: 'AA123ABC' }),
      transactionalClient,
    )
  })

  test('does not save the current prison of a restricted prisoner', async () => {
    draftReportClient.get.mockResolvedValue({ id: null, form: {} })
    offenderService.getOffenderDetails.mockResolvedValue({ offenderNo: 'AA123ABC', isRestricted: true })

    await service.process(currentUser, 'AA123ABC', 'form', {}, incidentDate)

    expect(offenderService.getOffenderDetails).toHaveBeenCalledWith('AA123ABC', currentUser)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({ agencyId: null, offenderNo: 'AA123ABC' }),
      transactionalClient,
    )
  })

  test('closes any locked drafts for the prisoner in the same transaction before creating the new one', async () => {
    draftReportClient.get.mockResolvedValue({ id: null, form: {} })
    draftReportClient.closeLockedDrafts.mockResolvedValue([5])

    await service.process(currentUser, 'AA123ABC', 'form', {}, incidentDate)

    expect(draftReportClient.closeLockedDrafts).toHaveBeenCalledWith('user1', 'AA123ABC', transactionalClient)
    expect(draftReportClient.closeLockedDrafts.mock.invocationCallOrder[0]).toBeLessThan(
      draftReportClient.create.mock.invocationCallOrder[0],
    )
  })

  test('does not close drafts when updating the current draft', async () => {
    await service.process(currentUser, 'AA123ABC', 'incidentDetails', {}, incidentDate)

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
      const result = await service.process(currentUser, 'AA123ABC', formName, { some: 'answer' })

      expect(result).toBeNull()
      expect(draftReportClient.update).not.toHaveBeenCalled()
      expect(draftReportClient.create).not.toHaveBeenCalled()
      expect(draftReportClient.closeLockedDrafts).not.toHaveBeenCalled()
    },
  )

  test('saving incident details starts a new report with only that section and closes the locked draft', async () => {
    const incidentDetails = { plannedUseOfForce: true }

    await service.process(currentUser, 'AA123ABC', 'incidentDetails', incidentDetails, incidentDate)

    expect(draftReportClient.update).not.toHaveBeenCalled()
    expect(draftReportClient.closeLockedDrafts).toHaveBeenCalledWith('user1', 'AA123ABC', transactionalClient)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({ formResponse: { incidentDetails }, incidentDate }),
      transactionalClient,
    )
  })

  test('saving incident details without a date (prisoner in transfer or out) still starts a new report', async () => {
    const incidentDetails = { plannedUseOfForce: undefined, authorisedBy: undefined, witnesses: undefined }

    await service.process(currentUser, 'AA123ABC', 'incidentDetails', incidentDetails, null)

    expect(draftReportClient.closeLockedDrafts).toHaveBeenCalledWith('user1', 'AA123ABC', transactionalClient)
    expect(draftReportClient.create).toHaveBeenCalledWith(
      expect.objectContaining({ formResponse: { incidentDetails }, incidentDate: null }),
      transactionalClient,
    )
  })
})

describe('when another request starts the draft at the same time', () => {
  const uniqueViolation = Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' })
  const formObject = { plannedUseOfForce: true }

  beforeEach(() => {
    draftReportClient.get.mockResolvedValueOnce({}).mockResolvedValueOnce({ id: 2, form: {} })
  })

  test('saves into the draft the other request started', async () => {
    draftReportClient.create.mockRejectedValueOnce(uniqueViolation)

    await service.process(currentUser, 'AA123ABC', 'incidentDetails', formObject, incidentDate)

    expect(draftReportClient.create).toHaveBeenCalledTimes(1)
    expect(draftReportClient.update).toHaveBeenCalledWith(2, 'user1', incidentDate, { incidentDetails: formObject })
  })

  test('changes the prison on the draft the other request started', async () => {
    draftReportClient.create.mockRejectedValueOnce(uniqueViolation)
    draftReportClient.updateAgencyId.mockResolvedValue(true)

    await service.changePrison(currentUser, 'AA123ABC', 'BXI')

    expect(draftReportClient.create).toHaveBeenCalledTimes(1)
    expect(draftReportClient.updateAgencyId).toHaveBeenCalledTimes(1)
    expect(draftReportClient.updateAgencyId).toHaveBeenCalledWith('BXI', 'user1', 'AA123ABC', 2)
  })

  test('tries again only once', async () => {
    draftReportClient.get.mockReset().mockResolvedValue({})
    draftReportClient.create.mockRejectedValue(uniqueViolation)

    await expect(service.process(currentUser, 'AA123ABC', 'incidentDetails', formObject, incidentDate)).rejects.toBe(
      uniqueViolation,
    )
    expect(draftReportClient.create).toHaveBeenCalledTimes(2)
  })

  test('does not try again after any other error', async () => {
    const otherError = Object.assign(new Error('connection lost'), { code: '08006' })
    draftReportClient.create.mockRejectedValueOnce(otherError)

    await expect(service.process(currentUser, 'AA123ABC', 'incidentDetails', formObject, incidentDate)).rejects.toBe(
      otherError,
    )
    expect(draftReportClient.create).toHaveBeenCalledTimes(1)
    expect(draftReportClient.update).not.toHaveBeenCalled()
  })
})
