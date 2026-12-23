import { AgentConfig } from '@ministryofjustice/hmpps-rest-client'
import type { AuditClientConfig } from '@ministryofjustice/hmpps-audit-client'

const production = process.env.NODE_ENV === 'production'

function get<T>(name: string, fallback: T, options = { requireInProduction: false }): T | string {
  if (process.env[name]) {
    return process.env[name]
  }
  if (fallback !== undefined && (!production || !options.requireInProduction)) {
    return fallback
  }
  throw new Error(`Missing env var ${name}`)
}

const requiredInProduction = { requireInProduction: true }

const auditConfig = (): AuditClientConfig => {
  const auditEnabled = get('AUDIT_ENABLED', 'false') === 'true'
  return {
    enabled: auditEnabled,
    queueUrl: get('AUDIT_SQS_QUEUE_URL', 'http://localhost:4566/000000000000/mainQueue', {
      requireInProduction: auditEnabled,
    }),
    serviceName: get('AUDIT_SERVICE_NAME', 'UNASSIGNED', { requireInProduction: auditEnabled }),
    region: get('AUDIT_SQS_REGION', 'eu-west-2'),
  }
}

// IR-2248: hides the photo, prison and cell of high-profile prisoners from users who do not have the prisoner's prison
// in their caseloads. Needs ROLE_PERMISSIONS_API__HIGH_PROFILE_PRISONERS__RO on the system client.
const highProfilePrisonersEnabled = get('FEATURE_FLAG_HIGH_PROFILE_PRISONERS_ENABLED', 'false') === 'true'

export interface ApiConfig {
  url: string
  timeout:
    | number
    | {
        // sets maximum time to wait for the first byte to arrive from the server, but it does not limit how long the
        // entire download can take.
        response: number
        // sets a deadline for the entire request (including all uploads, redirects, server processing time) to complete.
        // If the response isn't fully downloaded within that time, the request will be aborted.
        deadline: number
      }
  agent: AgentConfig
}

