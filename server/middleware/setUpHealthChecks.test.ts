import { endpointHealthComponent } from '@ministryofjustice/hmpps-monitoring'
import type { ApplicationInfo } from '../applicationInfo'
import setUpHealthChecks from './setUpHealthChecks'

jest.mock('@ministryofjustice/hmpps-monitoring', () => ({
  endpointHealthComponent: jest.fn(),
  monitoringMiddleware: jest.fn(() => ({ health: jest.fn(), info: jest.fn(), ping: jest.fn() })),
}))

describe('setUpHealthChecks', () => {
  it('checks the APIs the service cannot work without, which does not include the Permissions API', () => {
    setUpHealthChecks({} as ApplicationInfo)

    const checkedApis = (endpointHealthComponent as jest.Mock).mock.calls.map(([, name]) => name)
    expect(checkedApis).toContain('prisonerSearch')
    expect(checkedApis).not.toContain('permissions')
  })
})
