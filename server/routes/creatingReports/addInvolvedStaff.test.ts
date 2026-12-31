import request from 'supertest'
import { subWeeks, subDays } from 'date-fns'
import { paths } from '../../config/incident'
import { StaffDetails } from '../../data/draftReportClientTypes'
import DraftReportService, { AddStaffResult } from '../../services/drafts/draftReportService'
import { appWithAllRoutes, user } from '../__test/appSetup'
import AuthService from '../../services/authService'
import OffenderService from '../../services/offenderService'

jest.mock('../../services/drafts/draftReportService')
jest.mock('../../services/authService')
jest.mock('../../services/offenderService')

const draftReportService = new DraftReportService(
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
) as jest.Mocked<DraftReportService>
const authService = new AuthService(null) as jest.Mocked<AuthService>
const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>

const PRISON_NUMBER = 'A1234AA'

let app
const flash = jest.fn()

beforeEach(() => {
  authService.getSystemClientToken.mockResolvedValue('user1-system-token')
  app = appWithAllRoutes({ draftReportService, authService, offenderService }, undefined, false, flash)
})

afterEach(() => {
  jest.resetAllMocks()
})

describe('staff involved page', () => {
  test('GET should display content and current staff when in read-write mode', () => {
    draftReportService.getInvolvedStaffWithPrisons.mockResolvedValue([
      { name: 'User bob', email: 'bob@justice.gov.uk' } as StaffDetails,
    ])
    draftReportService.getCurrentDraft.mockResolvedValue({ form: {}, incidentDate: new Date().toISOString() })
    return request(app)
      .get(paths.staffInvolved('A1234AA'))
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Staff involved in use of force')
        expect(res.text).toContain('User bob')
        expect(res.text).toContain('bob@justice.gov.uk')
        expect(draftReportService.getInvolvedStaffWithPrisons).toHaveBeenCalledWith(
          'user1-system-token',
          'user1',
          PRISON_NUMBER,
        )
        expect(res.text).toContain('Save')
        expect(res.text).not.toContain('You can not edit or submit this report. The incident date is over 13 weeks ago')
        expect(res.text).not.toContain('href="/your-reports"')
      })
  })

  test('GET should display content and current staff when in read-only mode', () => {
    draftReportService.getInvolvedStaffWithPrisons.mockResolvedValue([
      { name: 'User bob', email: 'bob@justice.gov.uk' } as StaffDetails,
    ])

    offenderService.getOffenderDetails.mockResolvedValue({
      firstName: 'John',
      lastName: 'Smith',
      dateOfBirth: '1990-01-01',
      bookingId: PRISON_NUMBER,
      agencyId: 'MDI',
      agencyDescription: 'Moorland (HMP & YOI)',
    })

    draftReportService.isDraftComplete.mockResolvedValue(true)

    draftReportService.getCurrentDraft.mockResolvedValue({
      form: {},
      incidentDate: subDays(subWeeks(new Date(), 14), 1),
      locked: true,
    })

    return request(app)
      .get(paths.staffInvolved('A1234AA'))
      .expect('Content-Type', /html/)
      .expect((res: request.Response) => {
        expect(res.text).toContain('Staff involved')
        expect(res.text).toContain('You can not edit or submit this report. The incident date is over 13 weeks ago')
        expect(res.text).toContain('User bob')
        expect(res.text).toContain('Return to use of force incidents')
        expect(res.text).toContain('href="/your-reports"')
        expect(draftReportService.getInvolvedStaffWithPrisons).toHaveBeenCalledWith(
          'user1-system-token',
          'user1',
          PRISON_NUMBER,
        )
      })
  })

  test('POST requires an option to be selected', () => {
    draftReportService.getInvolvedStaff.mockResolvedValue([
      { name: 'User bob', email: 'bob@justice.gov.uk' } as StaffDetails,
    ])
    return request(app)
      .post(paths.staffInvolved('A1234AA'))
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffInvolved('A1234AA'))
  })

  test('POST no more staff to add, triggers redirect', () => {
    draftReportService.getInvolvedStaff.mockResolvedValue([
      { name: 'User bob', email: 'bob@justice.gov.uk' } as StaffDetails,
    ])
    return request(app)
      .post(paths.staffInvolved('A1234AA'))
      .send({ addMore: 'no' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.whyWasUofApplied('A1234AA'))
      .expect(() => {
        expect(draftReportService.markInvolvedStaffComplete).toHaveBeenCalledWith(user, PRISON_NUMBER, undefined)
      })
  })

  test('POST no more staff to add when save and returning marks complete', () => {
    draftReportService.getInvolvedStaff.mockResolvedValue([
      { name: 'User bob', email: 'bob@justice.gov.uk' } as StaffDetails,
    ])
    return request(app)
      .post(paths.staffInvolved('A1234AA'))
      .send({ addMore: 'no', submitType: 'save-and-return' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.reportUseOfForce('A1234AA'))
      .expect(() => {
        expect(draftReportService.markInvolvedStaffComplete).toHaveBeenCalledWith(user, PRISON_NUMBER, undefined)
      })
  })

  test('POST no more staff to add when report is complete', () => {
    draftReportService.getInvolvedStaff.mockResolvedValue([
      { name: 'User bob', email: 'bob@justice.gov.uk' } as StaffDetails,
    ])
    draftReportService.isDraftComplete.mockResolvedValue(true)
    return request(app)
      .post(paths.staffInvolved('A1234AA'))
      .send({ addMore: 'no', submitType: 'save-and-continue' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.checkYourAnswers('A1234AA'))
      .expect(() => {
        expect(draftReportService.markInvolvedStaffComplete).toHaveBeenCalledWith(user, PRISON_NUMBER, undefined)
      })
  })

  test('POST more staff to add, triggers redirect', () => {
    draftReportService.getInvolvedStaff.mockResolvedValue([
      { name: 'User bob', email: 'bob@justice.gov.uk' } as StaffDetails,
    ])
    return request(app)
      .post(paths.staffInvolved('A1234AA'))
      .send({ addMore: 'yes' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffMemberName('A1234AA'))
  })
})

describe('delete staff page', () => {
  test('GET should display content and staff to delete', () => {
    draftReportService.getInvolvedStaff.mockResolvedValue([{ username: 'USER-1', name: 'BOB SMITH' }])
    return request(app)
      .get(paths.deleteStaffMember('A1234AA', `USER-1`))
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Are you sure you want to delete Bob Smith?')
      })
  })

  test('POST requires confirmation option to be selected', () => {
    return request(app)
      .post(paths.deleteStaffMember('A1234AA', `USER-1`))
      .expect('Content-Type', /text\/plain/)
      .expect('Location', `/report/A1234AA/delete-staff-member/USER-1`)
  })

  test('POST selecting do not delete, triggers redirect', () => {
    return request(app)
      .post(paths.deleteStaffMember('A1234AA', `USER-1`))
      .send({ confirm: 'no' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffInvolved('A1234AA'))
      .expect(() => {
        expect(draftReportService.deleteInvolvedStaff).not.toHaveBeenCalled()
      })
  })

  test('POST selecting do not delete, triggers redirect', () => {
    return request(app)
      .post(paths.deleteStaffMember('A1234AA', `USER-1`))
      .send({ confirm: 'yes' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffInvolved('A1234AA'))
      .expect(() => {
        expect(draftReportService.deleteInvolvedStaff).toHaveBeenCalledWith(user, PRISON_NUMBER, 'USER-1', undefined)
      })
  })
})

describe('submit staff', () => {
  test('GET should display title', () => {
    return request(app)
      .get(paths.staffMemberName('A1234AA'))
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('What is the staff member&#39;s name?')
      })
  })

  test('POST requires name specifying. First and last names missing', () => {
    return request(app)
      .post(paths.staffMemberName('A1234AA'))
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffMemberName('A1234AA'))
  })

  test('POST requires name specifying. First name missing', () => {
    return request(app)
      .post(paths.staffMemberName('A1234AA'))
      .send({ lastName: 'Jones' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffMemberName('A1234AA'))
  })

  test('POST requires name specifying. Last name missing', () => {
    return request(app)
      .post(paths.staffMemberName('A1234AA'))
      .send({ firstName: 'Jo' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffMemberName('A1234AA'))
  })

  test('POST staff added successfully', () => {
    draftReportService.addDraftStaffByName.mockResolvedValue(AddStaffResult.SUCCESS)
    return request(app)
      .post(paths.staffMemberName('A1234AA'))
      .send({ firstName: 'Jo', lastName: 'Jones' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffInvolved('A1234AA'))
      .expect(() => {
        expect(draftReportService.addDraftStaffByName).toHaveBeenCalledWith(
          user,
          PRISON_NUMBER,
          'Jo',
          'Jones',
          undefined,
        )
      })
  })

  test('POST staff added when unverified', () => {
    draftReportService.addDraftStaffByName.mockResolvedValue(AddStaffResult.SUCCESS_UNVERIFIED)
    return request(app)
      .post(paths.staffMemberName('A1234AA'))
      .send({ firstName: 'Jo', lastName: 'Jones' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffInvolved('A1234AA'))
      .expect(() => {
        expect(draftReportService.addDraftStaffByName).toHaveBeenCalledWith(
          user,
          PRISON_NUMBER,
          'Jo',
          'Jones',
          undefined,
        )
      })
  })

  test('POST we do not handle when staff already added to report', () => {
    draftReportService.addDraftStaffByName.mockResolvedValue(AddStaffResult.ALREADY_EXISTS)
    return request(app)
      .post(paths.staffMemberName('A1234AA'))
      .send({ firstName: 'Jo', lastName: 'Jones' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffInvolved('A1234AA'))
      .expect(() => {
        expect(draftReportService.addDraftStaffByName).toHaveBeenCalledWith(
          user,
          PRISON_NUMBER,
          'Jo',
          'Jones',
          undefined,
        )
      })
  })

  test('POST staff not added as missing user', () => {
    draftReportService.addDraftStaffByName.mockResolvedValue(AddStaffResult.MISSING)
    return request(app)
      .post(paths.staffMemberName('A1234AA'))
      .send({ firstName: 'Jo', lastName: 'Jones' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffNotFound('A1234AA'))
      .expect(() => {
        expect(draftReportService.addDraftStaffByName).toHaveBeenCalledWith(
          user,
          PRISON_NUMBER,
          'Jo',
          'Jones',
          undefined,
        )
      })
  })
})

describe('multiple results', () => {
  test('GET selecting staff member', () => {
    flash.mockReturnValue([{ prisonNumber: 'A1234AA', answers: { firstName: 'Bob', lastName: 'Smith' } }])

    draftReportService.findUsers.mockResolvedValue([])
    draftReportService.getCurrentDraft.mockResolvedValue({ agencyId: 'MDI' })
    return request(app)
      .get(paths.selectStaffMember('A1234AA'))
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('There is more than 1 person with that name')
        expect(draftReportService.findUsers).toHaveBeenCalledWith('user1-system-token', 'MDI', 'Bob', 'Smith')
      })
  })
  test('POST requires staff member to be selected', () => {
    return request(app)
      .post(paths.selectStaffMember('A1234AA'))
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.selectStaffMember('A1234AA'))
  })

  test('POST selecting staff member, triggers redirect', () => {
    draftReportService.addDraftStaffByUsername.mockResolvedValue(AddStaffResult.SUCCESS)
    return request(app)
      .post(paths.selectStaffMember('A1234AA'))
      .send({ selectedStaffUsername: 'USER-2', firstName: 'BOB', lastName: 'Smith' })
      .expect('Content-Type', /text\/plain/)
      .expect('Location', paths.staffInvolved('A1234AA'))
      .expect(() => {
        expect(draftReportService.addDraftStaffByUsername).toHaveBeenCalledWith(
          user,
          PRISON_NUMBER,
          'USER-2',
          undefined,
        )
      })
  })
})
