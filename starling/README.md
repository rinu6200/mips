# MIPS Starling Portal

Modern web application with Next.js frontend and Python FastAPI backend for user management and access control with server-side rendering (SSR) authentication and dual authentication support (Microsoft + Google).

## Architecture

- **Frontend**: Next.js 15 + React 19 + TypeScript with SSR
- **Backend**: Python 3.11 + FastAPI
- **Authentication**: 
  - Microsoft Entra ID (Azure AD) with MSAL
  - Google OAuth 2.0
  - Server-Side Session Management with HTTP-only cookies
  - Automatic user creation in Entra ID
- **API**: Microsoft Graph
- **Deployment**: 
  - Frontend: AWS Amplify Gen 2 (with SSR support)
  - Backend: AWS Elastic Beanstalk

## Production URLs

- **Frontend**: https://dev.starling.mips.com
- **Backend API**: https://api.dev.starling.mips.com
- **API Docs**: https://api.dev.starling.mips.com/docs

## Security Architecture

This application uses a **two-layer authentication system** with dual login providers for maximum security and flexibility:

### Authentication Providers

#### Microsoft Entra ID (Azure AD)
- Primary authentication for MIPS domain users (@mips.com)
- Integrated with Microsoft Graph API
- Automatic group membership management
- Display name from Azure AD profile

#### Google OAuth 2.0
- Alternative authentication for external users
- Support for personal and enterprise Google accounts
- Display name from Google profile
- No group assignment (external users only)

### Layer 1: Server-Side Authentication (SSR)
- **Middleware** (`middleware.ts`) - Intercepts all requests before rendering
- **Session Verification** (`auth-server.ts`) - Validates HTTP-only cookies on server
- **Customer View** - Server-side session and access checks forward `user_session` together with both `impersonation_session` and `impersonate` when present, so the backend resolves the customer's identity and groups. The original login cookie is still required.
- **Feature Checks** - Middleware checks flags per request; decisions are not shared between admin and customer sessions.
- **Protected Code** - Component code only sent to authenticated users
- **Benefit**: Prevents unauthorized users from accessing protected UI code

### Layer 2: Client-Side Authentication (MSAL/Google)
- **Dual Login Flow** - Handles both Microsoft and Google authentication
- **Token Management** - Manages access tokens and refresh
- **User Context** - Provides user information to React components. When a backend session exists, its identity, profile and groups are authoritative, including impersonation status. MSAL is used only when no backend session exists.
- **Benefit**: Seamless integration with identity platforms

### Impersonation Audit Logs
- Super admins can combine case-insensitive partial CAE and customer email searches. Other admins remain restricted to their own sessions.
- The list requests up to 20 matching sessions per page, newest first, rather than grouping a page of individual events. **Load more** appends older sessions; **Refresh** starts again at the newest session without reloading the browser.
- Each session includes a server-side summary calculated from its complete timeline, so duration and counts do not depend on loading more sessions. The drawer follows timeline cursors as well.
- Sessions without a recorded exit show **No exit recorded**, not an inferred duration or an assertion that the session is still active. Historical missing exit events cannot be reconstructed.
- Routine admin-permission probes are excluded from the displayed audit trail. Genuine denied access and blocked changes have separate, human-readable descriptions; raw API paths remain stored in the audit records.
- Account settings are read-only during Customer View, including notification preferences and token management. The backend also rejects profile updates.

### Automatic User Provisioning
- **Entra ID Sync** - Automatically creates users in Entra ID on first login
- **Guest Users** - External users (Google, non-MIPS domains) created as guest users
- **Display Names** - Preserves full display names (e.g., "Sidharrth Gandhi" instead of "sgandhi")
- **Session Refresh** - Instant UI updates without page reload

## Prerequisites

- **Node.js** 18+
- **Python** 3.11 (recommended for compatibility with AWS Elastic Beanstalk)
- **AWS CLI** (for deployment)
- **EB CLI** (for backend deployment)
- **Amplify CLI** Gen 2 (for frontend deployment): `npm install -g @aws-amplify/backend-cli`
- **Azure AD application** with credentials
- **Google OAuth application** with credentials

