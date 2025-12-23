/**
 * PAM Web Access Router
 * API endpoints for browser-based Postgres access.
 * Endpoints: /start, /:sessionId/query, /:sessionId/stop, /sessions
 */
import { z } from "zod";

import { readLimit, writeLimit } from "@app/server/config/rateLimiter";
import { verifyAuth } from "@app/server/plugins/auth/verify-auth";
import { AuthMode } from "@app/services/auth/auth-type";

export const registerPamWebAccessRouter = async (server: FastifyZodProvider) => {
  // Start a web-based PAM session
  server.route({
    method: "POST",
    url: "/start",
    config: {
      rateLimit: writeLimit
    },
    schema: {
      description: "Start a browser-based PAM session for Postgres access",
      body: z.object({
        accountPath: z.string().describe("Path to the PAM account (e.g., 'pamaccount' or 'folder/pamaccount')"),
        projectId: z.string().uuid(),
        duration: z.number().default(900000).describe("Session duration in milliseconds (default: 15 minutes)")
      }),
      response: {
        200: z.object({
          sessionId: z.string().uuid(),
          username: z.string().optional(),
          database: z.string().optional(),
          message: z.string()
        })
      }
    },
    onRequest: verifyAuth([AuthMode.JWT]),
    handler: async (req) => {
      if (req.auth.authMode !== AuthMode.JWT) {
        throw new Error("JWT authentication required");
      }

      const result = await server.services.pamWebAccess.startWebSession(
        {
          accountPath: req.body.accountPath,
          projectId: req.body.projectId,
          duration: req.body.duration,
          actorEmail: req.auth.user.email ?? "",
          actorIp: req.realIp,
          actorName: req.auth.user.firstName ?? "",
          actorUserAgent: req.headers["user-agent"] ?? ""
        },
        req.permission
      );

      return result;
    }
  });

  // Execute a SQL query
  server.route({
    method: "POST",
    url: "/:sessionId/query",
    config: {
      rateLimit: writeLimit
    },
    schema: {
      description: "Execute a SQL query on an active web session",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      body: z.object({
        sql: z.string().min(1).describe("SQL query to execute")
      }),
      response: {
        200: z.object({
          columns: z.array(z.string()),
          rows: z.array(z.record(z.unknown())),
          rowCount: z.number()
        })
      }
    },
    onRequest: verifyAuth([AuthMode.JWT]),
    handler: async (req) => {
      const result = await server.services.pamWebAccess.executeQuery(
        {
          webSessionId: req.params.sessionId,
          sql: req.body.sql
        },
        req.permission
      );

      return result;
    }
  });

  // Stop a web session
  server.route({
    method: "POST",
    url: "/:sessionId/stop",
    config: {
      rateLimit: writeLimit
    },
    schema: {
      description: "Stop a web session and clean up resources",
      params: z.object({
        sessionId: z.string().uuid()
      }),
      response: {
        200: z.object({
          success: z.boolean()
        })
      }
    },
    onRequest: verifyAuth([AuthMode.JWT]),
    handler: async (req) => {
      const result = await server.services.pamWebAccess.stopWebSession(
        { webSessionId: req.params.sessionId },
        req.permission
      );

      return result;
    }
  });

  // List active sessions
  server.route({
    method: "GET",
    url: "/sessions",
    config: {
      rateLimit: readLimit
    },
    schema: {
      description: "List active web sessions for the current user",
      response: {
        200: z.object({
          count: z.number(),
          sessions: z.array(
            z.object({
              sessionId: z.string(),
              projectId: z.string(),
              relayPort: z.number(),
              username: z.string(),
              database: z.string(),
              connectionUrl: z.string(),
              createdAt: z.string()
            })
          )
        })
      }
    },
    onRequest: verifyAuth([AuthMode.JWT]),
    handler: async (req) => {
      const result = await server.services.pamWebAccess.listSessions(req.permission);

      return result;
    }
  });
};
