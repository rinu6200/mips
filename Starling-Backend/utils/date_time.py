from datetime import datetime, timezone

def unix_to_human(timestamp: int) -> str:
    return datetime.fromtimestamp(
        timestamp, tz=timezone.utc
    ).strftime("%b %-d, %Y %I:%M %p")

def artifactory_format_date(date_string: str) -> str:
    dt = datetime.fromisoformat(date_string.replace("Z", "+00:00"))
    return dt.strftime("%b %d, %Y %I:%M %p").replace(" 0", " ")