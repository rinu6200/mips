/**
 * Token verification has been moved to the backend
 * Frontend only sends tokens to backend for verification
 */

export async function verifyIdToken(idToken: string): Promise<any> {
  throw new Error('Token verification must be done on the backend. Use API_ENDPOINTS.CHECK_USER_STATUS instead.');
}

export function extractUserInfo(payload: any): { displayName: string; mail: string } {
  throw new Error('Token verification must be done on the backend.');
}
