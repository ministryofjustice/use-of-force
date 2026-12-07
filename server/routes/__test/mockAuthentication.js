const session = require('cookie-session')
const passport = require('passport')

const auth = require('../../authentication/auth')

const setupMockAuthentication = (app, signInService) => {
  auth.initialisePassportStrategy(signInService)
  app.use(
    session({
      secret: 'test',
      resave: false,
      saveUninitialized: true,
    }),
  )
  app.use(passport.initialize())
  app.use(passport.session())
}

module.exports.authenticationMiddleware = (_req, _res, next) => next()

module.exports.setupMockAuthentication = setupMockAuthentication
