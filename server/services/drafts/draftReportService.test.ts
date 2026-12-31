import { addWeeks, addDays, subDays, startOfDay, endOfDay } from 'date-fns'
import moment from 'moment'
import { DraftReportClient } from '../../data'
import type { LoggedInUser, FoundUserResult } from '../../@types/uof'
import UserService from '../userService'
import { DraftInvolvedStaffService } from './draftInvolvedStaffService'
import DraftReportService, { AddStaffResult } from './draftReportService'
import SubmitDraftReportService from './submitDraftReportService'
import UpdateDraftReportService from './updateDraftReportService'
import DraftNotCurrentError from './draftNotCurrentError'
import LocationService from '../locationService'
import { check, isReportComplete } from './reportStatusChecker'
import AuthService from '../authService'
import OffenderService from '../offenderService'

jest.mock('./reportStatusChecker')
jest.mock('../../data')
jest.mock('../userService')
jest.mock('./draftInvolvedStaffService')
jest.mock('./submitDraftReportService')
jest.mock('./updateDraftReportService')
jest.mock('../locationService')
jest.mock('../authService')
jest.mock('../offenderService')

const draftReportClient = new DraftReportClient(null, null) as jest.Mocked<DraftReportClient>
const userService = new UserService(null, null) as jest.Mocked<UserService>
const submitDraftReportService = new SubmitDraftReportService(
  null,
  null,
  null,
  null,
) as jest.Mocked<SubmitDraftReportService>
const updateDraftReportService = new UpdateDraftReportService(
  null,
  null,
  null,
  null,
) as jest.Mocked<UpdateDraftReportService>
const draftInvolvedStaffService = new DraftInvolvedStaffService(
  null,
  null,
  null,
  null,
) as jest.Mocked<DraftInvolvedStaffService>

const locationService = new LocationService(null, null) as jest.Mocked<LocationService>
const authService = new AuthService(null) as jest.Mocked<AuthService>
const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>

const aUser = username => ({ username }) as FoundUserResult
const isReportCompleteMock = isReportComplete as jest.Mock
const checkMock = check as jest.Mock

let service: DraftReportService

