"""
FastAPI Backend for MIPS Website
Elastic Beanstalk Entry Point - EB requires 'application' variable
"""

# Load environment variables FIRST - before any other imports
from dotenv import load_dotenv
import sys
import os
from pathlib import Path
from datetime import datetime
from config.secrets_loader import load_secrets_into_environ

# Get the directory where this file is located
BASE_DIR = Path(__file__).resolve().parent

# Check if we're on Elastic Beanstalk by looking for EB-specific paths
is_eb = os.path.exists("/var/app/current") or os.path.exists("/opt/python")
environment = os.getenv("ENVIRONMENT", "production" if is_eb else "development")

if not is_eb and environment == "development":
    # Only load .env.local for local development
    env_local_path = BASE_DIR / ".env.local"
    print(f"[DEV] Loading env from: {env_local_path}")
    load_dotenv(env_local_path)
else:
    # In production (EB), environment variables are already set
    print(f"✅ [PROD] Using Elastic Beanstalk environment variables")


# Add backend directory to Python path
sys.path.insert(0, str(BASE_DIR))

# Load secret environment variables from AWS Secrets Manager
load_secrets_into_environ()

# Verify critical environment variables are loaded
required_vars = [
    "EXTERNAL_AZURE_TENANT_ID",
    "EXTERNAL_AZURE_CLIENT_ID",
    "EXTERNAL_AZURE_CLIENT_SECRET",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "FNO_TOKEN",
]

missing_vars = [var for var in required_vars if not os.getenv(var)]
if missing_vars:
    print(f"[WARNING] Missing environment variables: {', '.join(missing_vars)}")
else:
    print("[INFO] All required environment variables loaded")

# Initialize Datadog before importing FastAPI and instrumented libraries
from utils.datadog import is_datadog_enabled, setup_datadog

_dd_ok = setup_datadog()
if _dd_ok:
    print("✅ DataDog APM initialized")
elif is_datadog_enabled():
    # is_datadog_enabled() is True but setup_datadog() returned False —
    # initialization raised an exception (logged inside setup_datadog).
    print("⚠️  DataDog APM failed to initialize — running without APM")
else:
    print("⚠️  DataDog not installed or tracing disabled — running without APM")

# Now import FastAPI and other dependencies
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import uvicorn

from routes import (
    health,
    auth,
    jira_activity,
    users,
    session,
    chat,
    admin,
    jira,
    knowledgebase,
    articles_index,
    product_master,
    admin_customer_lookup,
    artifactory_tokens,
)
from routes import (
    admin_artifactory_permission,
    health,
    auth,
    jira_activity,
    users,
    session,
    chat,
    admin,
    jira,
    knowledgebase,
    articles_index,
    product_master,
    admin_customer_lookup,
    notification_preferences,
)
from routes import impersonation_audit

from routes import configurator, ae_containers


from app.artifactory import close_shared_http_client
from routes import fno
from features.jira.routes import router as jira_eval_router
from features.integrations.routes import router as integrations_router
from features.tropos.routes import router as tropos_router
from middleware.error_handler import add_exception_handlers
from features.integrations.responses import add_integration_exception_handlers
from middleware.registration_gate import add_registration_gate
from middleware.process_time import process_time_middleware
from utils.logger import logger
from config.settings import settings
from contextlib import asynccontextmanager


# App startup/shutdown (replaces @app.on_event, which Starlette 1.x no longer supports)
@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("MIPS Python Backend starting up...")
    logger.info(f"Environment: {os.getenv('ENVIRONMENT', 'development')}")
    logger.info(f"Port: {os.getenv('PORT', 8080)}")
    try:
        from services.inbound_email_poller import get_inbound_email_poller

        await get_inbound_email_poller().start()
    except Exception as ex:
        logger.error(f"Failed to start inbound email poller on startup: {ex}")
    yield
    logger.info("MIPS Python Backend shutting down...")
    try:
        from services.inbound_email_poller import get_inbound_email_poller

        await get_inbound_email_poller().stop()
    except Exception as ex:
        logger.error(f"Error stopping inbound email poller on shutdown: {ex}")
    await close_shared_http_client()


