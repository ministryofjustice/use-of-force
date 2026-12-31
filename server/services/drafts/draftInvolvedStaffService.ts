import { PrisonRegisterClient, DraftReportClient, ManageUsersApiClient } from '../../data'
import type { StaffDetails } from '../../data/draftReportClientTypes'
import type UserService from '../userService'

export type DraftInvolvedStaff = StaffDetails & { isReporter?: true }
export type DraftInvolvedStaffWithPrison = DraftInvolvedStaff & { prison?: string }

export class DraftInvolvedStaffService {
  constructor(
    private readonly manageUsersApiClient: ManageUsersApiClient,
    private readonly prisonRegisterClient: PrisonRegisterClient,
    private readonly draftReportClient: DraftReportClient,
    private readonly userService: UserService,
  ) {}

  private async reporter(token: string, reporterUsername: string): Promise<DraftInvolvedStaff> {
    const user = await this.userService.getUser(token, reporterUsername)
    if (!user.exists) {
      throw new Error(`cannot load reporter user: ${reporterUsername}`)
    }
    return user
  }

  public async getInvolvedStaff(token: string, username: string, prisonNumber: string): Promise<DraftInvolvedStaff[]> {
    const retrievedStaff = await this.draftReportClient.getInvolvedStaff(username, prisonNumber)
    return this.withReporter(token, username, retrievedStaff)
  }

  /** The staff given, with the person writing the report added first. */
  public async withReporter(token: string, username: string, staff: StaffDetails[]): Promise<DraftInvolvedStaff[]> {
    const user = await this.reporter(token, username)
    return [{ ...user, isReporter: true }, ...staff]
  }

  public async getInvolvedStaffWithPrisons(
    token: string,
    username: string,
    prisonNumber: string,
  ): Promise<DraftInvolvedStaffWithPrison[]> {
    const [involvedStaff, prisons] = await Promise.all([
      this.getInvolvedStaff(token, username, prisonNumber),
      this.prisonRegisterClient.getPrisons(token),
    ])

    const users = await this.manageUsersApiClient.getUsers(
      involvedStaff.map(staff => staff.username),
      token,
    )

    const prisonForStaff = (staff: StaffDetails) => {
      const caseLoad = users.find(u => u.staffId === staff.staffId)?.activeCaseLoadId
      return prisons.find(p => p.agencyId === caseLoad)?.description
    }

    return involvedStaff.map(staff => ({ ...staff, prison: prisonForStaff(staff) }))
  }
}
