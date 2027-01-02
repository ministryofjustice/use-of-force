import request from 'supertest'
import { appWithAllRoutes } from '../__test/appSetup'
import { PageResponse } from '../../utils/page'
import StatementService from '../../services/statementService'
import OffenderService from '../../services/offenderService'
import AuthService from '../../services/authService'

jest.mock('../../services/statementService')
jest.mock('../../services/offenderService')
jest.mock('../../services/authService')

const statementService = new StatementService(null, null, null, null) as jest.Mocked<StatementService>
const offenderService = new OffenderService(null, null, null, null, null) as jest.Mocked<OffenderService>
const authService = new AuthService(null) as jest.Mocked<AuthService>

let app

beforeEach(() => {
  statementService.validateSavedStatement.mockResolvedValue([])
  statementService.save.mockResolvedValue(true)
  statementService.submitStatement.mockResolvedValue(true)
  statementService.getStatements.mockResolvedValue(
    new PageResponse({ min: 0, max: 0, page: 1, totalCount: 1, totalPages: 1 }, []),
  )
  const date = new Date('2019-03-05 01:03:28.000')
  const statement = {
    bookingId: 2,
    offenderNo: 'A1234AA',
    incidentDate: new Date(),
    lastTrainingMonth: 1,
    lastTrainingYear: 1,
    jobStartYear: 1,
    submittedDate: date,
    name: '',
    reporterName: '',
    id: 1,
    statement: 'Some initial statement',
  }
  statementService.getStatementForUser.mockResolvedValue({
    ...statement,
    additionalComments: [{ additionalComment: 'An additional text', dateSubmitted: date }],
  })
  statementService.findPendingStatement.mockResolvedValue(statement)
  offenderService.getPrisonerDetails.mockResolvedValue({ displayName: 'Jimmy Choo', offenderNo: '123456' })
  authService.getSystemClientToken.mockResolvedValue('a-token')
  app = appWithAllRoutes({ statementService, offenderService, authService })
})

describe('GET /your-statements', () => {
  it('should render page', () =>
    request(app)
      .get('/your-statements')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Use of force incidents')
      }))

  it('shows Not needed, and no link, for a statement a coordinator has marked as no statement', () => {
    statementService.getStatements.mockResolvedValue(
      new PageResponse({ min: 0, max: 1, page: 1, totalCount: 1, totalPages: 1 }, [
        { id: 7, status: 'NIL', offenderNo: 'A1234AA', offenderName: 'Jimmy Choo' },
      ] as never),
    )
    offenderService.getOffenderNames.mockResolvedValue({ A1234AA: 'Jimmy Choo' })
    return request(app)
      .get('/your-statements')
      .expect(200)
      .expect(res => {
        expect(res.text).toContain('data-qa="no-statement-needed"')
        expect(res.text).not.toContain('/7/write-your-statement')
        expect(res.text).not.toContain('/7/your-statement')
      })
  })
})

describe('GET /:reportId/write-your-statement', () => {
  it('should render page', () =>
    request(app)
      .get('/-1/write-your-statement')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Your use of force statement')
      }))
})

describe.each(['write-your-statement', 'check-your-statement'])('GET /:reportId/%s with no pending statement', page => {
  beforeEach(() => {
    statementService.findPendingStatement.mockResolvedValue(undefined)
  })

  it('shows the submitted statement', async () => {
    statementService.getReasonNotPending.mockResolvedValue('SUBMITTED')
    await request(app).get(`/12/${page}`).expect(302).expect('Location', '/12/your-statement')
    expect(statementService.getReasonNotPending).toHaveBeenCalledWith('user1', 12)
  })

  it('says the statement is not needed', async () => {
    statementService.getReasonNotPending.mockResolvedValue('NOT_NEEDED')
    const res = await request(app).get(`/12/${page}`).expect(200)
    expect(res.text).toContain('You do not need to write this statement')
  })

  it('says page not found when the user was never on the report', async () => {
    statementService.getReasonNotPending.mockResolvedValue('NOT_FOUND')
    const res = await request(app).get(`/12/${page}`).expect(404)
    expect(res.text).toContain('Page not found')
  })
})