### Azure AD Setup

1. Go to Azure Portal → Entra ID → App Registrations
2. Create or select your app
3. Note down:
   - Tenant ID
   - Client ID
   - Create a Client Secret
4. Add API Permissions:
   - `User.Read` (Delegated)
   - `User.ReadWrite.All` (Application) - For user creation
   - `User.Invite.All` (Application) - For guest invitations
   - `GroupMember.Read.All` (Application) - For group management
5. Grant admin consent for all permissions

### Google OAuth Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select existing
3. Enable Google+ API
4. Go to Credentials → Create Credentials → OAuth 2.0 Client ID
5. Application type: Web application
6. Add authorized redirect URIs:
   - `http://localhost:3000/api/auth/google/callback` (development)
   - `https://dev.starling.mips.com/api/auth/google/callback` (production)
7. Note down Client ID and Client Secret

## Local Development Setup

### 1. Install Dependencies

#### Frontend

```bash
# Install Node.js dependencies
npm install
```

#### Backend (with Python Virtual Environment)

**Important:** Use Python 3.11 for compatibility with AWS Elastic Beanstalk.

```bash
# Verify Python version
python3 --version  # Should be Python 3.11.x

# If you don't have Python 3.11, install it:
# macOS: brew install python@3.11
# Ubuntu: sudo apt install python3.11 python3.11-venv
# Windows: Download from python.org

# Navigate to backend directory
cd backend

# Create virtual environment
python3.11 -m venv venv

# Activate virtual environment
# macOS/Linux:
source venv/bin/activate

# Windows:
# venv\Scripts\activate

# Verify you're in the venv (should show path to venv)
which python

# Install dependencies
pip install --upgrade pip
pip install -r requirements.txt

# ⚠️ macOS ONLY: Install SSL Certificates
# This fixes "SSL: CERTIFICATE_VERIFY_FAILED" errors
# Required for token verification with Microsoft endpoints
/Applications/Python\ 3.11/Install\ Certificates.command

# Install EB CLI in the virtual environment (optional, for deployment)
pip install awsebcli

# Return to project root
cd ..
```

**Note:** Always activate the virtual environment before working on the backend:
```bash
cd backend
source venv/bin/activate  # macOS/Linux
# or
venv\Scripts\activate     # Windows
```

### 2. Configure Environment Variables

#### Frontend `.env.local` (root directory)

```env
# Azure AD Configuration
NEXT_PUBLIC_AZURE_TENANT_ID=your-tenant-id
NEXT_PUBLIC_AZURE_CLIENT_ID=your-client-id
NEXT_PUBLIC_REDIRECT_URL=http://localhost:3000

# Google OAuth Configuration
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-google-client-id

# Backend API URL (for local development)
NEXT_PUBLIC_API_URL=http://localhost:8080

# Group Access Control
NEXT_PUBLIC_MIPS_USER_GROUP_ID=your-mips-group-id

# Datadog RUM
NEXT_PUBLIC_DATADOG_APPLICATION_ID=your-datadog-application-id
NEXT_PUBLIC_DATADOG_CLIENT_TOKEN=your-datadog-client-token
NEXT_PUBLIC_DATADOG_SERVICE=starling-web
NEXT_PUBLIC_DATADOG_SESSION_REPLAY_SAMPLE_RATE=20
NEXT_PUBLIC_DATADOG_ENABLE_SESSION_REPLAY=false
# Optional comma-separated list. Example: http://localhost:8080,https://api.dev.starling.mips.com
NEXT_PUBLIC_DATADOG_ALLOWED_TRACING_URLS=
# FNO License Page URL (UAT URL For now)
NEXT_PUBLIC_FNO_LICENSE_URL=https://atlasportal-uat.flexnetoperations.com/flexnet/operationsportal/activatables_VIEW.do
# Artifactory base URL for downloads
NEXT_PUBLIC_ARTIFACTORY_BASE_URL=https://atlasportal.jfrog.io/artifactory
```

