import { properCaseFullName } from '../utils/utils'
import reportSummary from './reportSummary'
import type { InvolvedStaffService } from './involvedStaffService'
import type LocationService from './locationService'
import type OffenderService from './offenderService'
import { Report } from '../data/incidentClientTypes'
import AuthService from './authService'

export interface ReportDetail {
  incidentId: number
  reporterName: string
  submittedDate: Date
  bookingId: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  offenderDetail: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [reportSummaryKeys: string]: any
}

export default class ReportDataBuilder {
  constructor(
    private readonly involvedStaffService: InvolvedStaffService,
    private readonly locationService: LocationService,
    private readonly offenderService: OffenderService,
    private readonly authService: AuthService,
  ) {}

  private format(reportId, reporterUsername) {
    return staff => ({
      name: properCaseFullName(staff.name),
      username: staff.userId,
      email: staff.email,
      reportId,
      isReporter: reporterUsername === staff.userId,
      statementId: staff.statementId,
    })
  }

  async build(currentUsername: string, report: Report): Promise<ReportDetail> {
    const token = await this.authService.getSystemClientToken(currentUsername)

    const {
      id,
      form,
      username,
      incidentDate,
      bookingId,
      reporterName,
      submittedDate,
      agencyId: prisonId,
      status,
    } = report
    const offenderDetail = await this.offenderService.getPrisonerDetails(report, currentUsername)
    const locationDescription = await this.locationService.getLocation(token, form.incidentDetails?.incidentLocationId)
    const involvedStaff = await this.involvedStaffService.getInvolvedStaff(id)
    const involvedStaffNameAndUsernames = involvedStaff.map(this.format(id, username))

    const prison = await this.locationService.getPrisonById(token, prisonId)

    return {
      incidentId: id,
      reporterName,
      submittedDate,
      bookingId,
      ...reportSummary(form, offenderDetail, prison, locationDescription, involvedStaffNameAndUsernames, incidentDate),
      reportStatus: status,
    }
  }
}
