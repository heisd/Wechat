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
LABELS = {'image': '[图片]', 'video': '[视频]', 'audio': '[语音]', 'file': '[文件]'}
MEDIA_SUBDIRS = {'image': 'images', 'video': 'videos', 'audio': 'voices', 'file': 'files'}
# Tag and attribute names from WeChat message XML. Balanced spans below are the
# source of truth; this list only rejects a bare <msg> that is not a payload.
_PROTOCOL_TAGS = ('msg', 'emoji', 'img', 'voicemsg', 'videomsg', 'video', 'voipmsg', 'voipinvitemsg', 'appmsg', 'sysmsg', 'revokemsg', 'location', 'wcpayinfo')
_TAG_RE = re.compile(r'</?(' + '|'.join(_PROTOCOL_TAGS) + r')\b[^<>]*?/?>', re.I)
_SPECIFIC_RE = re.compile(r'<(?:emoji|img|voicemsg|videomsg|video|voipmsg|voipinvitemsg|appmsg|sysmsg|revokemsg|location|wcpayinfo)\b|(?:cdnurl|aeskey|inviteid|roomid|roomkey|voicelength|md5|fromusername)\s*=', re.I)
_ENTITY_RE = re.compile(r'&(?:amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});', re.I)
_CDATA_RE = re.compile(r'<!\[CDATA\[([\s\S]*?)\]\]>', re.I)
_COMMENT_RE = re.compile(r'<!--[\s\S]*?-->')
_LEADING_LABEL_RE = re.compile(r'^(?:\[[^\]\n]{1,30}\]\s*)+')
_MARKUP_TAGS = frozenset('msg emoji img voicemsg videomsg video voipmsg voipinvitemsg appmsg sysmsg revokemsg location wcpayinfo title des'.split())

def strip_markup(text: str) -> str:
    text = _CDATA_RE.sub(r'\1', text)
    text = _COMMENT_RE.sub(' ', text)
    text = _ENTITY_RE.sub(' ', text)
    out: list[str] = []
    index = 0
    length = len(text)
    while index < length:
        if text[index] != '<':
            out.append(text[index])
            index += 1
            continue
        cursor = index + 1
        if cursor < length and text[cursor] == '/':
            cursor += 1
        start = cursor
        while cursor < length and (text[cursor].isalnum() or text[cursor] in ':-_'):
            cursor += 1
        if text[start:cursor].lower() not in _MARKUP_TAGS:
            out.append('<')
            index += 1
            continue
        close = text.find('>', cursor)
        if close < 0:
            out.append(text[index:])
            break
        out.append(' ')
        index = close + 1
    return re.sub(r'\s+', ' ', ''.join(out)).strip()

def payload_spans(text: str) -> list[str]:
    """Outermost WeChat XML documents, ignoring a bare <msg> wrapper with no protocol body."""
    spans, stack = [], []
    for match in _TAG_RE.finditer(text):
        token, name = match.group(0), match.group(1).lower()
        if token.startswith('</'):
            while stack:
                start, open_name = stack.pop()
                if open_name == name:
                    if not stack:
                        spans.append(text[start:match.end()])
                    break
        elif token.endswith('/>'):
            if not stack:
                spans.append(token)
        else:
            stack.append((match.start(), name))
    kept = [span for span in spans if _SPECIFIC_RE.search(span)]
    if kept:
        return kept
    if _SPECIFIC_RE.search(text):
        residue = strip_markup(text)
        if len(text) - len(residue) > 80 and len(text) - len(residue) > 2 * len(residue):
            return [text]
    return []

