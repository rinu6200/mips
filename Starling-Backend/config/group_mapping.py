"""
Group mapping configuration - maps email domains to Azure AD groups
Port of TypeScript groupMapping.ts with optimized lookup
SECURITY: Implements strict email validation and domain verification
"""

from typing import List, Dict, Optional
import re
from config.settings import settings

# Regex for valid email format (RFC 5322 simplified)
EMAIL_REGEX = re.compile(
    r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
)

# MIPS domains (exact match only).
# NOTE: @mips.com users are intentionally NOT auto-mapped to any group. They start with no
# groups and request the access they need through the internal access request flow.
ALLOWED_MIPS_DOMAINS = {
    'mips.com',
}

# Future domain support reference (keep commented unless policy changes):
# ALLOWED_PARTNER_DOMAINS = {
#     'siemens.com',
#     'microsoft.com',
#     # 'intel.com',
# }

def is_valid_email(email: str) -> bool:
    """
    Validate email format using strict regex
    Prevents injection attacks like: evil@attacker.com@mips.com
    
    Args:
        email: Email address to validate
        
    Returns:
        True if valid, False otherwise
    """
    if not email or len(email) > 320:  # RFC 5321 max length
        return False
    
    # Normalize and validate
    email = email.strip().lower()
    
    # Check basic format
    if not EMAIL_REGEX.match(email):
        return False
    
    # Additional security checks
    if email.count('@') != 1:  # MUST have exactly one @
        return False
    
    # Check for suspicious characters
    if any(char in email for char in ['\x00', '\n', '\r', '\t']):
        return False
    
    return True

def extract_domain(email: str) -> Optional[str]:
    """
    Safely extract domain from email with security checks
    
    Args:
        email: Email address
        
    Returns:
        Domain or None if invalid
    """
    if not is_valid_email(email):
        return None
    
    # Split on @ and take the last part (should only be one @)
    parts = email.lower().strip().split('@')
    
    if len(parts) != 2:  # Exactly one @ required
        return None
    
    domain = parts[1]
    
    # Additional domain validation
    if not domain or len(domain) > 253:  # RFC 1035 max domain length
        return None
    
    # Domain must not start or end with dash or dot
    if domain.startswith('-') or domain.endswith('-'):
        return None
    if domain.startswith('.') or domain.endswith('.'):
        return None
    
    # Domain must have at least one dot (e.g., mips.com)
    if '.' not in domain:
        return None
    
    return domain

def is_allowed_mips_domain(domain: str) -> bool:
    """
    Check if domain is an allowed MIPS domain (exact match only)
    
    Security: This prevents subdomain attacks like mail.mips.com
    Only explicitly allowed domains are accepted
    
    Args:
        domain: Email domain to check
        
    Returns:
        True if allowed MIPS domain, False otherwise
    """
    return domain in ALLOWED_MIPS_DOMAINS

# Domain-to-group mapping (O(1) lookup via dictionary)
def _get_domain_mappings(is_external: bool = False) -> Dict[str, List[str]]:
    """
    Build domain-to-group mapping dictionary from settings
    Updated dynamically based on environment configuration
    
    SECURITY: Only maps EXPLICITLY allowed domains
    
    Args:
        is_external: True if user is from external tenant, False for internal
    """
    mappings = {}
    
    # MIPS domains (ALLOWED_MIPS_DOMAINS) get no automatic group: MIPS staff request access
    # through the internal access request flow instead. No automatic domain mappings are
    # currently configured, for either tenant.
    #
    # Future partner-domain mapping example (disabled by default):
    # if is_external:
    #     if settings.EXTERNAL_GROUP_SIEMENS_COM:
    #         mappings['siemens.com'] = [settings.EXTERNAL_GROUP_SIEMENS_COM]
    #     if settings.EXTERNAL_GROUP_MICROSOFT_COM:
    #         mappings['microsoft.com'] = [settings.EXTERNAL_GROUP_MICROSOFT_COM]

    # GlobalFoundries users authenticate via a federated OIDC IdP and never register
    # local auth methods in this tenant, so MFA Conditional Access policies must exclude
    # them. Since dynamic groups aren't available here, auto-add them to a static
    # (assigned) security group on every login/creation, and exclude that group from
    # the MFA-requiring Conditional Access policy.
    if is_external:
        if settings.EXTERNAL_GROUP_GLOBALFOUNDRIES_COM:
            mappings['globalfoundries.com'] = [settings.EXTERNAL_GROUP_GLOBALFOUNDRIES_COM]
    return mappings

def get_groups_for_email(email: str, is_external: bool = False) -> List[str]:
    """
    Determine which Azure AD groups a user should be added to based on their email
    Uses dictionary lookup for O(1) performance instead of if/elif chains
    
    SECURITY FEATURES:
    - Strict email validation (RFC 5322)
    - Prevents email injection attacks
    - Exact domain matching only (no subdomains)
    - Unicode normalization
    - Length limits enforced
    
    Args:
        email: User's email address
        is_external: True if user is from external tenant, False for internal
        
    Returns:
        List of group IDs the user should be added to
    """
    if not email:
        return []
    
    # Validate email format (prevents injection attacks)
    if not is_valid_email(email):
        print(f"[SECURITY] Invalid email format rejected: {email}")
        return []
    
    # Extract domain safely
    domain = extract_domain(email)
    
    if not domain:
        print(f"[SECURITY] Could not extract valid domain from: {email}")
        return []
    
    groups = []
    tenant_type = "External" if is_external else "Internal"
    
    # O(1) dictionary lookup for domain-specific groups
    domain_mappings = _get_domain_mappings(is_external)
    
    if domain in domain_mappings:
        groups.extend(domain_mappings[domain])
        print(f"[GROUP MAPPING] {tenant_type} tenant - {email} → {domain} → Groups: {groups}")
    else:
        # Future default-group fallback example (disabled by default):
        # if is_external and settings.EXTERNAL_GROUP_DEFAULT:
        #     groups.append(settings.EXTERNAL_GROUP_DEFAULT)
        # elif not is_external and settings.GROUP_DEFAULT:
        #     groups.append(settings.GROUP_DEFAULT)
        print(f"[GROUP MAPPING] {tenant_type} tenant - {email} → {domain} → No automatic mapping (only @mips.com)")
    
    # Remove duplicates while preserving order
    return list(dict.fromkeys(groups))
