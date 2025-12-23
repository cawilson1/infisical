/**
 * PAM Web Access Service
 * Provides browser-based SQL access to Postgres databases through the PAM infrastructure.
 * Sessions are stored in-memory with relay tunnels to the gateway.
 */
import { Client } from "pg";

import { decryptAccountCredentials } from "@app/ee/services/pam-account/pam-account-fns";
import { TPamAccountServiceFactory } from "@app/ee/services/pam-account/pam-account-service";
import { TLicenseServiceFactory } from "@app/ee/services/license/license-service";
import { TPermissionServiceFactory } from "@app/ee/services/permission/permission-service-types";
import { TSqlAccountCredentials } from "@app/ee/services/pam-resource/shared/sql/sql-resource-types";
import { BadRequestError, NotFoundError } from "@app/lib/errors";
import { GatewayProxyProtocol } from "@app/lib/gateway/types";
import { setupRelayServer } from "@app/lib/gateway-v2/gateway-v2";
import { logger } from "@app/lib/logger";
import { OrgServiceActor } from "@app/lib/types";
import { TKmsServiceFactory } from "@app/services/kms/kms-service";

type TPgQueryResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
};

// In-memory session store (ephemeral - for Superday prototype)
type TWebSession = {
  webSessionId: string;
  pamSessionId: string;
  userId: string;
  projectId: string;
  relayPort: number;
  relayCleanup: () => Promise<void>;
  username: string;
  password: string; // Decrypted from PAM account credentials
  database: string;
  createdAt: Date;
};

const activeWebSessions = new Map<string, TWebSession>();

// Types
export type TStartWebSessionDTO = {
  accountPath: string;
  projectId: string;
  duration: number;
  actorEmail: string;
  actorIp: string;
  actorName: string;
  actorUserAgent: string;
};

export type TQueryWebSessionDTO = {
  webSessionId: string;
  sql: string;
};

export type TStopWebSessionDTO = {
  webSessionId: string;
};

type TPamWebAccessServiceFactoryDep = {
  permissionService: Pick<TPermissionServiceFactory, "getProjectPermission">;
  licenseService: Pick<TLicenseServiceFactory, "getPlan">;
  pamAccountService: Pick<TPamAccountServiceFactory, "access">;
  kmsService: Pick<TKmsServiceFactory, "createCipherPairWithDataKey">;
};

export type TPamWebAccessServiceFactory = ReturnType<typeof pamWebAccessServiceFactory>;

