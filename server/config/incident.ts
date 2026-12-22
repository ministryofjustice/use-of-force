import incidentDetails from './forms/incidentDetailsForm'
import staffInvolved from './forms/staffInvolved'
import useOfForceDetailsForm from './forms/useOfForceDetailsForm'
import relocationAndInjuriesForm from './forms/relocationAndInjuriesForm'
import evidenceForm from './forms/evidenceForm'
import reasonsForUseOfForceForm from './forms/reasonsForUseOfForceForm'

export const paths = {
  reportUseOfForce: prisonNumber => `/report/${prisonNumber}/report-use-of-force`,
  incidentDetails: prisonNumber => `/report/${prisonNumber}/incident-details`,
  staffInvolved: prisonNumber => `/report/${prisonNumber}/staff-involved`,
  addInvolvedStaff: reportId => `/coordinator/report/${reportId}/add-staff`,
  staffMemberName: prisonNumber => `/report/${prisonNumber}/staff-member-name`,
  staffNotFound: prisonNumber => `/report/${prisonNumber}/staff-member-not-found`,
  selectStaffMember: prisonNumber => `/report/${prisonNumber}/select-staff-member`,
  deleteStaffMember: (prisonNumber, username) => `/report/${prisonNumber}/delete-staff-member/${username}`,
  whyWasUofApplied: prisonNumber => `/report/${prisonNumber}/why-was-uof-applied`,
  whatWasPrimaryReasonForUoF: prisonNumber => `/report/${prisonNumber}/what-was-the-primary-reason-of-uof`,
  useOfForceDetails: prisonNumber => `/report/${prisonNumber}/use-of-force-details`,
  relocationAndInjuries: prisonNumber => `/report/${prisonNumber}/relocation-and-injuries`,
  evidence: prisonNumber => `/report/${prisonNumber}/evidence`,
  checkYourAnswers: prisonNumber => `/report/${prisonNumber}/check-your-answers`,
  requestRemoval: (statementId, signature) =>
    `/request-removal/${statementId}${signature ? `?signature=${signature}` : ''}`,
  alreadyRemoved: () => '/already-removed',
  removalAlreadyRequested: () => '/removal-already-requested',
  removalRequested: () => '/removal-requested',
  removalNotNeeded: () => '/removal-not-needed',

  // coordinator
  viewRemovalRequest: (reportId, statementId) =>
    `/coordinator/report/${reportId}/statement/${statementId}/view-removal-request`,
  staffMemberNotRemoved: (reportId, statementId) =>
    `/coordinator/report/${reportId}/statement/${statementId}/staff-member-not-removed`,
  viewStatements: reportId => `/${reportId}/view-statements`,
  viewReport: reportId => `/${reportId}/view-report`,
  confirmStatementDelete: (reportId, statementId, removalRequest) =>
    `/coordinator/report/${reportId}/statement/${statementId}/confirm-delete${
      removalRequest ? `?removalRequest=${removalRequest}` : ''
    }`,
  viewInvolvedStaff: reportId => `/${reportId}/edit-report/staff-involved`,
  viewIncidentStatements: reportId => `/${reportId}/view-incident?tab=statements`,
  recordNoStatement: (reportId, statementId) => `/coordinator/report/${reportId}/statement/${statementId}/no-statement`,
  undoNoStatement: (reportId, statementId) =>
    `/coordinator/report/${reportId}/statement/${statementId}/no-statement/undo`,
  viewInvolvedStaffSearch: reportId => `/${reportId}/edit-report/staff-involved-search`,
  viewNoResultsFoundInvolvedStaffSearch: reportId => `/${reportId}/edit-report/staff-involved-search/no-results`,

  // admin
  editReport: reportId => `/${reportId}/edit-report`,
  editForm: (reportId, form) => `/${reportId}/edit-report/${form}`,
}

export const nextPaths = {
  incidentDetails: paths.staffInvolved,
  involvedStaff: paths.whyWasUofApplied,
  useOfForceDetails: paths.relocationAndInjuries,
  relocationAndInjuries: paths.evidence,
  evidence: paths.reportUseOfForce,
}

export const full = {
  incidentDetails: incidentDetails.complete,
  reasonsForUseOfForce: reasonsForUseOfForceForm.complete,
  useOfForceDetails: useOfForceDetailsForm.complete,
  relocationAndInjuries: relocationAndInjuriesForm.complete,
  evidence: evidenceForm.complete,
  involvedStaff: staffInvolved.complete,
}

export const partial = {
  incidentDetails: incidentDetails.partial,
  useOfForceDetails: useOfForceDetailsForm.partial,
  relocationAndInjuries: relocationAndInjuriesForm.partial,
  evidence: evidenceForm.partial,
}
