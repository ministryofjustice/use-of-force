import { endpointHealthComponent } from '@ministryofjustice/hmpps-monitoring'
import type { ApplicationInfo } from '../applicationInfo'
import config from '../config'
import setUpHealthChecks from './setUpHealthChecks'

jest.mock('@ministryofjustice/hmpps-monitoring', () => ({
  endpointHealthComponent: jest.fn(),
  monitoringMiddleware: jest.fn(() => ({ health: jest.fn(), info: jest.fn(), ping: jest.fn() })),
}))

describe('setUpHealthChecks', () => {
  const wasEnabled = config.featureFlagHighProfilePrisonersEnabled

  afterEach(() => {
    config.featureFlagHighProfilePrisonersEnabled = wasEnabled
    jest.clearAllMocks()
  })

  const checkedApis = (): string[] => {
    setUpHealthChecks({} as ApplicationInfo)
    return (endpointHealthComponent as jest.Mock).mock.calls.map(([, name]) => name)
  }

  it('checks the Permissions API when the high-profile prisoner check is on', () => {
    config.featureFlagHighProfilePrisonersEnabled = true
    expect(checkedApis()).toEqual(expect.arrayContaining(['permissions', 'prisonerSearch']))
  })

  it('does not check the Permissions API when the high-profile prisoner check is off', () => {
    config.featureFlagHighProfilePrisonersEnabled = false
    const apis = checkedApis()
    expect(apis).toContain('prisonerSearch')
    expect(apis).not.toContain('permissions')
  })
})
