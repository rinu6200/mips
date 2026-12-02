"""
Security utilities - rate limiting, input validation, IP extraction
Port of TypeScript security.ts with Redis-based rate limiting for production
"""

from fastapi import Request
from datetime import datetime, timedelta
from typing import Dict, Tuple, Optional
import re
from utils.logger import logger
from config.settings import settings

# In-memory fallback for development (when Redis is not available)
_in_memory_store: Dict[str, Tuple[int, datetime]] = {}

# Redis client (initialized on first use)
_redis_client: Optional[any] = None

def _get_redis_client():
    """Get or create Redis client (lazy initialization)"""
    global _redis_client
    
    if _redis_client is None and settings.ENVIRONMENT == "production":
        try:
            import redis
            _redis_client = redis.Redis(
                host=settings.REDIS_HOST,
                port=settings.REDIS_PORT,
                password=settings.REDIS_PASSWORD if settings.REDIS_PASSWORD else None,
                db=settings.REDIS_DB,
                decode_responses=True,
                socket_connect_timeout=2,
                socket_timeout=2
            )
            # Test connection
            _redis_client.ping()
            logger.info("✅ Redis connection established for rate limiting")
        except Exception as e:
            logger.error(f"❌ Redis connection failed: {str(e)}. Falling back to in-memory rate limiting.")
            _redis_client = None
    
    return _redis_client

def _rate_limit_redis(
    identifier: str,
    max_requests: int,
    window_minutes: int
) -> bool:
    """Redis-based rate limiting (production)"""
    try:
        redis_client = _get_redis_client()
        if redis_client is None:
            # Fallback to in-memory if Redis unavailable
            return _rate_limit_memory(identifier, max_requests, window_minutes)
        
        key = f"rate_limit:{identifier}"
        window_seconds = window_minutes * 60
        
        # Get current count
        current = redis_client.get(key)
        
        if current is None:
            # First request in window
            redis_client.setex(key, window_seconds, 1)
            return True
        
        count = int(current)
        if count >= max_requests:
            return False
        
        # Increment counter
        redis_client.incr(key)
        return True
        
    except Exception as e:
        logger.error(f"Redis rate limiting error: {str(e)}. Allowing request.")
        # Fail open - allow request if Redis has issues
        return True

def _rate_limit_memory(
    identifier: str,
    max_requests: int,
    window_minutes: int
) -> bool:
    """In-memory rate limiting (development/fallback)"""
    now = datetime.now()
    
    # Clean up expired entries
    if identifier in _in_memory_store:
        count, reset_time = _in_memory_store[identifier]
        if now > reset_time:
            del _in_memory_store[identifier]
    
    # Check current limit
    if identifier in _in_memory_store:
        count, reset_time = _in_memory_store[identifier]
        if count >= max_requests:
            return False
        _in_memory_store[identifier] = (count + 1, reset_time)
    else:
        reset_time = now + timedelta(minutes=window_minutes)
        _in_memory_store[identifier] = (1, reset_time)
    
    return True

def rate_limit(
    identifier: str,
    max_requests: int = 100,
    window_minutes: int = 15
) -> bool:
    """
    Rate limiting implementation - uses Redis in production, in-memory for development
    
    Args:
        identifier: Unique identifier (usually IP address)
        max_requests: Maximum requests allowed in the time window
        window_minutes: Time window in minutes
        
    Returns:
        True if request is allowed, False if rate limit exceeded
    """
    if settings.ENVIRONMENT == "production":
        return _rate_limit_redis(identifier, max_requests, window_minutes)
    else:
        # Skip rate limiting in development to avoid false 429s during local testing
        return True

def get_client_ip(request: Request) -> str:
    """
    Extract client IP address from request
    
    Args:
        request: FastAPI Request object
        
    Returns:
        Client IP address
    """
    forwarded = request.headers.get("x-forwarded-for")
    real_ip = request.headers.get("x-real-ip")
    cf_connecting_ip = request.headers.get("cf-connecting-ip")
    
    if forwarded:
        return forwarded.split(",")[0].strip()
    if real_ip:
        return real_ip
    if cf_connecting_ip:
        return cf_connecting_ip
    
    return request.client.host if request.client else "unknown"

def is_valid_email(email: str) -> bool:
    """
    Validate email address format
    
    Args:
        email: Email address to validate
        
    Returns:
        True if valid email format
    """
    email_regex = r'^[^\s@]+@[^\s@]+\.[^\s@]+$'
    return bool(re.match(email_regex, email)) and len(email) <= 320

def sanitize_input(input_str: str) -> str:
    """
    Sanitize user input by removing potentially harmful characters
    
    Args:
        input_str: String to sanitize
        
    Returns:
        Sanitized string
    """
    # Remove < and > characters, trim whitespace, limit length
    sanitized = input_str.strip()
    sanitized = sanitized.replace("<", "").replace(">", "")
    return sanitized[:1000]
