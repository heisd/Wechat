import os
import json
import math
from datetime import datetime
from uuid import UUID
from typing import Annotated, Literal
import re
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, field_validator, model_validator

from . import neon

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
    if neon.enabled():
        return await neon.identity(credentials.credentials)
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

class Attachment(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    path: str | None = Field(default=None, min_length=1, max_length=1024)
    mimeType: str | None = Field(default=None, min_length=1, max_length=200)
    size: int | None = Field(default=None, ge=0, le=9007199254740991, strict=True)
    duration: float | None = Field(default=None, ge=0, allow_inf_nan=False, strict=True)

    @field_validator('name', 'mimeType')
    @classmethod
    def nonempty(cls, value):
        if value is not None and not value.strip():
            raise ValueError('附件字段不能为空白')
        return value

    @field_validator('path')
    @classmethod
    def local_path(cls, value):
        if value is None:
            return value
        value = value.replace('\\', '/')
        if value.startswith('./'):
            value = value[2:]
        if (not value or value.startswith('/') or re.search(r'[:\x00-\x1f\x7f?#]', value)
                or any(part in ('', '.', '..') for part in value.split('/'))):
            raise ValueError('附件必须使用相对路径')
        return value

class CallFact(BaseModel):
    outcome: Literal['connected', 'interrupted', 'answeredElsewhere', 'rejected', 'rejectedElsewhere', 'declined', 'cancelled', 'cancelledByOther', 'missed', 'unanswered', 'busy', 'invite', 'other']
    durationSeconds: float | None = None
    roomId: str | None = None
    roomType: Literal['voice', 'video'] | None = None
    initiator: Literal['me', 'other'] | None = None

    @field_validator('durationSeconds')
    @classmethod
    def duration(cls, value):
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0 or value > 7 * 24 * 3600:
            raise ValueError('通话时长无效')
        return value

    @field_validator('roomId')
    @classmethod
    def room(cls, value):
        if value is None:
            return None
        value = value.strip()
        if not value or value == '0' or len(value) > 64 or re.search(r'[^\w.-]', value):
            raise ValueError('roomid 无效')
        return value

class Message(BaseModel):
    sender: str = Field(min_length=1, max_length=200)
    timestamp: datetime
    content: str = Field(default='', max_length=100000)
    type: Literal['text', 'image', 'video', 'audio', 'file'] = 'text'
    attachment: Attachment | None = None
    transcript: str | None = Field(default=None, max_length=100000)
    extractedText: str | None = Field(default=None, max_length=100000)
    call: CallFact | None = None

    @model_validator(mode='before')
    @classmethod
    def infer_legacy_type(cls, data):
        if isinstance(data, dict) and 'type' not in data and isinstance(data.get('content'), str):
            match = re.fullmatch(r'\[(图片|视频|语音|音频|文件)\](?:\s.*)?', data['content'].strip())
            if match:
                data = {**data, 'type': {'图片':'image', '视频':'video', '语音':'audio', '音频':'audio', '文件':'file'}[match[1]]}
        return data

    @model_validator(mode='after')
    def validate_message(self):
        self.sender = self.sender.strip()
        if not self.sender:
            raise ValueError('发送人不能为空')
        if not self.content.strip():
            if self.type == 'text':
                raise ValueError('文字消息内容不能为空')
            self.content = '[' + {'image':'图片', 'video':'视频', 'audio':'语音', 'file':'文件'}[self.type] + ']'
        return self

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
    if neon.enabled():
        return {"status": "ok" if neon.configured() else "unconfigured", "configured": neon.configured(), "provider": "neon"}
    return {"status": "ok", "configured": bool(os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_ANON_KEY"))}

@app.get("/api/conversations")
async def list_conversations(user=Depends(identity)):
    if neon.enabled():
        return await neon.conversations(user, "list")
    return await database("GET", "conversations?select=id,name,created_at,message_count&order=created_at.desc&limit=100", user)

@app.get("/api/conversations/{conversation_id}")
async def get_conversation(conversation_id: UUID, user=Depends(identity)):
    if neon.enabled():
        return await neon.conversations(user, "read", conversation_id)
    rows = await database("GET", f"conversations?id=eq.{conversation_id}&select=*", user)
    if not rows:
        raise HTTPException(404, "记录不存在")
    return rows[0]

@app.post("/api/conversations", status_code=201)
async def create_conversation(body: Conversation, user=Depends(identity)):
    messages = []
    for message in body.messages:
        item = message.model_dump(mode="json")
        if item.get("call") is None:
            item.pop("call", None)
        messages.append(item)
    record = {"user_id": user["id"], "name": body.name, "messages": messages, "message_count": len(body.messages)}
    if neon.enabled():
        return await neon.conversations(user, "create", record=record)
    return (await database("POST", "conversations", user, json=record))[0]

@app.delete("/api/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: UUID, user=Depends(identity)):
    if neon.enabled():
        return await neon.conversations(user, "delete", conversation_id)
    await database("DELETE", f"conversations?id=eq.{conversation_id}", user)
