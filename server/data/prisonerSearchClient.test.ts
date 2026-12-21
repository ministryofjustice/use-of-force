import nock from 'nock'
import config from '../config'
import PrisonerSearchClient from './prisonerSearchClient'

describe('prisonSearchClientBuilder', () => {
  let fakePrisonerSearchApi
  let client: PrisonerSearchClient

  const token = 'token-1'

  beforeEach(() => {
    fakePrisonerSearchApi = nock(config.apis.prisonerSearch.url)
    client = new PrisonerSearchClient()
  })

  afterEach(() => {
    nock.cleanAll()
  })

  describe('getPrisonerByLatestBooking', () => {
    const bookingLookup = () =>
      fakePrisonerSearchApi
        .post('/prisoner-search/booking-ids', { bookingIds: [1001] })
        .matchHeader('authorization', `Bearer ${token}`)

    it('returns the prisoner', async () => {
      const prisoner = { prisonerNumber: 'A1234AA', bookingId: '1001', firstName: 'SAM', lastName: 'SMITH' }
      bookingLookup().reply(200, [prisoner])

      expect(await client.getPrisonerByLatestBooking(1001, token)).toEqual(prisoner)
    })

    it('tries again if the first request fails', async () => {
      const prisoner = { prisonerNumber: 'A1234AA', bookingId: '1001', firstName: 'SAM', lastName: 'SMITH' }
      bookingLookup().reply(503)
      bookingLookup().reply(200, [prisoner])

      expect(await client.getPrisonerByLatestBooking(1001, token)).toEqual(prisoner)
    })

    it('returns nothing when it is not the latest booking of any prisoner', async () => {
      bookingLookup().reply(200, [])

      expect(await client.getPrisonerByLatestBooking(1001, token)).toBeUndefined()
    })
  })

  describe('getPrisonerNames', () => {
    it('asks for only the name fields', async () => {
      const results = [{ prisonerNumber: 'A1234AA', firstName: 'SAM', lastName: 'SMITH' }]
      fakePrisonerSearchApi
        .post('/prisoner-search/prisoner-numbers', { prisonerNumbers: ['A1234AA'] })
        .query({ responseFields: 'prisonerNumber,firstName,lastName' })
        .matchHeader('authorization', `Bearer ${token}`)
        .reply(200, results)

      const output = await client.getPrisonerNames(['A1234AA'], token)

      expect(output).toEqual(results)
    })
  })

  describe('search', () => {
    it('returns data from the api', async () => {
      const results = []
      fakePrisonerSearchApi
        .post(
          `/prisoner-search/match`,
          '{"prisonerIdentifier":"AAA123AB","firstName":"Bob","lastName":"Smith","prisonId":"MDI","includeAliases":false}',
        )
        .matchHeader('authorization', `Bearer ${token}`)
        .reply(200, results)

      const output = await client.search(
        {
          prisonNumber: 'AAA123AB',
          firstName: 'Bob',
          lastName: 'Smith',
          agencyId: 'MDI',
        },
        token,
      )
      expect(output).toEqual(results)
    })
  })
})
