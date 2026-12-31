import type {
  AgentRuntime,
  JobPublisher,
  ManagedConnectorProvider,
  MessagingSurface,
  NotificationProvider,
  SandboxProvider,
  TransactionalEmailProvider,
} from "@secondfire/adapter-kit";
import type {
  ComposioProvider,
  ConnectorRegistry,
  createRunExecutor,
  RunRuntimeEnv,
} from "@secondfire/adapters";
import {
  CodexCatalogCache,
  closeServerFoundation,
  configuredMessaging,
  contentKeyProviderFromEnv,
  createAgentHomeStore,
  createArtifactStore,
  createCloudAgentConnection,
  createConnectorRuntime,
  createDeadJobPruner,
  createDubPartnerProgram,
  createLifecycleEmailSender,
  createMediaGenerationProvider,
  createMeetingServices,
  createModelOAuthLogin,
  createPaymentWalletProvider,
  createPluginMarketplace,
  createPushDelivery,
  createRunReconciler,
  createRunRuntime,
  createRunSandbox,
  drainRunAttempts,
  fetchGitHubRepo,
  GraphileJobPublisher,
  InMemoryJobQueue,
  InMemoryRealtimeFanout,
  machineCleanupRecords,
  notifyExpiringModelSignIns,
  PiAgentRuntime,
  PiOAuthLogins,
  PostgresRealtimeFanout,
  piSessionsRoot,
  RemoteDiskAgentHomeStore,
  RoutingMemoryStore, // SECONDFIRE: memory
  RunJobPublisher,
  RunStarter,
  resolveDeploymentModel,
  resumeCreditPausedRoutines,
  ScriptedAgentRuntime,
  SpaceMemoryProviderResolver,
  startOrganizationMemorySync, // SECONDFIRE: memory
  startServerFoundation,
  UserDevices,
  verifyModelServesAgents,
  withHostComputerScreen,
} from "@secondfire/adapters"; // SECONDFIRE: memory
import type { AuthEnv } from "@secondfire/auth";
import { createAuth, emailCopyAvailable, isBlockedAuthPath } from "@secondfire/auth";
import type { ModelCredential } from "@secondfire/contracts";
import { settleWithTimeout } from "@secondfire/core";
import { encryptionKeyWarning } from "@secondfire/core/node/secrets-guard";
import { deriveKey } from "@secondfire/core/node/signed-token";
import type { Pool, PrismaClient } from "@secondfire/db";
import {
  configureProviderTransactionPool,
  createDb,
  createPool,
  databaseOutage,
  parsePositiveInteger,
  runAsSystem,
} from "@secondfire/db";
import {
  bestEffort,
  createServiceLogger,
  getLogger,
  installLogger,
  SERVICE_NAMES,
} from "@secondfire/logging";
import { logRouteMiss, requestLogging } from "@secondfire/logging/hono";
import { MarkdownMemoryStore } from "@secondfire/memory";
// SECONDFIRE: install
import { pilotRuntimeWithPermissions } from "@secondfire/secondfire/data-levels";
import { pilotNavLinks, pilotServiceHealth } from "@secondfire/secondfire/runtime";
import { Hono } from "hono";
import { finishStalledOrganizationDeletions } from "./account/account-deletion.js";
import { mountAccountImportRoute } from "./account/account-import-route.js";
import { mountExportRoutes } from "./account/export-routes.js";
import { mountAuthCapabilities } from "./auth/auth-capabilities.js";
import {
  authLibraryLogger,
  emptyAuthBodyAsJson,
  withAuthLibraryFailures,
} from "./auth/auth-library-failures.js";
import { organizationEnrollment, scimDirectory } from "./auth/directory-route.js";
// SECONDFIRE: install
import * as sessions from "./auth/request-session.js";
// SECONDFIRE: web-alias-access
import {
  createWebAliasAuthPolicy,
  loadWebAliasAccessConfig,
  webAliasAccessMiddleware,
  wrapUpgradeWithWebAliasDeny,
} from "./auth/secondfire-web-alias.js";
import { createAuthResponseAudit } from "./auth/security-audit.js";
import { accountLifecycleHooks } from "./auth/session-hooks.js";
import { createApiCors, isTrustedOrigin, mobileAuthOrigins } from "./auth/trusted-origins.js";
import { mountUserDeviceRoutes } from "./auth/user-devices.js";
import { mountWatchCallRoute, watchCallAccess } from "./auth/watch-call-access.js";
import { createBillingService } from "./billing/billing.js";
import { mountBillingRoutes } from "./billing/billing-webhook.js";
import { billingProviders } from "./billing/provider.js";
import { mountPublicPlans } from "./billing/public-plans.js";
import { migratedSeatPool, startSeatWorker } from "./billing/seat-count.js";
import { mountBotAccess, prepareMcpAuthorization } from "./bot-access/public-api-routes.js";
import { mountBotAvatarFiles } from "./bots/bot-avatar-file.js";
import { createSpeechSummarizer } from "./calls/speech-summary.js";
import { mountVoiceHttpRoutes } from "./calls/voice.js";
import { mountBrowserSync } from "./computers/browser-sync-http.js";
import { startHomeCleanup } from "./computers/home-cleanup.js";
import { localSignupAdmitter, mountLocalComputerHost } from "./computers/local-settings.js";
import { mountScreenTarget } from "./computers/screen-proxy.js";
import { sweepExpiredArtifactUploadParts } from "./content/artifact-chunked-uploads.js";
import { mountArtifactHttpRoutes } from "./content/artifact-routes.js";
import { storeInboundAttachment } from "./content/artifacts.js";
import { mountPageAppRoutes } from "./content/page-app-routes.js";
import { mountSharedPages } from "./content/shared-pages.js";
import { appUserDevices } from "./devices/app-user-devices.js";
import { apiEmail, emailErrorLogger } from "./email/email.js";
import { mountEmailInboundRoute } from "./email/email-inbound.js";
import { lifecycleEmailScheduler } from "./email/lifecycle-email.js";
import { marketingEmailRoutes, sendWelcomeEmail } from "./email/marketing-email.js";
import { sendReferralEmails } from "./email/referral-email.js";
import type { AppEnv } from "./env.js";
import { loadEnv, withEnvOverrides } from "./env.js";
import { mountAppAssociation } from "./http/app-association.js";
import type { AppLifecycle, AppTestOverrides } from "./http/app-lifecycle.js";
import { clientSurfaceLogging } from "./http/client-build.js";
import {
  clientIpMiddleware,
  createClientIpResolver,
  defaultTrustedProxies,
  requestClientIp,
  withClientIp,
} from "./http/client-ip.js";
import { databaseProbe, healthRoutes } from "./http/health.js";
import { trackInFlightRequests } from "./http/in-flight-requests.js";
import { startPeriodicSweep } from "./http/periodic-sweep.js";
import { mountApiRequestBodyLimits } from "./http/request-body-limit.js";
import { mountRpcRoute } from "./http/rpc-route.js";
import { mountScriptAssets } from "./http/script-assets.js";
import { serveOldRouteNames } from "./http/secondfire-route-alias.js"; // SECONDFIRE: route-alias
import { SYSTEM_CONTEXT_PATHS } from "./http/system-context-routes.js";
import { moveMcpArgsIntoSecrets } from "./integrations/mcp-args-migration.js";
import { pluginSubmissionRoutes, withListedServers } from "./integrations/plugin-submissions.js";
import { mountMeetingCalendarHttp } from "./meetings/calendar/calendar-routes.js";
import { createMeetingAnswers } from "./meetings/meeting-answers.js";
import { mountMeetingWebhook } from "./meetings/meeting-routes.js";
import { messagingRouterStatus, startMessagingRuntime } from "./messaging/messaging-runtime.js";
import { mountSlackInstallCallback } from "./messaging/messaging-webhook.js";
import { recordSignInEnded } from "./models/model-connect-analytics.js";
import { apiPhoneCalls } from "./phone-calls/app-phone-calls.js";
import { phoneReviewer } from "./phone-calls/secondfire-review.js"; // SECONDFIRE: phone-callbacks
import type { RouterDeps } from "./router.js";
import { createRouter, routerEnv } from "./router.js";
import { handleHttpError } from "./rpc-errors.js";
import { organizationLoginBrowser } from "./spaces/organization-login-browser.js";
import type { SpaceDeletionDeps } from "./spaces/space-deletion.js";
import { afterSpaceDeparture } from "./spaces/space-departure.js";
import { cspReportRoutes } from "./telemetry/csp-report.js";
import { desktopSsoRoutes } from "./telemetry/desktop-sso.js";
import { monitoringRoutes } from "./telemetry/monitoring.js";
import { createAppTriggerService, mountWebhookHttpRoutes } from "./webhooks/webhook.js";

