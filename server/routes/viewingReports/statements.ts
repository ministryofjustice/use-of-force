import moment from 'moment'
import { Request, RequestHandler, Response } from 'express'
import { isNilOrEmpty } from '../../utils/utils'
import { complete } from '../../config/forms/statementForm'
import { processInput } from '../../services/validation'
import { StatementStatus } from '../../config/types'
import StatementService from '../../services/statementService'
import OffenderService from '../../services/offenderService'
import { StatementSummary } from '../../data/statementsClientTypes'
import AuthService from '../../services/authService'

const toStatement = namesByOffenderNumber => (incident: StatementSummary) => ({
  id: incident.id,
  incidentdate: incident.incidentDate,
  staffMemberName: incident.reporterName,
  inProgress: incident.inProgress,
  offenderName: namesByOffenderNumber[incident.offenderNo],
  offenderNo: incident.offenderNo,
  status: incident.status,
  isOverdue: incident.isOverdue,
  isRemovalRequested: incident.isRemovalRequested,
})

const extractReportId = (req: Request): number => parseInt(req.params.reportId, 10)

export default class StatementsRoutes {
  constructor(
    private readonly statementService: StatementService,
    private readonly offenderService: OffenderService,
    private readonly authService: AuthService,
  ) {}

  private getOffenderNames = (token, incidents) => {
    const offenderNos = incidents.map(incident => incident.offenderNo)
    return this.offenderService.getOffenderNames(token, offenderNos)
  }

  /**
   * The statement stopped being outstanding while the author had the page open: it was submitted in another tab, a
   * coordinator recorded that it will not be given, or the author was removed from the report. Nothing was saved, so
   * say so and give back what they wrote.
   */
  private renderNotPending = (res: Response, action: 'saved' | 'sent', statement?: string) =>
    res.status(409).render('pages/statement/statement-no-longer-outstanding', { action, statement })

  /**
   * The page to write or check a statement was opened when there is no statement to write, often from an old tab or
   * the Back button after submitting.
   */
  private showWhyNotPending = async (req: Request, res: Response, reportId: number) => {
    const reason = await this.statementService.getReasonNotPending(req.user.username, reportId)
    if (reason === 'SUBMITTED') return res.redirect(`/${reportId}/your-statement`)
    if (reason === 'NOT_NEEDED') return res.render('pages/statement/statement-not-needed')
    return res.status(404).render('pages/page-not-found')
  }

  viewYourStatements: RequestHandler = async (req, res) => {
    const page = parseInt(req.query.page as string, 10) || 1
    const { items: results, metaData: pageData } = await this.statementService.getStatements(req.user.username, page)

    const namesByOffenderNumber = await this.getOffenderNames(
      await this.authService.getSystemClientToken(res.locals.user.username),
      results,
    )
    const statements = results.map(toStatement(namesByOffenderNumber))

    return res.render('pages/your-statements', {
      statements,
      pageData,
      selectedTab: 'your-statements',
    })
  }

  viewStatementSubmitted: RequestHandler = async (_req, res) =>
    res.render('pages/statement/statement-submitted', {
      data: {},
    })

  viewWriteYourStatement: RequestHandler = async (req, res) => {
    const reportId = extractReportId(req)

    const errors = req.flash('errors')
    const statement = await this.statementService.findPendingStatement(req.user.username, reportId)
    if (!statement) return this.showWhyNotPending(req, res, reportId)

    const offenderDetail = await this.offenderService.getPrisonerDetails(statement, res.locals.user.username)
    const { displayName, offenderNo } = offenderDetail

    return res.render('pages/statement/write-your-statement', {
      errors,
      data: {
        ...statement,
        reportId,
        displayName,
        offenderNo,
        months: moment.months().map((month, i) => ({ value: i, label: month })),
      },
      pageTitle: 'Your use of force statement',
    })
  }

  submitWriteYourStatement: RequestHandler = async (req, res) => {
    const reportId = extractReportId(req)

    const saveAndContinue = req.body.submitType === 'save-and-continue'

    const { extractedFields: statement, errors } = processInput({
      validationSpec: complete,
      input: req.body,
    })

    const isValid = isNilOrEmpty(errors)

    // Always persist to prevent loss of work
    const saved = await this.statementService.save(req.user.username, reportId, statement)
    if (!saved) return this.renderNotPending(res, 'saved', req.body.statement)

    if (saveAndContinue && !isValid) {
      req.flash('errors', errors)
      return res.redirect(`/${reportId}/write-your-statement`)
    }

    const location = saveAndContinue ? `/${reportId}/check-your-statement` : `/your-statements`

    return res.redirect(location)
  }

  viewCheckYourStatement: RequestHandler = async (req, res) => {
    const reportId = extractReportId(req)

    const statement = await this.statementService.findPendingStatement(req.user.username, reportId)
    if (!statement) return this.showWhyNotPending(req, res, reportId)

    const offenderDetail = await this.offenderService.getPrisonerDetails(statement, res.locals.user.username)
    const { displayName, offenderNo } = offenderDetail
    const errors = req.flash('errors')
    return res.render('pages/statement/check-your-statement', {
      errors,
      data: {
        ...statement,
        reportId,
        displayName,
        offenderNo,
        lastTrainingMonth: moment.months(statement.lastTrainingMonth),
      },
    })
  }

  submitCheckYourStatement: RequestHandler = async (req, res) => {
    const reportId = extractReportId(req)

    const errors = await this.statementService.validateSavedStatement(req.user.username, reportId)
    if (!errors) return this.renderNotPending(res, 'sent')

    if (!isNilOrEmpty(errors)) {
      req.flash('errors', errors)
      return res.redirect(`/${reportId}/write-your-statement`)
    }

    const submitted = await this.statementService.submitStatement(req.user.username, reportId)
    if (!submitted) return this.renderNotPending(res, 'sent')

    const location = `/${reportId}/statement-submitted`

    return res.redirect(location)
  }

  viewYourStatement: RequestHandler = async (req, res) => {
    const reportId = extractReportId(req)

    const statement = await this.statementService.getStatementForUser(
      req.user.username,
      reportId,
      StatementStatus.SUBMITTED,
    )

    const offenderDetail = await this.offenderService.getPrisonerDetails(statement, res.locals.user.username)
    const { displayName, offenderNo } = offenderDetail
    res.render('pages/statement/your-statement', {
      data: {
        ...statement,
        reportId,
        displayName,
        offenderNo,
        lastTrainingMonth: moment.months(statement.lastTrainingMonth),
      },
    })
  }

  viewAddCommentToStatement: RequestHandler = async (req, res) => {
    const reportId = extractReportId(req)

    const statement = await this.statementService.getStatementForUser(
      req.user.username,
      reportId,
      StatementStatus.SUBMITTED,
    )
    const offenderDetail = await this.offenderService.getPrisonerDetails(statement, res.locals.user.username)
    const { displayName, offenderNo } = offenderDetail

    return res.render('pages/statement/add-comment-to-statement', {
      data: {
        ...statement,
        reportId,
        displayName,
        offenderNo,
        lastTrainingMonth: moment.months(statement.lastTrainingMonth),
      },
    })
  }

  saveAdditionalComment: RequestHandler = async (req, res) => {
    const reportId = extractReportId(req)

    const statement = await this.statementService.getStatementForUser(
      req.user.username,
      reportId,
      StatementStatus.SUBMITTED,
    )
    if (req.body.additionalComment && req.body.additionalComment.trim().length) {
      await this.statementService.saveAdditionalComment(statement.id, req.body.additionalComment)
    }
    return res.redirect(`/your-statements`)
  }
}
