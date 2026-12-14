// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NoDraftReport = Record<string, any>

export interface DraftReport {
  id: number
  incidentDate?: Date
  form: unknown
  agencyId: string
  /** True when the incident date is outside the submission window, so the draft can no longer be edited or submitted */
  locked: boolean
}

export interface StaffDetails {
  username: string
  email?: string
  name?: string
  staffId?: number
  missing?: boolean
  verified?: boolean
}

export type OffenderReport = {
  date: moment.Moment
  incidentLocationId: string
  reporter: string
  status: string
}

export type DuplicateReport = {
  reporter: string
  date: moment.Moment
  location: string
}
