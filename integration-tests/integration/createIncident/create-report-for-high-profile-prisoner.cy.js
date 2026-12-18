import { subDays } from 'date-fns'

const { offender } = require('../../mockApis/data')
const YourStatementsPage = require('../../pages/yourStatements/yourStatementsPage')
const SearchForPrisonerPage = require('../../pages/createReport/searchForPrisonerPage')
const ReportUseOfForcePage = require('../../pages/createReport/reportUseOfForcePage')
const ChangePrisonPage = require('../../pages/createReport/changePrisonPage')
const IncidentDetailsPage = require('../../pages/createReport/incidentDetailsPage')
const { ReportStatus } = require('../../../server/config/types')

// The caseload of the signed-in user is Moorland (MDI)
const offenderInLeeds = {
  ...offender,
  agencyId: 'LEI',
  assignedLivingUnit: { agencyId: 'LEI', agencyName: 'Leeds (HMP)', description: 'A-1-001' },
}

context('Creating reports for prisoners in other prisons who may be high-profile', () => {
  beforeEach(() => {
    cy.task('reset')
    cy.task('stubComponents')
    cy.task('stubLogin')
    cy.task('stubOffenderDetails', offenderInLeeds)
    cy.task('stubOffenderImage', offender.offenderNo)
    cy.task('stubLocations', 'MDI')
    cy.task('stubLocations', 'LEI')
    cy.task('stubPrison', 'MDI')
    cy.task('stubPrison', 'LEI')
    cy.task('stubOffenders', [offender])
    cy.task('stubPrisons')
    cy.task('stubUserDetailsRetrieval', ['TEST_USER'])
    cy.task('stubSearch', {
      query: { equalToJson: { prisonerIdentifier: 'A1234AC', includeAliases: false } },
      results: [
        { firstName: 'NORMAN', lastName: 'SMITH', bookingId: 1001, prisonerNumber: 'A1234AC', prisonId: 'LEI' },
      ],
    })
    cy.login()
  })

  const searchAndSelectPrisoner = currentPrison => {
    YourStatementsPage.goTo().reportInAnotherPrisonLink().click()
    const searchForPrisoner = SearchForPrisonerPage.verifyOnPage()
    searchForPrisoner.prisonerNumber().type('A1234AC')
    searchForPrisoner.clickSearch()
    searchForPrisoner.results().then(rows => {
      const { link, ...rest } = rows[0]
      expect(rest).to.deep.equal({ name: 'Smith, Norman', prisonNumber: 'A1234AC', currentPrison })
      link.click()
    })
    return ReportUseOfForcePage.verifyOnPage()
  }

  const photoContentType = () =>
    cy.request(`/api/offender/${offender.offenderNo}/image`).then(({ headers }) => headers['content-type'])

  it('Hides the prison, cell and photo of a high-profile prisoner, who can still be reported on', () => {
    cy.task('stubHighProfilePrisoners', [offender.offenderNo])
    cy.task('seedReport', {
      status: ReportStatus.SUBMITTED,
      agencyId: 'LEI',
      incidentDate: subDays(new Date(), 1).toISOString(),
    })

    const reportUseOfForcePage = searchAndSelectPrisoner('Restricted')
    reportUseOfForcePage.bannerOffenderName().contains('Smith, Norman')
    reportUseOfForcePage.prisonName().should('have.text', 'Restricted')
    reportUseOfForcePage.cellLocation().should('have.text', 'Restricted')
    photoContentType().should('equal', 'image/png')

    // the prison of the incident is not filled in, as it would show where the prisoner is held
    cy.get('[data-qa-incident-details-link]').click()
    ChangePrisonPage.verifyOnPage().clickCancel()
    ReportUseOfForcePage.verifyOnPage()

    cy.get('[data-qa-incident-details-link]').click()
    const changePrisonPage = ChangePrisonPage.verifyOnPage()
    changePrisonPage.prison().select('MDI')
    changePrisonPage.clickSave()

    const incidentDetailsPage = IncidentDetailsPage.verifyOnPage()
    incidentDetailsPage.prison().contains('Moorland')
    cy.get('body').should('not.contain.text', 'Leeds')
    incidentDetailsPage.fillForm()
    // not told about a report made that day at the prison where they are held, as that would show which prison it is
    incidentDetailsPage.save()
  })

  it('Shows the details of other prisoners', () => {
    const reportUseOfForcePage = searchAndSelectPrisoner('HMP Leeds')
    reportUseOfForcePage.prisonName().should('have.text', 'Leeds (HMP)')
    reportUseOfForcePage.cellLocation().should('have.text', 'A-1-001')
    photoContentType().should('equal', 'image/jpeg')

    reportUseOfForcePage.startNewForm().prison().contains('Leeds')
  })
})