// A stop that hands runs back is allowed 30 seconds before the process is killed.
const REQUEST_DRAIN_MS = 20_000;
// Leave a margin before trackConnections' hard socket destroy so 1001 close frames land.
const DEVICE_DRAIN_MS = 15_000;

export interface AppHandles extends AppLifecycle {
  app: Hono;
  prisma: PrismaClient;
  jobs: JobPublisher;
  sandbox: SandboxProvider;
  composio?: ComposioProvider;
  connectors: ConnectorRegistry;
  messaging?: MessagingSurface;
  email?: TransactionalEmailProvider;
  notifications: NotificationProvider;
  executor: ReturnType<typeof createRunExecutor>;
  runtime: AgentRuntime;
  warmPluginMarketplace: () => Promise<void>;
}

// Startup and everything it schedules (pollers, team chat, the in-memory job
// queue, retries) runs across tenants. Requests start without a context and get
// one per route: tenant for signed-in procedures, system for auth and webhooks.
export function createApp(overrides: CreateAppOverrides = {}): Promise<AppHandles> {
  return runAsSystem("api startup and background work", () => buildApp(overrides));
}

type CreateAppOverrides = Partial<AppEnv> &
  AppTestOverrides & {
    composio?: ComposioProvider;
    pipedream?: ManagedConnectorProvider;
    /** Test-only password hasher override; defaults to Better Auth's built-in scrypt. */
    passwordHasher?: AuthEnv["passwordHasher"];
  };

