// Must be the first import, so telemetry is initialised before other modules are loaded
import './initialiseTelemetry'

import path from 'path'
import knex from 'knex'
import knexfile from './knexfile'

import app from './server/index'
/** @type {any} */

import log from './log'

const selectSql = message => {
  if (message.sql) {
    return message.sql
  }
  if (message.length && message.length >= 1) {
    return message[0].sql
  }
  return { knex: message }
}

const init = {
  ...knexfile,
  migrations: { directory: path.join(__dirname, 'migrations') },
  log: {
    debug(message) {
      log.debug(selectSql(message))
    },
  },
  debug: true,
}

log.debug('Migration start')
const knex1 = knex(init)

knex1.migrate.latest().then(() => {
  log.debug('Migration finished')
  app.listen(app.get('port'), () => {
    log.info(`Server listening on port ${app.get('port')}`)
  })
})
