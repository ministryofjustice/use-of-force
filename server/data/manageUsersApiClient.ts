import querystring from 'querystring'

import BaseApiClient from './baseApiClient'
import config from '../config'
import type { FoundUserResult, FuzzySearchFoundUserResponse } from '../@types/uof'
import type { EmailAddress } from '../@types/manageUsersApi/manageUsersApiTypes'

export type EmailResult = {
  email?: string
  username: string
  exists: boolean
  verified: boolean
}

export type UserResult = {
  username?: string
  name: string
  activeCaseLoadId?: string
  staffId: number
  active?: boolean
}
export default class ManageUsersApiClient extends BaseApiClient {
  protected static config() {
    return config.apis.hmppsManageUsersApi
  }

  async getEmail(username: string, token: string): Promise<EmailResult> {
    const path = `/users/${username}/email`
    const { status, body } = await ManageUsersApiClient.restClient(token).get<{ status: number; body: EmailAddress }>({
      path,
      raw: true,
    })
    return {
      email: body.email,
      username: body.username || username,
      exists: status < 400,
      verified: body.verified,
    }
  }

  async getCurrentUser(token: string): Promise<UserResult> {
    return ManageUsersApiClient.restClient(token).get({ path: '/users/me' })
  }

  async getUser(username: string, token: string): Promise<UserResult> {
    const path = `/users/${username}`
    return ManageUsersApiClient.restClient(token).get({ path })
  }

  async getUsers(usernames: string[], token: string): Promise<UserResult[]> {
    return Promise.all(usernames.map(username => this.getUser(username, token)))
  }

  async findUsers(firstName: string, lastName: string, token: string): Promise<FoundUserResult[]> {
    const path = `/prisonusers`
    return ManageUsersApiClient.restClient(token).get({
      path,
      query: querystring.stringify({ firstName: firstName?.trim(), lastName: lastName?.trim() }),
    })
  }

  async findUsersFuzzySearch(value: string, token: string, page: number): Promise<FuzzySearchFoundUserResponse> {
    const path = `/prisonusers/search`
    const result: FuzzySearchFoundUserResponse = await ManageUsersApiClient.restClient(token).get({
      path,
      query: querystring.stringify({ nameFilter: value.trim(), page }),
    })

    return result
  }
}
