# PAM Web Access - Architecture Comparison

## My Setup (Node.js/TypeScript)

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              BROWSER                                             │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │  PamWebAccessPage.tsx                                                    │    │
│  │  - Start Session button                                                  │    │
│  │  - SQL textarea                                                          │    │
│  │  - Run SQL button                                                        │    │
│  │  - JSON result display                                                   │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                      │                                           │
│                                      │ HTTP + JWT                                │
│                                      ▼                                           │
└─────────────────────────────────────────────────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           BACKEND (Node.js)                                      │
│                                                                                  │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │  pam-web-access-router.ts:11-47                                          │   │
│  │  POST /api/v1/pam/web-access/start                                       │   │
│  │  - Validates JWT (verifyAuth)                                            │   │
│  │  - Receives: accountPath, projectId                                      │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                      │                                           │
│                                      ▼                                           │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │  pam-web-access-service.ts:66-143  (startWebSession)                     │   │
│  │                                                                           │   │
│  │  1. pamAccountService.access() ─────────────────────────────────────┐    │   │
│  │     → Gets relay/gateway certs + account info                       │    │   │
│  │                                                                      │    │   │
│  │  2. decryptAccountCredentials() ◄───────────────────────────────────┘    │   │
│  │     pam-account-fns.ts:27-46                                             │   │
│  │     → Decrypts password from PAM account (KMS)                           │   │
│  │                                                                           │   │
│  │  3. setupRelayServer()                                                   │   │
│  │     gateway-v2.ts:135-244                                                │   │
│  │     → Creates local TCP server on random port                            │   │
│  │     → On connection: TLS to relay → mTLS to gateway                      │   │
│  │                                                                           │   │
│  │  4. Store session in memory (Map)                                        │   │
│  │     { sessionId, username, password, database, relayPort }               │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                                                                  │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │  pam-web-access-service.ts:150-186  (executeQuery)                       │   │
│  │                                                                           │   │
│  │  1. Get session from memory                                              │   │
│  │  2. new pg.Client({ connectionString })  ◄── password from session       │   │
│  │  3. client.connect() ──────────────────────────────────────┐             │   │
│  │                                                             │             │   │
│  │         ┌───────────────────────────────────────────────────┘             │   │
│  │         │  SCRAM-SHA-256 happens here                                    │   │
│  │         │  (pg lib ↔ Postgres through tunnel)                            │   │
│  │         ▼                                                                 │   │
│  │  4. client.query(sql)                                                    │   │
│  │  5. Return { columns, rows, rowCount }                                   │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                      │                                           │
│                          setupRelayServer (TCP)                                  │
│                          localhost:{randomPort}                                  │
│                                      │                                           │
└──────────────────────────────────────┼──────────────────────────────────────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                              RELAY SERVER                                         │
│                         (TLS tunnel - just forwards bytes)                        │
└──────────────────────────────────────┬───────────────────────────────────────────┘
                                       │ mTLS
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                              GATEWAY                                              │
│                      (TCP proxy - just forwards bytes)                            │
│                      Does NOT intercept Postgres protocol                         │
└──────────────────────────────────────┬───────────────────────────────────────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                              POSTGRES                                             │
│                         Authenticates pg.Client                                   │
│                         using SCRAM-SHA-256                                       │
└──────────────────────────────────────────────────────────────────────────────────┘
```

---

## Go CLI Setup

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           USER TERMINAL                                          │
│                                                                                  │
│  $ infisical pam db access-account pamaccount --project-id xxx                  │
│                                                                                  │
│  CLI starts local proxy on localhost:5432                                       │
│  User connects with: psql -h localhost -p 5432 -U pamuser mydb                  │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
                                       │
                          Local Postgres connection
                          (no password needed from user)
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              CLI (Go)                                            │
│                                                                                  │
│  Starts local TCP listener on localhost:5432                                    │
│  Accepts connection from psql/pgAdmin                                           │
│                                                                                  │
└─────────────────────────────────────────────────────────────────────────────────┘
                                       │
                                       │ TLS to relay, mTLS to gateway
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              RELAY SERVER                                        │
│                         (TLS tunnel - forwards bytes)                            │
└─────────────────────────────────────────────────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              GATEWAY (Go)                                        │
│                                                                                  │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │  pam-proxy.go:89-246  (HandlePAMProxy)                                   │   │
│  │                                                                           │   │
│  │  1. credentials := CredentialsManager.GetPAMSessionCredentials()         │   │
│  │     → Fetches username, password, database from backend API              │   │
│  │                                                                           │   │
│  │  2. Creates PostgresProxyConfig with InjectPassword                      │   │
│  │     lines 174-183                                                         │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                      │                                           │
│                                      ▼                                           │
│  ┌──────────────────────────────────────────────────────────────────────────┐   │
│  │  postgres.go  (PostgresProxy)                                            │   │
│  │                                                                           │   │
│  │  DOWNSTREAM (to psql/pgAdmin):                                           │   │
│  │  ┌────────────────────────────────────────────────────────────────────┐  │   │
│  │  │  handleStartup() lines 190-264                                     │  │   │
│  │  │  - Receives StartupMessage from client                             │  │   │
│  │  │  - Rewrites user/database with injected creds (line 237-238)       │  │   │
│  │  │  - Forwards to real Postgres                                       │  │   │
│  │  └────────────────────────────────────────────────────────────────────┘  │   │
│  │                                                                           │   │
│  │  AUTH TERMINATION:                                                       │   │
│  │  ┌────────────────────────────────────────────────────────────────────┐  │   │
│  │  │  handleAuthentication() lines 266-345                              │  │   │
│  │  │  - Receives auth challenge FROM POSTGRES                           │  │   │
│  │  │  - Routes to appropriate handler:                                  │  │   │
│  │  │                                                                    │  │   │
│  │  │  handleSASLAuthenticationAsProxy() lines 373-510                   │  │   │
│  │  │  - Generates client nonce                                          │  │   │
│  │  │  - Sends SASLInitialResponse to Postgres                           │  │   │
│  │  │  - Receives server challenge                                       │  │   │
│  │  │  - Computes SCRAM proof using InjectPassword                       │  │   │
│  │  │  - Sends SASLResponse                                              │  │   │
│  │  │  - Verifies server signature                                       │  │   │
│  │  │  - Sends AuthenticationOk to CLIENT (line 494-499)                 │  │   │
│  │  │    ▲                                                               │  │   │
│  │  │    └── Client NEVER participates in auth!                          │  │   │
│  │  │                                                                    │  │   │
│  │  │  handleCleartextPasswordAsProxy() lines 569-611                    │  │   │
│  │  │  handleMD5PasswordAsProxy() lines 613-669                          │  │   │
│  │  └────────────────────────────────────────────────────────────────────┘  │   │
│  │                                                                           │   │
│  │  POST-AUTH (bidirectional pipe):                                         │   │
│  │  ┌────────────────────────────────────────────────────────────────────┐  │   │
│  │  │  proxyClientToServer() lines 671-688                               │  │   │
│  │  │  proxyServerToClient() lines 690-707                               │  │   │
│  │  │  - Forwards SQL queries/responses                                  │  │   │
│  │  │  - Logs queries for audit (trackClientMessage/trackServerMessage)  │  │   │
│  │  └────────────────────────────────────────────────────────────────────┘  │   │
│  └──────────────────────────────────────────────────────────────────────────┘   │
│                                      │                                           │
└──────────────────────────────────────┼──────────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              POSTGRES                                            │
│                   Authenticates with GATEWAY (not client)                        │
│                   using SCRAM-SHA-256                                            │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## Key Differences

| Aspect | My Setup | Go CLI |
|--------|-----------|--------|
| **Where auth happens** | `pg.Client` ↔ Postgres (through tunnel) | Gateway ↔ Postgres (proxy terminates) |
| **Client needs password?** | No (backend decrypts) | No (gateway injects) |
| **SCRAM implementation** | `pg` library handles it | Custom Go implementation |
| **Gateway role** | TCP tunnel (byte forwarding) | Postgres protocol proxy |
| **Code complexity** | ~200 lines | ~900+ lines (postgres.go alone) |

---

## My Code References

| File | Lines | Purpose |
|------|-------|---------|
| `pam-web-access-router.ts` | 11-47 | `/start` endpoint |
| `pam-web-access-service.ts` | 66-143 | `startWebSession()` |
| `pam-web-access-service.ts` | 97-103 | Decrypt credentials |
| `pam-web-access-service.ts` | 150-186 | `executeQuery()` |
| `pam-account-fns.ts` | 27-46 | `decryptAccountCredentials()` |
| `gateway-v2.ts` | 135-244 | `setupRelayServer()` |

## Go CLI Code References

| File | Lines | Purpose |
|------|-------|---------|
| `pam-proxy.go` | 89-246 | `HandlePAMProxy()` |
| `postgres.go` | 24-33 | `PostgresProxyConfig` |
| `postgres.go` | 190-264 | `handleStartup()` |
| `postgres.go` | 266-345 | `handleAuthentication()` |
| `postgres.go` | 373-510 | `handleSASLAuthenticationAsProxy()` |
