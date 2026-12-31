const { stubFor } = require('./wiremock')

module.exports = {
  // Which prisoners are high-profile. By default none are.
  stubHighProfilePrisoners: (highProfilePrisoners = []) => {
    return stubFor({
      request: {
        method: 'POST',
        urlPath: '/permissions-api/api/high-profile-prisoners',
      },
      response: {
        status: 200,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
        },
        jsonBody: { highProfilePrisoners },
      },
    })
  },
}