export const pamWebAccessServiceFactory = ({
  pamAccountService,
  kmsService
}: TPamWebAccessServiceFactoryDep) => {
  /**
   * Start a web-based PAM session.
   * Creates an independent relay connection (like the CLI does).
   */
  const startWebSession = async (
    dto: TStartWebSessionDTO,
    actor: OrgServiceActor
  ) => {
    const { accountPath, projectId, duration, actorEmail, actorIp, actorName, actorUserAgent } = dto;

    // Call pamAccountService.access() to get relay/gateway certificates
    const accessResult = await pamAccountService.access(
      {
        accountPath,
        projectId,
        duration,
        actorEmail,
        actorIp,
        actorName,
        actorUserAgent
      },
      actor
    );

    // Ensure we got relay certificates
    if (!accessResult.relayHost || !accessResult.relayClientCertificate) {
      throw new BadRequestError({
        message: "This account type does not support web-based database access"
      });
    }

    // Decrypt account credentials to get the password
    // The gateway doesn't handle auth for web connections, so we need the real password
    const credentials = (await decryptAccountCredentials({
      encryptedCredentials: accessResult.account.encryptedCredentials,
      kmsService,
      projectId
    })) as TSqlAccountCredentials;

    // Set up relay server (creates local TCP proxy to the gateway)
    const { port, cleanup } = await setupRelayServer({
      protocol: GatewayProxyProtocol.Tcp,
      relayHost: accessResult.relayHost,
      relay: {
        clientCertificate: accessResult.relayClientCertificate,
        clientPrivateKey: accessResult.relayClientPrivateKey,
        serverCertificateChain: accessResult.relayServerCertificateChain
      },
      gateway: {
        clientCertificate: accessResult.gatewayClientCertificate,
        clientPrivateKey: accessResult.gatewayClientPrivateKey,
        serverCertificateChain: accessResult.gatewayServerCertificateChain
      }
    });

    const webSessionId = accessResult.sessionId; // Use PAM session ID as web session ID

    activeWebSessions.set(webSessionId, {
      webSessionId,
      pamSessionId: accessResult.sessionId,
      userId: actor.id,
      projectId,
      relayPort: port,
      relayCleanup: cleanup,
      username: credentials.username,
      password: credentials.password, // From decrypted PAM account
      database: accessResult.metadata?.database ?? "",
      createdAt: new Date()
    });

    logger.info({ webSessionId, projectId, relayPort: port }, "PAM web session started with relay");

    return {
      sessionId: webSessionId,
      username: credentials.username,
      database: accessResult.metadata?.database,
      message: "Web session created successfully"
    };
  };

  /**
   * Execute a SQL query on an active web session.
   * Connects through the relay server to the remote Postgres.
   */
  const executeQuery = async (
    { webSessionId, sql }: TQueryWebSessionDTO,
    actor: OrgServiceActor
  ): Promise<TPgQueryResult> => {
    const session = activeWebSessions.get(webSessionId);

    if (!session) {
      throw new NotFoundError({ message: `Web session not found: ${webSessionId}` });
    }

    // Verify ownership
    if (session.userId !== actor.id) {
      throw new BadRequestError({ message: "You do not own this session" });
    }

    // Log all active sessions
    const allSessions = Array.from(activeWebSessions.values())
      .filter((s) => s.userId === actor.id)
      .map((s) => ({
        sessionId: s.webSessionId,
        pamSessionId: s.pamSessionId,
        relayPort: s.relayPort,
        username: s.username,
        database: s.database,
        connectionUrl: `postgres://${s.username}:***@127.0.0.1:${s.relayPort}/${s.database}`,
        createdAt: s.createdAt.toISOString()
      }));
    logger.info({ count: allSessions.length, sessions: allSessions }, "Active web sessions");

    logger.info({ webSessionId, sqlPreview: sql.substring(0, 50) }, "Executing query via relay");

    // Connect to Postgres through the local relay proxy
    // Password is fetched from PAM-stored credentials (decrypted server-side)
    const connectionString = `postgres://${session.username}:${encodeURIComponent(session.password)}@127.0.0.1:${session.relayPort}/${session.database}`;

    const client = new Client({ connectionString });
    try {
      await client.connect();
      const result = await client.query(sql);
      return {
        columns: result.fields.map((f) => f.name),
        rows: result.rows,
        rowCount: result.rowCount ?? 0
      };
    } finally {
      await client.end();
    }
  };

  /**
   * Stop a web session and clean up relay resources.
   */
  const stopWebSession = async ({ webSessionId }: TStopWebSessionDTO, actor: OrgServiceActor) => {
    const session = activeWebSessions.get(webSessionId);

    if (!session) {
      throw new NotFoundError({ message: `Web session not found: ${webSessionId}` });
    }

    // Verify ownership
    if (session.userId !== actor.id) {
      throw new BadRequestError({ message: "You do not own this session" });
    }

    // Clean up relay server
    await session.relayCleanup();

    activeWebSessions.delete(webSessionId);

    logger.info({ webSessionId }, "PAM web session stopped");

    return { success: true };
  };

  /**
   * List active sessions for a user.
   */
  const listSessions = async (actor: OrgServiceActor) => {
    const sessions = Array.from(activeWebSessions.values())
      .filter((s) => s.userId === actor.id)
      .map((s) => ({
        sessionId: s.webSessionId,
        projectId: s.projectId,
        relayPort: s.relayPort,
        username: s.username,
        database: s.database,
        connectionUrl: `postgres://${s.username}:***@127.0.0.1:${s.relayPort}/${s.database}`,
        createdAt: s.createdAt.toISOString()
      }));

    return { count: sessions.length, sessions };
  };

  return {
    startWebSession,
    executeQuery,
    stopWebSession,
    listSessions
  };
};
