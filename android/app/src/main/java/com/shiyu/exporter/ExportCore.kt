package com.shiyu.exporter

import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

enum class MediaKind(
    val shiyuType: String,
    val subdir: String,
    val label: String,
) {
    IMAGE("image", "images", "[图片]"),
    VIDEO("video", "videos", "[视频]"),
    AUDIO("audio", "voices", "[语音]"),
    FILE("file", "files", "[文件]"),
}

data class ExportedMediaRecord(
    val sender: String,
    val timestampMillis: Long,
    val kind: MediaKind,
    val fileName: String,
    val relativePath: String,
    val sizeBytes: Long,
    val mimeType: String?,
    val durationSeconds: Double? = null,
)

object ExportCore {
    const val VERSION = "0.2.1"
    const val DEFAULT_USER_NAME = "微信好友"
    const val MAX_ASSET_BYTES = 50L * 1024L * 1024L
    const val MAX_TOTAL_ASSET_BYTES = 200L * 1024L * 1024L
    const val MAX_ASSETS = 1000
    const val MAX_JSON_BYTES = 5 * 1024 * 1024

    private val IMAGE_EXTS = setOf("jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "heic", "heif")
    private val VIDEO_EXTS = setOf("mp4", "m4v", "mov", "webm", "ogv", "3gp", "mkv")
    private val AUDIO_EXTS = setOf("mp3", "wav", "m4a", "aac", "ogg", "oga", "opus", "flac", "amr", "silk", "slk")
    private val DOC_EXTS = setOf("pdf", "txt", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "zip", "csv", "md")
    private val WECHAT_PATH_TOKENS = listOf("weixin", "wechat", "micromsg")
    private val WECHAT_ACCOUNT_HASH = Regex("""^[0-9a-f]{32}$""", RegexOption.IGNORE_CASE)
    private val UNSAFE_CHARS = Regex("""[<>:"/\\|?*\u0000-\u001f\u007f]""")
    private val RESERVED_NAMES = Regex("""^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)""", RegexOption.IGNORE_CASE)

    fun normalizeUserName(raw: String?): String {
        val cleaned = raw
            ?.replace(Regex("""[\r\n\t]+"""), " ")
            ?.trim()
            ?.take(40)
            .orEmpty()
        return cleaned.ifEmpty { DEFAULT_USER_NAME }
    }

    fun isWeChatMediaPath(relativeOrFullPath: String?): Boolean {
        if (relativeOrFullPath.isNullOrBlank()) return false
        val lower = relativeOrFullPath.lowercase(Locale.ROOT)
        return WECHAT_PATH_TOKENS.any { lower.contains(it) }
    }

    fun extractSourceGroup(relativeOrFullPath: String?, fallback: String = "微信本地目录"): String {
        if (relativeOrFullPath.isNullOrBlank()) return fallback
        val segments = relativeOrFullPath
            .replace('\\', '/')
            .split('/')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        if (segments.isEmpty()) return fallback

        val accountHash = segments.firstOrNull { WECHAT_ACCOUNT_HASH.matches(it) }
        if (accountHash != null) {
            return "微信账号 (${accountHash.take(8)})"
        }

        val withoutFile = if (segments.last().contains('.')) segments.dropLast(1) else segments
        val normalized = withoutFile.ifEmpty { segments }
        val relevant = normalized.takeLast(2).joinToString("/")
        return relevant.ifEmpty { fallback }
    }

    fun matchesDaysLimit(timestampMillis: Long, daysLimit: Int?, nowMillis: Long): Boolean {
        if (daysLimit == null || daysLimit <= 0) return true
        if (timestampMillis <= 0L) return false
        val cutoff = nowMillis - daysLimit.toLong() * 24L * 60L * 60L * 1000L
        return timestampMillis >= cutoff
    }

    fun classifyMedia(fileName: String, mimeType: String?): MediaKind? {
        val mime = mimeType?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val ext = fileName.substringAfterLast('.', "").lowercase(Locale.ROOT)
        return when {
            mime.startsWith("image/") || ext in IMAGE_EXTS -> MediaKind.IMAGE
            mime.startsWith("video/") || ext in VIDEO_EXTS -> MediaKind.VIDEO
            mime.startsWith("audio/") || ext in AUDIO_EXTS -> MediaKind.AUDIO
            ext in DOC_EXTS || (mime.isNotEmpty() && mime != "application/octet-stream") -> MediaKind.FILE
            else -> null
        }
    }

    fun safeFileName(value: String, fallback: String = "附件"): String {
        var name = UNSAFE_CHARS.replace(value, "_").trim(' ', '.').take(120)
        if (name.isEmpty() || name == "." || name == "..") return fallback
        if (RESERVED_NAMES.containsMatchIn(name)) {
            name = "_$name"
        }
        return name
    }

    fun buildExportFolderName(userName: String, stamp: String): String {
        val prefix = safeFileName(normalizeUserName(userName), DEFAULT_USER_NAME).take(32)
        return "$prefix-$stamp"
    }

    fun buildJsonFileName(userName: String): String {
        val prefix = safeFileName(normalizeUserName(userName), DEFAULT_USER_NAME).take(32)
        return "$prefix-001.json"
    }

    fun buildRelativePath(kind: MediaKind, index: Int, fileName: String): String {
        val padded = index.toString().padStart(6, '0')
        return "media/${kind.subdir}/$padded/${safeFileName(fileName)}"
    }

    fun formatIsoUtc(timestampMillis: Long): String {
        val clamped = if (timestampMillis > 0L) timestampMillis else System.currentTimeMillis()
        return DateTimeFormatter.ISO_OFFSET_DATE_TIME.format(
            Instant.ofEpochMilli(clamped).atOffset(ZoneOffset.UTC)
        )
    }

    fun jsonEscape(value: String): String {
        val sb = StringBuilder(value.length + 16)
        sb.append('"')
        for (ch in value) {
            when (ch) {
                '\\' -> sb.append("\\\\")
                '"' -> sb.append("\\\"")
                '\b' -> sb.append("\\b")
                '\u000C' -> sb.append("\\f")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch.code < 0x20) {
                    sb.append(String.format(Locale.ROOT, "\\u%04x", ch.code))
                } else {
                    sb.append(ch)
                }
            }
        }
        sb.append('"')
        return sb.toString()
    }

