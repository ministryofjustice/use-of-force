import bunyan from 'bunyan'
import bunyanFormat from 'bunyan-format'
import serializers from './server/loggingSerialiser'

// Read log format from environment variable, default to 'json'
const VALID_LOG_FORMATS = ['short', 'json', 'simple', 'long', 'inspect']
const logFormat = process.env.LOG_FORMAT?.trim()
const outputMode = VALID_LOG_FORMATS.includes(logFormat) ? logFormat : 'json'

const formatOut = bunyanFormat({ outputMode, color: true })

export = bunyan.createLogger({
  name: 'Use of Force',
  stream: formatOut,
  level: 'debug',
  serializers,
})
