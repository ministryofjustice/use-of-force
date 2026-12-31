/*
 * Import first so OpenTelemetry instruments modules (http, bunyan etc.) before they're loaded.
 * Must be an import: esbuild runs all imports before other statements, so a call placed between imports runs too late.
 */
import { initialiseAppInsights } from '../server/utils/azureAppInsights'

initialiseAppInsights('use-of-force-reminder-job')