    fun buildShiyuJson(records: List<ExportedMediaRecord>): String {
        val sorted = records.sortedBy { it.timestampMillis }
        val items = sorted.map { record ->
            val attachmentFields = mutableListOf(
                "\"name\":${jsonEscape(record.fileName)}",
                "\"path\":${jsonEscape(record.relativePath)}",
                "\"size\":${record.sizeBytes}"
            )
            if (!record.mimeType.isNullOrBlank()) {
                attachmentFields.add("\"mimeType\":${jsonEscape(record.mimeType)}")
            }
            if (record.durationSeconds != null && record.durationSeconds.isFinite() && record.durationSeconds >= 0.0) {
                val rounded = Math.round(record.durationSeconds * 10.0) / 10.0
                attachmentFields.add("\"duration\":$rounded")
            }
            buildString {
                append('{')
                append("\"sender\":${jsonEscape(record.sender)},")
                append("\"timestamp\":${jsonEscape(formatIsoUtc(record.timestampMillis))},")
                append("\"type\":${jsonEscape(record.kind.shiyuType)},")
                append("\"content\":${jsonEscape(record.kind.label)},")
                append("\"attachment\":{${attachmentFields.joinToString(",")}}")
                append('}')
            }
        }
        return "[${items.joinToString(",")}]"
    }

    fun buildExportReport(
        name: String,
        records: List<ExportedMediaRecord>,
        skipped: Int,
        totalBytes: Long,
        jsonFileName: String,
        sourceGroups: List<String> = emptyList(),
    ): String {
        val counts = MediaKind.entries.associateWith { kind -> records.count { it.kind == kind } }
        val escapedSources = sourceGroups.distinct().joinToString(", ") { jsonEscape(it) }
        return buildString {
            append("{\n")
            append("  \"status\": \"complete\",\n")
            append("  \"platform\": \"android\",\n")
            append("  \"version\": ${jsonEscape(VERSION)},\n")
            append("  \"name\": ${jsonEscape(name)},\n")
            append("  \"selected_user\": ${jsonEscape(name)},\n")
            append("  \"source_groups\": [$escapedSources],\n")
            append("  \"message_count\": ${records.size},\n")
            append("  \"files\": [${jsonEscape(jsonFileName)}],\n")
            append("  \"attachment_count\": ${records.size},\n")
            append("  \"attachment_counts\": {\n")
            append("    \"image\": ${counts[MediaKind.IMAGE] ?: 0},\n")
            append("    \"video\": ${counts[MediaKind.VIDEO] ?: 0},\n")
            append("    \"audio\": ${counts[MediaKind.AUDIO] ?: 0},\n")
            append("    \"file\": ${counts[MediaKind.FILE] ?: 0}\n")
            append("  },\n")
            append("  \"attachment_bytes\": $totalBytes,\n")
            append("  \"skipped_count\": $skipped,\n")
            append("  \"note\": \"由拾语 Android 导出助手在本地整理。包含所选用户对应的微信图片、视频、语音与文件，可直接导入拾语网页播放与回看。\"\n")
            append("}\n")
        }
    }

    fun buildReadmeText(userName: String = DEFAULT_USER_NAME): String {
        val displayUser = normalizeUserName(userName)
        return """
            拾语 Android 导入说明（目标用户：$displayUser）

            1. 打开拾语网页（或切换至本应用底部「拾语网页」标签）。
            2. 点击「导入我的聊天」，选择本目录中的 JSON 文件（${buildJsonFileName(displayUser)}）。
            3. 再选择本导出目录（保留 media/images、media/videos、media/voices、media/files 结构）关联媒体附件。
            4. 导入完成后即可直接在网页中按用户查看、预览图片并在线播放视频与语音，所有媒体原文件仅留在本机。

            说明：免 Root 模式下 Android 无法读取微信加密好友数据库；你可以在本应用内选择/新建目标用户，
            并通过目录、时间范围或逐项勾选精准导出该用户的媒体文件。若需导出完整文字聊天记录，
            请使用微信内置「迁移到电脑」并配合拾语 Windows 桌面版导出助手。
        """.trimIndent() + "\n"
    }
}