beforeEach(() => {
  service = new DraftReportService(
    draftReportClient,
    draftInvolvedStaffService,
    updateDraftReportService,
    submitDraftReportService,
    userService,
    locationService,
    authService,
    offenderService,
  )
  draftReportClient.get.mockResolvedValue({ id: 1, a: 'b', incidentDate: 'today' })
  draftReportClient.getPrisonNumber.mockResolvedValue('A1234AA')
  authService.getSystemClientToken.mockResolvedValue('user-1-system-token')
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('getCurrentDraft', () => {
  test('it should call client', async () => {
    const output = await service.getCurrentDraft('user1', 'A1234AA')
    expect(draftReportClient.get).toHaveBeenCalledTimes(1)
    expect(output).toEqual({ id: 1, a: 'b', incidentDate: 'today' })
  })
})

describe('findPrisonNumberForBooking', () => {
  test('uses the reports the user already has for the booking', async () => {
    expect(await service.findPrisonNumberForBooking('user1', 1)).toEqual('A1234AA')

    expect(draftReportClient.getPrisonNumber).toHaveBeenCalledWith('user1', 1)
    expect(offenderService.getPrisonNumber).not.toHaveBeenCalled()
  })

  test('looks the prisoner up when the user has no report for the booking', async () => {
    draftReportClient.getPrisonNumber.mockResolvedValue(undefined)
    offenderService.getPrisonNumber.mockResolvedValue('B1234BB')

    expect(await service.findPrisonNumberForBooking('user1', 1)).toEqual('B1234BB')

    expect(offenderService.getPrisonNumber).toHaveBeenCalledWith(1, 'user1')
  })
})

describe('getEditableDraftId', () => {
  test('returns the ID of the draft', async () => {
    expect(await service.getEditableDraftId('user1', 'A1234AA')).toEqual(1)
    expect(draftReportClient.get).toHaveBeenCalledWith('user1', 'A1234AA')
  })

  test.each([
    ['there is no draft', {}],
    ['the draft is locked, as saving starts a new report', { id: 1, locked: true }],
  ])('returns nothing when %s', async (_, draft) => {
    draftReportClient.get.mockResolvedValue(draft)

    expect(await service.getEditableDraftId('user1', 'A1234AA')).toBeUndefined()
  })
})

test('findPrisonNumberForDraft', async () => {
  draftReportClient.getPrisonNumberForDraft.mockResolvedValue('B1234BB')

  expect(await service.findPrisonNumberForDraft('user1', 12)).toEqual('B1234BB')
  expect(draftReportClient.getPrisonNumberForDraft).toHaveBeenCalledWith('user1', 12)
})

test('deleteReport and changePrison use the prison number', async () => {
  await service.deleteReport('user1', 'A1234AA')
  await service.changePrison({ username: 'user1' } as LoggedInUser, 'A1234AA', 'BXI', 1)

  expect(draftReportClient.deleteReport).toHaveBeenCalledWith('user1', 'A1234AA', undefined)
  expect(updateDraftReportService.changePrison).toHaveBeenCalledWith({ username: 'user1' }, 'A1234AA', 'BXI', 1)
})

describe('a form opened for a draft that is no longer the current one', () => {
  const user = { username: 'user1' } as LoggedInUser

  test('does not delete the current draft', async () => {
    draftReportClient.deleteReport.mockResolvedValue(false)

    await expect(service.deleteReport('user1', 'A1234AA', 1)).rejects.toThrow(DraftNotCurrentError)
    expect(draftReportClient.deleteReport).toHaveBeenCalledWith('user1', 'A1234AA', 1)
  })

  test('does not mark the staff on the current draft as complete', async () => {
    draftReportClient.get.mockResolvedValue({ id: 2, form: { involvedStaff: [] } })

    await expect(service.markInvolvedStaffComplete(user, 'A1234AA', 1)).rejects.toThrow(DraftNotCurrentError)
    expect(updateDraftReportService.process).not.toHaveBeenCalled()
  })

  test('passes the draft on when staff are added or removed', async () => {
    draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([])
    userService.findUsers.mockResolvedValue([aUser('user2')])
    userService.getUser.mockResolvedValue(aUser('user2'))

    await service.addDraftStaffByName(user, 'A1234AA', 'first', 'last', 1)
    await service.addDraftStaffByUsername(user, 'A1234AA', 'user2', 1)
    await service.deleteInvolvedStaff(user, 'A1234AA', 'user2', 1)

    expect(updateDraftReportService.process.mock.calls.map(args => args[5])).toEqual([1, 1, 1])
  })
})

describe('getCurrentEditableDraft', () => {
  test('returns the current draft when it is not locked', async () => {
    const draft = { id: 1, incidentDate: new Date(), form: { incidentDetails: {} }, agencyId: 'MDI', locked: false }
    draftReportClient.get.mockResolvedValue(draft)

    expect(await service.getCurrentEditableDraft('user1', 'A1234AA')).toEqual(draft)
    expect(draftReportClient.get).toHaveBeenCalledWith('user1', 'A1234AA')
  })

  test('returns no draft when the current draft is locked, so a new report is started', async () => {
    draftReportClient.get.mockResolvedValue({
      id: 1,
      incidentDate: new Date('2026-01-01'),
      form: { incidentDetails: {} },
      agencyId: 'MDI',
      locked: true,
    })

    expect(await service.getCurrentEditableDraft('user1', 'A1234AA')).toEqual({})
  })

  test('returns no draft when there is none', async () => {
    draftReportClient.get.mockResolvedValue({})

    expect(await service.getCurrentEditableDraft('user1', 'A1234AA')).toEqual({})
  })
})

describe('getUoFReasonState', () => {
  test('it should call client', async () => {
    draftReportClient.get.mockResolvedValue({})
    await service.getUoFReasonState('user1', 'A1234AA')
    expect(draftReportClient.get).toHaveBeenCalledWith('user1', 'A1234AA')
  })

  test('it should return when present', async () => {
    isReportCompleteMock.mockReturnValue(false)
    const reasonsForUseOfForce = {
      reasons: [
        'ASSAULT_ON_ANOTHER_PRISONER',
        'ASSAULT_ON_A_MEMBER_OF_STAFF',
        'TO_PREVENT_HARM_ASSAULT_OR_HARM_TO_OTHERS',
        'TO_ADMINISTER_CARE_OR_DUE_TO_THE_MENTAL_CAPACITY_ACT_2005',
        'HOSTAGE_NTRG',
      ],
      primaryReason: ['HOSTAGE_NTRG'],
    }

    draftReportClient.get.mockResolvedValue({ form: { reasonsForUseOfForce } })
    const result = await service.getUoFReasonState('user1', 'A1234AA')
    expect(result).toStrictEqual({ isComplete: false, ...reasonsForUseOfForce })
  })

  test('it should handle when absent', async () => {
    isReportCompleteMock.mockReturnValue(false)
    draftReportClient.get.mockResolvedValue({ form: {} })
    const result = await service.getUoFReasonState('user1', 'A1234AA')
    expect(result).toStrictEqual({ isComplete: false, primaryReason: undefined, reasons: [] })
  })

  test('when form is complete', async () => {
    isReportCompleteMock.mockReturnValue(true)
    draftReportClient.get.mockResolvedValue({ form: {} })
    const result = await service.getUoFReasonState('user1', 'A1234AA')
    expect(result).toStrictEqual({ isComplete: true, primaryReason: undefined, reasons: [] })
  })
})

describe('submit', () => {
  const loggedInUser = { username: 'user-1' } as LoggedInUser

  const draft = {
    id: 1,
    agencyId: 'MDI',
    incidentDate: new Date(),
    locked: false,
    form: { involvedStaff: [{ username: 'user-2' }] },
  }

  beforeEach(() => {
    draftReportClient.get.mockResolvedValue(draft)
    checkMock.mockReturnValue({ complete: true })
    draftInvolvedStaffService.withReporter.mockImplementation(async (_token, username, staff) => [
      { username, isReporter: true },
      ...staff,
    ])
    submitDraftReportService.submit.mockResolvedValue(1)
  })

  test('submits the draft with the staff on it', async () => {
    await expect(service.submit(loggedInUser, 'A1234AA')).resolves.toBe(1)

    expect(draftReportClient.get).toHaveBeenCalledWith('user-1', 'A1234AA')
    expect(draftInvolvedStaffService.withReporter).toHaveBeenCalledWith('user-1-system-token', 'user-1', [
      { username: 'user-2' },
    ])
    expect(submitDraftReportService.submit).toHaveBeenCalledWith(
      loggedInUser,
      { id: 1, incidentDate: draft.incidentDate },
      [{ username: 'user-1', isReporter: true }, { username: 'user-2' }],
    )
  })

  test('checks, takes the staff from and submits the same draft when a merge brings in a newer one', async () => {
    const newerDraft = { ...draft, id: 2, form: { involvedStaff: [{ username: 'user-3' }] } }
    draftReportClient.get.mockResolvedValueOnce(draft).mockResolvedValue(newerDraft)
    draftReportClient.getInvolvedStaff.mockResolvedValue([{ username: 'user-3' }])

    await service.submit(loggedInUser, 'A1234AA')

    expect(draftReportClient.get).toHaveBeenCalledTimes(1)
    expect(checkMock).toHaveBeenCalledWith(draft.form)
    expect(submitDraftReportService.submit).toHaveBeenCalledTimes(1)
    expect(submitDraftReportService.submit).toHaveBeenCalledWith(
      loggedInUser,
      { id: 1, incidentDate: draft.incidentDate },
      [{ username: 'user-1', isReporter: true }, { username: 'user-2' }],
    )
  })

  test('submits a draft with no other staff', async () => {
    draftReportClient.get.mockResolvedValue({ ...draft, form: {} })

    await service.submit(loggedInUser, 'A1234AA')

    expect(draftInvolvedStaffService.withReporter).toHaveBeenCalledWith('user-1-system-token', 'user-1', [])
  })

  test.each([
    ['the answers are not complete', draft, false],
    ['there is no prison', { ...draft, agencyId: null }, true],
  ])('does not submit when %s', async (_, currentDraft, complete) => {
    draftReportClient.get.mockResolvedValue(currentDraft)
    checkMock.mockReturnValue({ complete })

    await expect(service.submit(loggedInUser, 'A1234AA')).rejects.toThrow('Report is not complete')

    expect(submitDraftReportService.submit).not.toHaveBeenCalled()
  })

  test.each([
    ['there is no draft, such as after a double click', {}],
    ['the draft is locked', { ...draft, locked: true }],
  ])('returns false and does not submit when %s', async (_, currentDraft) => {
    draftReportClient.get.mockResolvedValue(currentDraft)

    await expect(service.submit(loggedInUser, 'A1234AA')).resolves.toBe(false)

    expect(submitDraftReportService.submit).not.toHaveBeenCalled()
  })
})

describe('submit, for the draft the user checked', () => {
  const user = { username: 'user-1' } as LoggedInUser
  const draft = { id: 1, agencyId: 'MDI', incidentDate: new Date(), locked: false, form: {} }

  beforeEach(() => {
    draftReportClient.get.mockResolvedValue(draft)
    checkMock.mockReturnValue({ complete: true })
  })

  test('submits it', async () => {
    submitDraftReportService.submit.mockResolvedValue(1)

    await expect(service.submit(user, 'A1234AA', 1)).resolves.toBe(1)
  })

  test.each([
    ['another draft has replaced it', { ...draft, id: 2 }],
    ['it has gone', {}],
    ['it is locked', { ...draft, locked: true }],
  ])('submits nothing when %s', async (_, currentDraft) => {
    draftReportClient.get.mockResolvedValue(currentDraft)

    await expect(service.submit(user, 'A1234AA', 1)).rejects.toThrow(DraftNotCurrentError)
    expect(submitDraftReportService.submit).not.toHaveBeenCalled()
  })

  test('is an error when it stops being in progress after it is read', async () => {
    submitDraftReportService.submit.mockResolvedValue(false)

    await expect(service.submit(user, 'A1234AA', 1)).rejects.toThrow(DraftNotCurrentError)
  })
})

describe('getInvolvedStaff', () => {
  test('success', async () => {
    draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([{ username: 'user-2' }])

    await expect(service.getInvolvedStaff('token-1', 'user-1', 'A1234AA')).resolves.toStrictEqual([
      { username: 'user-2' },
    ])

    expect(draftInvolvedStaffService.getInvolvedStaff).toHaveBeenCalledWith('token-1', 'user-1', 'A1234AA')
  })

  describe('addDraftStaffByName', () => {
    const loggedInUser = { username: 'user-1' } as LoggedInUser

    test('no match', async () => {
      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([])

      userService.findUsers.mockResolvedValue([])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.MISSING,
      )

      expect(userService.findUsers).toHaveBeenCalledWith('user-1-system-token', 'bob', 'smith')
    })

    test('multiple matches when none added', async () => {
      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([])

      userService.findUsers.mockResolvedValue([aUser('user-2'), aUser('user-3')])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.NO_EXACT_MATCH,
      )

      expect(userService.findUsers).toHaveBeenCalledWith('user-1-system-token', 'bob', 'smith')
    })

    test('found multiple matches when all but one added', async () => {
      userService.getUser.mockResolvedValueOnce(aUser('user-1'))
      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([aUser('user-2')])

      userService.findUsers.mockResolvedValue([aUser('user-2'), aUser('user-3')])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.SUCCESS,
      )

      expect(userService.findUsers).toHaveBeenCalledWith('user-1-system-token', 'bob', 'smith')
    })

    test('found multiple matches when all added', async () => {
      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([aUser('user-2'), aUser('user-3')])

      userService.findUsers.mockResolvedValue([aUser('user-2'), aUser('user-3')])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.ALREADY_EXISTS,
      )

      expect(userService.findUsers).toHaveBeenCalledWith('user-1-system-token', 'bob', 'smith')
    })

    test('staff already exists', async () => {
      userService.findUsers.mockResolvedValueOnce([aUser('user-2')])

      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([{ username: 'user-2' }])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.ALREADY_EXISTS,
      )
    })

    test('reporter tries to add themselves', async () => {
      userService.findUsers.mockResolvedValue([aUser('user-1')])

      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([aUser('user-1')])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.ALREADY_EXISTS,
      )
    })

    test('successfully add staff when none other present', async () => {
      userService.findUsers.mockResolvedValueOnce([aUser('user-2')])
      userService.getUser.mockResolvedValueOnce(aUser('user-1'))

      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.SUCCESS,
      )

      await expect(updateDraftReportService.process).toHaveBeenCalledWith(
        loggedInUser,
        'A1234AA',
        'involvedStaff',
        [{ username: 'user-2' }],
        null,
        undefined,
      )
    })

    test('successfully add staff when others are present', async () => {
      userService.findUsers.mockResolvedValueOnce([aUser('user-2')])
      draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([{ username: 'user-3' }])

      await expect(service.addDraftStaffByName(loggedInUser, 'A1234AA', 'bob', 'smith')).resolves.toStrictEqual(
        AddStaffResult.SUCCESS,
      )

      await expect(updateDraftReportService.process).toHaveBeenCalledWith(
        loggedInUser,
        'A1234AA',
        'involvedStaff',
        [{ username: 'user-3' }, { username: 'user-2' }],
        null,
        undefined,
      )
    })
  })
})
describe('deleteInvolvedStaff', () => {
  const loggedInUser = { username: 'user-1' } as LoggedInUser

  test('delete staff member when only member', async () => {
    draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([{ username: 'user-2' }])

    await service.deleteInvolvedStaff(loggedInUser, 'A1234AA', 'user-2')

    await expect(updateDraftReportService.process).toHaveBeenCalledWith(
      loggedInUser,
      'A1234AA',
      'involvedStaff',
      [],
      null,
      undefined,
    )
    expect(draftInvolvedStaffService.getInvolvedStaff).toHaveBeenCalledWith('user-1-system-token', 'user-1', 'A1234AA')
  })

  test('delete staff member when multiple members', async () => {
    draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([{ username: 'user-2' }, { username: 'user-3' }])

    await service.deleteInvolvedStaff(loggedInUser, 'A1234AA', 'user-2')

    await expect(updateDraftReportService.process).toHaveBeenCalledWith(
      loggedInUser,
      'A1234AA',
      'involvedStaff',
      [{ username: 'user-3' }],
      null,
      undefined,
    )
    expect(draftInvolvedStaffService.getInvolvedStaff).toHaveBeenCalledWith('user-1-system-token', 'user-1', 'A1234AA')
  })

  test('attempt to delete the reporter', async () => {
    draftInvolvedStaffService.getInvolvedStaff.mockResolvedValue([{ username: 'user-2' }, { username: 'user-3' }])

    await service.deleteInvolvedStaff(loggedInUser, 'A1234AA', 'user-1')

    await expect(updateDraftReportService.process).toHaveBeenCalledWith(
      loggedInUser,
      'A1234AA',
      'involvedStaff',
      [{ username: 'user-2' }, { username: 'user-3' }],
      null,
      undefined,
    )
    expect(draftInvolvedStaffService.getInvolvedStaff).toHaveBeenCalledWith('user-1-system-token', 'user-1', 'A1234AA')
  })
})