#### Backend `backend/.env.local` (recommended) or `backend/.env`

**Important:** Backend looks for `.env.local` first, then falls back to `.env`

```env
# Azure AD Configuration
NEXT_PUBLIC_AZURE_TENANT_ID=your-tenant-id
NEXT_PUBLIC_AZURE_CLIENT_ID=your-client-id
AZURE_CLIENT_SECRET=your-client-secret

# Google OAuth Configuration
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret

# Frontend URL (for CORS and OAuth redirects)
FRONTEND_URL=http://localhost:3000
NEXT_PUBLIC_REDIRECT_URL=http://localhost:3000

# Environment
ENVIRONMENT=development

# Server Port
PORT=8080

# Group IDs
MIPS_USER_GROUP_ID=your-group-id
GROUP_DEFAULT=your-group-id
BASE_GROUP_ID=your-group-id
GROUP_MIPS_COM=your-mips-group-id
```

### 3. Run Locally

#### For Development (Hot Reload)

```bash
# Terminal 1 - Backend (Python FastAPI)
cd backend
source venv/bin/activate  # Activate virtual environment (macOS/Linux)
# or: venv\Scripts\activate  # Windows
python application.py
# Backend runs on http://localhost:8080 or http://0.0.0.0:8080

# Terminal 2 - Frontend (Next.js Dev Mode)
npm run dev
# Frontend runs on http://localhost:3000
```

**Important:** Backend runs on port **8080** (not 8000). The frontend proxies `/api/*` requests to `http://localhost:8080/api/*` for same-origin cookies.

#### For Testing SSR Authentication (Production Mode)

**Important:** SSR authentication must be tested with production build!

```bash
# Terminal 1 - Backend (same as above)
cd backend
source venv/bin/activate
python application.py

# Terminal 2 - Frontend (Production Build)
npm run build
npm start
# Frontend runs on http://localhost:3000 (SSR mode)
```

**Why use production build for testing?**
- `npm run dev` - Client-side only, middleware may not work correctly
- `npm start` - Server-side rendering enabled, full SSR authentication

### 4. Access Local Application

- **Frontend**: http://localhost:3000
- **Backend API**: http://localhost:8080
- **API Docs**: http://localhost:8080/docs
- **Health Check**: http://localhost:8080/health

## Project Structure

```
starling/
├── middleware.ts          # 🆕 SSR auth middleware (root level!)
├── next.config.ts         # 🆕 Updated for SSR (output: 'standalone')
├── src/
│   ├── app/
│   │   ├── login/
│   │   │   └── page.tsx           # 🆕 Login page with session creation
│   │   ├── customerportal/
│   │   │   ├── page.tsx           # 🆕 Server Component (SSR auth check)
│   │   │   └── CustomerPortalClient.tsx  # 🆕 Client wrapper
│   │   ├── configurator/
│   │   │   ├── page.tsx           # 🆕 Server Component (SSR auth check)
│   │   │   ├── ConfiguratorClient.tsx    # 🆕 Client wrapper
│   │   │   └── [configFormName]/
│   │   │       ├── page.tsx       # 🆕 Dynamic route with SSR
│   │   │       └── ConfigFormClient.tsx  # 🆕 Client wrapper
│   │   └── unauthorized/
│   │       └── page.tsx           # 🆕 Access denied page
│   ├── components/
│   │   ├── CustomerPortal.tsx     # Existing (updated to accept session prop)
│   │   └── formConfigurator/
│   │       └── FormRenderer.tsx   # Existing
│   ├── config/
│   │   └── api.ts                 # API endpoints configuration
│   ├── hooks/
│   │   ├── useAuth.ts             # Client-side auth hook
│   │   └── useUserManagement.ts   # User management
│   ├── lib/
│   │   └── auth-server.ts         # 🆕 Server-side session verification
│   └── utils/
├── backend/
│   ├── config/
│   │   └── settings.py            # Backend settings
│   ├── routes/
│   │   └── session.py             # 🆕 Session management with HTTP-only cookies
│   ├── utils/
│   │   ├── token_verification.py  # JWT verification
│   │   └── logger.py              # Logging utilities
│   ├── middleware/                # FastAPI middleware
│   ├── application.py             # 🆕 Updated with dotenv loading
│   ├── main.py                    # FastAPI app
│   ├── requirements.txt           # Python dependencies
│   ├── Procfile                   # EB process configuration
│   ├── .env.local                 # 🆕 Local environment variables
│   └── .ebextensions/             # EB configuration
│       ├── nginx.config           # Nginx proxy configuration
│       └── python.config          # Python environment settings
├── public/                        # Static assets
├── .gitignore                     # Git ignore rules
└── package.json                   # Node.js dependencies
```

