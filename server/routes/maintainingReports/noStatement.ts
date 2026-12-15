import createHttpError from 'http-errors'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import config from '../../config'
import { paths } from '../../config/incident'
import type ReviewService from '../../services/reviewService'
import type { ReviewerStatement } from '../../data/statementsClientTypes'
import type StatementService from '../../services/statementService'
import type OffenderService from '../../services/offenderService'

export const MAX_REASON_LENGTH = 500

const REASON_REQUIRED = 'Enter why the statement will not be given'
const REASON_TOO_LONG = `Why the statement will not be given must be ${MAX_REASON_LENGTH} characters or less`

const notFound = (next: NextFunction) => next(createHttpError(404, 'Not found'))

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
  ) {}

  /** The statement named in the address, if the setting is on and the statement belongs to the report. */
  private async loadStatement(req: Request): Promise<ReviewerStatement | undefined> {
    if (!config.featureFlagNoStatementEnabled) return undefined
    const reportId = parseInt(req.params.reportId, 10)
    const statementId = parseInt(req.params.statementId, 10)
    if (Number.isNaN(reportId) || Number.isNaN(statementId)) return undefined
    const statement = await this.reviewService.findStatement(statementId)
    return statement?.reportId === reportId ? statement : undefined
  }

  private async render(res: Response, view: string, statement: ReviewerStatement, extra = {}) {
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

  private static canRecord = (statement: ReviewerStatement) => !statement.isSubmitted && !statement.isNoStatement

  viewRecordNoStatement: RequestHandler = async (req, res, next) => {
    const statement = await this.loadStatement(req)
    if (!statement) return notFound(next)
    if (!NoStatementRoutes.canRecord(statement)) return res.redirect(paths.viewIncidentStatements(statement.reportId))
    return this.render(res, 'pages/coordinator/record-no-statement.njk', statement)
  }

  submitRecordNoStatement: RequestHandler = async (req, res, next) => {
    const statement = await this.loadStatement(req)
    if (!statement) return notFound(next)
    // Already submitted or marked, for example from a second click or another tab: nothing to do.
    if (!NoStatementRoutes.canRecord(statement)) return res.redirect(paths.viewIncidentStatements(statement.reportId))

    // Browsers send line breaks as \r\n but the character count counts one character for each.
    const rawReason = typeof req.body.reason === 'string' ? req.body.reason.replace(/\r\n/g, '\n') : ''
    const reason = rawReason.trim()
    const error = (!reason && REASON_REQUIRED) || (reason.length > MAX_REASON_LENGTH && REASON_TOO_LONG)
    if (error) {
      return this.render(res, 'pages/coordinator/record-no-statement.njk', statement, {
        errors: [{ href: '#reason', text: error }],
        reason: rawReason,
      })
    }

    const { username } = res.locals.user
    // False when someone else submitted or marked it since it was loaded above: nothing was recorded, so no message.
    if (await this.statementService.markNoStatement(username, statement.reportId, statement.id, reason)) {
      req.flash('no-statement-message', `You have recorded that ${statement.name} will not give a statement.`)
    }
    return res.redirect(paths.viewIncidentStatements(statement.reportId))
  }

  viewUndoNoStatement: RequestHandler = async (req, res, next) => {
    const statement = await this.loadStatement(req)
    if (!statement) return notFound(next)
    if (!statement.isNoStatement) return res.redirect(paths.viewIncidentStatements(statement.reportId))
    return this.render(res, 'pages/coordinator/undo-no-statement.njk', statement)
  }

  submitUndoNoStatement: RequestHandler = async (req, res, next) => {
    const statement = await this.loadStatement(req)
    if (!statement) return notFound(next)
    // Already undone, for example from a second click or another tab: nothing to do.
    if (!statement.isNoStatement) return res.redirect(paths.viewIncidentStatements(statement.reportId))

    if (await this.statementService.undoNoStatement(res.locals.user.username, statement.reportId, statement.id)) {
      req.flash('no-statement-message', `${statement.name}'s statement is outstanding again.`)
    }
    return res.redirect(paths.viewIncidentStatements(statement.reportId))
  }
}
