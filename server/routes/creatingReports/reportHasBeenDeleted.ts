import { Request, Response, RequestHandler } from 'express'

export default class ReportHasBeenDeletedRoutes {
  public view: RequestHandler = async (_req: Request, res: Response) =>
    res.render('formPages/incident/report-has-been-deleted')
}