## API Endpoints

### Health & Status
- `GET /health` - Health check
- `GET /api/health` - API health check

### Authentication & Session (HTTP-only Cookie Based)
- `POST /api/auth/session` - Create session with ID token (sets HTTP-only cookies)
- `GET /api/auth/session` - Check session status (verifies cookies)
- `DELETE /api/auth/session` - Destroy session (logout, clears cookies)

### Google OAuth
- `GET /api/auth/google/login` - Initiate Google OAuth flow
- `GET /api/auth/google/callback` - Handle Google OAuth callback
- `POST /api/auth/google/verify` - Verify Google ID token (client-side flow)

### User Management
- `POST /api/onboard` - User onboarding (Microsoft users only)
- `POST /api/check-access` - Check user access
- `POST /api/check-user-status` - Check user status

## Features

### Dual Authentication
- **Microsoft Login**: Click "Sign In with Microsoft" → MSAL popup → Creates session
- **Google Login**: Click "Sign In with Google" → Google OAuth → Creates session
- Both methods create HTTP-only session cookies with user email and display name
- Display names shown immediately (e.g., "Welcome, Sidharrth Gandhi!")

### Automatic User Creation in Entra ID
- First-time users automatically created in Entra ID as guest users
- Preserves email address and full display name
- Works for both Microsoft and Google authentication
- Non-blocking: Login succeeds even if Entra ID sync fails

### Session Management
- Session data stored in HTTP-only cookies (cannot be accessed by JavaScript)
- Base64-encoded JSON containing: `{email, displayName, groups, created, expiresAt}`
- 1-hour expiration
- Instant session refresh after onboarding (no page reload needed)

### Group-Based Access Control
- MIPS domain users (@mips.com) automatically assigned to MIPS group
- Group membership checked server-side for protected features
- Configurator access restricted to users in MIPS group
- Google users have no group assignment (guest access only)

## Testing SSR Authentication Locally

### Test 1: Verify SSR Protection

```bash
# 1. Build and run production mode
npm run build
npm start

# 2. Open INCOGNITO window
# Navigate to: http://localhost:3000/customerportal

# Expected Results:
✅ Immediate redirect to /login (server-side, not client-side)
✅ In DevTools → Network: See 307 redirect response
✅ In DevTools → Sources: CustomerPortal code NOT present
```

### Test 2: Verify Protected Code

```bash
# In incognito window (not logged in)
# Open DevTools → Sources tab
# Search for "CustomerPortal" across all files

# Expected:
✅ CustomerPortal component code NOT found
✅ Only login page code visible
```

### Test 3: Authenticated Access (Microsoft)

```bash
# 1. Close incognito, use normal browser
# 2. Navigate to: http://localhost:3000/customerportal
# 3. Click "Sign In with Microsoft"
# 4. After login, should redirect to customer portal

# Expected:
✅ "Creating Session" loading screen appears briefly
✅ Customer portal loads successfully
✅ Welcome message shows full name (e.g., "Welcome back, Sidharrth!")
✅ In DevTools → Application → Cookies: See user_session cookie (HttpOnly)
✅ In DevTools → Sources: NOW CustomerPortal code IS present
```

