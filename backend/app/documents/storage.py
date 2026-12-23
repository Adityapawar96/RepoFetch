"""Persistent private document blob storage.

Default: Neon PostgreSQL `document_blobs` table with FORCE ROW LEVEL SECURITY.
- Zero extra services, credentials, or credit card needed.
- Survives every Render redeploy and branches with Neon Postgres.
- Automatically deleted atomically via ON DELETE CASCADE when a document is removed.

Optional upgrade: If S3_BUCKET + AWS_* env vars are configured (e.g. Cloudflare R2
or Neon Object Storage in a supported region), uses S3-compatible storage via boto3.
"""

from __future__ import annotations

import os
from typing import Protocol

from app.db import get_user_connection


class BlobStorage(Protocol):
    def put_blob(
        self,
        user_id: str,
        doc_id: int,
        kind: str,
        page_number: int,
        content_type: str,
        data: bytes,
    ) -> None: ...

    def get_blob(
        self,
        user_id: str,
        doc_id: int,
        kind: str,
        page_number: int,
    ) -> tuple[bytes, str] | None: ...

    def delete_document_blobs(self, user_id: str, doc_id: int) -> None: ...


class PostgresBlobStorage:
    """Stores private document originals and rendered page PNGs in RLS-protected Neon BYTEA rows."""

    def put_blob(
        self,
        user_id: str,
        doc_id: int,
        kind: str,
        page_number: int,
        content_type: str,
        data: bytes,
    ) -> None:
        with get_user_connection(user_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO document_blobs (doc_id, user_id, kind, page_number, content_type, data)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (doc_id, kind, page_number) DO UPDATE SET
                        content_type = EXCLUDED.content_type,
                        data = EXCLUDED.data,
                        created_at = NOW();
                    """,
                    (doc_id, user_id, kind, page_number, content_type, data),
                )

    def get_blob(
        self,
        user_id: str,
        doc_id: int,
        kind: str,
        page_number: int,
    ) -> tuple[bytes, str] | None:
        with get_user_connection(user_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT data, content_type
                    FROM document_blobs
                    WHERE doc_id = %s AND user_id = %s AND kind = %s AND page_number = %s;
                    """,
                    (doc_id, user_id, kind, page_number),
                )
                row = cur.fetchone()
        if row is None:
            return None
        return bytes(row[0]), row[1]

    def delete_document_blobs(self, user_id: str, doc_id: int) -> None:
        with get_user_connection(user_id) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM document_blobs WHERE doc_id = %s AND user_id = %s;",
                    (doc_id, user_id),
                )


class S3BlobStorage:
    """Optional S3-compatible backend (R2 / Neon Object Storage / AWS S3)."""

    def __init__(self, bucket: str) -> None:
        import boto3  # type: ignore
        from botocore.config import Config  # type: ignore

        self.bucket = bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=os.getenv("AWS_ENDPOINT_URL_S3") or None,
            region_name=os.getenv("AWS_REGION", "auto"),
            config=Config(s3={"addressing_style": "path"}),
        )

    def _key(self, user_id: str, doc_id: int, kind: str, page_number: int) -> str:
        return f"users/{user_id}/docs/{doc_id}/{kind}_{page_number}"

    def put_blob(
        self,
        user_id: str,
        doc_id: int,
        kind: str,
        page_number: int,
        content_type: str,
        data: bytes,
    ) -> None:
        self.client.put_object(
            Bucket=self.bucket,
            Key=self._key(user_id, doc_id, kind, page_number),
            Body=data,
            ContentType=content_type,
        )

    def get_blob(
        self,
        user_id: str,
        doc_id: int,
        kind: str,
        page_number: int,
    ) -> tuple[bytes, str] | None:
        try:
            res = self.client.get_object(
                Bucket=self.bucket,
                Key=self._key(user_id, doc_id, kind, page_number),
            )
            return res["Body"].read(), res.get("ContentType") or "application/octet-stream"
        except Exception:
            return None

    def delete_document_blobs(self, user_id: str, doc_id: int) -> None:
        prefix = f"users/{user_id}/docs/{doc_id}/"
        resp = self.client.list_objects_v2(Bucket=self.bucket, Prefix=prefix)
        items = [{"Key": obj["Key"]} for obj in resp.get("Contents", [])]
        if items:
            self.client.delete_objects(Bucket=self.bucket, Delete={"Objects": items})


_STORAGE_SINGLETON: BlobStorage | None = None


def get_blob_storage() -> BlobStorage:
    global _STORAGE_SINGLETON
    if _STORAGE_SINGLETON is None:
        bucket = os.getenv("S3_BUCKET", "").strip()
        _STORAGE_SINGLETON = S3BlobStorage(bucket) if bucket else PostgresBlobStorage()
    return _STORAGE_SINGLETON