def label_for(payload: str, raw_type=None) -> str:
    low = payload.lower()
    raw = str(raw_type) if raw_type is not None else ''
    if '<emoji' in low or raw in ('动画表情', '表情'):
        return '[动画表情]'
    if '<img' in low or raw in ('图片', '图像'):
        return '[图片]'
    if '<voicemsg' in low or raw in ('语音', '音频'):
        return '[语音]'
    if '<videomsg' in low or re.search(r'<video\b', payload, re.I) or raw == '视频':
        return '[视频]'
    if '<voip' in low or raw in ('音视频通话', '通话'):
        return '[音视频通话]'
    if '<location' in low or raw == '位置':
        return '[位置]'
    if 'wcpayinfo' in low or raw == '红包':
        return '[红包]'
    if '<revokemsg' in low:
        return '[撤回]'
    if '<sysmsg' in low or raw == '系统消息':
        return '[系统消息]'
    if '<appmsg' in low or raw == '文件/链接/卡片':
        return '[文件/链接/卡片]'
    if raw.strip():
        return '[' + raw.strip() + ']'
    return '[消息]'

def _tag_text(payload: str, tag: str) -> str:
    match = re.search(rf'<{tag}\b[^>]*>(?:\s*<!\[CDATA\[(.*?)\]\]>|([^<]*))</{tag}>', payload, re.I | re.S)
    if not match:
        return ''
    return (match.group(1) if match.group(1) is not None else match.group(2) or '').strip()

def app_text(payload: str) -> str:
    parts = []
    for tag in ('title', 'des'):
        value = _tag_text(payload, tag)
        if value and not value.lower().startswith('http') and not re.fullmatch(r'[0-9a-fA-F]{16,}', value) and len(value) <= 500:
            parts.append(value)
    return ' '.join(parts)

def chinese_status(payload: str) -> str:
    text = strip_markup(payload)
    parts = re.findall(r'[\u4e00-\u9fff][\u4e00-\u9fff0-9:：]{0,20}(?:\s*\d{1,2}:\d{2}(?::\d{2})?)?', text)
    unique = []
    for part in parts:
        part = part.strip()
        if part and part not in unique:
            unique.append(part)
    return ' '.join(unique)[:40].strip()

def _decode_entities(text: str) -> str:
    def replace(match: re.Match) -> str:
        body = match.group(1).lower()
        named = {'amp': '&', 'lt': '<', 'gt': '>', 'quot': '"', 'apos': "'", 'nbsp': ' '}
        if body in named:
            return named[body]
        code = int(body[2:], 16) if body.startswith('#x') else int(body[1:])
        return chr(code) if 0 < code < 0x110000 else match.group(0)
    return re.sub(r'&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);', replace, text, flags=re.I)

def clean_message_content(content: str, raw_type=None) -> str:
    """Replace a WeChat XML/protocol body with a short placeholder. Ordinary text is unchanged."""
    if not isinstance(content, str):
        return ''
    raw = content.strip()
    if '<' not in raw and not _ENTITY_RE.search(raw):
        return raw
    decoded = _decode_entities(raw) if _ENTITY_RE.search(raw) else raw
    if '<' not in decoded:
        return raw
    spans = payload_spans(decoded)
    if not spans:
        return raw
    payload = '\n'.join(spans)
    label = label_for(payload, raw_type)
    outside = decoded
    for span in spans:
        outside = outside.replace(span, ' ', 1)
    outside = strip_markup(outside)
    outside = _LEADING_LABEL_RE.sub('', outside).strip()
    outside = re.sub(r'^(?:wxid_[\w-]+)\s*[:：]\s*', '', outside).strip()
    outside = re.sub(r'\s+', ' ', outside).strip()
    if outside.strip('[]') == label.strip('[]'):
        outside = ''
    descriptive = app_text(payload)
    inner = '' if descriptive else chinese_status(payload).replace(label.strip('[]'), '').strip()
    human = descriptive or inner
    pieces, seen = [], set()
    for piece in (outside, label, human):
        if piece and piece not in seen:
            seen.add(piece)
            pieces.append(piece)
    return ' '.join(pieces).strip() or label

