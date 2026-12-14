import request from 'supertest'
import config from '../../config'
import { appWithAllRoutes, user, reviewerUser, coordinatorUser } from '../__test/appSetup'
import OffenderService from '../../services/offenderService'
import ReviewService, { ReviewerStatementWithComments } from '../../services/reviewService'
import StatementService from '../../services/statementService'
import AuthService from '../../services/authService'
import { MAX_REASON_LENGTH } from './noStatement'

jest.mock('../../services/authService')
jest.mock('../../services/offenderService')
jest.mock('../../services/reviewService')
jest.mock('../../services/statementService')
jest.mock('../../../log')

const offenderService = new OffenderService(null, null, null) as jest.Mocked<OffenderService>
const reviewService = new ReviewService(null, null, null, null, null) as jest.Mocked<ReviewService>
const statementService = new StatementService(null, null, null, null) as jest.Mocked<StatementService>
const authService = new AuthService(null) as jest.Mocked<AuthService>
const userSupplier = jest.fn()
const flash = jest.fn()

const pendingStatement = {
  id: 2,
  reportId: 1,
  name: 'Jo Bloggs',
  userId: 'JBLOGGS_GEN',
  isOverdue: true,
  isSubmitted: false,
  isNoStatement: false,
  isRemovalRequested: false,
  bookingId: 1001,
  offenderNo: 'A1234AA',
} as ReviewerStatementWithComments

const noStatement = {
  ...pendingStatement,
  isOverdue: false,
  isNoStatement: true,
  noStatementReason: 'Has left the service',
  noStatementBy: 'COORD_USER',
  noStatementDate: new Date('2026-12-14T10:00:00Z'),
} as ReviewerStatementWithComments

const recordPath = '/coordinator/report/1/statement/2/no-statement'
const undoPath = '/coordinator/report/1/statement/2/no-statement/undo'

let app
const originalFlag = config.featureFlagNoStatementEnabled

const buildApp = () =>
  appWithAllRoutes({ offenderService, reviewService, statementService, authService }, userSupplier, false, flash)

beforeEach(() => {
  config.featureFlagNoStatementEnabled = true
  userSupplier.mockReturnValue(coordinatorUser)
  flash.mockReturnValue([])
  authService.getSystemClientToken.mockResolvedValue('user1-system-token')
  offenderService.getPrisonerDetails.mockResolvedValue({ displayName: 'John Smith' })
  reviewService.getStatement.mockResolvedValue(pendingStatement)
  app = buildApp()
})

afterEach(() => {
  config.featureFlagNoStatementEnabled = originalFlag
  jest.resetAllMocks()
})

describe('record no statement', () => {
  it('shows the reason page to a coordinator', () =>
    request(app)
      .get(recordPath)
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Record that a statement will not be given')
        expect(res.text).toContain('Jo Bloggs (JBLOGGS_GEN)')
        expect(res.text).toContain(`maxlength="${MAX_REASON_LENGTH}"`)
        expect(reviewService.getStatement).toHaveBeenCalledWith('user1-system-token', 2)
      }))

  it.each([
    ['reviewer', reviewerUser],
    ['reporter', user],
  ])('does not let a %s see the page', async (_, who) => {
    userSupplier.mockReturnValue(who)
    await request(app).get(recordPath).expect(401)
    await request(app).post(recordPath).send({ reason: 'x' }).expect(401)
    expect(statementService.markNoStatement).not.toHaveBeenCalled()
  })

  it('is not found when the setting is off', async () => {
    config.featureFlagNoStatementEnabled = false
    await request(app).get(recordPath).expect(404)
    await request(app).post(recordPath).send({ reason: 'x' }).expect(404)
    expect(statementService.markNoStatement).not.toHaveBeenCalled()
  })

  it('is not found when the statement belongs to another report', async () => {
    reviewService.getStatement.mockResolvedValue({ ...pendingStatement, reportId: 99 })
    await request(app).get(recordPath).expect(404)
    await request(app).post(recordPath).send({ reason: 'x' }).expect(404)
    expect(statementService.markNoStatement).not.toHaveBeenCalled()
  })

  it('is not found when the statement does not exist', async () => {
    reviewService.getStatement.mockRejectedValue(new Error("Statement: '2' does not exist"))
    await request(app).get(recordPath).expect(404)
  })

  it('returns to the statements tab when the statement is already submitted', () => {
    reviewService.getStatement.mockResolvedValue({ ...pendingStatement, isSubmitted: true })
    return request(app).get(recordPath).expect(302).expect('Location', '/1/view-incident?tab=statements')
  })

  it('records the reason and returns to the statements tab', async () => {
    await request(app)
      .post(recordPath)
      .send({ reason: '  Has left the service  ' })
      .expect(302)
      .expect('Location', '/1/view-incident?tab=statements')

    expect(statementService.markNoStatement).toHaveBeenCalledWith('user1', 1, 2, 'Has left the service')
    expect(flash).toHaveBeenCalledWith(
      'no-statement-message',
      'You have recorded that Jo Bloggs will not give a statement.',
    )
  })

  it.each([
    ['blank', '   ', 'Enter why the statement will not be given'],
    ['too long', 'a'.repeat(MAX_REASON_LENGTH + 1), `must be ${MAX_REASON_LENGTH} characters or less`],
  ])('asks again when the reason is %s', async (_, reason, message) => {
    await request(app).post(recordPath).send({ reason }).expect(302).expect('Location', recordPath)

    expect(statementService.markNoStatement).not.toHaveBeenCalled()
    expect(flash).toHaveBeenCalledWith('errors', [{ href: '#reason', text: expect.stringContaining(message) }])
  })
})

describe('undo no statement', () => {
  beforeEach(() => {
    reviewService.getStatement.mockResolvedValue(noStatement)
  })

  it('shows who recorded it, when and why', () =>
    request(app)
      .get(undoPath)
      .expect(200)
      .expect(res => {
        expect(res.text).toContain('Statement will not be given')
        expect(res.text).toContain('Has left the service')
        expect(res.text).toContain('COORD_USER')
        expect(res.text).toContain('14 December 2026')
      }))

  it('returns to the statements tab when the statement is not marked', () => {
    reviewService.getStatement.mockResolvedValue(pendingStatement)
    return request(app).get(undoPath).expect(302).expect('Location', '/1/view-incident?tab=statements')
  })

  it('undoes it and returns to the statements tab', async () => {
    await request(app).post(undoPath).expect(302).expect('Location', '/1/view-incident?tab=statements')

    expect(statementService.undoNoStatement).toHaveBeenCalledWith('user1', 1, 2)
    expect(flash).toHaveBeenCalledWith('no-statement-message', "Jo Bloggs's statement is outstanding again.")
  })

  it('does not let a reviewer undo it', async () => {
    userSupplier.mockReturnValue(reviewerUser)
    await request(app).post(undoPath).expect(401)
    expect(statementService.undoNoStatement).not.toHaveBeenCalled()
  })

  it('is not found when the setting is off', async () => {
    config.featureFlagNoStatementEnabled = false
    await request(app).post(undoPath).expect(404)
    expect(statementService.undoNoStatement).not.toHaveBeenCalled()
  })
})
