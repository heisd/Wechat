import os
import json
from datetime import datetime
from uuid import UUID
from typing import Annotated
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

load_dotenv()
app = FastAPI(title="拾语 API", version="0.1.0")
security = HTTPBearer()
MAX_BODY = 10 * 1024 * 1024

@app.middleware("http")
async def limit_body(request: Request, call_next):
    if request.method in ("POST", "PUT", "PATCH"):
        from starlette.responses import JSONResponse
        size = 0
        chunks = []
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_BODY:
                return JSONResponse({"detail": "请求不能超过 10 MB"}, status_code=413)
            chunks.append(chunk)
        request._body = b"".join(chunks)
    return await call_next(request)

def config():
    url, key = os.getenv("SUPABASE_URL", "").rstrip("/"), os.getenv("SUPABASE_ANON_KEY", "")
    if not url or not key:
        raise HTTPException(503, "尚未配置 Supabase")
    return url, key

async def identity(credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)]):
    url, key = config()
    headers = {"apikey": key, "Authorization": f"Bearer {credentials.credentials}"}
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.get(f"{url}/auth/v1/user", headers=headers)
        if response.status_code != 200:
            raise HTTPException(401, "登录已过期，请重新登录")
        return {"id": response.json()["id"], "headers": headers}
    except httpx.HTTPError:
        raise HTTPException(503, "认证服务暂时不可用")

class Message(BaseModel):
    sender: str = Field(min_length=1, max_length=200)
    timestamp: datetime
    content: str = Field(min_length=1, max_length=100000)

class Conversation(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    messages: list[Message] = Field(min_length=1, max_length=50000)

async def database(method, resource, user, **kwargs):
    url, _ = config()
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.request(method, f"{url}/rest/v1/{resource}", headers={**user["headers"], "Prefer": "return=representation"}, **kwargs)
        if response.is_error:
            raise HTTPException(502, "数据库请求失败，请检查表结构及访问策略")
        return response.json() if response.content else None
    except httpx.HTTPError:
        raise HTTPException(503, "数据库暂时不可用")

@app.get("/api/health")
def health():
    return {"status": "ok", "configured": bool(os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_ANON_KEY"))}

@app.get("/api/conversations")
async def list_conversations(user=Depends(identity)):
    return await database("GET", "conversations?select=id,name,created_at,message_count&order=created_at.desc&limit=100", user)

@app.get("/api/conversations/{conversation_id}")
async def get_conversation(conversation_id: UUID, user=Depends(identity)):
    rows = await database("GET", f"conversations?id=eq.{conversation_id}&select=*", user)
    if not rows:
        raise HTTPException(404, "记录不存在")
    return rows[0]

@app.post("/api/conversations", status_code=201)
async def create_conversation(body: Conversation, user=Depends(identity)):
    record = {"user_id": user["id"], "name": body.name, "messages": [m.model_dump(mode="json") for m in body.messages], "message_count": len(body.messages)}
    return (await database("POST", "conversations", user, json=record))[0]

@app.delete("/api/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: UUID, user=Depends(identity)):
    await database("DELETE", f"conversations?id=eq.{conversation_id}", user)
