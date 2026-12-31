const format = require('pg-format')

const moment = require('moment')

const { expectedPayload } = require('../integration/seedData')
const db = require('../../dist/server/data/dataAccess/db')
const ReportLogClient = require('../../dist/server/data/reportLogClient').default
const IncidentClient = require('../../dist/server/data/incidentClient').default
const DraftReportClient = require('../../dist/server/data/draftReportClient').default
const StatementsClient = require('../../dist/server/data/statementsClient').default
const StatementService = require('../../dist/server/services/statementService').default
const { ReportStatus } = require('../../dist/server/config/types')
const { equals } = require('../../dist/server/utils/utils')

const reportLogClient = new ReportLogClient()
const incidentClient = new IncidentClient(db.query, db.inTransaction, reportLogClient)
const draftReportClient = new DraftReportClient(db.query, reportLogClient)
const statementsClient = new StatementsClient(db.query)
const statementService = new StatementService(statementsClient, incidentClient, db.inTransaction, reportLogClient)

const getCurrentDraft = async bookingId =>
  draftReportClient.get('TEST_USER', await draftReportClient.getPrisonNumber('TEST_USER', bookingId))

const getStatementForUser = ({ reportId, status }) =>
  statementsClient.getStatementForUser('TEST_USER', reportId, status)

const getAllStatementsForReport = reportId => {
  return db
    .query({
      text: `select s."name", s.email, s.user_id userId, statement_status status from statement s where s.report_id = $1 order by id`,
      values: [reportId],
    })
    .then(result => result.rows || [])
}

const getReport = async reportId => {
  const form = await db.query({
    text: `select form_response "form" from report r where r.id = $1`,
    values: [reportId],
  })
  return form.rows[0]
}

const seedReports = async reports => Promise.all(reports.map(report => seedReport(report)))
const incidentDateString = new Date()
const createdDateString = moment().add(10, 'minutes')
const submitDateString = moment().add(1, 'hour')
const seedReport = ({
  status,
  username = 'TEST_USER',
  reporterName = 'James Stuart',
  bookingId = 1001,
  offenderNumber = 'A1234AC',
  payload = expectedPayload,
  involvedStaff = [],
  agencyId = 'MDI',
  incidentDate = moment(incidentDateString).toDate(),
  createdDate = createdDateString,
  submittedDate = moment(submitDateString).toDate(),
  overdueDate = moment(submittedDate).add(3, 'd').toDate(),
  sequenceNumber = 0,
}) => {
  const submitDate = equals(status, ReportStatus.SUBMITTED) ? submittedDate : null
  return db
    .query({
      text: `INSERT INTO report
      (form_response, user_id, booking_id, created_date, status, submitted_date, offender_no, reporter_name, incident_date, agency_id, sequence_no)
      VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      returning id;
      `,
      values: [
        payload,
        username,
        bookingId,
        createdDate,
        status.value,
        submitDate,
        offenderNumber,
        reporterName,
        incidentDate,
        agencyId,
        sequenceNumber,
      ],
    })
    .then(result => {
      if (status !== ReportStatus.PENDING && involvedStaff.length) {
        return statementsClient.createStatements(result.rows[0].id, new Date(), overdueDate, involvedStaff)
      }
      return null
    })
}

const requestRemovalFromStatement = ({ statementId, reason }) => {
  statementsClient.requestStatementRemoval(statementId, reason)
  return null
}

const submitStatement = ({ userId, reportId }) =>
  statementsClient
    .saveStatement(userId, reportId, {
      lastTrainingMonth: 2,
      lastTrainingYear: 2018,
      jobStartYear: 2017,
      statement: 'Things happened',
    })
    .then(async () => {
      await statementService.submitStatement(userId, reportId)
      return null
    })

/** Closes reports in progress in the way the application does: marked as deleted, not removed. */
const closeDrafts = () =>
  db
    .query({
      text: `update report set deleted = now() where status = $1 and deleted is null`,
      values: [ReportStatus.IN_PROGRESS.value],
    })
    .then(() => null)

const deleteRows = table => db.query({ text: format('delete from %I', table) })

const clearAllTables = async () => {
  await deleteRows('statement_amendments')
  await deleteRows('statement')
  await deleteRows('report')
  await deleteRows('report_edit')
}

const getReportCount = statuses => {
  return db
    .query({
      text: format(`SELECT COUNT(r.status) as count FROM report r WHERE r.status IN (%L)`, statuses),
    })
    .then(result => parseInt(result.rows[0].count, 10))
}

module.exports = {
  getStatementForUser,
  getAllStatementsForReport,
  seedReport,
  seedReports,
  submitStatement,
  requestRemovalFromStatement,
  getReportCount,
  closeDrafts,

  clearDb() {
    return clearAllTables()
  },

  getFormSection({ bookingId, formName }) {
    return getCurrentDraft(bookingId).then(report => ({
      id: report.id,
      incidentDate: report.incidentDate,
      section: report.form[formName],
    }))
  },

  getReport: async bookingId => {
    const report = await getReport(bookingId)
    return report.form
  },
}
