/**
 * Generate Test JWT
 * Utility script to generate valid JWT tokens for local API testing.
 * Usage: node generate-test-jwt.js [userId] [orgId] [tokenVersionId]
 * You will need to fetch your ids from the db and secret from the .env
 */
const crypto = require('crypto');

// AUTH_SECRET from .env (dev default)
const AUTH_SECRET = 'wow';

// Default IDs from your local setup
// Get tokenVersionId from: SELECT id FROM auth_token_sessions WHERE user_id = '<userId>';
const DEFAULT_USER_ID = process.argv[2] || 'e3755189-10bd-47fa-8207-ffe9e560001f';
const DEFAULT_ORG_ID = process.argv[3] || '7080190c-c9e5-41c6-a525-6d54d328a347';
const DEFAULT_TOKEN_VERSION_ID = process.argv[4] || '029b82b8-9b85-49c1-a7a5-3f57f7162296';

function base64UrlEncode(str) {
  return Buffer.from(str)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function createJwt(payload, secret) {
  const header = { alg: 'HS256', typ: 'JWT' };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));

  const signatureInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signatureInput)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');

  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

// Create payload matching AuthModeJwtTokenPayload
const payload = {
  authTokenType: 'accessToken',
  authMethod: 'email',
  userId: DEFAULT_USER_ID,
  tokenVersionId: DEFAULT_TOKEN_VERSION_ID,  // Must exist in auth_token_sessions table
  accessVersion: 1,
  organizationId: DEFAULT_ORG_ID,
  iat: Math.floor(Date.now() / 1000),
  exp: Math.floor(Date.now() / 1000) + 86400  // 24 hours
};

const token = createJwt(payload, AUTH_SECRET);

console.log('='.repeat(70));
console.log('TEST TOKEN FOR SECRET EXPIRATION TESTING');
console.log('='.repeat(70));
console.log();
console.log('Token:');
console.log(token);
console.log();
console.log('Payload:');
console.log(JSON.stringify(payload, null, 2));
console.log();
console.log('Usage:');
console.log('1. Copy the token above');
console.log('2. Paste into @token variable in secret-expiration-tests.http');
console.log('3. Update projectId, environment values to match your setup');
console.log();
console.log('To get real IDs from your local setup:');
console.log('  1. Login to http://localhost:8080');
console.log('  2. Open browser DevTools > Network tab');
console.log('  3. Look for API calls to see projectId, orgId in requests');
console.log('  4. Or query DB: SELECT id FROM users; SELECT id FROM organization;');
console.log('='.repeat(70));