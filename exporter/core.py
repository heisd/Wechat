"""与桌面及微信依赖无关的格式转换、附件整理和分卷输出。"""
from __future__ import annotations

import json
import math
import re
import shutil
import wave
import mimetypes
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

MAX_JSON_BYTES = 5 * 1024 * 1024
MAX_MESSAGES = 50000
MAX_ASSET_BYTES = 50 * 1024 * 1024
MAX_TOTAL_ASSET_BYTES = 200 * 1024 * 1024
MAX_ASSETS = 1000
LABELS = {'image': '[图片]', 'audio': '[语音]', 'file': '[文件]'}

def safe_name(value: str, fallback: str = '附件') -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', '_', str(value)).strip(' .')[:120]
    if not name or name in ('.', '..'):
        return fallback
    if re.match(r'^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)', name, re.I):
        name = '_' + name
    return name

def xml_metadata(content: str) -> dict:
    if '<' not in content or len(content) > 100000 or '<!DOCTYPE' in content.upper():
        return {}
    # Some WeChat group payloads have a sender prefix before their XML.
    xml = content[content.find('<'):]
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        return {}
    app = root if root.tag == 'appmsg' else root.find('.//appmsg')
    result = {}
    if app is not None:
        result['subtype'] = app.findtext('type')
        result['title'] = app.findtext('title') or ''
        result['description'] = app.findtext('des') or ''
    voice = root if root.tag == 'voicemsg' else root.find('.//voicemsg')
    if voice is not None:
        try:
            milliseconds = float(voice.get('voicelength', ''))
            if math.isfinite(milliseconds) and milliseconds >= 0:
                result['duration'] = milliseconds / 1000
        except ValueError:
            pass
    return result

def normalize_row(row: dict, nickname: Callable[[str], str], self_id: str) -> tuple[dict, bool]:
    raw_type = row.get('type', '未知消息')
    content = row.get('content', '')
    if not isinstance(content, str):
        content = ''
    meta = xml_metadata(content)
    type_map = {'文本': 'text', '文字': 'text', 'text': 'text', 1: 'text', '图片': 'image', 'image': 'image', 3: 'image', '语音': 'audio', 'audio': 'audio', 34: 'audio', '文件': 'file', 'file': 'file'}
    kind = type_map.get(raw_type)
    if raw_type in ('文件/链接/卡片', 49, (6 << 32) | 49):
        kind = 'file' if meta.get('subtype') == '6' or raw_type == (6 << 32) | 49 else None
    summary = kind is None
    if summary:
        kind = 'text'
        content = '[' + str(raw_type) + '] ' + (' '.join(filter(None, [meta.get('title'), meta.get('description')])) if meta else content)
    elif kind != 'text':
        content = LABELS[kind]
    else:
        content = content.strip() or '[空文字消息]'
    if len(content.encode('utf-16-le')) // 2 > 100000:
        raise ValueError('单条消息超过网页的 100,000 字符上限，已停止导出，避免截断正文')
    sender_id = row.get('sender_username') or ''
    sender = '我' if sender_id and sender_id == self_id else nickname(sender_id) if sender_id else '未知发送人'
    sender = str(sender).strip() or sender_id or '未知发送人'
    stamp = row.get('create_time')
    if isinstance(stamp, bool) or not isinstance(stamp, (int, float)) or not math.isfinite(stamp):
        raise ValueError('消息时间无效，已停止导出，避免生成错误记录')
    sender = sender.encode('utf-16-le')[:400].decode('utf-16-le', errors='ignore')
    message = {'sender': sender, 'timestamp': datetime.fromtimestamp(stamp, timezone.utc).isoformat(), 'content': content, 'type': kind}
    if kind != 'text':
        message['attachment'] = {}
        if kind == 'file' and meta.get('title'):
            message['attachment']['name'] = safe_name(meta['title'])
        if kind == 'audio' and 'duration' in meta:
            message['attachment']['duration'] = meta['duration']
    return message, summary

def attach_file(message: dict, source: Path, destination: Path, index: int, used_bytes: int, count: int) -> tuple[int, str | None]:
    """Copy only the requested media file; output paths always refer to this export."""
    if not source.is_file():
        return 0, '本地附件缺失'
    size = source.stat().st_size
    if size > MAX_ASSET_BYTES:
        return 0, '附件超过 50 MB，未打包'
    if used_bytes + size > MAX_TOTAL_ASSET_BYTES or count >= MAX_ASSETS:
        return 0, '达到附件总量上限，未打包'
    filename = safe_name(source.name)
    relative = Path('media') / f'{index:06d}' / filename
    target = destination / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    with source.open('rb') as incoming, target.open('xb') as outgoing:
        shutil.copyfileobj(incoming, outgoing)
    attachment = message.setdefault('attachment', {})
    attachment.update({'name': filename, 'path': relative.as_posix(), 'size': target.stat().st_size})
    mime = mimetypes.guess_type(filename)[0]
    if mime:
        attachment['mimeType'] = mime
    if message['type'] == 'audio' and source.suffix.lower() == '.wav':
        try:
            with wave.open(str(target), 'rb') as audio:
                attachment['duration'] = audio.getnframes() / audio.getframerate()
        except (OSError, wave.Error, EOFError, ZeroDivisionError):
            pass
    return target.stat().st_size, None

def write_parts(messages: list[dict], directory: Path, name: str, *, max_bytes: int = MAX_JSON_BYTES) -> list[str]:
    if not messages:
        raise ValueError('所选会话没有可导出的消息')
    parts, current, size = [], [], 2
    def flush():
        nonlocal current, size
        filename = f'{safe_name(name, "聊天记录")}-{len(parts)+1:03d}.json'
        with (directory / filename).open('xb') as out:
            out.write(b'[' + b','.join(current) + b']')
        parts.append(filename)
        current, size = [], 2
    for message in sorted(messages, key=lambda m: m['timestamp']):
        encoded = json.dumps(message, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
        if len(encoded) + 2 > max_bytes:
            raise ValueError('单条消息超出文件大小上限，无法生成可导入记录')
        extra = len(encoded) + bool(current)
        if current and (size + extra > max_bytes or len(current) >= MAX_MESSAGES):
            flush()
            extra = len(encoded)
        current.append(encoded)
        size += extra
    if current:
        flush()
    return parts
