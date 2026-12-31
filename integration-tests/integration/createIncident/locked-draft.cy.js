const moment = require('moment')
const { offender } = require('../../mockApis/data')
const ReportUseOfForcePage = require('../../pages/createReport/reportUseOfForcePage')
const YourReportsPage = require('../../pages/yourReports/yourReportsPage')
const { ReportStatus } = require('../../../server/config/types')

context('A reporter has a locked report in progress for the prisoner', () => {
  const lockedIncidentDate = moment().subtract(14, 'weeks').toDate()

  beforeEach(() => {
    cy.task('reset')
    cy.task('stubComponents')
    cy.task('stubLogin')
    cy.task('stubOffenderDetails', offender)
    cy.task('stubOffenderImage', offender.offenderNo)
    cy.task('stubLocations', offender.agencyId)
    cy.task('stubOffenders', [offender])
    cy.task('stubPrisons')
    cy.task('stubPrison', offender.agencyId)
    cy.task('stubLocation', '00000000-1111-2222-3333-44444444444')
    cy.task('stubUserDetailsRetrieval', ['TEST_USER'])

    cy.task('seedReport', {
      status: ReportStatus.IN_PROGRESS,
      bookingId: offender.bookingId,
      incidentDate: lockedIncidentDate,
      sequenceNumber: 1,
    })
  })

  it('starts a new report instead of opening the locked one, and closes the locked one when the new one is saved', () => {
    cy.login()

    const reportUseOfForcePage = ReportUseOfForcePage.visit(offender.offenderNo)
    reportUseOfForcePage.checkNoPartsComplete()

    const incidentDetailsPage = reportUseOfForcePage.startNewForm()
    incidentDetailsPage.fillForm()
    incidentDetailsPage.save()

    const yourReportsPage = YourReportsPage.goTo()
    cy.get('[data-qa=reports] tbody tr').should('have.length', 1)
    const { action, date } = yourReportsPage.reports(0)
    date().should('not.contain', moment(lockedIncidentDate).format('DD/MM/YYYY'))
    action().contains('Continue')

    // The new report is the current one: going back to it shows what was saved
    action().click()
    ReportUseOfForcePage.verifyOnPage().checkParts({
      incidentDetails: 'COMPLETE',
      staffInvolved: 'NOT_STARTED',
      useOfForceDetails: 'NOT_STARTED',
      relocationAndInjuries: 'NOT_STARTED',
      evidence: 'NOT_STARTED',
    })
  })

  it('still shows a later section of the locked report as read only, and keeps the locked report', () => {
    cy.login()

    cy.visit(`/report/${offender.offenderNo}/use-of-force-details`)
    cy.get('h1').should('contain.text', 'Use of force details')
    cy.get('[data-qa=use-of-force-incidents-link-in-banner]').should('exist')
    cy.get('[data-qa=save]').should('not.exist')

    const yourReportsPage = YourReportsPage.goTo()
    cy.get('[data-qa=reports] tbody tr').should('have.length', 1)
    yourReportsPage.reports(0).date().should('contain', moment(lockedIncidentDate).format('DD/MM/YYYY'))
  })
})

context('A reporter has a report in progress with no incident date', () => {
  const seedDraft = createdDate =>
    cy.task('seedReport', {
      status: ReportStatus.IN_PROGRESS,
      bookingId: offender.bookingId,
      incidentDate: null,
      createdDate,
      sequenceNumber: 1,
    })

  beforeEach(() => {
    cy.task('reset')
    cy.task('stubComponents')
    cy.task('stubLogin')
    cy.task('stubOffenderDetails', offender)
    cy.task('stubOffenderImage', offender.offenderNo)
    cy.task('stubLocations', offender.agencyId)
    cy.task('stubOffenders', [offender])
    cy.task('stubPrisons')
    cy.task('stubPrison', offender.agencyId)
    cy.task('stubUserDetailsRetrieval', ['TEST_USER'])
  })

  it('starts a new report if the old one has not been changed for over 13 weeks', () => {
    seedDraft(moment().subtract(14, 'weeks').toDate())
    cy.login()

    cy.visit(`/report/${offender.offenderNo}/use-of-force-details`)
    cy.contains('You can not edit or submit this report. It has not been changed for over 13 weeks.').should('exist')
    cy.get('[data-qa=save]').should('not.exist')

    const reportUseOfForcePage = ReportUseOfForcePage.visit(offender.offenderNo)
    reportUseOfForcePage.checkNoPartsComplete()

    const incidentDetailsPage = reportUseOfForcePage.startNewForm()
    incidentDetailsPage.fillForm()
    incidentDetailsPage.save()

    const yourReportsPage = YourReportsPage.goTo()
    cy.get('[data-qa=reports] tbody tr').should('have.length', 1)
    yourReportsPage.reports(0).date().should('not.be.empty')
  })

  it('carries on with the report if it was changed in the last 13 weeks', () => {
    seedDraft(moment().subtract(12, 'weeks').toDate())
    cy.login()

    cy.visit(`/report/${offender.offenderNo}/use-of-force-details`)
    cy.contains('You can not edit or submit this report').should('not.exist')
    cy.get('h1').should('contain.text', 'Use of force details')
  })
})