def present_content(content: str, raw_type, meta: dict, *, summarize: bool) -> str:
    content = content.strip()
    title = ' '.join(filter(None, [(meta.get('title') or '').strip(), (meta.get('description') or '').strip()]))
    detected = _decode_entities(content) if _ENTITY_RE.search(content) else content
    if payload_spans(detected):
        cleaned = clean_message_content(content, raw_type)
        if title and title not in cleaned:
            return f'{label_for(content, raw_type)} {title}'.strip()
        return cleaned
    if not summarize:
        return content or '[空文字消息]'
    label = '[' + str(raw_type) + ']'
    if not content:
        return label
    if content == label or content.startswith(label):
        return content
    if title:
        return f'{label} {title}'.strip()
    return f'{label} {content}'.strip()

def resolve_media_row(rows: list[dict], local_type: int, shard: str | None) -> dict | None:
    """Pick a media row when WeChat stores a composite local_type.

    The reader looks up an exact code such as 34. WeChat 4.x often stores the
    same message as high_bits|34, so the exact lookup misses a voice or image
    that is on disk and the export keeps only the XML duration.
    """
    if isinstance(local_type, bool) or not isinstance(local_type, int):
        return None
    base = local_type & 0xFFFFFFFF
    matches = []
    for row in rows:
        value = row.get('local_type')
        if isinstance(value, bool) or not isinstance(value, int) or not row.get('server_id'):
            continue
        if (value & 0xFFFFFFFF) == base:
            matches.append(row)
    if shard:
        exact = [row for row in matches if row.get('shard') == shard]
        if exact:
            matches = exact
    if not matches:
        return None
    chosen = dict(matches[0])
    chosen['local_type'] = base
    return chosen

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
    video = root if root.tag == 'videomsg' else root.find('.//videomsg')
    if video is not None:
        try:
            seconds = float(video.get('playlength', ''))
            if math.isfinite(seconds) and seconds >= 0:
                result['video_duration'] = seconds
        except ValueError:
            pass
    return result

def normalize_row(row: dict, nickname: Callable[[str], str], self_id: str) -> tuple[dict, bool]:
    raw_type = row.get('type', '未知消息')
    content = row.get('content', '')
    if not isinstance(content, str):
        content = ''
    meta = xml_metadata(content)
    type_map = {'文本': 'text', '文字': 'text', 'text': 'text', 1: 'text', '图片': 'image', 'image': 'image', 3: 'image', '视频': 'video', 'video': 'video', 43: 'video', '语音': 'audio', 'audio': 'audio', 34: 'audio', '文件': 'file', 'file': 'file'}
    kind = type_map.get(raw_type)
    if raw_type in ('文件/链接/卡片', 49, (6 << 32) | 49):
        kind = 'file' if meta.get('subtype') == '6' or raw_type == (6 << 32) | 49 else None
    summary = kind is None
    if summary:
        kind = 'text'
        content = present_content(content, raw_type, meta, summarize=True)
    elif kind != 'text':
        content = LABELS[kind]
    else:
        content = present_content(content, raw_type, meta, summarize=False)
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
        if kind == 'video' and 'video_duration' in meta:
            message['attachment']['duration'] = meta['video_duration']
    return message, summary

def attach_file(message: dict, source: Path, destination: Path, index: int, used_bytes: int, count: int) -> tuple[int, str | None]:
    """Copy only the requested media file into a categorized media subdirectory."""
    if not source.is_file():
        return 0, '本地附件缺失'
    size = source.stat().st_size
    if size > MAX_ASSET_BYTES:
        return 0, '附件超过 50 MB，未打包'
    if used_bytes + size > MAX_TOTAL_ASSET_BYTES or count >= MAX_ASSETS:
        return 0, '达到附件总量上限，未打包'
    filename = safe_name(source.name)
    category = MEDIA_SUBDIRS.get(message.get('type', ''), 'files')
    relative = Path('media') / category / f'{index:06d}' / filename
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