describe('markInvolvedStaffComplete', () => {
  const loggedInUser = { username: 'user-1' } as LoggedInUser

  it('Mark complete', async () => {
    draftReportClient.get.mockResolvedValue({ form: {} })

    await service.markInvolvedStaffComplete(loggedInUser, 'A1234AA')

    expect(draftReportClient.get).toHaveBeenCalledWith('user-1', 'A1234AA')
    expect(updateDraftReportService.process).toHaveBeenCalledWith(
      loggedInUser,
      'A1234AA',
      'involvedStaff',
      [],
      null,
      undefined,
    )
  })

  it('Do not mark complete if staff already added', async () => {
    draftReportClient.get.mockResolvedValue({ form: { involvedStaff: [] } })

    await service.markInvolvedStaffComplete(loggedInUser, 'A1234AA')

    expect(draftReportClient.get).toHaveBeenCalledWith('user-1', 'A1234AA')
    expect(updateDraftReportService.process).not.toHaveBeenCalled()
  })
})

describe('getPotentialDuplicates', () => {
  const currentUser = { username: 'USER-1', activeCaseLoadId: 'MDI', caseLoadIds: ['MDI', 'BXI'] } as LoggedInUser

  test('should call draftReportClient with correct inputs', async () => {
    const dbMock = [
      {
        agencyId: 'LEI',
        date: moment('10/07/2021', 'DDMMYYYY'),
        incidentLocationId: '00000000-1111-2222-3333-444444444444',
        reporter: 'Bob',
        status: 'SUBMITTED',
      },
    ]
    draftReportClient.getDuplicateReports.mockResolvedValue(dbMock)
    await service.getPotentialDuplicates('A1234AA', moment('2021-10-07'), currentUser, false)
    await expect(draftReportClient.getDuplicateReports).toHaveBeenCalledWith('A1234AA', [
      moment('2021-10-07').startOf('d'),
      moment('2021-10-07').endOf('d'),
    ])
  })
  test('should return correct results', async () => {
    const mockCurrentReports = [
      {
        agencyId: 'LEI',
        date: moment('2021-10-07'),
        incidentLocationId: '00000000-1111-2222-3333-444444444444',
        reporter: 'Bob',
        status: 'SUBMITTED',
      },
      {
        agencyId: 'LEI',
        date: moment('2021-10-07'),
        incidentLocationId: '00000000-1111-2222-3333-444444444444',
        reporter: 'Harry',
        status: 'COMPLETED',
      },
    ]
    draftReportClient.getDuplicateReports.mockResolvedValue(mockCurrentReports)
    locationService.getLocation.mockResolvedValue('Room A')
    const results = await service.getPotentialDuplicates('A1234AA', moment('2021-10-07'), currentUser, false)
    await expect(results).toStrictEqual([
      {
        date: moment('2021-10-07'),
        location: 'Room A',
        reporter: 'Bob',
      },
      {
        date: moment('2021-10-07'),
        location: 'Room A',
        reporter: 'Harry',
      },
    ])
  })

  test('should only return reports from the prisons of the user for a restricted prisoner', async () => {
    const report = { date: moment('2021-10-07'), incidentLocationId: 'location-1', status: 'SUBMITTED' }
    draftReportClient.getDuplicateReports.mockResolvedValue([
      { ...report, agencyId: 'BXI', reporter: 'Bob' },
      { ...report, agencyId: 'LEI', reporter: 'Harry' },
      { ...report, agencyId: null, reporter: 'Sally' },
    ])
    locationService.getLocation.mockResolvedValue('Room A')

    const results = await service.getPotentialDuplicates('A1234AA', moment('2021-10-07'), currentUser, true)

    expect(results).toStrictEqual([{ date: moment('2021-10-07'), location: 'Room A', reporter: 'Bob' }])
    expect(locationService.getLocation).toHaveBeenCalledTimes(1)
  })
})

