export type StatementSummary = {
  id: number
  reporterName: string
  offenderNo: string
  incidentDate: Date
  name: string // name of staff
  inProgress: boolean
  isRemovalRequested: boolean
  isOverdue: boolean
  status: string
}

export type Statement = {
  id: number
  bookingId: number
  offenderNo: string
  incidentDate: Date
  lastTrainingMonth?: number
  lastTrainingYear?: number
  jobStartYear?: number
  statement?: string
  submittedDate?: Date
  name: string
  reporterName: string
}

/** What became of someone's statement. Deleted covers both their removal from the report and the report's deletion. */
export type StatementState = {
  status: string
  isDeleted: boolean
}

export type InvolvedStaffToRemove = {
  id: number
  userId: string
  name: string
  email: string
  incidentDate: Date
  submittedDate: Date
}

export type StatementUpdate = {
  lastTrainingMonth: number
  lastTrainingYear: number
  jobStartYear: number
  statement: string
}

export type AdditionalComment = { additionalComment: string; dateSubmitted: Date }

export type UsernameToStatementIds = { [username: string]: number }

export type ReviewerStatement = {
  id: number
  reportId: number
  name: string
  userId: string
  isOverdue: boolean
  isSubmitted: boolean
  isNoStatement: boolean
  noStatementReason?: string
  noStatementBy?: string
  noStatementDate?: Date
  isRemovalRequested: boolean
  bookingId: number
  offenderNo: string
  incidentDate: Date
  lastTrainingMonth: number
  lastTrainingYear: number
  jobStartYear: number
  statement: string
  submittedDate: Date
}

export type RemovalRequest = {
  isRemovalRequested: boolean
  removalRequestedReason: string
}