export default {
  buildNumber: get('BUILD_NUMBER', '1_0_0', requiredInProduction),
  productId: get('PRODUCT_ID', 'UNASSIGNED', requiredInProduction),
  gitRef: get('GIT_REF', 'xxxxxxxxxxxxxxxxxxx', requiredInProduction),
  branchName: get('GIT_BRANCH', 'xxxxxxxxxxxxxxxxxxx', requiredInProduction),
  production,
  staticResourceCacheDuration: '1h',
  db: {
    username: get('DB_USER', 'use-of-force'),
    password: get('DB_PASS', 'use-of-force'),
    server: get('DB_SERVER', 'localhost'),
    database: get('DB_NAME', 'use-of-force'),
    port: get('DB_PORT', 5432) as number,
    sslEnabled: get('DB_SSL_ENABLED', 'false'),
  },
  redis: {
    enabled: get('REDIS_ENABLED', 'false', requiredInProduction) === 'true',
    host: get('REDIS_HOST', 'localhost'),
    port: process.env.REDIS_PORT || 6379,
    password: process.env.REDIS_AUTH_TOKEN,
    tls_enabled: get('REDIS_TLS_ENABLED', 'false'),
  },
  session: {
    secret: get('SESSION_SECRET', 'app-insecure-default-session', requiredInProduction),
    expiryMinutes: get<number>('WEB_SESSION_TIMEOUT_IN_MINUTES', 120, requiredInProduction) as number,
  },
  email: {
    notifyKey: get('NOTIFY_API_KEY', 'invalid-token', requiredInProduction),
    enabled: get('NOTIFY_ENABLED', true),
    templates: {
      involvedStaff: {
        REQUEST: 'a58349d2-8a5f-4a22-8cb3-6a1410201a01',
        REMINDER: 'f561f2bc-9a64-4af2-a34c-ebee08c7503b',
        OVERDUE: 'da6a4684-ec87-4ead-8fcd-ec3a126c4926',
        REMOVED: 'fc24f4e4-a927-492b-9bb4-dfe4f9e6c383',
      },

      reporter: {
        REMINDER: get('TEMPLATE_REPORTER_REMINDER', 'c4611599-929f-4f27-94f7-af1ee85fef6d'),
        OVERDUE: get('TEMPLATE_REPORTER_OVERDUE', '1cd6cd3f-7d45-4487-b029-c2a1270e6be8'),
      },
    },
    urlSigningSecret: get('URL_SIGNING_SECRET', 'someUrlSigningSecret', requiredInProduction),
  },
  apis: {
    oauth2: {
      url: get('NOMIS_AUTH_URL', 'http://localhost:9090/auth', requiredInProduction),
      healthPath: '/health/ping',
      externalUrl: get('NOMIS_AUTH_EXTERNAL_URL', get('NOMIS_AUTH_URL', 'http://localhost:9090/auth')),
      timeout: {
        response: get('AUTH_API_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('AUTH_API_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: new AgentConfig(Number(get('AUTH_API_TIMEOUT_RESPONSE', 10000))),
      apiClientId: get('API_CLIENT_ID', 'use-of-force-client', requiredInProduction),
      apiClientSecret: get('API_CLIENT_SECRET', 'clientsecret', requiredInProduction),
      systemClientId: get('SYSTEM_CLIENT_ID', get('API_CLIENT_ID', 'use-of-force-system'), requiredInProduction),
      systemClientSecret: get('SYSTEM_CLIENT_SECRET', get('API_CLIENT_SECRET', 'clientsecret'), requiredInProduction),
    },
    hmppsManageUsersApi: {
      url: get('HMPPS_MANAGE_USERS_API_URL', 'http://localhost:8081', requiredInProduction),
      healthPath: '/health/ping',
      timeout: {
        response: get('HMPPS_MANAGE_USERS_API_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('HMPPS_MANAGE_USERS_API_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: new AgentConfig(Number(get('HMPPS_MANAGE_USERS_API_TIMEOUT_RESPONSE', 10000))),
    },
    prison: {
      url: get('PRISON_API_URL', 'http://localhost:8080', requiredInProduction),
      healthPath: '/health/ping',
      timeout: {
        response: get('PRISON_API_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('PRISON_API_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: new AgentConfig(Number(get('PRISON_API_TIMEOUT_RESPONSE', 10000))),
    },
    prisonRegister: {
      url: get('PRISON_REGISTER_API_URL', 'http://localhost:8080', requiredInProduction),
      healthPath: '/health/ping',
      timeout: {
        response: get('PRISON_REGISTER_API_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('PRISON_REGISTER_API_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: new AgentConfig(Number(get('PRISON_REGISTER_API_TIMEOUT_RESPONSE', 10000))),
    },
    location: {
      url: get('LOCATIONS_INSIDE_PRISON_API_URL', 'http://localhost:8080', requiredInProduction),
      healthPath: '/health/ping',
      timeout: {
        response: get('LOCATIONS_INSIDE_PRISON_API_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('LOCATIONS_INSIDE_PRISON_API_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: new AgentConfig(Number(get('LOCATIONS_INSIDE_PRISON_API_TIMEOUT_RESPONSE', 10000))),
    },
    nomisMapping: {
      url: get('NOMIS_MAPPING_API_URL', 'http://localhost:8080', requiredInProduction),
      healthPath: '/health/ping',
      timeout: {
        response: get('NOMIS_MAPPING_API_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('NOMIS_MAPPING_API_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: new AgentConfig(Number(get('NOMIS_MAPPING_API_TIMEOUT_RESPONSE', 10000))),
    },
    prisonerSearch: {
      url: get('PRISONER_SEARCH_API_URL', 'http://localhost:8080', requiredInProduction),
      healthPath: '/health/ping',
      timeout: {
        response: get('PRISONER_SEARCH_API_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('PRISONER_SEARCH_API_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: new AgentConfig(Number(get('HMPPS_AUTH_TIMEOUT_RESPONSE', 10000))),
    },
    permissions: {
      url: get('PERMISSIONS_API_URL', highProfilePrisonersEnabled ? 'http://localhost:8080' : '', {
        requireInProduction: highProfilePrisonersEnabled,
      }),
      healthPath: '/health/ping',
      timeout: {
        response: Number(get('PERMISSIONS_API_TIMEOUT_RESPONSE', 5000)),
        deadline: Number(get('PERMISSIONS_API_TIMEOUT_DEADLINE', 5000)),
      },
      agent: new AgentConfig(Number(get('PERMISSIONS_API_TIMEOUT_RESPONSE', 5000))),
    },
    tokenVerification: {
      url: get('TOKENVERIFICATION_API_URL', 'http://localhost:8100', requiredInProduction),
      healthPath: '/health/ping',
      timeout: {
        response: get('TOKENVERIFICATION_TIMEOUT_RESPONSE', 10000) as number,
        deadline: get('TOKENVERIFICATION_TIMEOUT_DEADLINE', 10000) as number,
      },
      agent: {
        maxSockets: 100,
        maxFreeSockets: 10,
        freeSocketTimeout: 30000,
      },
      enabled: process.env.TOKENVERIFICATION_API_ENABLED === 'true',
    },
    frontendComponents: {
      url: get('COMPONENT_API_URL', 'http://localhost:8082', requiredInProduction),
      healthPath: '/health',
      timeout: {
        response: get('COMPONENT_API_TIMEOUT_SECONDS', 2000) as number,
        deadline: get('COMPONENT_API_TIMEOUT_SECONDS', 2000) as number,
      },
      agent: new AgentConfig(Number(get('COMPONENT_API_TIMEOUT_SECONDS', 10000))),
      enabled: get('COMMON_COMPONENTS_ENABLED', 'true') === 'true',
    },
    digitalPrisonServiceUrl: get('DPS_URL', 'http://localhost:3000', requiredInProduction),
  },
  domain: `${get('INGRESS_URL', 'http://localhost:3000', requiredInProduction)}`,
  links: {
    emailUrl: get('EMAIL_LOCATION_URL', 'http://localhost:3000', requiredInProduction),
    exitUrl: get('EXIT_LOCATION_URL', '/', requiredInProduction),
  },
  https: production,
  googleTagManager: {
    key: get('TAG_MANAGER_KEY', null),
    environment: get('TAG_MANAGER_ENVIRONMENT', ''), // The additional GTM snippet string that configures a non-prod environment
  },
  featureFlagOutageBannerEnabled: get('FEATURE_FLAG_OUTAGE_BANNER_ENABLED', 'false', requiredInProduction) === 'true',
  // IR-2145: lets coordinators record that a statement will not be given. Off until UCD have reviewed it.
  featureFlagNoStatementEnabled: get('FEATURE_FLAG_NO_STATEMENT_ENABLED', 'false') === 'true',
  featureFlagHighProfilePrisonersEnabled: highProfilePrisonersEnabled,
  environmentName: get('ENVIRONMENT_NAME', ''),
  ingressUrl: get('INGRESS_URL', 'http://localhost:3000', requiredInProduction),
  featureFlagRemoveCellLocationAgencies: get('FEATURE_FLAG_REMOVE_CELL_LOCATION_AGENCIES', '').split(','),
  maxWeeksFromIncidentDateToSubmitOrEditReport: get('MAX_WEEKS_TO_SUBMIT_OR_EDIT_REPORT', 13) as number,
  sqs: {
    audit: auditConfig(),
  },
}
