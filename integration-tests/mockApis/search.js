const { stubFor } = require('./wiremock')

const toPrisoner = details => ({
  prisonerNumber: details.offenderNo,
  bookingId: String(details.bookingId),
  firstName: details.firstName,
  lastName: details.lastName,
  dateOfBirth: details.dateOfBirth,
  status: details.status,
  prisonId: details.agencyId,
  prisonName: details.assignedLivingUnit?.agencyName,
  cellLocation: details.assignedLivingUnit?.description,
})

module.exports = {
  // Takes offenders in the shape the specs use ({ offenderNo, firstName, lastName }) and answers the
  // Prisoner Search bulk name lookup with them
  stubPrisonerNames: offenders => {
    return stubFor({
      request: {
        method: 'POST',
        urlPath: '/search/prisoner-search/prisoner-numbers',
        bodyPatterns: [{ equalToJson: { prisonerNumbers: offenders.map(o => o.offenderNo) }, ignoreArrayOrder: true }],
      },
      response: {
        status: 200,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
        },
        jsonBody: offenders.map(({ offenderNo, firstName, lastName }) => ({
          prisonerNumber: offenderNo,
          firstName,
          lastName,
        })),
      },
    })
  },

  // Takes an offender in the shape the specs use and answers the Prisoner Search lookup by prison number
  stubPrisonerDetails: details => {
    return stubFor({
      request: {
        method: 'GET',
        urlPath: `/search/prisoner/${details.offenderNo}`,
      },
      response: {
        status: 200,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
        },
        jsonBody: toPrisoner(details),
      },
    })
  },

  stubPrisonerByLatestBooking: details => {
    return stubFor({
      request: {
        method: 'POST',
        urlPath: '/search/prisoner-search/booking-ids',
        bodyPatterns: [{ equalToJson: { bookingIds: [details.bookingId] } }],
      },
      response: {
        status: 200,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
        },
        jsonBody: [toPrisoner(details)],
      },
    })
  },

  stubNoPrisonerByLatestBooking: bookingId => {
    return stubFor({
      request: {
        method: 'POST',
        urlPath: '/search/prisoner-search/booking-ids',
        bodyPatterns: [{ equalToJson: { bookingIds: [bookingId] } }],
      },
      response: {
        status: 200,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
        },
        jsonBody: [],
      },
    })
  },

  stubSearch: ({ query, results }) => {
    return stubFor({
      request: {
        method: 'POST',
        urlPattern: '/search/prisoner-search/match',
        bodyPatterns: [query],
      },
      response: {
        status: 200,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
        },
        jsonBody: results,
      },
    })
  },
}
