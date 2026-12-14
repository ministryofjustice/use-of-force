import nock from 'nock'
import PrisonClient from './prisonClient'
import config from '../config'

describe('prisonClient', () => {
  let fakePrisonApi
  let prisonClient: PrisonClient

  const token = 'token-1'

  beforeEach(() => {
    fakePrisonApi = nock(config.apis.prison.url)
    prisonClient = new PrisonClient()
  })

  afterEach(() => {
    nock.cleanAll()
  })

  describe('getOffenderDetails', () => {
    it('should return data from api', async () => {
      const offenderResponse = {}
      fakePrisonApi
        .get(`/api/bookings/12345?basicInfo=false`)
        .matchHeader('authorization', `Bearer ${token}`)
        .reply(200, offenderResponse)

      const output = await prisonClient.getOffenderDetails(12345, token)
      expect(output).toEqual(offenderResponse)
    })
  })

  describe('getOffenderImage', () => {
    it('streams the photo for the prison number, not the booking', async () => {
      fakePrisonApi
        .get('/api/bookings/offenderNo/A1234AA/image/data')
        .matchHeader('authorization', `Bearer ${token}`)
        .reply(200, 'image-bytes', { 'Content-Type': 'image/jpeg' })

      const stream = await prisonClient.getOffenderImage('A1234AA', token)

      const chunks: Buffer[] = []
      for await (const chunk of stream) chunks.push(Buffer.from(chunk))
      expect(Buffer.concat(chunks).toString()).toEqual('image-bytes')
      expect(fakePrisonApi.isDone()).toBe(true)
    })

    it('rejects when there is no photo, so the route can show the placeholder', async () => {
      fakePrisonApi.get('/api/bookings/offenderNo/A1234AA/image/data').reply(404)

      await expect(prisonClient.getOffenderImage('A1234AA', token)).rejects.toBeTruthy()
    })
  })
})
