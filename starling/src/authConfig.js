// Internal Entra ID Configuration (Existing users)
export const msalConfig = {
  auth: {
    clientId: process.env.NEXT_PUBLIC_AZURE_CLIENT_ID || '',
    authority: `https://login.microsoftonline.com/${process.env.NEXT_PUBLIC_AZURE_TENANT_ID}`,
    redirectUri: process.env.NEXT_PUBLIC_REDIRECT_URL || "http://localhost:3000",
  },
  cache: {
    cacheLocation: "localStorage",
    storeAuthStateInCookie: false,
  }
};

// External Entra ID Configuration (External users)
export const externalMsalConfig = {
  auth: {
    clientId: process.env.NEXT_PUBLIC_EXTERNAL_AZURE_CLIENT_ID || '',
    authority: `https://login.microsoftonline.com/${process.env.NEXT_PUBLIC_EXTERNAL_AZURE_TENANT_ID}`,
    redirectUri: process.env.NEXT_PUBLIC_REDIRECT_URL || "http://localhost:3000",
  },
  cache: {
    cacheLocation: "localStorage",
    storeAuthStateInCookie: false,
  }
};

export const tenantConfig = {
  tenantId: process.env.NEXT_PUBLIC_AZURE_TENANT_ID || '',
  authority: `https://login.microsoftonline.com/${process.env.NEXT_PUBLIC_AZURE_TENANT_ID}`
};

export const externalTenantConfig = {
  tenantId: process.env.NEXT_PUBLIC_EXTERNAL_AZURE_TENANT_ID || '',
  authority: `https://login.microsoftonline.com/${process.env.NEXT_PUBLIC_EXTERNAL_AZURE_TENANT_ID}`
};

export const loginRequest = {
  scopes: [
    "User.Read",
    "openid", 
    "profile",
    "email"
  ]
};

export const graphScopes = {
  userManagement: [
    "User.Read.All",
    "User.Invite.All"
  ],
  groupManagement: [
    "GroupMember.ReadWrite.All"
  ]
};

// CIAM (External ID) tenant. This is the tenant users sign into AND the tenant
// that owns the PPA API, so PPA tokens must be requested with this client.
export const ciamMsalConfig = {
  auth: {
    clientId: process.env.NEXT_PUBLIC_CIAM_CLIENT_ID || '',
    authority: `https://${process.env.NEXT_PUBLIC_CIAM_TENANT_NAME}.ciamlogin.com/${process.env.NEXT_PUBLIC_CIAM_TENANT_ID}`,
    knownAuthorities: [`${process.env.NEXT_PUBLIC_CIAM_TENANT_NAME}.ciamlogin.com`],
    // Dedicated SPA URI — do not reuse /login/callback (Web / implicit login).
    redirectUri: `${(process.env.NEXT_PUBLIC_REDIRECT_URL || "http://localhost:3000").replace(/\/+$/, "")}/auth/ppa`,
  },
  cache: {
    cacheLocation: "sessionStorage",
    storeAuthStateInCookie: false,
  }
};

// PPA API Scope
export const ipdbApiRequest = {
  scopes: [
    "api://d918d689-19d8-4cbc-91d3-3d574fcf5fcd/access_as_user",
    "offline_access",
  ]
};
