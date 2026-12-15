import type { Request, RequestHandler } from 'express'
import createHttpError from 'http-errors'
import { isHashOfString } from '../../utils/hash'
import { paths } from '../../config/incident'
import config from '../../config'
import ReportService from '../../services/reportService'
import StatementService from '../../services/statementService'
import AuthService from '../../services/authService'

const extractStatementId = (req: Request): number => parseInt(req.params.statementId, 10)

export default class RemovalRequest {
  constructor(
    private readonly reportService: ReportService,
    private readonly statementService: StatementService,
    private readonly authService: AuthService,
  ) {}

  private isSignatureValid = (statementId: unknown, signature: unknown): boolean =>
    isHashOfString(signature?.toString() || '', statementId.toString(), config.email.urlSigningSecret)

  view: RequestHandler = async (req, res, next) => {
    const statementId = extractStatementId(req)
    const { signature } = req.query

    if (!this.isSignatureValid(statementId, signature)) {
      return next(createHttpError(404, 'Not found'))
    }

    const report = await this.reportService.getAnonReportSummary(
      await this.authService.getSystemClientToken(),
      statementId,
    )

    if (!report) {
      return res.redirect(paths.alreadyRemoved())
    }

    if (!report.isPending) {
      return res.redirect(paths.removalNotNeeded())
    }

    if (report.isRemovalRequested) {
      return res.redirect(paths.removalAlreadyRequested())
    }

    return res.render(`pages/statement/request-removal.html`, { errors: req.flash('errors'), report, signature })
  }

  submit: RequestHandler = async (req, res, next) => {
    const statementId = extractStatementId(req)
    const { reason, signature } = req.body

    if (!this.isSignatureValid(statementId, signature)) {
      return next(createHttpError(404, 'Not found'))
    }

    if (!reason) {
      req.flash('errors', [
        {
          text: 'Enter why you should be removed from this incident',
          href: '#reason',
        },
      ])
      return res.redirect(paths.requestRemoval(statementId, encodeURIComponent(signature)))
    }

    const requested = await this.statementService.requestStatementRemoval(statementId, reason)
    return res.redirect(requested ? paths.removalRequested() : paths.removalNotNeeded())
  }

  viewConfirmation: RequestHandler = (_req, res) => res.render(`pages/statement/removal-requested.html`)

  viewAlreadyRemoved: RequestHandler = (_req, res) => res.render(`pages/statement/already-removed.html`)

  viewRemovalAlreadyRequested: RequestHandler = (_req, res) =>
    res.render('pages/statement/removal-already-requested.html')

  viewRemovalNotNeeded: RequestHandler = (_req, res) => res.render('pages/statement/removal-not-needed.html')
}
