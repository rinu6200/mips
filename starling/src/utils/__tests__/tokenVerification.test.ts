import { verifyIdToken, extractUserInfo } from '../tokenVerification';

describe('tokenVerification utils', () => {
  it('throws an error indicating token verification has moved to the backend', async () => {
    await expect(verifyIdToken('token-123')).rejects.toThrow(
      'Token verification must be done on the backend. Use API_ENDPOINTS.CHECK_USER_STATUS instead.'
    );
  });

  it('throws an error on extractUserInfo', () => {
    expect(() => extractUserInfo({})).toThrow(
      'Token verification must be done on the backend.'
    );
  });
});