### Test 4: Google Authentication

```bash
# 1. Navigate to: http://localhost:3000/login
# 2. Click "Sign In with Google"
# 3. Select Google account
# 4. After login, should redirect to customer portal

# Expected:
✅ Redirects to Google OAuth consent screen
✅ After consent, redirects back to customer portal
✅ Welcome message shows Google display name
✅ Session cookie created
✅ User created in Entra ID as guest (check backend logs)
```

### Test 5: Display Name Verification

```bash
# Check backend logs after login:
# Expected log entries:

# For Microsoft users:
✅ "DisplayName from user_info: 'Sidharrth Gandhi'"
✅ "Creating session token with displayName: Sidharrth Gandhi"
✅ "Creating new user in Entra ID: sgandhi@mips.com (Sidharrth Gandhi)"

# For Google users:
✅ "Google user displayName: Sidharrth Gandhi"
✅ "Creating Google user in Entra ID: sidharrthgandhi2001@gmail.com (Sidharrth Gandhi)"
✅ "✅ Successfully created user in Entra ID"

# Frontend should show:
✅ "Welcome back, Sidharrth Gandhi!" (not "Welcome back, sgandhi!")
```

### Test 6: Backend Session Verification

```bash
# Test backend directly
curl -X POST http://localhost:8080/api/auth/session \
  -H "Content-Type: application/json" \
  -d '{"idToken": "test"}' \
  -v

# Expected: 500 or 401 (confirms endpoint is working)
```

## AWS Deployment

### Backend Deployment (Elastic Beanstalk)

#### First Time Setup

```bash
cd backend

# Activate virtual environment
source venv/bin/activate  # macOS/Linux
# or: venv\Scripts\activate  # Windows

# Install EB CLI (if not already installed in venv)
pip install awsebcli

# Initialize EB (only needed once)
eb init -p python-3.11 starling-backend --region us-east-1

# Create environment (only needed once)
eb create starling-backend-dev

# Set environment variables
eb setenv \
  NEXT_PUBLIC_AZURE_TENANT_ID=your-tenant-id \
  NEXT_PUBLIC_AZURE_CLIENT_ID=your-client-id \
  AZURE_CLIENT_SECRET=your-client-secret \
  GOOGLE_CLIENT_ID=your-google-client-id \
  GOOGLE_CLIENT_SECRET=your-google-client-secret \
  FRONTEND_URL=https://dev.starling.mips.com \
  ENVIRONMENT=production \
  PORT=8080 \
  MIPS_USER_GROUP_ID=your-group-id \
  GROUP_DEFAULT=your-group-id \
  GROUP_MIPS_COM=your-mips-group-id \
  BASE_GROUP_ID=your-group-id
```

#### Deploying Updates

```bash
cd backend

# Activate virtual environment
source venv/bin/activate  # macOS/Linux
# or: venv\Scripts\activate  # Windows

# Deploy latest changes
eb deploy

# Monitor deployment
eb status

# View logs
eb logs

# Stream logs in real-time
eb logs --stream
```

#### EB Configuration Files

The backend uses these configuration files:

- **`Procfile`**: Defines how to start the application
  ```
  web: uvicorn application:app --host 0.0.0.0 --port 8080
  ```

- **`.ebextensions/nginx.config`**: Configures Nginx reverse proxy to port 8080
- **`.ebextensions/python.config`**: Sets Python environment and health checks

### Frontend Deployment (AWS Amplify Gen 2 with SSR)

#### Important Changes for Gen 2

**Your `next.config.ts` must have:**
```typescript
const nextConfig: NextConfig = {
  output: 'standalone',  // ✅ Required for SSR (NOT 'export')
  // Remove: trailingSlash, images.unoptimized
};
```

