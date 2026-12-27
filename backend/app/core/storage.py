import os
from urllib.parse import quote, unquote

import httpx


def _get_storage_config() -> tuple[str, str, str]:
    supabase_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    bucket = os.getenv("SUPABASE_STORAGE_BUCKET", "").strip()

    if not supabase_url or not service_key or not bucket:
        raise RuntimeError(
            "Supabase Storage is not fully configured. "
            "Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_STORAGE_BUCKET."
        )

    return supabase_url, service_key, bucket


def _is_safe_object_path(path: str) -> bool:
    # httpx collapses "..", so such a path could reach another bucket with the service key.
    return not any(part in ("", ".", "..") for part in path.split("/"))


def build_public_storage_url(object_path: str) -> str:
    supabase_url, _, bucket = _get_storage_config()
    normalized_path = object_path.lstrip("/")
    encoded_path = quote(normalized_path, safe="/")
    return f"{supabase_url}/storage/v1/object/public/{bucket}/{encoded_path}"


def upload_storage_object(
    object_path: str,
    payload: bytes,
    content_type: str,
    *,
    cache_control_seconds: int = 31536000,
    upsert: bool = False,
) -> str:
    supabase_url, service_key, bucket = _get_storage_config()
    normalized_path = object_path.lstrip("/")
    if not _is_safe_object_path(normalized_path):
        raise RuntimeError("Unsafe storage object path")
    encoded_path = quote(normalized_path, safe="/")
    endpoint = f"{supabase_url}/storage/v1/object/{bucket}/{encoded_path}"

    headers = {
        "Authorization": f"Bearer {service_key}",
        "apikey": service_key,
        "Content-Type": content_type,
        "x-upsert": "true" if upsert else "false",
    }

    response = httpx.post(
        endpoint,
        params={"cacheControl": str(cache_control_seconds), "upsert": "true" if upsert else "false"},
        headers=headers,
        content=payload,
        timeout=25,
    )

    if response.status_code >= 400:
        raise RuntimeError(
            f"Failed to upload object to Supabase Storage bucket '{bucket}' "
            f"(status={response.status_code}): {response.text[:300]}"
        )

    return build_public_storage_url(normalized_path)


def extract_storage_object_path_from_public_url(public_url: str) -> str | None:
    raw_url = (public_url or "").strip()
    if not raw_url:
        return None

    try:
        supabase_url, _, bucket = _get_storage_config()
    except RuntimeError:
        return None

    normalized_url = raw_url.split("?", 1)[0]
    prefix = f"{supabase_url}/storage/v1/object/public/{bucket}/"
    if not normalized_url.startswith(prefix):
        return None

    encoded_path = normalized_url[len(prefix):]
    decoded_path = unquote(encoded_path).lstrip("/")
    return decoded_path if _is_safe_object_path(decoded_path) else None


def delete_storage_object(object_path: str) -> bool:
    supabase_url, service_key, bucket = _get_storage_config()
    normalized_path = object_path.lstrip("/")
    if not normalized_path:
        return False
    if not _is_safe_object_path(normalized_path):
        raise RuntimeError("Unsafe storage object path")

    encoded_path = quote(normalized_path, safe="/")
    endpoint = f"{supabase_url}/storage/v1/object/{bucket}/{encoded_path}"

    response = httpx.delete(
        endpoint,
        headers={
            "Authorization": f"Bearer {service_key}",
            "apikey": service_key,
        },
        timeout=25,
    )

    if response.status_code in {200, 204, 404}:
        return True

    raise RuntimeError(
        f"Failed to delete object from Supabase Storage bucket '{bucket}' "
        f"(status={response.status_code}): {response.text[:300]}"
    )
