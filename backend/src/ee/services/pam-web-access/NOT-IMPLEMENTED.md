# Not Implemented

Items deferred due to time constraints, with rationale.

---

## SCRAM Authentication at Gateway

**What:** Gateway-level credential injection (like Go CLI)

**Current behavior:** `pg.Client` handles SCRAM end-to-end through a TCP tunnel.

**Why not implemented:**

| Connection Type | Gateway Behavior |
|-----------------|------------------|
| CLI → Relay → Gateway (with PAM session headers) | `HandlePAMProxy()` → `PostgresProxy` with credential injection |
| Backend's `setupRelayServer()` → Relay → Gateway | Generic TCP tunnel (byte forwarding) |

The CLI sends PAM-specific metadata (session ID, resource type) that triggers `HandlePAMProxy()`. Our backend tunnel doesn't send that - it's just a raw TCP pipe.

**To implement:**
1. Implement the PAM protocol handshake that the Go CLI does
2. Or modify the gateway to recognize our connections

---

## Database Migrations

**What:** Persistent session storage in database instead of in-memory Map. This makes sessions ephemeral to the backend server.

**Current behavior:** Sessions stored in `activeWebSessions` Map, lost on server restart.

**Why not implemented:** Formulaic work. Prioritized full-stack prototype with documentation and implementation videos over persistence layer.

---

## Session Recordings

**What:** Query logging visible in the sessions UI.

**Current behavior:** Queries not logged. Recordings show as unavailable.

**Why not implemented:** Could implement Node.js-side, but since we plan to update the connection to use gateway-level SCRAM in a future iteration, duplicating logging logic across languages/codebases doesn't make sense. Gateway implementation will tap into existing `SessionLogger` infrastructure.

---

## Session Duration Enforcement

**What:** Auto-expire sessions after `duration` milliseconds.

**Current behavior:** `duration` passed to `pamAccountService.access()` but not enforced.

**Effort:** Low (30 min)

**To implement:**
1. Store `expiresAt` in session: `createdAt + duration`
2. Check in `executeQuery()`: `if (Date.now() > session.expiresAt) throw`
3. Optional: background cleanup routine

---

## SQL Access Control

**What:** Query-level restrictions (whitelisting, read-only mode, statement limits).

**Current behavior:** Any SQL is allowed.

**Effort:** High

**Why not implemented:** Not feasible without gateway protocol awareness. Go gateway's `PostgresProxy` intercepts queries; our TCP tunnel just forwards bytes.

---

## Auto-Cleanup on Disconnect

**What:** Clean up sessions when browser disconnects.

**Current behavior:** Sessions persist until explicit stop or server restart.

**Effort:** Low

**To implement:** WebSocket heartbeat or periodic sweep of stale sessions.
