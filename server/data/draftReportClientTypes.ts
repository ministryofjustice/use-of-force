// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NoDraftReport = Record<string, any>

export interface DraftReport {
  id: number
  incidentDate?: Date
  form: unknown
  /** Null when the prisoner's current prison is hidden from the user, until they say where the incident happened */
  agencyId: string | null
  /**
   * True when the draft can no longer be edited or submitted: the incident date is outside the submission window or, if
   * there is no incident date, the draft has not been changed for that long
   */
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
  agencyId: string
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