#### First Time Setup

```bash
# Install Amplify Gen 2 CLI
npm install -g @aws-amplify/backend-cli

# Verify installation
npx ampx sandbox --help

# Initialize Amplify Gen 2 (only needed once)
npx ampx init
```

#### Deploying Updates

**Option A: Manual Deployment**

```bash
# Build with production API URL
export NEXT_PUBLIC_API_URL=https://api.dev.starling.mips.com
npm run build

# Deploy to Amplify Gen 2
npx ampx pipeline-deploy --branch main
```

**Option B: CI/CD with Git (Recommended)**

1. In Amplify Console, create a **new Gen 2 app**
2. Connect your GitHub/GitLab repository
3. Amplify auto-detects Next.js SSR configuration
4. Set environment variables in Amplify Console
5. Push to main branch → automatic deployment

#### Environment Variables in Amplify Console

Set these in Amplify Console → App Settings → Environment Variables:

```
NEXT_PUBLIC_AZURE_TENANT_ID=your-tenant-id
NEXT_PUBLIC_AZURE_CLIENT_ID=your-client-id
NEXT_PUBLIC_REDIRECT_URL=https://dev.starling.mips.com
NEXT_PUBLIC_API_URL=https://api.dev.starling.mips.com
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-google-client-id
NEXT_PUBLIC_MIPS_USER_GROUP_ID=your-mips-group-id
NEXT_PUBLIC_DATADOG_APPLICATION_ID=your-datadog-application-id
NEXT_PUBLIC_DATADOG_CLIENT_TOKEN=your-datadog-client-token
NEXT_PUBLIC_DATADOG_SERVICE=starling-web
NEXT_PUBLIC_DATADOG_SESSION_REPLAY_SAMPLE_RATE=20
NEXT_PUBLIC_DATADOG_ENABLE_SESSION_REPLAY=true
NEXT_PUBLIC_DATADOG_ALLOWED_TRACING_URLS=https://api.dev.starling.mips.com
```

#### amplify.yml Build Configuration

Create `amplify.yml` in project root:

```yaml
version: 1
applications:
  - appRoot: .
    frontend:
      phases:
        preBuild:
          commands:
            - npm ci
        build:
          commands:
            - npm run build
      artifacts:
        baseDirectory: .next
        files:
          - '**/*'
      cache:
        paths:
          - node_modules/**/*
          - .next/cache/**/*
```

## Custom Domain Setup

### Backend (api.dev.starling.mips.com)

1. In Elastic Beanstalk Console:
   - Go to your environment → Configuration → Load balancer
   - Add HTTPS listener with ACM certificate
2. In Route 53:
   - Create CNAME: `api.dev.starling.mips.com` → EB environment URL

### Frontend (dev.starling.mips.com)

1. In Amplify Console:
   - Go to Domain management
   - Add custom domain: `dev.starling.mips.com`
   - Amplify automatically provisions SSL certificate

## Git Best Practices

### What to Commit

```bash
✅ src/
✅ backend/
✅ middleware.ts           # 🆕 SSR middleware
✅ next.config.ts          # 🆕 Updated for SSR
✅ amplify.yml             # 🆕 Amplify Gen 2 config
✅ public/
✅ package.json
✅ package-lock.json
✅ tsconfig.json
✅ .gitignore
✅ README.md
```

### What NOT to Commit

Add to `.gitignore`:

```
# Dependencies
node_modules/
backend/__pycache__/
backend/*.pyc
backend/venv/          # Python virtual environment
backend/.venv/         # Alternative venv name

# Environment files
.env
.env.local
.env.production
backend/.env
backend/.env.local     # 🆕 Backend environment variables

# Build outputs
.next/
out/
build/
dist/

# AWS deployment artifacts
amplify/               # 🆕 Amplify Gen 2 artifacts
.amplify/
.elasticbeanstalk/
*.zip

# IDE
.vscode/
.idea/
*.swp
.DS_Store
```

## Troubleshooting

