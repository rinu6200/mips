export const SECURITY_POLICY = {
  RATE_LIMITING: {
    MAX_REQUESTS: 100,
    WINDOW_MS: 15 * 60 * 1000, // 15 minutes
    MAX_REQUESTS_PER_MINUTE: 10
  },
  
  TOKEN_VALIDATION: {
    REQUIRED_SCOPES: ['User.Read', 'openid', 'profile', 'email'],
    MAX_TOKEN_AGE_MS: 60 * 60 * 1000, // 1 hour
    ALLOWED_ISSUERS: ['https://login.microsoftonline.com/']
  },
  
  INPUT_VALIDATION: {
    MAX_EMAIL_LENGTH: 320,
    MAX_NAME_LENGTH: 256,
    EMAIL_REGEX: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  },
  
  API_PERMISSIONS: {
    REQUIRED: [
      'User.Read.All',
      'User.Invite.All', 
      'GroupMember.ReadWrite.All'
    ],
    FORBIDDEN: [      'Directory.ReadWrite.All',
      'User.ReadWrite.All'
    ]
  }
} as const;