const { offender } = require('../../mockApis/data')

const ReportUseOfForcePage = require('../../pages/createReport/reportUseOfForcePage')
const UseOfForceDetailsPage = require('../../pages/createReport/useOfForceDetailsPage')

context('Report use of force page', () => {
  beforeEach(() => {
    cy.task('reset')
    cy.task('stubComponents')
    cy.task('stubLogin')
    cy.task('stubOffenderDetails', offender)
    cy.task('stubOffenderImage', offender.offenderNo)
    cy.task('stubLocations', offender.agencyId)
    cy.task('stubPrison', offender.agencyId)
    cy.task('stubPrisons')
    cy.task('stubLocation', '00000000-1111-2222-3333-444444444444')
    cy.task('stubUserDetailsRetrieval', ['MR_ZAGATO', 'MRS_JONES', 'TEST_USER'])
  })

  it('Progress of report is tracked as parts are filled in', () => {
    cy.login()

    const reportUseOfForcePage = ReportUseOfForcePage.visit(offender.offenderNo)
    reportUseOfForcePage.bannerOffenderName().contains('Smith, Norman')
    reportUseOfForcePage.dob().contains('26/12/2000')
    reportUseOfForcePage.nomisId().contains('A1234AC')
    reportUseOfForcePage.offenderImage().should('be.visible')

    reportUseOfForcePage.checkNoPartsComplete()
    reportUseOfForcePage.checkYourAnswersLink().should('not.exist')
    const incidentDetailPage = reportUseOfForcePage.startNewForm()
    incidentDetailPage.fillForm()

    const staffInvolvedPage = incidentDetailPage.save()
    staffInvolvedPage.noMoreToAdd().click()
    staffInvolvedPage.saveAndReturn()

    const reportUseOfForcePageRevisited = ReportUseOfForcePage.verifyOnPage()
    reportUseOfForcePageRevisited.checkParts({
      incidentDetails: 'COMPLETE',
      staffInvolved: 'COMPLETE',
      useOfForceDetails: 'NOT_STARTED',
      relocationAndInjuries: 'NOT_STARTED',
      evidence: 'NOT_STARTED',
    })

    const selectUofReasonsPage = reportUseOfForcePageRevisited.goToSelectUofReasonsPage()
    selectUofReasonsPage.checkReason('FIGHT_BETWEEN_PRISONERS')
    selectUofReasonsPage.clickSaveAndContinue()

    const useOfForceDetailsPageRevisited = UseOfForceDetailsPage.verifyOnPage()
    useOfForceDetailsPageRevisited.fillForm()
    const relocationPage = useOfForceDetailsPageRevisited.save()
    relocationPage.fillForm()
    const evidencePage = relocationPage.save()
    evidencePage.fillForm()
    evidencePage.save()

    const reportUseOfForcePageAfterAllPartsComplete = ReportUseOfForcePage.visit(offender.offenderNo)
    reportUseOfForcePageAfterAllPartsComplete.checkAllPartsComplete()
    reportUseOfForcePageAfterAllPartsComplete.checkYourAnswersLink().should('exist')
  })

  it('Selecting use of force reasons but no uof details marks uof details as incomplete', () => {
    cy.login()

    const reportUseOfForcePage = ReportUseOfForcePage.visit(offender.offenderNo)
    reportUseOfForcePage.checkNoPartsComplete()

    const selectUofReasonsPage = reportUseOfForcePage.goToSelectUofReasonsPage()
    selectUofReasonsPage.checkReason('FIGHT_BETWEEN_PRISONERS')
    selectUofReasonsPage.clickSaveAndReturn()

    {
      const reportUseOfForcePageRevisited = ReportUseOfForcePage.verifyOnPage()
      reportUseOfForcePageRevisited.checkParts({
        incidentDetails: 'NOT_STARTED',
        staffInvolved: 'NOT_STARTED',
        useOfForceDetails: 'INCOMPLETE',
        relocationAndInjuries: 'NOT_STARTED',
        evidence: 'NOT_STARTED',
      })
      const selectUofReasonsPage = reportUseOfForcePageRevisited.goToSelectUofReasonsPage()
      selectUofReasonsPage.checkReason('FIGHT_BETWEEN_PRISONERS')
      selectUofReasonsPage.clickSaveAndContinue()
    }

    const useOfForceDetailsPageRevisited = UseOfForceDetailsPage.verifyOnPage()
    useOfForceDetailsPageRevisited.fillForm()
    selectUofReasonsPage.clickSaveAndReturn()

    {
      const reportUseOfForcePageRevisited = ReportUseOfForcePage.verifyOnPage()
      reportUseOfForcePageRevisited.checkParts({
        incidentDetails: 'NOT_STARTED',
        staffInvolved: 'NOT_STARTED',
        useOfForceDetails: 'COMPLETE',
        relocationAndInjuries: 'NOT_STARTED',
        evidence: 'NOT_STARTED',
      })
    }
  })
})
