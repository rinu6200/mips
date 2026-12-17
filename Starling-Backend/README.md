# Starling Backend - FastAPI Application

A Python FastAPI backend service for the MIPS customer portal and configurator with Azure AD, Google OAuth, and GitHub OAuth authentication.

## 📋 Prerequisites

- **Python 3.11** (Required - this application only works with Python 3.11)
- pip (Python package manager)
- Git (for version control)

## 🚀 Quick Start

### 1. Verify Python Version

Ensure you have Python 3.11 installed:

```bash
python3 --version
# Should output: Python 3.11.x
```

If you don't have Python 3.11, install it:
- **macOS**: `brew install python@3.11`
- **Linux**: Use your package manager (apt, yum, etc.)
- **Windows**: Download from [python.org](https://www.python.org/downloads/)

### 2. Clone the Repository

```bash
git clone <repository-url>
cd starling-backend
```

### 3. Create Virtual Environment (Recommended)

```bash
# Create virtual environment
python3.11 -m venv venv

# Activate virtual environmentß
# On macOS/Linux:
source venv/bin/activate

# On Windows:
venv\Scripts\activate
```

### 4. Install Dependencies

```bash
pip install -r requirements.txt
```

### 5. Configure Environment Variables

Create a `.env.local` file in the root directory with the following configuration:

```env
# Local Development Configuration
# This file contains your actual credentials - DO NOT COMMIT
# Add .env.local to .gitignore
 
# Internal Azure AD Configuration
NEXT_PUBLIC_AZURE_TENANT_ID=your-tenant-id
NEXT_PUBLIC_AZURE_CLIENT_ID=your-client-id
AZURE_CLIENT_SECRET=your-client-secret

# External Azure AD Configuration
NEXT_PUBLIC_EXTERNAL_AZURE_TENANT_ID=your-external-tenant-id
NEXT_PUBLIC_EXTERNAL_AZURE_CLIENT_ID=your-external-client-id
EXTERNAL_AZURE_TENANT_ID=your-external-tenant-id
EXTERNAL_AZURE_CLIENT_ID=your-external-client-id
EXTERNAL_AZURE_CLIENT_SECRET=your-external-client-secret
 
# Google OAuth Configuration  
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret

# GitHub OAuth Configuration
GITHUB_CLIENT_ID=your-github-client-id
GITHUB_CLIENT_SECRET=your-github-client-secret
 
# Frontend URL (for CORS)
FRONTEND_URL=http://localhost:3000
 
# CORS Allowed Origins - Comma-separated list
CORS_ORIGINS=http://localhost:3000,http://localhost:3001
 
# Redirect URL for invitations
NEXT_PUBLIC_REDIRECT_URL=http://localhost:3000
 
# Group IDs (Internal Tenant)
MIPS_USER_GROUP_ID=your-group-id
GROUP_DEFAULT=your-default-group-id
GROUP_MIPS_COM=your-mips-group-id
BASE_GROUP_ID=your-base-group-id

# Group IDs (External Tenant)
EXTERNAL_GROUP_DEFAULT=your-external-default-group-id
EXTERNAL_GROUP_MIPS_COM=your-external-mips-group-id
EXTERNAL_BASE_GROUP_ID=your-external-base-group-id
 
# Application Settings
ENVIRONMENT=development
PORT=8080
LOG_LEVEL=INFO

# Nova AI Service (Optional)
NOVA_API_KEY=your-nova-api-key
NOVA_API_BASE_URL=https://staging.external.nova.mips.com

# Datadog APM Configuration (Optional)
DD_TRACE_ENABLED=true
DD_SERVICE=starling-backend
DD_ENV=development
DD_VERSION=local
DD_AGENT_HOST=127.0.0.1
DD_TRACE_AGENT_PORT=8126
DD_LOGS_INJECTION=true
DD_RUNTIME_METRICS_ENABLED=true

# Jira Service Management Configuration (Optional)
JSM_BASE_URL=your-jira-url
JSM_EMAIL=your-email
JSM_API_TOKEN=your-jira-token
JSM_SERVICE_DESK_ID=1
JSM_REQUEST_TYPE_ID=2
```

**Important**: Make sure `.env.local` is in your `.gitignore` to prevent committing secrets!

### 6. Run the Application

```bash
python3 application.py
```

The server will start on `http://localhost:8080`

You should see output like:
```
✅ Loading env from: /path/to/.env.local
✅ All required environment variables loaded
INFO:     Started server process [xxxxx]
INFO:     Waiting for application startup.
INFO:     Application startup complete.
INFO:     Uvicorn running on http://0.0.0.0:8080
```

## 📚 API Documentation

Once the server is running, you can access:

- **Swagger UI**: http://localhost:8080/docs
- **ReDoc**: http://localhost:8080/redoc
- **Health Check**: http://localhost:8080/health

## 🏗️ Project Structure

```
starling-backend/
├── application.py          # Main FastAPI application entry point
├── requirements.txt        # Python dependencies
├── Dockerfile             # Docker configuration
├── Procfile               # Deployment configuration
├── config/                # Configuration management
│   ├── settings.py        # Pydantic settings
│   └── group_mapping.py   # Group configurations
├── routes/                # API route handlers
│   ├── auth.py           # Authentication routes
│   ├── chat.py           # Chat/AI routes
│   ├── github_auth.py    # GitHub OAuth
│   ├── google_auth.py    # Google OAuth
│   ├── health.py         # Health check
│   ├── session.py        # Session management
│   └── users.py          # User management
├── middleware/            # Custom middleware
│   └── error_handler.py  # Global error handling
└── utils/                 # Utility functions
    ├── graph_client.py   # Microsoft Graph integration
    ├── logger.py         # Logging configuration
    ├── security.py       # Security utilities
    ├── session.py        # Session utilities
    └── token_verification.py  # Token validation
```

## 🔧 Available Endpoints

### Authentication
- `POST /api/auth/login` - User login
- `POST /api/auth/logout` - User logout
- `GET /api/auth/callback` - OAuth callback

### Users
- `GET /api/users/me` - Get current user
- `GET /api/users/{user_id}` - Get user by ID

### Session
- `GET /api/auth/session` - Check the authenticated session. When missing Jira account details are resolved, regenerated customer-view tokens retain their original `impersonationSessionId` for audit continuity.
- Customer-view requests require a valid, non-impersonated original `user_session`. Missing, expired or invalid original sessions receive `401` and customer-view cookie cleanup. Logout and exit remain available without switching identities.
- `GET /api/session` - Get session info
- `POST /api/session/refresh` - Refresh session

### Chat
- `POST /api/chat` - Chat endpoint (AI integration)

### Impersonation Audit
- `GET /api/admin/impersonation-audit` - Combine CAE and customer email filters. Set `partial_match=true` for case-insensitive substring matching; exact matching remains the default.
- Non-super-admins are always scoped to their exact caller email, including partial customer searches.
- `sessions_only=true` lists matching `SESSION_START` records newest-first through `event-type-index`. `limit` is the maximum matching sessions per page; the portal requests 20. Filtered index pages are followed until the requested page is filled or exhausted. Each row includes a `summary` with its exit time, page count and blocked-action count, calculated using all timeline pages with strongly consistent base-table reads.
- The deployed `event-type-index` must use `eventType` as partition key and a chronological sort key (`timestamp` or timestamp-prefixed `sk`). Verify this index schema before deployment; unordered scans cannot provide newest-first session pagination. Global secondary index changes are eventually consistent, so a newly started session may take a short time to appear.
- Without `sessions_only`, `limit` bounds the audit events evaluated per DynamoDB request (maximum 200), preserving the existing event API. Pass the response's `nextKey` as `next_key` to continue either listing mode.
- Session-start and explicit-exit/logout audit writes are awaited before returning their response. Other navigation/action events remain best-effort background writes. Routine `/api/admin/context` permission-probe denials are not audited as customer actions; genuine resource denials and blocked writes remain recorded.

### OAuth Providers
- `GET /api/google/login` - Google OAuth login
- `GET /api/google/callback` - Google OAuth callback
- `GET /api/github/login` - GitHub OAuth login
- `GET /api/github/callback` - GitHub OAuth callback

### Health
- `GET /api/health` - Health check endpoint
- `GET /health` - Alternative health check
## Knowledgebase API
- `GET /api/knowledgebase/health` - Knowledgebase health check
#### Catalog & Metadata
- `GET /api/knowledgebase/api/pages` - Get HTML pages from catalog
- `GET /api/knowledgebase/api/documents` - Get document metadata
- `GET /api/knowledgebase/api/articles` - Get legacy article metadata
- `GET /api/knowledgebase/api/articles/index` - Get normalized article list for UI
#### Rendered & Proxy Content
- `GET /api/knowledgebase/api/view-rendered/{file_path}` - View merged HTML content
- `GET /api/knowledgebase/api/download-rendered/{file_path}` - Download merged HTML
- `GET /api/knowledgebase/external-page/{file_path}` - Proxy raw file from Artifactory
#### Cache Management
- `POST /api/knowledgebase/api/catalog/refresh` - Refresh catalog cache
- `POST /api/knowledgebase/api/cache/invalidate` - Invalidate cache for a specific file
- `POST /api/knowledgebase/api/cache/invalidate-all` - Clear all cache

### Feature Flags API
- `GET /feature-flags` - Retrieve all feature flags
- `GET /feature-flags/{feature}/{env}` - Get a specific feature flag by feature name and environment
- `POST /feature-flags` - Create a new feature flag
- `PUT /feature-flags` - Update an existing feature flag
 
 
### Feature Flag Script
- `python -m feature-scripts.feature_flag_script --insert --feature <value> --env <value> --status <enable/disable>` - Create a new feature flag
- `python -m feature-scripts.feature_flag_script --update --feature <value> --env <value> --status <enable/disable>` - Update feature flag


## 🛠️ Development

### Running with Auto-Reload

The application automatically enables reload mode when `ENVIRONMENT=development`:

```bash
# Already enabled in .env.local
ENVIRONMENT=development
```

### Using Uvicorn Directly

```bash
uvicorn application:app --host 0.0.0.0 --port 8080 --reload
```

## Datadog APM

Datadog APM is now wired into the backend startup path and the first custom trace is added on:

- `GET /health`
- `GET /api/health`

### Do I need Datadog keys?

Usually, the backend application does not need a Datadog API key directly.

- The Python app sends traces to the Datadog Agent using `DD_AGENT_HOST` and `DD_TRACE_AGENT_PORT`.
- The Datadog Agent is the component that normally needs the Datadog API key to forward data to Datadog.
- In this repo, the Datadog API key is configured in `.env.local` (which is already gitignored).

### App-side Datadog environment variables

Add these Datadog variables to `.env.local`:

```env
DD_API_KEY=your_datadog_api_key
DD_SITE=datadoghq.com
DD_APM_ENABLED=true
DD_HOSTNAME=starling-local
DD_PROCESS_AGENT_ENABLED=false
DD_LOGS_ENABLED=false
DD_TRACE_ENABLED=true
DD_SERVICE=starling-backend
DD_ENV=staging
DD_VERSION=local
DD_AGENT_HOST=127.0.0.1
DD_TRACE_AGENT_PORT=8126
DD_LOGS_INJECTION=true
DD_RUNTIME_METRICS_ENABLED=true
```

### Agent-side Datadog configuration

This repo includes helper scripts for a project-only Datadog Agent:

- [scripts/start_datadog_agent.sh](/Users/udaybhansingh/Desktop/Projects/UnifyCX/MIPS/Starling-Backend/scripts/start_datadog_agent.sh)
- [scripts/stop_datadog_agent.sh](/Users/udaybhansingh/Desktop/Projects/UnifyCX/MIPS/Starling-Backend/scripts/stop_datadog_agent.sh)
- [scripts/run_backend_with_datadog.sh](/Users/udaybhansingh/Desktop/Projects/UnifyCX/MIPS/Starling-Backend/scripts/run_backend_with_datadog.sh)

If you are running the backend directly with `uvicorn`, the usual setup is:

- run the Datadog Agent in Docker only for this repo
- keep `DD_AGENT_HOST=127.0.0.1`
- keep `DD_TRACE_AGENT_PORT=8126`
- run the backend on the host with `uvicorn`

### Project-only startup steps

1. Add your Datadog values (including `DD_API_KEY`) to `.env.local`.
2. Start the Datadog Agent container:

```bash
./scripts/start_datadog_agent.sh
```

3. Start the backend:

```bash
./scripts/run_backend_with_datadog.sh
```

In this setup:

- the Datadog API key stays in `.env.local`, which is ignored by git
- the backend is still run locally with `uvicorn`
- the Datadog Agent gets a fixed local hostname so it does not exit on startup
- only the APM pieces needed for this repo are enabled
- traces from `/health` and `/api/health` will be sent from the app to the local Agent, and then from the Agent to Datadog

### Verifying the setup

1. Start the Datadog Agent container with `./scripts/start_datadog_agent.sh`.
2. Start the backend with `./scripts/run_backend_with_datadog.sh`.
3. Hit `http://localhost:8000/health` or `http://localhost:8000/api/health`.
4. Confirm the response includes a `datadog` block with `enabled: true`.
5. Check Datadog APM for service `starling-backend`.
6. Stop the agent when you are done:

```bash
./scripts/stop_datadog_agent.sh
```

### Running Tests

```bash
# Run tests (if test suite exists)
pytest
```

## 🐳 Docker Deployment

Build and run using Docker:

```bash
# Build image
docker build -t starling-backend .

# Run container
docker run -p 8080:8080 --env-file .env.local starling-backend
```

## 📝 Environment Variables Reference

### Required Variables

| Variable | Description |
|----------|-------------|
| `AZURE_CLIENT_SECRET` | Azure AD client secret (required) |
| `NEXT_PUBLIC_AZURE_TENANT_ID` | Internal Azure tenant ID |
| `NEXT_PUBLIC_AZURE_CLIENT_ID` | Internal Azure client ID |

### Optional Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `GOOGLE_CLIENT_ID` | Google OAuth client ID | None |
| `GOOGLE_CLIENT_SECRET` | Google OAuth secret | None |
| `GITHUB_CLIENT_ID` | GitHub OAuth client ID | None |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth secret | None |
| `PORT` | Server port | 8080 |
| `LOG_LEVEL` | Logging level | INFO |
| `DD_TRACE_ENABLED` | Enable Datadog tracing | true |
| `DD_SERVICE` | Datadog service name | starling-backend |
| `DD_ENV` | Datadog environment tag | ENVIRONMENT |
| `DD_VERSION` | Datadog version tag | None |
| `DD_AGENT_HOST` | Datadog Agent host | 127.0.0.1 |
| `DD_TRACE_AGENT_PORT` | Datadog Agent trace port | 8126 |
| `DD_LOGS_INJECTION` | Inject trace/span ids into logs | true |
| `DD_RUNTIME_METRICS_ENABLED` | Enable runtime metrics | true |
| `ENVIRONMENT` | Environment name | development |

## 🔍 Troubleshooting

### Issue: `pydantic_core.ValidationError: AZURE_CLIENT_SECRET Field required`

**Solution**: Ensure `AZURE_CLIENT_SECRET` is set in your `.env.local` file and the file is saved.

### Issue: `command not found: python`

**Solution**: Use `python3` instead:
```bash
python3 application.py
```

### Issue: `ModuleNotFoundError`

**Solution**: Install dependencies:
```bash
pip install -r requirements.txt
```

### Issue: Wrong Python Version

**Solution**: Verify you're using Python 3.11:
```bash
python3 --version
# If not 3.11, use explicit path or create venv with 3.11
python3.11 -m venv venv
source venv/bin/activate
```

### Issue: Port Already in Use

**Solution**: Change the port in `.env.local`:
```env
PORT=8081
```

### Issue: CORS Errors

**Solution**: Add your frontend URL to `CORS_ORIGINS` in `.env.local`:
```env
CORS_ORIGINS=http://localhost:3000,http://localhost:3001,http://your-frontend-url
```

## 📞 Support

For issues and questions:
1. Check the troubleshooting section above
2. Check application logs for detailed error messages
3. Ensure all required environment variables are set