### Backend Issues

```bash
# Make sure virtual environment is activated
cd backend
source venv/bin/activate  # macOS/Linux
# or: venv\Scripts\activate  # Windows

# Check if environment variables are loaded
python -c "from config.settings import settings; print('CLIENT_ID:', settings.NEXT_PUBLIC_AZURE_CLIENT_ID)"

# Check EB environment status
eb status

# View recent logs
eb logs

# SSH into instance for debugging
eb ssh

# Check environment variables in EB
eb printenv
```

### Frontend Issues

```bash
# Verify SSR is enabled in next.config.ts
grep "output" next.config.ts
# Should show: output: 'standalone'

# Check Amplify deployment status
npx ampx status

# Test build locally
npm run build
npm start

# View build logs in Amplify Console
# Console → Your App → Deployments
```

### Common Issues

1. **Infinite redirect loop on login**
   - **Cause**: Session cookie not being created after MSAL login
   - **Fix**: Login page must call `/api/auth/session` before redirecting

2. **Backend 500 error on session creation**
   - **Cause**: Environment variables not loaded in backend
   - **Fix**: Ensure `backend/.env.local` exists and `load_dotenv()` is called in `application.py`

3. **Protected pages load without authentication**
   - **Cause**: Using `npm run dev` instead of production build
   - **Fix**: Use `npm run build && npm start` to test SSR

4. **404 on /login page**
   - **Cause**: Login page not created
   - **Fix**: Ensure `src/app/login/page.tsx` exists

5. **useSearchParams() Suspense warning**
   - **Cause**: Missing Suspense boundary in login page
   - **Fix**: Wrap component using `useSearchParams()` in `<Suspense>`

6. **cookies() TypeScript error**
   - **Cause**: Next.js 15 made `cookies()` async
   - **Fix**: Use `await cookies()` in auth-server.ts

7. **Middleware not running**
   - **Cause**: Middleware file in wrong location
   - **Fix**: Ensure `middleware.ts` is at root level (not in `src/`)

8. **SSL Certificate Error on macOS (Token verification failed)**
   - **Error**: `[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: unable to get local issuer certificate`
   - **Cause**: Python 3.11 on macOS doesn't have SSL certificates installed by default
   - **Fix**: Run the certificate installer:
     ```bash
     /Applications/Python\ 3.11/Install\ Certificates.command
     ```
   - This installs the required SSL certificates for Python to verify HTTPS connections to Microsoft's token endpoints

9. **401 Unauthorized on /api/auth/session**
   - **Cause**: Wrong Azure AD Client ID in backend `.env.local`
   - **Fix**: Ensure `NEXT_PUBLIC_AZURE_CLIENT_ID` in `backend/.env.local` matches your Azure AD app registration

10. **Environment variables not loading in backend**
    - **Cause**: Using `.env` instead of `.env.local`, or wrong file path
    - **Fix**: 
      - Copy `backend/.env.example` to `backend/.env.local`
      - Add your actual credentials to `backend/.env.local`
      - Ensure `backend/config/settings.py` has `env_file = ".env.local"`
   - **Cause**: `middleware.ts` in wrong location
   - **Fix**: Must be in project root, NOT in `src/`

8. **CORS errors**
   - **Fix**: Verify `FRONTEND_URL` in backend environment variables

9. **Display name shows email prefix instead of full name**
   - **Cause**: Session not being refreshed after login
   - **Fix**: Frontend automatically calls `fetchFreshSession()` on component mount

10. **Google OAuth redirect mismatch**
    - **Cause**: Redirect URI not configured in Google Console
    - **Fix**: Add `http://localhost:3000/api/auth/google/callback` to authorized redirect URIs

11. **User not created in Entra ID**
    - **Cause**: Missing API permissions
    - **Fix**: Ensure `User.ReadWrite.All` and `User.Invite.All` permissions are granted with admin consent