async function buildApp(overrides: CreateAppOverrides): Promise<AppHandles> {
  const {
    prisma: prismaOverride,
    realtime: realtimeOverride,
    sandbox: sandboxOverride,
    composio: composioOverride,
    connectors: connectorOverrides = [],
    pipedream: pipedreamOverride,
    messaging: messagingOverride,
    email: emailOverride,
    notifications: notificationsOverride,
    billing: billingOverride,
    remoteConnectors,
    modelConnectionFetch,
    modelOAuthFetch,
    pluginRepoFetcher,
    pluginMarketplaceRead,
    logger: loggerOverride,
    runtime: runtimeOverride,
    contextStrategy,
    userDevices: userDevicesOverride,
    web,
    browser,
    cloudAgent: cloudAgentOverride,
    passwordHasher,
    now,
    ...envOverrides
  } = overrides;
  const env = withEnvOverrides(loadEnv(process.env), envOverrides);
  // SECONDFIRE: pages
  env.navLinks = pilotNavLinks(env.navLinks);
  const runtimeEnv: RunRuntimeEnv = { ...env, inboundEmailDomain: env.inboundEmail?.domain };
  const logger = loggerOverride ?? createServiceLogger({ service: SERVICE_NAMES.api });
  installLogger(logger);
  const { stores, billingProvider } = billingProviders(env, billingOverride);
  // Graphile holds one LISTEN connection for the lifetime of the billing worker.
  const seatUrl = env.realtimeDatabaseUrl === env.databaseUrl ? undefined : env.realtimeDatabaseUrl;
  const seatListener = billingProvider && !seatUrl ? 1 : 0;
  const poolMax = parsePositiveInteger(process.env.DB_POOL_MAX, 8);
  configureProviderTransactionPool(poolMax);
  const created = prismaOverride
    ? { prisma: prismaOverride, pool: undefined }
    : createDb(env.databaseUrl, {
        poolMax: poolMax + seatListener,
        idleTimeoutMillis: parsePositiveInteger(process.env.DB_POOL_IDLE_MS, 0),
        applicationName: "rakazo-api",
        keyProvider: contentKeyProviderFromEnv(),
        encryptContent: env.contentEncryption,
        onQuerySuccess: () => databaseOutage.querySucceeded(),
      });
  const clientIp = createClientIpResolver({
    // Unset trusts the proxies a stack is built with: on loopback or on the API's own networks.
    // Trusting none would make the web proxy every client, one sign-in rate-limit bucket for all.
    trustedProxies: env.trustedProxies.length > 0 ? env.trustedProxies : defaultTrustedProxies(),
    header: env.clientIpHeader,
  });
  const weakEncryptionKey = encryptionKeyWarning(process.env);
  if (weakEncryptionKey) logger.warn(weakEncryptionKey);
  const foundation = await startServerFoundation({
    prisma: created.prisma,
    realtime:
      realtimeOverride ??
      (created.pool
        ? new PostgresRealtimeFanout({
            connectionString: env.realtimeDatabaseUrl,
            publisher: created.pool,
          })
        : new InMemoryRealtimeFanout()),
    encryptionKey: env.encryptionKey,
    runningExperiments: env.experiments,
  });
  const { prisma, realtime, secrets, analytics, experiments, events } = foundation;
  await startOrganizationMemorySync({ prisma, secrets }, realtime); // SECONDFIRE: memory
  const partnerProgram = env.dubApiKey ? createDubPartnerProgram(env.dubApiKey) : undefined;
  const inMemoryJobs = env.wakeupDriver === "memory" ? new InMemoryJobQueue() : undefined;
  // prismaOverride skips createDb, so there is no shared pool; keep a bounded one for jobs.
  let ownedJobPool: Pool | undefined;
  if (!inMemoryJobs && !created.pool) {
    ownedJobPool = createPool(env.databaseUrl, {
      poolMax: parsePositiveInteger(process.env.DB_POOL_MAX, 4) + seatListener,
      applicationName: "rakazo-api-jobs",
    });
  }
  const jobPool = inMemoryJobs ? undefined : (created.pool ?? ownedJobPool);
  if (!inMemoryJobs && !jobPool)
    throw new Error("Graphile job publisher requires a PostgreSQL pool");
  const seatPool = jobPool ?? (billingProvider && (await migratedSeatPool(created.pool)));
  const shutdown = new AbortController();
  const runDrain = drainRunAttempts(shutdown.signal);
  // Chat starts in the process that receives it; the worker only takes what this one can't.
  const runs = inMemoryJobs ? undefined : new RunStarter(realtime, { signal: shutdown.signal });
  const jobs =
    inMemoryJobs ?? new RunJobPublisher(prisma, new GraphileJobPublisher(jobPool!, prisma), runs!);
  foundation.useJobs(jobs);
  const home = createAgentHomeStore(env.dataDir, prisma, process.env, {
    saveLimits: env.workspaceSaveLimits,
    pool: created.pool,
  });
  const sandbox: SandboxProvider =
    sandboxOverride ??
    (await createRunSandbox(env.sandboxProvider, {
      ...env.sandboxOptions,
      supervisorUrl: env.sandboxSupervisorUrl,
      supervisorToken: env.sandboxSupervisorToken,
      dataDir: env.dataDir,
      prisma,
      secrets,
      unreferencedMachines: machineCleanupRecords(jobs),
      remoteDiskHome: home instanceof RemoteDiskAgentHomeStore ? home : undefined,
    }));
  const memoryProviders = new SpaceMemoryProviderResolver(
    prisma,
    secrets,
    env.mcpAllowPrivateEndpoint,
    events,
  );
  const oauthLogins = new PiOAuthLogins<ModelCredential>(
    modelOAuthFetch ? createModelOAuthLogin({ fetch: modelOAuthFetch }) : undefined,
    { prisma, secrets },
    (ended) => recordSignInEnded(analytics, ended),
  );
  const artifacts = createArtifactStore(env.dataDir, prisma);
  const memory = new RoutingMemoryStore(new MarkdownMemoryStore(prisma), prisma, secrets); // SECONDFIRE: memory
  const messagingSetup: Partial<ReturnType<typeof configuredMessaging>> = messagingOverride
    ? { messaging: messagingOverride }
    : configuredMessaging({
        prisma,
        secrets,
        jobs,
        env,
        deploymentModelConfigured: env.deploymentModelConfigured,
        openSignup: env.messagingOpenSignup,
        pollInboundMessages: true,
      });
  const { messaging, installations: messagingInstallations } = messagingSetup;
  const { email, localEmailEmulator, lifecycleEmailKinds, botEmail } = apiEmail(env, {
    override: emailOverride,
    singleProcess: Boolean(inMemoryJobs),
  });
  const onEmailError = emailErrorLogger("transactional email delivery failed");
  // One instance: chat runs submit videos and, in single-process mode, background polls finish them.
  const mediaGeneration = createMediaGenerationProvider();
  const scheduleLifecycleEmail =
    lifecycleEmailKinds.length > 0
      ? lifecycleEmailScheduler({
          kinds: lifecycleEmailKinds,
          prisma,
          jobs,
          webOrigin: env.webOrigin,
          origin: env.authUrl,
          secret: env.authSecret,
        })
      : undefined;
  const billing = billingProvider
    ? createBillingService({
        prisma,
        provider: billingProvider,
        stores,
        seatBackups: Boolean(seatPool),
        sandbox,
        mediaGeneration,
        realtime,
        webOrigin: env.webOrigin,
        managedModelsAvailable: resolveDeploymentModel().configured,
        analytics,
        experiments,
        partnerProgram,
        scheduleLifecycleEmail,
        blockedTrialCards: env.billingBlockedTrialCards,
        onCreditsAdded: (organizationId) =>
          resumeCreditPausedRoutines({ prisma, events, jobs }, organizationId).then(
            () => undefined,
          ),
      })
    : undefined;
  const modelCreditsEnabled = billing?.modelCreditsEnabled ?? false;
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: { id: "default", modelCreditsEnabled },
    update: { modelCreditsEnabled },
  });
  const connectors = createConnectorRuntime(
    runtimeEnv,
    { prisma, secrets, events, jobs },
    {
      network: remoteConnectors,
      composio: composioOverride,
      pipedream: pipedreamOverride,
      connectors: connectorOverrides,
    },
  );
  const { mcpOAuth, mcp, pipedream, integrationSettings, stack, userCloudAgents } = connectors;
  const baseRuntime =
    runtimeOverride ??
    (env.agentRuntime === "scripted"
      ? new ScriptedAgentRuntime()
      : new PiAgentRuntime({
          sessionRoot: env.piSessionRecording ? piSessionsRoot(env.dataDir) : undefined,
        }));
  const { pushTokens, notifications, workActivities } = await createPushDelivery({
    prisma,
    jobs,
    encryptionKey: env.encryptionKey,
    expoAccessToken: env.expoAccessToken,
    pushPreviewsEnabled: env.pushPreviewsEnabled,
    apnsVoip: env.apnsVoip,
    notifications: notificationsOverride,
  });
  foundation.useWorkActivities(workActivities);
  const {
    provider: meetingProvider,
    media: meetingMediaConfig,
    meetings,
    calendar: meetingCalendar,
  } = await createMeetingServices({ prisma, jobs, events, env });
  const appTriggers = createAppTriggerService(prisma, env);
  const spaceDeletionDeps: SpaceDeletionDeps = {
    prisma,
    sandbox,
    home,
    jobs,
    memoryProviders,
    artifacts,
    dataDir: env.dataDir,
    messagingInstallations,
    secrets,
    meetings,
    meetingCalendar,
    appTriggers,
  };
  const { userDeviceSecret, userDeviceHub, userDevices, deviceUpgrade } = await appUserDevices(
    prisma,
    env,
    events,
    shutdown.signal,
  );
  const browserEgressEnabled =
    Boolean(userDevices) && URL.parse(env.webOrigin)?.protocol === "https:";
  const deviceSessions = {
    prisma,
    devices: userDevices ?? new UserDevices({ prisma, forwardSecret: userDeviceSecret }),
    publishSpaceChange: events.publishSpaceChange,
  };
  const directory = await scimDirectory(prisma, env);
  // SECONDFIRE: install
  const mcpAuth =
    process.env.BOT_ACCESS_ENABLED === "false"
      ? undefined
      : await prepareMcpAuthorization(env, prisma);
  const auth = createAuth(prisma, {
    webAliasAccess: createWebAliasAuthPolicy(prisma), // SECONDFIRE: web-alias-access
    emailChangeEnabled: env.emailChangeEnabled, // SECONDFIRE: change-email
    enrollMember: organizationEnrollment(env.enrollmentOrganizationId, { prisma, events, billing }),
    mcpOAuthPlugins: mcpAuth?.plugins,
    directoryProvisioning: Boolean(directory),
    apiKeyRequestsPerMinute: env.apiKeyRequestsPerMinute,
    analytics,
    partnerProgram,
    passwordAuth: env.passwordAuth,
    passwordHasher,
    breachedPasswordCheck: env.breachedPasswordCheck,
    oidc: env.oidc,
    social: env.social,
    secret: env.authSecret,
    baseURL: env.authUrl,
    webOrigin: env.webOrigin,
    signupsEnabled: env.signupsEnabled,
    signupAllowlist: env.signupAllowlist,
    blockDisposableEmails: env.blockDisposableEmails,
    admitsSignup: env.desktopStackToken ? localSignupAdmitter(env.desktopStackToken) : undefined,
    phonePairingEnabled: env.desktopPhonePairing === true,
    email,
    logger: authLibraryLogger("auth.request.failed"),
    onEmailError,
    afterSignIn:
      email && emailCopyAvailable("welcome")
        ? (userId, headers) =>
            sendWelcomeEmail(
              {
                prisma,
                email,
                origin: env.authUrl,
                secret: env.authSecret,
                schedule: scheduleLifecycleEmail,
                onError: emailErrorLogger("welcome email delivery failed"),
              },
              userId,
              headers,
            )
        : undefined,
    extraOrigins: [...mobileAuthOrigins(env.nodeEnv), ...env.extraAuthOrigins],
    androidAppCertFingerprints: env.passkeyAndroidCertFingerprints,
    ...accountLifecycleHooks({
      spaceDeletion: spaceDeletionDeps,
      events,
      billing,
      pushTokens,
      workActivities,
      deviceSessions,
    }),
  });
  const oauthTokenUpgrade = auth
    .encryptStoredOAuthTokens()
    .catch((error) => getLogger().error("oauth token encryption upgrade failed", error));
  const mcpArgsMove = moveMcpArgsIntoSecrets(prisma, secrets, { signal: shutdown.signal })
    .then(({ moved }) => {
      if (moved) getLogger().info("mcp server arguments encrypted", { count: moved });
    })
    .catch((error) => {
      if (!shutdown.signal.aborted) getLogger().error("mcp server arguments move failed", error);
    });
  // One provider instance so emulator launches and polls share the same Map.
  const cloudAgent =
    cloudAgentOverride !== undefined
      ? cloudAgentOverride
      : createCloudAgentConnection({
          CLOUD_AGENT_PROVIDER: env.cloudAgentProvider,
          CURSOR_API_KEY: env.cursorApiKey,
          CLOUD_AGENT_SPACE_ID: env.cloudAgentSpaceId,
        });
  const paymentWallet = await createPaymentWalletProvider({
    PAYMENT_WALLET_PROVIDER: env.paymentWalletProvider,
    PAYMENT_WALLET_CLIENT_ID: env.paymentWalletClientId,
  });
  // One cache serves models.list, selection checks and run model resolution: a list warms runs.
  const codexCatalog = new CodexCatalogCache();
  // The computers bots may reach: paired desktops, and this server's own screen when it has one.
  const botUserDevices =
    userDevicesOverride ??
    withHostComputerScreen(userDevices, {
      prisma,
      sandboxKind: env.sandboxProvider,
      url: env.sandboxOptions.hostComputerUrl,
      token: env.sandboxOptions.hostComputerToken,
    });
  const phoneCalls = await apiPhoneCalls({
    review: phoneReviewer(prisma, () => ({ runtime, resolveModel: executor.resolveModel })), // SECONDFIRE: phone-callbacks
    ...foundation,
    jobs,
    notifications,
    env,
    connectors: stack.connector,
  }); // SECONDFIRE: phone-callbacks
  const { runtime, executor, jobHandlers, messagingDelivery, teamChat, pageRevisions } =
    createRunRuntime(runtimeEnv, connectors, {
      billingEnabled: modelCreditsEnabled,
      phoneCalls: phoneCalls.service,
      analytics,
      appTriggers,
      experiments,
      mediaGeneration,
      meetingWork: meetingProvider && meetings.work.bind(meetings),
      meetingCalendar,
      contextStrategy,
      prisma,
      runtime: baseRuntime,
      pageRevisionRuntime: runtimeOverride ?? new PiAgentRuntime(),
      codexCatalog,
      sandbox,
      memory,
      memoryProviders,
      home,
      artifacts,
      secretStore: secrets,
      secretHttp: remoteConnectors,
      notifications,
      jobs,
      events,
      email: botEmail,
      // Single-process mode answers the job here; otherwise the worker does.
      lifecycleEmail:
        email && lifecycleEmailKinds.length > 0
          ? createLifecycleEmailSender({
              kinds: lifecycleEmailKinds,
              prisma,
              email,
              jobs,
              analytics,
            })
          : undefined,
      messaging,
      isMessagingInstallationActive: messagingInstallations
        ? (id: string) => messagingInstallations.isActive(id)
        : undefined,
      cloudAgent,
      userDevices: botUserDevices,
      paymentWallet,
      realtime,
      web,
      browser,
      ...runDrain.signals,
      now,
    });

  if (inMemoryJobs) {
    await inMemoryJobs.start(jobHandlers);
  }
  runs?.attach(jobHandlers);
  const reconciler = inMemoryJobs
    ? createRunReconciler(
        {
          analytics,
          prisma,
          secretStore: secrets,
          phoneCalls: phoneCalls.service,
          jobs,
          events,
          notifications,
          cloudAgent,
          userCloudAgents,
          paymentWallet,
          mediaGeneration,
          billingEnabled: modelCreditsEnabled,
        },
        { reconcileDeadJobs: seatPool ? createDeadJobPruner(seatPool) : undefined },
        { messagingDelivery, teamChat },
      )
    : undefined;
  reconciler?.start();
  const stopReferralEmails =
    email && billing?.referralsEnabled && emailCopyAvailable("referral")
      ? startPeriodicSweep(
          sendReferralEmails({
            prisma,
            email,
            appUrl: new URL("/app", env.webOrigin).href,
            origin: env.authUrl,
            secret: env.authSecret,
            onError: onEmailError,
          }),
          onEmailError,
        )
      : undefined;

  const stopHomeCleanup = startHomeCleanup(
    home,
    { pool: created.pool, sandbox },
    email && billing
      ? {
          prisma,
          email,
          appUrl: new URL("/app", env.webOrigin).href,
          syncBilling: (customerId) => billing.sync(customerId),
        }
      : undefined,
  );

  const stopOrganizationDeletions = startPeriodicSweep(
    finishStalledOrganizationDeletions({
      ...spaceDeletionDeps,
      billing,
      connectors: stack.connector,
    }),
    (error) => getLogger().error("stalled organization deletion failed", error),
  );
  const stopExpiringSignInNotices = startPeriodicSweep(
    notifyExpiringModelSignIns({ prisma, secretStore: secrets, events, notifications }),
    (error) => getLogger().error("expiring model sign-in notice sweep failed", error),
  );
  // SECONDFIRE: data-levels
  const meetingRuntime = pilotRuntimeWithPermissions(prisma, new PiAgentRuntime(), events);
  const stopExpiredUploadPartCleanup = startPeriodicSweep(
    async (signal) => {
      await sweepExpiredArtifactUploadParts({ prisma, artifacts })(signal);
    },
    (error) => getLogger().error("expired artifact upload part sweep failed", error),
  );
  const meetingMedia =
    meetingMediaConfig &&
    meetingProvider &&
    (await import("./meetings/media/app-meeting-media.js")).appMeetingMedia({
      prisma,
      secrets,
      env,
      runtime: meetingRuntime,
      resolveModel: executor.resolveModel,
      config: meetingMediaConfig,
      billingEnabled: modelCreditsEnabled,
      providerId: meetingProvider.describe().id,
      enabled: (spaceId) => meetings.enabled(spaceId),
    });
  const pluginMarketplace = createPluginMarketplace(
    pluginMarketplaceRead,
    env.pluginRegistriesEnabled === false ? [] : undefined,
  );
  const routerDeps: RouterDeps = {
    realtime,
    phoneCalls: phoneCalls.service,
    organizationLoginBrowser: await organizationLoginBrowser(env.encryptionKey),
    // The server's own screen is independent of a routine's paired-computer approval.
    userDevices: userDevicesOverride ?? userDevices,
    windowWatchDevices: userDevicesOverride ?? userDevices, // SECONDFIRE: own-window-watch
    browserEgressEnabled,
    mediaGeneration,
    pageRevisions,
    meetings,
    meetingCalendar,
    appTriggers,
    meetingAnswers: createMeetingAnswers({
      prisma,
      runtime: meetingRuntime,
      resolveModel: executor.resolveModel,
      offline: meetingProvider?.describe().capabilities.offline === true,
      billingEnabled: modelCreditsEnabled,
    }),
    speechSummary:
      env.voiceSummaryMinChars === undefined
        ? undefined
        : {
            minChars: env.voiceSummaryMinChars,
            summarize: createSpeechSummarizer({
              prisma,
              runtime,
              resolveModel: executor.resolveModel,
            }),
          },
    analytics,
    experiments,
    pluginRepoFetcher: withListedServers(prisma, pluginRepoFetcher ?? fetchGitHubRepo),
    pluginMarketplace,
    pluginMarketplaceRead,
    cloudAgent,
    userCloudAgents,
    paymentWallet,
    codexCatalog,
    prisma,
    notifications,
    pushTokens,
    workActivities,
    events,
    auth,
    jobs,
    sandbox,
    memory,
    memoryProviders,
    home,
    secrets,
    oauthLogins,
    integrationSettings,
    mcpOAuth,
    mcpOAuthDefaults: connectors.mcpOAuthDefaults,
    mcp,
    mcpEvents: connectors.mcpEvents,
    connectors: stack.connector,
    remoteConnectors,
    modelConnectionFetch,
    // The scripted runtime never calls a provider, so neither does its connect.
    modelConnectionCheck: env.agentRuntime === "pi" ? verifyModelServesAgents : undefined,
    artifacts,
    email,
    botEmail,
    onEmailError,
    dataDir: env.dataDir,
    billing,
    messagingInstallations,
    deploymentMessagingSettings:
      "deploymentSettings" in messagingSetup ? messagingSetup.deploymentSettings : undefined, // SECONDFIRE: install
    personalLinq: "personalLinq" in messagingSetup ? messagingSetup.personalLinq : undefined, // SECONDFIRE: install
    // SECONDFIRE: web-alias-access
    // publishedInboundOrigin is the public ingress. inboundOrigin is not a field, so the old read always used API_URL.
    messagingWebhookOrigin: env.publishedInboundOrigin ?? env.apiUrl,
    messagingDelivery,
    messaging: messagingRouterStatus(messaging, env.messagingOpenSignup, env.teamChatBotId),
    env: routerEnv(env),
  };
  const router = createRouter(routerDeps);
  const app = new Hono();
  app.onError(handleHttpError);
  const inFlight = trackInFlightRequests();
  app.use("*", inFlight.middleware, requestLogging(logger), clientSurfaceLogging());
  app.use("*", clientIpMiddleware(clientIp, env.clientIpHeader));
  app.use("*", createApiCors(env));
  // SECONDFIRE: guests
  const sessionHandlers = sessions.requestSessions({ auth, prisma });
  const { readSession, sendRenewedCookies, requestSession, sessionActor, readPendingAliasUser } =
    sessionHandlers;
  // SECONDFIRE: web-alias-access
  const webAliasConfig = loadWebAliasAccessConfig(process.env, env.webOrigin);
  const readWebAliasUserId = async (request: Request) => {
    const session = await requestSession(request); // SECONDFIRE: web-alias-access
    return session?.actor.userId ?? null;
  };
  app.use(
    "*",
    webAliasAccessMiddleware(webAliasConfig, clientIp.isTrustedProxy, readWebAliasUserId),
  );
  app.use("*", sendRenewedCookies);
  sessions.preventSessionResponseCaching(app); // SECONDFIRE: guests
  mountAppAssociation(app, env);
  if (localEmailEmulator && env.nodeEnv === "development") {
    app.get(
      "/api/dev/emails",
      () =>
        new Response(JSON.stringify(localEmailEmulator.sent), {
          headers: { "cache-control": "no-store", "content-type": "application/json" },
        }),
    );
  }
  app.route(
    "/",
    monitoringRoutes(
      env.browserMonitoring,
      fetch,
      async (request) => (await readSession(request))?.user.id,
    ),
  );
  app.route("/", cspReportRoutes(requestClientIp)).route("/", desktopSsoRoutes(analytics));
  app.route(
    "/",
    pluginSubmissionRoutes({
      prisma,
      email,
      env,
      clientIp: requestClientIp,
      onEmailError,
    }),
  );
  // SECONDFIRE: install
  if (process.env.MARKETING_EMAIL_ROUTES_ENABLED !== "false")
    app.route("/", marketingEmailRoutes(prisma, env.authSecret));
  mountApiRequestBodyLimits(app);
  // SECONDFIRE: install
  sessions.mountPilot(app, routerDeps, router, sessionHandlers, runtime, {
    // SECONDFIRE: chat-send-queue
    origins: env,
    stopping: shutdown.signal,
  });
  const browserSyncDeps = {
    enabled: env.browserSyncEnabled,
    prisma,
    encryptionKey: env.encryptionKey,
    events,
    sandbox,
  };
  mountBrowserSync(app, browserSyncDeps);
  // SECONDFIRE: freefall-engine
  mountScreenTarget(app, prisma, env.screenProxySecret, async (cookie) => {
    const visitor = new Request(env.webOrigin, { headers: { cookie } });
    return (await readSession(visitor, true))?.session.id;
  });
  mountScriptAssets(app);
  mountBotAvatarFiles(app, prisma, async (request) => (await readSession(request, true))?.user.id);
  mountSharedPages(app, { prisma, artifacts }, requestClientIp);
  mountPageAppRoutes(app, { ...routerDeps, sessionActor }, requestClientIp);
  const auditAuthResponse = createAuthResponseAudit();
  for (const [path, reason] of SYSTEM_CONTEXT_PATHS) {
    app.use(path, (_c, next) => runAsSystem(reason, next));
  }
  const departureDeps = { prisma, sandbox, home, dataDir: env.dataDir, jobs, events, meetings };
  directory?.mount(app, {
    ...departureDeps,
    pushTokens,
    devices: deviceSessions,
    meetingCalendar,
    afterDeparture: (actor, departure) =>
      afterSpaceDeparture({ ...departureDeps, meetingCalendar, appTriggers }, actor, departure),
  });
  mountAuthCapabilities(app, { env, auth, email, billing, prisma });
  mountPublicPlans(app);
  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const path = new URL(c.req.url).pathname.replace("/api/auth", "");
    if (isBlockedAuthPath(path)) {
      return c.json({ error: "Not available in version 1" }, 404);
    }
    const ip = requestClientIp(c);
    const response = await withAuthLibraryFailures(() =>
      auth.handler(withClientIp(emptyAuthBodyAsJson(c.req.raw), ip)),
    );
    await auditAuthResponse(path, ip, response);
    return response;
  });
  mountLocalComputerHost(app, {
    token: env.desktopStackToken,
    sandboxProvider: env.sandboxProvider,
    prisma,
  });
  if (userDeviceHub && userDevices) {
    mountUserDeviceRoutes(app, {
      prisma,
      hub: userDeviceHub,
      devices: userDevices,
      forwardSecret: userDeviceSecret,
      browserEgressEnabled,
      publishSpaceChange: events.publishSpaceChange,
      pairingSecret: deriveKey(env.encryptionKey, "rakazo:user-device-pair:v1").toString("hex"),
      session: async (request) => {
        const found = await readSession(request);
        return found ? { userId: found.user.id, sessionId: found.session.id } : null;
      },
      trustedOrigin: (origin) => isTrustedOrigin(origin, env),
    });
  }
  if (messagingInstallations) mountSlackInstallCallback(app, env.webOrigin);
  mountRpcRoute(app, router, requestSession, env, readPendingAliasUser, readSession); // SECONDFIRE: web-push // SECONDFIRE: web-alias-access
  // SECONDFIRE: install
  if (process.env.BOT_ACCESS_ENABLED !== "false")
    await mountBotAccess(app, { ...routerDeps, router, encryptionKey: env.encryptionKey }, mcpAuth);
  mountExportRoutes(app, { prisma, auth, artifacts, home, sessionActor, env });
  mountArtifactHttpRoutes(app, routerDeps, sessionActor, env);
  mountVoiceHttpRoutes(app, { prisma, secrets, env }, (c) => sessionActor(c.req.raw), env);
  const watch = watchCallAccess({ prisma, authSecret: env.authSecret, sessions: sessionHandlers }); // SECONDFIRE: guests
  if (env.phoneCallsEnabled) mountWatchCallRoute(app, watch, env);
  mountAccountImportRoute(
    app,
    { ...spaceDeletionDeps, maxArtifactBytes: env.maxUploadSizeBytes, realtime },
    sessionActor,
  );
  if (meetingProvider) mountMeetingWebhook(app, meetings);
  meetingMedia?.mount(app);
  if (meetingCalendar) mountMeetingCalendarHttp(app, meetingCalendar, sessionActor);
  mountWebhookHttpRoutes(app, { prisma, secrets, events, jobs, appTriggers }, sessionActor);
  if (env.inboundEmail) {
    mountEmailInboundRoute(app, {
      prisma,
      events,
      jobs,
      ...env.inboundEmail,
      storeAttachment: ({ spaceId, userId, ...input }) =>
        storeInboundAttachment(
          { prisma, artifacts, maxUploadSizeBytes: env.maxUploadSizeBytes },
          { spaceId, userId },
          input,
        ),
    });
  }
  if (billing && billingProvider) {
    mountBillingRoutes(app, {
      billing,
      provider: billingProvider,
      stores,
      webOrigin: env.webOrigin,
      authenticate: sessionActor,
    });
  }
  const messagingRuntime =
    messaging && messagingDelivery && teamChat
      ? await startMessagingRuntime({
          app,
          prisma,
          events,
          jobs,
          sandbox,
          secrets,
          artifacts,
          env,
          messaging,
          messagingInstallations,
          delivery: messagingDelivery,
          teamChat,
        })
      : undefined;

  const seatWorker = await startSeatWorker(seatPool, billing, REQUEST_DRAIN_MS, seatUrl);
  app.route(
    "/",
    healthRoutes(
      () => ({
        runtime: env.agentRuntime,
        sandbox: env.sandboxProvider,
        integrations: [stack.composio, pipedream, connectors.digitalocean].flatMap((provider) =>
          provider ? [provider.describe().id] : [],
        ),
        messaging: Boolean(messaging),
        email: email?.describe().id ?? null,
        billing: billingProvider?.describe().id ?? null,
        // SECONDFIRE: install
        ...pilotServiceHealth(analytics, cloudAgent?.provider.describe().id, partnerProgram),
        jobs: env.wakeupDriver,
        realtime: realtime.describe().id,
        secrets: secrets.describe(),
        seatQueueDown: seatWorker?.down(),
        degraded: secrets.describe().capabilities.degraded === true,
        revision: env.gitSha ?? null,
      }),
      databaseProbe(prisma),
    ),
  );
  const phoneHandlers = phoneCalls.serve(app, deviceUpgrade, watch.callActor, botUserDevices);
  // SECONDFIRE: web-alias-access
  const guardedPhoneHandlers = {
    ...phoneHandlers,
    handleUpgrade: wrapUpgradeWithWebAliasDeny(
      phoneHandlers.handleUpgrade,
      webAliasConfig,
      clientIp.isTrustedProxy,
      readWebAliasUserId,
    ),
    handleInboundUpgrade: wrapUpgradeWithWebAliasDeny(
      phoneHandlers.handleInboundUpgrade,
      webAliasConfig,
      clientIp.isTrustedProxy,
      readWebAliasUserId,
    ),
  };
  app.use("*", logRouteMiss);
  serveOldRouteNames(app); // SECONDFIRE: route-alias

  let stopped: Promise<void> | undefined;
  return {
    app,
    prisma,
    jobs,
    sandbox,
    composio: stack.composio,
    connectors: stack.connector,
    messaging,
    email,
    notifications,
    executor,
    runtime,
    warmPluginMarketplace: () => pluginMarketplace.warm(),
    awaitIdle: inMemoryJobs ? () => inMemoryJobs.awaitIdle() : undefined,
    backgroundFailures: inMemoryJobs ? () => inMemoryJobs.failureCounts() : undefined,
    ...guardedPhoneHandlers, // SECONDFIRE: web-alias-access
    stop: (options = {}) => {
      if (!options.letRunsFinish) runDrain.end();
      stopped ??= (async () => {
        // Abort boot waits before draining jobs, so stop() never waits out waitForComputerReady,
        // and end run claims at once while ordinary requests still finish.
        shutdown.abort();
        const stoppingHomeCleanup = stopHomeCleanup();
        const stoppingSeats = bestEffort("stop seat worker", seatWorker?.stop());
        // Aborted runs and live phone calls hand themselves back while realtime is still open.
        const runsStopped = Promise.all([runs?.stop(), phoneCalls.drain()]);
        const devicesClosed = userDeviceHub?.close(
          options.letRunsFinish
            ? { graceMs: DEVICE_DRAIN_MS, signal: runDrain.signals.shutdownSignal }
            : undefined,
        );
        // The next release polls for chat messages now; replies from turns still running send.
        await messagingRuntime?.stopReceiving();
        await options.connectionsClosed;
        // Handlers still running would otherwise query the pool after it ends.
        const requestsSettled = settleWithTimeout(inFlight.settled(), REQUEST_DRAIN_MS);
        auth.disposeOidcDiscovery();
        await devicesClosed;
        await oauthLogins.abortAll();
        await stopReferralEmails?.();
        const cacheCleanup = await stoppingHomeCleanup;
        await Promise.all([
          stopOrganizationDeletions(),
          stopExpiringSignInNotices(),
          stopExpiredUploadPartCleanup(),
        ]);
        await reconciler?.stop();
        await oauthTokenUpgrade;
        await mcpArgsMove;
        await runsStopped;
        await messagingRuntime?.stop();
        await requestsSettled;
        await stoppingSeats;
        await settleWithTimeout(billing?.drainSeatUpdates(), REQUEST_DRAIN_MS);
        await botEmail?.drain?.();
        await email?.drain?.();
        await closeServerFoundation(foundation, { jobs, connectors });
        // A stalled cache rename or seat listener can still hold a connection.
        const pool = bestEffort("close database pool", created.pool?.end());
        const jobPoolClose = bestEffort("close job database pool", ownedJobPool?.end());
        const closing = cacheCleanup === "done" ? Promise.all([pool, jobPoolClose]) : jobPoolClose;
        await settleWithTimeout(closing, REQUEST_DRAIN_MS);
        await analytics?.flush();
        await logger.flush({ timeoutMs: 2_000 });
      })();
      return stopped;
    },
  };
}
