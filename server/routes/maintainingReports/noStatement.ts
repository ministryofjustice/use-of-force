import type { NextFunction, Request, RequestHandler, Response } from 'express'
import config from '../../config'
import { paths } from '../../config/incident'
import type ReviewService from '../../services/reviewService'
import type { ReviewerStatementWithComments } from '../../services/reviewService'
import type StatementService from '../../services/statementService'
import type OffenderService from '../../services/offenderService'
import type AuthService from '../../services/authService'

export const MAX_REASON_LENGTH = 500

const REASON_REQUIRED = 'Enter why the statement will not be given'
const REASON_TOO_LONG = `Why the statement will not be given must be ${MAX_REASON_LENGTH} characters or less`

/**
 * IR-2145: a coordinator records that a member of staff's statement will not be given, or undoes that.
 * Available at any time after the report is submitted, including after the 13-week editing limit.
 * Coordinator-only (see index.ts) and behind FEATURE_FLAG_NO_STATEMENT_ENABLED.
 */
export default class NoStatementRoutes {
  constructor(
    private readonly reviewService: ReviewService,
    private readonly statementService: StatementService,
    private readonly offenderService: OffenderService,
    private readonly authService: AuthService,
  ) {}

  private async loadStatement(req: Request, res: Response): Promise<ReviewerStatementWithComments | undefined> {
    const reportId = parseInt(req.params.reportId, 10)
    const statementId = parseInt(req.params.statementId, 10)
    if (Number.isNaN(reportId) || Number.isNaN(statementId)) return undefined
    const token = await this.authService.getSystemClientToken(res.locals.user.username)
    const statement = await this.reviewService.getStatement(token, statementId).catch(() => undefined)
    return statement?.reportId === reportId ? statement : undefined
  }

  private async render(res: Response, view: string, statement: ReviewerStatementWithComments, extra = {}) {
    const offenderDetail = await this.offenderService.getPrisonerDetails(statement, res.locals.user.username)
    return res.render(view, {
      data: {
        reportId: statement.reportId,
        statementId: statement.id,
        name: statement.name,
        userId: statement.userId,
        noStatementReason: statement.noStatementReason,
        noStatementBy: statement.noStatementBy,
        noStatementDate: statement.noStatementDate,
        offenderDetail,
        cancelHref: paths.viewIncidentStatements(statement.reportId),
        maxReasonLength: MAX_REASON_LENGTH,
        ...extra,
      },
    })
  }

  viewRecordNoStatement: RequestHandler = async (req, res, next: NextFunction) => {
    if (!config.featureFlagNoStatementEnabled) return next()
    const statement = await this.loadStatement(req, res)
    if (!statement) return next()
    if (statement.isSubmitted || statement.isNoStatement) {
      return res.redirect(paths.viewIncidentStatements(statement.reportId))
    }
    return this.render(res, 'pages/coordinator/record-no-statement.njk', statement, {
      errors: req.flash('errors'),
      reason: req.flash('reason')[0],
    })
  }

  submitRecordNoStatement: RequestHandler = async (req, res, next: NextFunction) => {
    if (!config.featureFlagNoStatementEnabled) return next()
    const statement = await this.loadStatement(req, res)
    if (!statement) return next()

    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
    const error = (!reason && REASON_REQUIRED) || (reason.length > MAX_REASON_LENGTH && REASON_TOO_LONG)
    if (error) {
      req.flash('errors', [{ href: '#reason', text: error }])
      req.flash('reason', req.body.reason ?? '')
      return res.redirect(paths.recordNoStatement(statement.reportId, statement.id))
    }

    await this.statementService.markNoStatement(res.locals.user.username, statement.reportId, statement.id, reason)
    req.flash('no-statement-message', `You have recorded that ${statement.name} will not give a statement.`)
    return res.redirect(paths.viewIncidentStatements(statement.reportId))
  }

  viewUndoNoStatement: RequestHandler = async (req, res, next: NextFunction) => {
    if (!config.featureFlagNoStatementEnabled) return next()
    const statement = await this.loadStatement(req, res)
    if (!statement) return next()
    if (!statement.isNoStatement) {
      return res.redirect(paths.viewIncidentStatements(statement.reportId))
    }
    return this.render(res, 'pages/coordinator/undo-no-statement.njk', statement)
  }

  submitUndoNoStatement: RequestHandler = async (req, res, next: NextFunction) => {
    if (!config.featureFlagNoStatementEnabled) return next()
    const statement = await this.loadStatement(req, res)
    if (!statement) return next()

    await this.statementService.undoNoStatement(res.locals.user.username, statement.reportId, statement.id)
    req.flash('no-statement-message', `${statement.name}'s statement is outstanding again.`)
    return res.redirect(paths.viewIncidentStatements(statement.reportId))
  }
}
