"""Neon Auth bearer verification and per-request PostgreSQL transactions."""
import os
from functools import lru_cache
from urllib.parse import urlsplit
from uuid import UUID

import jwt
import psycopg
from fastapi import HTTPException
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool


def enabled():
    return bool(os.getenv("NEON_DATABASE_URL") or os.getenv("NEON_AUTH_URL"))


def configured():
    return bool(os.getenv("NEON_DATABASE_URL") and os.getenv("NEON_AUTH_URL"))


@lru_cache(maxsize=2)
def keys(url):
    return jwt.PyJWKClient(url + "/.well-known/jwks.json", timeout=8)


def verify(token):
    url = os.environ["NEON_AUTH_URL"].rstrip("/")
    origin = urlsplit(url)
    if origin.scheme != "https" or not origin.hostname:
        raise HTTPException(503, "Neon Auth 地址配置错误")
    issuer = "https://" + origin.netloc
    try:
        key = keys(url).get_signing_key_from_jwt(token)
        claims = jwt.decode(token, key.key, algorithms=["EdDSA"], issuer=issuer,
                            audience=issuer, options={"require": ["exp", "sub"]})
        return {"id": str(UUID(claims["sub"]))}
    except jwt.exceptions.PyJWKClientConnectionError:
        raise HTTPException(503, "认证服务暂时不可用") from None
    except (jwt.PyJWTError, ValueError, TypeError):
        raise HTTPException(401, "登录已过期，请重新登录") from None


async def identity(token):
    if not configured():
        raise HTTPException(503, "Neon 配置不完整")
    return await run_in_threadpool(verify, token)


async def conversations(user, action, record_id=None, record=None):
    uid = UUID(user["id"])
    try:
        async with await psycopg.AsyncConnection.connect(
            os.environ["NEON_DATABASE_URL"], connect_timeout=10,
            sslmode="verify-full", sslrootcert="system", row_factory=dict_row,
            prepare_threshold=None,
        ) as conn:
            # SET LOCAL and the user identity expire together at transaction end.
            await conn.execute("SET LOCAL ROLE shiyu_app")
            await conn.execute("SELECT set_config('shiyu.user_id', %s, true)", (str(uid),))
            if action == "list":
                cursor = await conn.execute(
                    "SELECT id,name,created_at,message_count FROM shiyu.conversations "
                    "WHERE user_id=%s ORDER BY created_at DESC LIMIT 100", (uid,))
                return await cursor.fetchall()
            if action == "create":
                cursor = await conn.execute(
                    "INSERT INTO shiyu.conversations(user_id,name,messages,message_count) "
                    "VALUES (%s,%s,%s,%s) RETURNING *",
                    (uid, record["name"], Jsonb(record["messages"]), len(record["messages"])))
                return await cursor.fetchone()
            if action == "delete":
                await conn.execute("DELETE FROM shiyu.conversations WHERE id=%s AND user_id=%s",
                                   (record_id, uid))
                return None
            if action == "read":
                cursor = await conn.execute(
                    "SELECT * FROM shiyu.conversations WHERE id=%s AND user_id=%s", (record_id, uid))
                row = await cursor.fetchone()
                if row is None:
                    raise HTTPException(404, "记录不存在")
                return row
            raise ValueError("Unknown operation")
    except psycopg.Error:
        raise HTTPException(503, "云端数据库暂时不可用") from None
