import type { Error } from '../@types/uof'

function unauthorisedError(): Error {
  const error: Error = new Error('Unauthorised access')
  error.status = 401
  return error
}

function forbiddenError(): Error {
  const error: Error = new Error('Forbidden access')
  error.status = 403
  return error
}

export { forbiddenError, unauthorisedError }
