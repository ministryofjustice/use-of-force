/**
 * Nothing was saved, because the draft a form was opened for is no longer the one the user would be changing. It has
 * been submitted, deleted, locked or replaced, or moved to another prison number.
 */
export default class DraftNotCurrentError extends Error {
  readonly status = 409

  constructor(draftId?: number) {
    super(`Draft report ${draftId ?? ''} is no longer the current draft`.replace('  ', ' '))
    this.name = 'DraftNotCurrentError'
  }
}
