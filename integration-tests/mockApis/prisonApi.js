const { stubFor } = require('./wiremock')

module.exports = {
  stubOffenderImage: offenderNo => {
    return stubFor({
      request: {
        method: 'GET',
        urlPattern: `/api/bookings/offenderNo/${offenderNo}/image/data`,
      },
      response: {
        status: 200,
        headers: {
          'Content-Type': 'image/jpeg',
        },
      },
    })
  },
}