describe('GET /:reportId/check-your-statement', () => {
  it('should render page', async () => {
    const res = await request(app).get('/-1/check-your-statement').expect(200)
    expect(res.text).toContain('Some initial statement')
  })
})

describe('POST /:reportId/write-your-statement', () => {
  it('save and return should redirect to incidents page', () =>
    request(app)
      .post('/-1/write-your-statement')
      .send('submitType=save-and-return')
      .expect(302)
      .expect('Location', '/your-statements'))

  it('save and continue with invalid data will redirect to same page', () =>
    request(app)
      .post('/-1/write-your-statement')
      .send('submitType=save-and-continue')
      .expect(302)
      .expect('Location', '/-1/write-your-statement'))

  it('save and continue with valid data should forward to confirm page', () =>
    request(app)
      .post('/-1/write-your-statement')
      .send('submitType=save-and-continue&statement=bob&jobStartYear=1999&lastTrainingMonth=1&lastTrainingYear=1999')
      .expect(302)
      .expect('Location', '/-1/check-your-statement'))

  it.each(['save-and-return', 'save-and-continue'])(
    '%s gives back what was written when the statement is no longer outstanding',
    submitType => {
      statementService.save.mockResolvedValue(false)
      return request(app)
        .post('/-1/write-your-statement')
        .send({ submitType, statement: 'What I saw <b>' })
        .expect(409)
        .expect('Content-Type', /html/)
        .expect(res => {
          expect(res.text).toContain('Your statement was not saved')
          expect(res.text).toContain('What I saw &lt;b&gt;')
        })
    },
  )
})

describe('POST /:reportId/check-your-statement', () => {
  it('submit redirects to submitted', () =>
    request(app)
      .post('/-1/check-your-statement')
      .send('confirmed=confirmed')
      .expect(302)
      .expect('Location', '/-1/statement-submitted'))

  it('says the statement was not sent when it is no longer outstanding', () => {
    statementService.validateSavedStatement.mockResolvedValue(undefined)
    statementService.submitStatement.mockClear()
    return request(app)
      .post('/-1/check-your-statement')
      .expect(409)
      .expect(res => {
        expect(res.text).toContain('Your statement was not sent')
        expect(res.text).not.toContain('What you wrote')
        expect(statementService.submitStatement).not.toHaveBeenCalled()
      })
  })

  it('says the statement was not sent when it stops being outstanding during the submission', () => {
    statementService.submitStatement.mockResolvedValue(false)
    return request(app)
      .post('/-1/check-your-statement')
      .expect(409)
      .expect(res => {
        expect(res.text).toContain('Your statement was not sent')
      })
  })

  it('submit redirects due to form not being complete', () => {
    statementService.validateSavedStatement.mockResolvedValue([{ href: '#field', text: 'An error' }])
    return request(app).post('/-1/check-your-statement').expect(302).expect('Location', '/-1/write-your-statement')
  })
})

describe('GET /:reportId/statement-submitted', () => {
  it('should render page', () =>
    request(app)
      .get('/-1/statement-submitted')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Your statement has been submitted')
      }))
})

describe('GET /:reportId/your-statement', () => {
  it('should render page', () =>
    request(app)
      .get('/-1/your-statement')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Your use of force statement')
      }))
  it('should contain print link', () =>
    request(app)
      .get('/-1/your-statement')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(res => {
        expect(res.text).toContain('Print statement')
      }))
})

describe('POST /:reportId/add-comment-to-statement', () => {
  it('should save amendment', () =>
    request(app)
      .post('/-1/add-comment-to-statement')
      .send('additionalComment=statement1&submitType=true')
      .expect(302)
      .expect('Location', '/your-statements')
      .expect(() => {
        expect(statementService.saveAdditionalComment).toHaveBeenCalledWith(1, 'statement1')
      }))
})

describe('GET /:reportId/add-comment-to-statement', () => {
  it('should render page', () =>
    request(app)
      .get('/-1/add-comment-to-statement')
      .expect(200)
      .expect(res => {
        expect(res.text).toContain('Add a comment to your statement')
        expect(res.text).toContain('1')
        expect(res.text).toContain('Jimmy Choo')
        expect(res.text).toContain('Some initial statement')
      }))
})
