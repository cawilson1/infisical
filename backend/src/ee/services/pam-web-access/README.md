# PAM Web Access Service

Browser-based Postgres access for PAM resources.

## Files

- `pam-web-access-service.ts` - Main service (startWebSession, executeQuery, stopWebSession, listSessions)
- `ARCHITECTURE.md` - Architecture diagrams comparing Node.js and Go CLI approaches

## API Endpoints

All endpoints require JWT authentication.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/pam/web-access/start` | Start a browser-based PAM session |
| POST | `/api/v1/pam/web-access/:sessionId/query` | Execute SQL query |
| POST | `/api/v1/pam/web-access/:sessionId/stop` | Stop session and cleanup |
| GET | `/api/v1/pam/web-access/sessions` | List active sessions |

## Architecture

```
Browser
    | HTTP (JWT auth)
    v
Backend Router (pam-web-access-router.ts)
    |
    v
PamWebAccessService
    |-- startWebSession()
    |       |-- pamAccountService.access() -> gets relay certs
    |       |-- decryptAccountCredentials() -> gets password from KMS
    |       |-- setupRelayServer() -> TCP tunnel on random port
    |       \-- Store session in memory (Map)
    |
    |-- executeQuery()
    |       |-- Get session from memory
    |       |-- pg.Client({ password from session })
    |       \-- client.query(sql) -> returns { columns, rows, rowCount }
    |
    \-- stopWebSession()
            |-- relayCleanup()
            \-- Remove from memory
    |
    v
Relay -> Gateway -> Postgres (SCRAM-SHA-256 auth)
```

## Security

- Password is decrypted server-side from PAM-stored encrypted credentials
- Password is never sent from the browser
- Sessions are stored in memory with user ownership verification
- All queries are executed through the authenticated tunnel