# Initialize FastAPI app
app = FastAPI(
    title="MIPS API",
    description="Python backend for MIPS customer portal and configurator",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS Configuration - Use environment-based origins
allowed_origins = settings.get_cors_origins()
logger.info(f"CORS allowed origins: {allowed_origins}")

# Registered before CORS so CORS (outermost) also wraps its 403 responses
add_registration_gate(app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)

# Register impersonation middleware to resolve effective user ID
from middleware.impersonation import ImpersonationMiddleware

app.add_middleware(ImpersonationMiddleware)
app.middleware("http")(process_time_middleware)

# Add custom exception handlers
add_exception_handlers(app)
add_integration_exception_handlers(app)

# Include routers
app.include_router(health.router, prefix="/api", tags=["Health"])
app.include_router(auth.router, prefix="/api", tags=["Authentication"])
app.include_router(users.router, prefix="/api", tags=["Users"])
app.include_router(session.router, prefix="/api", tags=["Session"])
app.include_router(chat.router, prefix="/api", tags=["Chat"])
app.include_router(admin.router, prefix="/api/admin", tags=["Admin"])
app.include_router(
    notification_preferences.router, prefix="/api", tags=["Notification Preferences"]
)
app.include_router(
    admin_artifactory_permission.router,
    prefix="/api/admin-artifactory-permission",
    tags=["Admin_Artifactory_Permission"],
)
app.include_router(admin_customer_lookup.router, prefix="/api/admin", tags=["Admin"])
app.include_router(
    impersonation_audit.router, prefix="/api/admin", tags=["Impersonation Audit"]
)
app.include_router(jira_eval_router, prefix="/api", tags=["JIRA Service Management"])
app.include_router(jira.router, prefix="/api", tags=["JIRA Service Management"])
app.include_router(
    jira_activity.router, prefix="/api", tags=["JIRA Service Management"]
)
from routes import attachments

app.include_router(attachments.router, prefix="/api", tags=["JIRA Attachments"])
app.include_router(knowledgebase.app.router, tags=["Knowledgebase"])
app.include_router(articles_index.router, tags=["Knowledgebase"])
app.include_router(product_master.router, prefix="/api", tags=["Product Master"])
app.include_router(fno.router, prefix="/api", tags=["FNO"])
# INC1570589: google_auth and github_auth are not in use and stay unregistered.
# They need an OAuth state check and a verified-email check before they are re-enabled.
from routes import feature_flags

app.include_router(feature_flags.router, prefix="/api", tags=["Feature Flag"])

from routes import csv_export

app.include_router(csv_export.router, prefix="/api", tags=["CSV Export Jobs"])

app.include_router(
    artifactory_tokens.router, prefix="/api", tags=["Artifactory Tokens"]
)
from routes import artifactory

app.include_router(artifactory.partner_share_router, prefix="/api/artifactory", tags=["Artifactory"])
from routes import customer_master

app.include_router(customer_master.router, prefix="/api", tags=["Customer Master"])
from routes import access_permissions

app.include_router(
    access_permissions.router, prefix="/api", tags=["Access Permissions"]
)
from routes import video_hub
app.include_router(video_hub.router, prefix="/api", tags=["Video Hub"])

app.include_router(configurator.router, prefix="/api", tags=["Configurator"])
app.include_router(ae_containers.router, prefix="/api", tags=["AE Containers"])
app.include_router(integrations_router, prefix="/api", tags=["Integrations"])
app.include_router(tropos_router, prefix="/api", tags=["Tropos"])


# Minimal /health endpoint for Elastic Beanstalk health checks.
# EB's HealthCheckPath points here (see .ebextensions/python.config).
# The full health response with Datadog trace context is at /api/health.
# Auto-instrumented by ddtrace patch_all(fastapi=True) — no manual span needed.
@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "mips-customer-portal-backend",
        "timestamp": datetime.utcnow().isoformat(),
        "datadog": {"enabled": is_datadog_enabled()},
    }


# EB expects 'application' variable
application = app

# For local testing
if __name__ == "__main__":
    uvicorn.run(
        "application:app",
        host="0.0.0.0",
        port=8080,
        reload=os.getenv("ENVIRONMENT", "development") == "development",
    )
