import { AuditServiceFactory } from '@ministryofjustice/hmpps-audit-client'
import { PermissionsService } from '@ministryofjustice/hmpps-prison-permissions-lib'
import { dataAccess } from '../data'
import config from '../config'
import logger from '../../log'
import OffenderService from './offenderService'
import HighProfilePrisonerService from './highProfilePrisonerService'
import PrisonerSearchService from './prisonerSearchService'

import ReportService from './reportService'
import UpdateDraftReportService from './drafts/updateDraftReportService'
import SubmitDraftReportService from './drafts/submitDraftReportService'
import DraftReportService from './drafts/draftReportService'

import LocationService from './locationService'
import NomisMappingService from './nomisMappingService'
import ReportDetailBuilder from './reportDetailBuilder'
import ReviewService from './reviewService'
import StatementService from './statementService'
import { InvolvedStaffService } from './involvedStaffService'
import UserService from './userService'
import ReportEditService from './reportEditService'

import EventPublisher from './eventPublisher'

import * as db from '../data/dataAccess/db'
import createSignInService from '../authentication/signInService'

import { notificationServiceFactory } from './notificationService'
import { DraftInvolvedStaffService } from './drafts/draftInvolvedStaffService'
import FeComponentsService from './feComponentsService'
import AuthService from './authService'
import EditIncidentDetailsService from './editIncidentDetailsService'
import EditRelocationAndInjuriesService from './editRelocationAndInjuriesService'
import EditEvidenceService from './editEvidenceService'
import EditUseOfForceDetailsService from './editUseOfForceDetailsService'

export const services = () => {
  const {
    hmppsAuthClient,
    hmppsManageUsersApiClient,
    draftReportClient,
    incidentClient,
    prisonApiClient,
    prisonRegisterApiClient,
    locationsApiClient,
    nomisMappingClientBuilder,
    feComponentsClient,
    prisonerSearchApiClient,
    statementsClient,
    reportLogClient,
  } = dataAccess

  const auditService = AuditServiceFactory.createInstance(config.sqs.audit, logger)
  const eventPublisher = EventPublisher()
  const authService = new AuthService(hmppsAuthClient)
  const userService = new UserService(hmppsManageUsersApiClient, prisonRegisterApiClient)
  const notificationService = notificationServiceFactory(eventPublisher)
  const involvedStaffService = new InvolvedStaffService(
    incidentClient,
    statementsClient,
    userService,
    db.inTransaction,
    notificationService,
    hmppsManageUsersApiClient,
  )
  const permissionsService = PermissionsService.create({
    permissionsConfig: config.featureFlagHighProfilePrisonersEnabled ? config.apis.permissions : undefined,
    prisonerSearchConfig: config.apis.prisonerSearch,
    authenticationClient: { getToken: username => hmppsAuthClient.getSystemClientToken(username) },
    logger,
  })
  const highProfilePrisonerService = new HighProfilePrisonerService(permissionsService)
  const prisonerSearchService = new PrisonerSearchService(
    prisonerSearchApiClient,
    prisonRegisterApiClient,
    authService,
    highProfilePrisonerService,
  )
  const offenderService = new OffenderService(
    prisonApiClient,
    authService,
    prisonerSearchApiClient,
    highProfilePrisonerService,
  )

  const locationService = new LocationService(prisonRegisterApiClient, locationsApiClient)
  const nomisMappingService = new NomisMappingService(nomisMappingClientBuilder)
  const reportService = new ReportService(
    incidentClient,
    offenderService,
    locationService,
    reportLogClient,
    db.inTransaction,
    authService,
  )

  const submitDraftReportService = new SubmitDraftReportService(
    draftReportClient,
    statementsClient,
    notificationService,
    db.inTransaction,
  )

  const updateDraftReportService = new UpdateDraftReportService(
    draftReportClient,
    incidentClient,
    reportLogClient,
    db.inTransaction,
    prisonApiClient,
    authService,
    highProfilePrisonerService,
  )
  const draftInvolvedStaffService = new DraftInvolvedStaffService(
    hmppsManageUsersApiClient,
    prisonRegisterApiClient,
    draftReportClient,
    userService,
  )

  const draftReportService = new DraftReportService(
    draftReportClient,
    draftInvolvedStaffService,
    updateDraftReportService,
    submitDraftReportService,
    userService,
    locationService,
    authService,
  )

  const statementService = new StatementService(statementsClient, incidentClient, db.inTransaction, reportLogClient)
  const reviewService = new ReviewService(
    statementsClient,
    incidentClient,
    hmppsManageUsersApiClient,
    offenderService,
    authService,
  )
  const reportDetailBuilder = new ReportDetailBuilder(
    involvedStaffService,
    locationService,
    offenderService,
    nomisMappingService,
    authService,
  )
  const feComponentsService = new FeComponentsService(feComponentsClient)

  const editIncidentDetailsService = new EditIncidentDetailsService(locationService, authService)
  const editRelocationAndInjuriesService = new EditRelocationAndInjuriesService()
  const editEvidenceService = new EditEvidenceService()
  const editUseOfForceDetailsService = new EditUseOfForceDetailsService()

  const reportEditService = new ReportEditService(
    reportService,
    editIncidentDetailsService,
    editRelocationAndInjuriesService,
    editEvidenceService,
    editUseOfForceDetailsService,
    locationService,
    authService,
    incidentClient,
  )

  return {
    auditService,
    involvedStaffService,
    offenderService,
    reportService,
    signInService: createSignInService(),
    statementService,
    userService,
    prisonerSearchService,
    reviewService,
    locationService,
    nomisMappingService,
    reportDetailBuilder,
    draftReportService,
    feComponentsService,
    authService,
    editIncidentDetailsService,
    reportEditService,
  }
}

export type Services = ReturnType<typeof services>
