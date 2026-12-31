const request = require('supertest')
const { Readable } = require('stream')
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
    it('streams the photo fetched by prison number using system creds', async () => {
      offenderService.getOffenderImage.mockResolvedValue(Readable.from([Buffer.from('photo-bytes')]))

      const res = await request(app)
        .get('/api/offender/A1234AA/image')
        .buffer(true)
        .parse((response, callback) => {
          const chunks = []
          response.on('data', chunk => chunks.push(chunk))
          response.on('end', () => callback(null, Buffer.concat(chunks)))
        })
        .expect(200)
        .expect('Content-Type', 'image/jpeg')

      expect(res.body.toString()).toEqual('photo-bytes')
      expect(offenderService.getOffenderImage).toHaveBeenCalledWith('user1-system-token', 'A1234AA', user)
    })

    it('shows the placeholder when there is no photo', async () => {
      offenderService.getOffenderImage.mockRejectedValue(new Error('Not Found'))

      await request(app).get('/api/offender/A1234AA/image').expect('Content-Type', 'image/png').expect(200)
    })

    it('shows the placeholder when the photo is hidden from the user', async () => {
      offenderService.getOffenderImage.mockResolvedValue(null)

      await request(app).get('/api/offender/A1234AA/image').expect('Content-Type', 'image/png').expect(200)
    })

    it('shows the placeholder without calling prison-api for anything that is not a prison number', async () => {
      await request(app).get('/api/offender/A1234AA%2F..%2Fx/image').expect('Content-Type', 'image/png').expect(200)

      expect(authService.getSystemClientToken).not.toHaveBeenCalled()
      expect(offenderService.getOffenderImage).not.toHaveBeenCalled()
    })
  })
})