12. **"graph_client is not defined" error**
    - **Cause**: Circular import issue
    - **Fix**: Import `graph_client` inside the function where it's used, not at module level

## Monitoring & Logs

### Backend Logs (Elastic Beanstalk)

```bash
# View logs via CLI
eb logs

# Stream logs in real-time
eb logs --stream

# Or via CloudWatch in AWS Console
# CloudWatch → Log groups → /aws/elasticbeanstalk/starling-backend-dev
```

### Frontend Logs (Amplify)

- View in Amplify Console → Your App → Monitoring
- Access logs in CloudWatch under Amplify log groups
- SSR logs show server-side rendering and middleware execution

## Development Workflow

1. **Make changes locally**
2. **Activate virtual environment** (backend only): `cd backend && source venv/bin/activate`
3. **Test locally**:
   - Development: `npm run dev` (frontend) + `python application.py` (backend)
   - SSR Testing: `npm run build && npm start` (frontend) + `python application.py` (backend)
4. **Commit to Git**
5. **Deploy backend**: `cd backend && source venv/bin/activate && eb deploy`
6. **Deploy frontend**: 
   - Manual: `npx ampx pipeline-deploy --branch main`
   - Auto: Push to Git (if CI/CD enabled)
7. **Verify** at production URLs


## Key Differences: Client-Side vs SSR

| Feature | Client-Side Only | SSR (Current) |
|---------|------------------|---------------|
| **Auth Check** | After page load | Before sending page |
| **Protected Code** | Sent to everyone | Only to authenticated |
| **Redirect** | Client-side (JS) | Server-side (307) |
| **Security** | ⚠️ UI code visible | ✅ UI code protected |
| **Session Storage** | localStorage | HTTP-only cookies |
| **Testing Mode** | `npm run dev` | `npm run build && npm start` |

## Technical Implementation Details

### Session Token Structure
```json
{
  "email": "user@example.com",
  "displayName": "John Smith",
  "groups": ["group-id-1", "group-id-2"],
  "created": 1702857600000,
  "expiresAt": 1702861200000
}
```
- Base64-encoded and stored in HTTP-only cookie
- Cannot be accessed or modified by client-side JavaScript
- 1-hour expiration time
- Server-side validation on every request

### Instant Session Refresh
```typescript
// After onboarding or login, frontend calls:
const response = await fetch(`/api/auth/session`, {
  credentials: 'include',
});
const sessionData = await response.json();
// Updates UI immediately with displayName and groups
```
- No page reload required
- Updates happen in milliseconds
- Works for both Microsoft and Google users

### API Proxy Configuration
Frontend `next.config.ts` rewrites `/api/*` to backend:
```typescript
rewrites: async () => [
  {
    source: '/api/:path*',
    destination: 'http://localhost:8080/api/:path*',
  },
]
```
- Ensures same-origin requests for cookie handling
- Avoids CORS issues in development
- Transparent to the frontend code

### Group-Based Access Control
```typescript
// Backend: Assign groups based on email domain
if email.endswith('@mips.com'):
    groups = [MIPS_GROUP_ID]
else:
    groups = [DEFAULT_GROUP_ID]

// Frontend: Check group membership
const isMipsUser = session.groups?.includes(MIPS_GROUP_ID);
if (isMipsUser) {
  // Show configurator button
}
```

## Additional Resources

- [Backend API Documentation](backend/README.md)
- [Datadog RUM Usage](docs/datadog-rum.md)
- [FastAPI Documentation](https://fastapi.tiangolo.com/)
- [Next.js 15 Documentation](https://nextjs.org/docs)
- [Next.js SSR Guide](https://nextjs.org/docs/app/building-your-application/rendering/server-components)
- [AWS Elastic Beanstalk Documentation](https://docs.aws.amazon.com/elasticbeanstalk/)
- [AWS Amplify Gen 2 Documentation](https://docs.amplify.aws/gen2/)
- [Microsoft Entra ID Documentation](https://learn.microsoft.com/en-us/entra/identity/)