describe('isIncidentDateWithinSubmissionWindow', () => {
  test('returns true when incidentDate is undefined', () => {
    const today = new Date()

    const result = service.isIncidentDateWithinSubmissionWindow(undefined, today)

    expect(result).toBe(true)
  })

  test('returns true when today is the incident date', () => {
    const incidentDate = new Date()
    const today = new Date()

    const result = service.isIncidentDateWithinSubmissionWindow(incidentDate, today)

    expect(result).toBe(true)
  })

  test('returns true when today is just inside the 13-week submission window', () => {
    const incidentDate = new Date()
    const incidentStart = startOfDay(incidentDate)

    const justInsideWindow = endOfDay(subDays(addWeeks(incidentStart, 13), 2))

    const result = service.isIncidentDateWithinSubmissionWindow(incidentDate, justInsideWindow)

    expect(result).toBe(true)
  })

  test('returns true on the last valid day of the submission window', () => {
    const incidentDate = new Date()
    const incidentStart = startOfDay(incidentDate)

    const lastAllowedDay = endOfDay(subDays(addWeeks(incidentStart, 13), 1))

    const result = service.isIncidentDateWithinSubmissionWindow(incidentDate, lastAllowedDay)

    expect(result).toBe(true)
  })

  test('returns false when today is just outside the submission window', () => {
    const incidentDate = new Date()
    const incidentStart = startOfDay(incidentDate)

    const firstInvalidDay = addDays(endOfDay(subDays(addWeeks(incidentStart, 13), 1)), 1)

    const result = service.isIncidentDateWithinSubmissionWindow(incidentDate, firstInvalidDay)

    expect(result).toBe(false)
  })
})

describe('isDraftComplete', () => {
  test.each([
    [true, 'MDI', true],
    [false, 'MDI', false],
    [true, null, false],
  ])('when the answers are complete: %s and the prison is %s, returns %s', async (complete, agencyId, expected) => {
    draftReportClient.get.mockResolvedValue({ id: 1, form: {}, agencyId })
    checkMock.mockReturnValue({ complete })

    expect(await service.isDraftComplete('user1', 'A1234AA')).toBe(expected)
  })
})
