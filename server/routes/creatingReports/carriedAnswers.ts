import type { Request, Response } from 'express'
import DraftNotCurrentError from '../../services/drafts/draftNotCurrentError'

type Carried<T> = { draftId?: number; answers: T }

/**
 * Some answers are carried to the next page instead of being saved, for example to show them again with an error. They
 * are carried with the ID of the draft they were entered for. Otherwise the next page could show them in a form for a
 * different draft, and they would then be saved to it.
 */
export const carryAnswers = <T>(req: Request, res: Response, name: string, answers: T): void => {
  const carried: Carried<T> = { draftId: res.locals.draftId, answers }
  req.flash(name, carried as never)
}

const take = <T>(req: Request, name: string): Carried<T>[] => (req.flash(name) ?? []) as never

// There may have been no draft when the answers were entered, as the first page starts one
const isForCurrentDraft = (res: Response, { draftId }: Carried<unknown>): boolean =>
  !draftId || draftId === res.locals.draftId

/** The answers carried to this page, if any. If they were for a different draft, the user is told they are not saved. */
export const takeCarriedAnswers = <T>(req: Request, res: Response, name: string): T | undefined => {
  const carried = take<T>(req, name).at(-1)
  if (carried && !isForCurrentDraft(res, carried)) {
    throw new DraftNotCurrentError(carried.draftId)
  }
  return carried?.answers
}

/**
 * The same, but answers for a different draft are ignored. For answers that can be left behind when the user goes on to
 * another report, so finding them does not mean that the draft has changed.
 */
export const takeCarriedAnswersIfSameDraft = <T>(req: Request, res: Response, name: string): T | undefined =>
  take<T>(req, name)
    .filter(carried => isForCurrentDraft(res, carried))
    .at(-1)?.answers
