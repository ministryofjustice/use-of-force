const express = require('express')
const path = require('path')

module.exports = function Index(authenticationMiddleware, services) {
  const { offenderService, authService } = services
  const router = express.Router()

  router.use(authenticationMiddleware)

  const placeHolder = path.join(process.cwd(), '/assets/images/image-missing.png')

  // Prison numbers are letters and digits only. Anything else gets the placeholder without calling prison-api.
  const PRISON_NUMBER = /^[A-Z0-9]{1,10}$/i

  router.get('/offender/:offenderNo/image', async (req, res) => {
    const { offenderNo } = req.params

    if (!PRISON_NUMBER.test(offenderNo)) {
      return res.sendFile(placeHolder)
    }

    const token = await authService.getSystemClientToken(req.user.username)

    return offenderService
      .getOffenderImage(token, offenderNo, res.locals.user)
      .then(data => {
        if (!data) {
          res.sendFile(placeHolder)
          return
        }
        res.type('image/jpeg')
        data.pipe(res)
      })
      .catch(() => {
        res.sendFile(placeHolder)
      })
  })
  return router
}
