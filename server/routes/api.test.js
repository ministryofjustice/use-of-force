const request = require('supertest')
const { user, appWithAllRoutes } = require('./__test/appSetup')

const userSupplier = jest.fn()

/** @type {any} */
const offenderService = {
  getOffenderImage: jest.fn(),
}
/** @type {any} */
const authService = {
  getSystemClientToken: jest.fn(),
}

describe('api', () => {
  let app

  beforeEach(() => {
    authService.getSystemClientToken.mockResolvedValue('user1-system-token')
    offenderService.getOffenderImage.mockResolvedValue('')
    app = appWithAllRoutes({ offenderService, authService }, userSupplier)
  })

  afterEach(() => {
    jest.resetAllMocks()
  })

  describe('GET /api/offender/:offenderNo/image', () => {
    beforeEach(() => {
      userSupplier.mockReturnValue(user)
    })
    it('fetches the photo by prison number using system creds', async () => {
      await request(app)
        .get('/api/offender/A1234AA/image')
        .expect('Content-Type', 'image/jpeg')
        .expect(() => {
          expect(offenderService.getOffenderImage).toHaveBeenCalledWith('user1-system-token', 'A1234AA')
        })
    })

    it('shows the placeholder when there is no photo', async () => {
      offenderService.getOffenderImage.mockRejectedValue(new Error('Not Found'))

      await request(app).get('/api/offender/A1234AA/image').expect('Content-Type', 'image/png').expect(200)
    })

    it('shows the placeholder without calling prison-api for anything that is not a prison number', async () => {
      await request(app).get('/api/offender/A1234AA%2F..%2Fx/image').expect('Content-Type', 'image/png').expect(200)

      expect(authService.getSystemClientToken).not.toHaveBeenCalled()
      expect(offenderService.getOffenderImage).not.toHaveBeenCalled()
    })
  })
})
