const { offender } = require('../../mockApis/data')
const ReportUseOfForcePage = require('../../pages/createReport/reportUseOfForcePage')
const YourReportsPage = require('../../pages/yourReports/yourReportsPage')
const { ReportStatus } = require('../../../server/config/types')

context('A reporter has a report in progress on an earlier booking of the prisoner', () => {
  const earlierBookingId = 999

  beforeEach(() => {
    cy.task('reset')
    cy.task('stubComponents')
    cy.task('stubLogin')
    cy.task('stubNoPrisonerByLatestBooking', earlierBookingId)
    cy.task('stubPrisonerDetails', offender)
    cy.task('stubOffenderImage', offender.offenderNo)
    cy.task('stubOffenders', [offender])
    cy.task('stubPrisons')
    cy.task('stubUserDetailsRetrieval', ['TEST_USER'])

    cy.task('seedReport', {
      status: ReportStatus.IN_PROGRESS,
      bookingId: earlierBookingId,
      sequenceNumber: 1,
    })
  })

  it('can still open the report, which shows the details of the prisoner', () => {
    cy.login()

    YourReportsPage.goTo().reports(0).action().click()

    const reportUseOfForcePage = ReportUseOfForcePage.verifyOnPage()
    reportUseOfForcePage.bannerOffenderName().contains('Smith, Norman')
    reportUseOfForcePage.dob().contains('26/12/2000')
    reportUseOfForcePage.nomisId().contains('A1234AC')
  })

  it('carries on with the same report when starting from the prisoner', () => {
    cy.task('stubOffenderDetails', offender)
    cy.login()

    ReportUseOfForcePage.visit(offender.offenderNo).checkParts({
      incidentDetails: 'COMPLETE',
      staffInvolved: 'COMPLETE',
      useOfForceDetails: 'COMPLETE',
      relocationAndInjuries: 'COMPLETE',
      evidence: 'COMPLETE',
    })
  })

  it('does not save a form left open to a later report', () => {
    cy.task('stubOffenderDetails', offender)
    cy.login()
    cy.visit(`/report/${offender.offenderNo}/evidence`)

    cy.task('closeDrafts')
    cy.task('seedReport', { status: ReportStatus.IN_PROGRESS, bookingId: offender.bookingId, sequenceNumber: 1 })
    cy.get('[data-qa="save"]').click()

    cy.get('h1').contains('Your changes have not been saved')
  })

  it('opens the report from an old link that used the earlier booking', () => {
    cy.login()

    cy.visit(`/report/${earlierBookingId}/report-use-of-force`)

    cy.location('pathname').should('eq', `/report/${offender.offenderNo}/report-use-of-force`)
    ReportUseOfForcePage.verifyOnPage().nomisId().contains('A1234AC')
  })

  it('opens the report from an old link that used the latest booking', () => {
    cy.task('stubOffenderDetails', offender)
    cy.login()

    cy.visit(`/report/${offender.bookingId}/report-use-of-force`)

    cy.location('pathname').should('eq', `/report/${offender.offenderNo}/report-use-of-force`)
    ReportUseOfForcePage.verifyOnPage().checkParts({
      incidentDetails: 'COMPLETE',
      staffInvolved: 'COMPLETE',
      useOfForceDetails: 'COMPLETE',
      relocationAndInjuries: 'COMPLETE',
      evidence: 'COMPLETE',
    })
  })
})
