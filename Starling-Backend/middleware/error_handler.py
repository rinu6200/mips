"""
Error handling middleware
"""

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from utils.logger import logger
from config.settings import settings
from app.artifactory import PathTraversalError
import jwt
import traceback

def add_exception_handlers(app: FastAPI):
    """Add custom exception handlers to FastAPI app"""

    @app.exception_handler(PathTraversalError)
    async def path_traversal_handler(request: Request, exc: PathTraversalError):
        logger.warning(f"Rejected path traversal attempt: {request.url} - {exc}")
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"error": "Invalid path"},
        )

    @app.exception_handler(jwt.ExpiredSignatureError)
    async def jwt_expired_handler(request: Request, exc: jwt.ExpiredSignatureError):
        logger.warning(f"JWT token expired: {request.url}")
        
        # In production, don't expose internal details
        if settings.ENVIRONMENT == "production":
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"error": "Token has expired"}
            )
        
        # In development, include details for debugging
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"error": "Token has expired", "detail": str(exc)}
        )
    
    @app.exception_handler(jwt.InvalidTokenError)
    async def jwt_invalid_handler(request: Request, exc: jwt.InvalidTokenError):
        logger.warning(f"Invalid JWT token: {request.url}, error: {str(exc)}")
        
        # In production, don't expose internal details
        if settings.ENVIRONMENT == "production":
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"error": "Invalid token"}
            )
        
        # In development, include details for debugging
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"error": "Invalid token", "detail": str(exc)}
        )
    
    @app.exception_handler(Exception)
    async def general_exception_handler(request: Request, exc: Exception):
        # Log full error details internally (always)
        logger.error(
            f"Unhandled exception: {str(exc)}\n"
            f"Request: {request.method} {request.url}\n"
            f"Traceback: {traceback.format_exc()}"
        )
        
        # In production, only return generic error
        if settings.ENVIRONMENT == "production":
            return JSONResponse(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                content={
                    "error": "Internal server error",
                    "message": "An unexpected error occurred. Please contact support if the issue persists."
                }
            )
        
        # In development, include details for debugging
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "error": "Internal server error",
                "detail": str(exc),
                "traceback": traceback.format_exc()
            }
        )
