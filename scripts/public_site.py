"""Trusted public origin for all Pages publication and health checks."""
import os

DEFAULT_SITE = "https://taggens.github.io/parnumaa-ohukeskus-avalik"
NEW_SITE = "https://parnuilmakeskus.ee"


def public_data_url():
    """Only permit the known Pages site and its verified custom domain."""
    site = os.environ.get("PUBLIC_SITE_URL", "").strip().rstrip("/") or DEFAULT_SITE
    if site not in (DEFAULT_SITE, NEW_SITE):
        raise ValueError("PUBLIC_SITE_URL must be the Ilmakeskus Pages or custom URL")
    return f"{site}/data/"
