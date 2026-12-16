import moment from 'moment'
import { Request, Response } from 'express'
import { removeKeysWithEmptyValues, parseDate } from '../../utils/utils'
import type ReportDataBuilder from '../../services/reportDetailBuilder'
import { ReportStatus } from '../../config/types'
import OffenderService from '../../services/offenderService'
import ReviewService, { ReportQuery } from '../../services/reviewService'
import AuthService from '../../services/authService'

const toReportQuery = ({ prisonerName, prisonNumber, reporter, dateFrom, dateTo }: Request['query']): ReportQuery =>
  removeKeysWithEmptyValues({
    prisonerName,
    prisonNumber,
    reporter,
    dateFrom: dateFrom ? parseDate(dateFrom, 'DD/MM/YYYY') : null,
    dateTo: dateTo ? parseDate(dateTo, 'DD/MM/YYYY')?.endOf('day') : null,
  })

export default class ReviewerRoutes {
  constructor(
    private readonly offenderService: OffenderService,
    private readonly reportDetailBuilder: ReportDataBuilder,
    private readonly reviewService: ReviewService,
    private readonly authService: AuthService,
  ) {}

  viewNotCompletedIncidents = async (req: Request, res: Response): Promise<void> => {
    const query = toReportQuery(req.query)
    const page = parseInt(req.query.page as string, 10) || 1
    const { items: reports, metaData: pageData } = await this.reviewService.getIncompleteReports(
      res.locals.user.username,
      res.locals.user.activeCaseLoadId,
      query,
      page,
    )

    return res.render('pages/not-completed-incidents', {
      reports,
      pageData,
      query,
      rawQuery: req.query,
      selectedTab: 'not-completed',
    })
  }

  viewCompletedIncidents = async (req: Request, res: Response): Promise<void> => {
    const query = toReportQuery(req.query)
    const page = parseInt(req.query.page as string, 10) || 1

    const { items: reports, metaData: pageData } = await this.reviewService.getCompletedReports(
      res.locals.user.username,
      res.locals.user.activeCaseLoadId,
      query,
      page,
    )
    return res.render('pages/completed-incidents', {
      reports,
      pageData,
      query,
      rawQuery: req.query,
      selectedTab: 'completed',
    })
  }

  reviewReport = async (req: Request, res: Response): Promise<void> => {
    const { reportId } = req.params

    const report = await this.reviewService.getReport(parseInt(reportId, 10))
    const offenderDetail = await this.offenderService.getPrisonerDetails(report, res.locals.user.username)

    const reportDetail = await this.reportDetailBuilder.build(res.locals.user.username, report)

    return res.render('pages/reviewer/view-report', { data: { ...reportDetail, offenderDetail } })
  }

  reviewStatements = async (req: Request, res: Response): Promise<void> => {
    const { reportId } = req.params
    const report = await this.reviewService.getReport(parseInt(reportId, 10))

    const { reporterName, submittedDate } = report
    const offenderDetail = await this.offenderService.getPrisonerDetails(report, res.locals.user.username)

    const statements = await this.reviewService.getStatements(
      await this.authService.getSystemClientToken(res.locals.user.username),
      parseInt(reportId, 10),
    )
    const tab = report.status === ReportStatus.SUBMITTED.value ? '/not-completed-incidents' : '/completed-incidents'

    const reportDataForPrint = await this.reportDetailBuilder.build(res.locals.user.username, report)

    return res.render('pages/reviewer/view-statements', {
      data: { incidentId: reportId, reporterName, submittedDate, offenderDetail, statements, tab },
      reportDataForPrint,
      statements: statements.filter(stmnt => stmnt.isSubmitted),
    })
  }

  reviewStatement = async (req: Request, res: Response): Promise<void> => {
    const { statementId } = req.params

    const statement = await this.reviewService.getStatement(
      await this.authService.getSystemClientToken(res.locals.user.username),
      parseInt(statementId, 10),
    )

    const offenderDetail = await this.offenderService.getPrisonerDetails(statement, res.locals.user.username)
    const { displayName, offenderNo } = offenderDetail

    return res.render('pages/reviewer/view-statement', {
      data: {
        ...statement,
        displayName,
        offenderNo,
        lastTrainingMonth: moment.months(statement.lastTrainingMonth),
      },
    })
  }
}
