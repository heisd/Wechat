package com.shiyu.exporter

import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.documentfile.provider.DocumentFile
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

data class ExportSummary(
    val userName: String,
    val exportDir: File,
    val zipFile: File,
    val jsonFile: File,
    val totalCount: Int,
    val imageCount: Int,
    val videoCount: Int,
    val audioCount: Int,
    val fileCount: Int,
    val skippedCount: Int,
    val totalBytes: Long,
    val sourceGroups: List<String>,
)

data class MediaCandidate(
    val id: String,
    val uri: Uri,
    val name: String,
    val mimeType: String?,
    val kind: MediaKind,
    val sizeBytes: Long,
    val timestampMillis: Long,
    val durationSeconds: Double?,
    val sourceGroup: String,
)

class AndroidMediaExporter(private val context: Context) {

    fun scan(
        selectedKinds: Set<MediaKind>,
        customTreeUri: Uri?,
        daysLimit: Int? = null,
        onProgress: (String) -> Unit = {},
    ): List<MediaCandidate> {
        require(selectedKinds.isNotEmpty()) { "请至少选择一种媒体类型（图片/视频/语音/文件）" }
        onProgress("正在扫描本机微信图片、视频、语音与文件…")

        val candidates = mutableListOf<MediaCandidate>()
        if (customTreeUri != null) {
            collectFromDocumentTree(customTreeUri, selectedKinds, candidates)
        }
        collectFromMediaStore(selectedKinds, candidates)

        val now = System.currentTimeMillis()
        return candidates
            .filter { ExportCore.matchesDaysLimit(it.timestampMillis, daysLimit, now) }
            .distinctBy { "${it.name}:${it.sizeBytes}:${it.timestampMillis / 1000L}" }
            .sortedByDescending { it.timestampMillis }
    }

    fun export(
        userName: String,
        selectedKinds: Set<MediaKind>,
        customTreeUri: Uri?,
        daysLimit: Int? = null,
        onProgress: (String) -> Unit,
    ): ExportSummary {
        val candidates = scan(selectedKinds, customTreeUri, daysLimit, onProgress)
        if (candidates.isEmpty()) {
            throw IllegalStateException("未在当前时间范围或微信目录中找到可导出的媒体文件。可放宽时间范围、先在微信中保存图片/视频，或点击选择自定义文件夹。")
        }
        return exportCandidates(userName, candidates, onProgress)
    }

    fun exportCandidates(
        userName: String,
        candidates: List<MediaCandidate>,
        onProgress: (String) -> Unit,
    ): ExportSummary {
        if (candidates.isEmpty()) {
            throw IllegalStateException("未选择任何要导出的媒体文件。")
        }
        val cleanUser = ExportCore.normalizeUserName(userName)
        val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date())
        val folderName = ExportCore.buildExportFolderName(cleanUser, stamp)
        val rootParent = File(context.getExternalFilesDir(null) ?: context.cacheDir, "ShiyuExports")
        val exportDir = File(rootParent, folderName).apply { mkdirs() }
        val zipFile = File(rootParent, "$folderName.zip")

        val records = mutableListOf<ExportedMediaRecord>()
        val usedSources = linkedSetOf<String>()
        var totalBytes = 0L
        var skipped = 0
        var index = 0

        for (item in candidates) {
            if (records.size >= ExportCore.MAX_ASSETS || item.sizeBytes <= 0L || item.sizeBytes > ExportCore.MAX_ASSET_BYTES) {
                skipped++
                continue
            }
            if (totalBytes + item.sizeBytes > ExportCore.MAX_TOTAL_ASSET_BYTES) {
                skipped++
                continue
            }
            index++
            val safeName = ExportCore.safeFileName(item.name)
            val relativePath = ExportCore.buildRelativePath(item.kind, index, safeName)
            val target = File(exportDir, relativePath)
            target.parentFile?.mkdirs()

            val copied = copyUriToFile(item.uri, target)
            if (copied <= 0L) {
                target.delete()
                skipped++
                continue
            }
            totalBytes += copied
            usedSources.add(item.sourceGroup)
            records.add(
                ExportedMediaRecord(
                    sender = cleanUser,
                    timestampMillis = item.timestampMillis,
                    kind = item.kind,
                    fileName = safeName,
                    relativePath = relativePath,
                    sizeBytes = copied,
                    mimeType = item.mimeType,
                    durationSeconds = item.durationSeconds,
                )
            )
            if (records.size % 10 == 0 || records.size == candidates.size) {
                onProgress("正在为「$cleanUser」整理 ${records.size} / ${candidates.size} 个媒体文件…")
            }
        }

        if (records.isEmpty()) {
            throw IllegalStateException("所选 ${candidates.size} 个文件均无法读取或超过单文件 50 MB / 总计 200 MB 限制。")
        }

        val jsonName = ExportCore.buildJsonFileName(cleanUser)
        val jsonFile = File(exportDir, jsonName)
        jsonFile.writeText(ExportCore.buildShiyuJson(records), Charsets.UTF_8)

        val sourceList = usedSources.toList()
        val reportFile = File(exportDir, "导出报告.json")
        reportFile.writeText(
            ExportCore.buildExportReport(cleanUser, records, skipped, totalBytes, jsonName, sourceList),
            Charsets.UTF_8
        )
        File(exportDir, "导出说明.txt").writeText(ExportCore.buildReadmeText(cleanUser), Charsets.UTF_8)

        onProgress("正在生成「$cleanUser」的 ZIP 导出包…")
        zipDirectory(exportDir, zipFile)

        return ExportSummary(
            userName = cleanUser,
            exportDir = exportDir,
            zipFile = zipFile,
            jsonFile = jsonFile,
            totalCount = records.size,
            imageCount = records.count { it.kind == MediaKind.IMAGE },
            videoCount = records.count { it.kind == MediaKind.VIDEO },
            audioCount = records.count { it.kind == MediaKind.AUDIO },
            fileCount = records.count { it.kind == MediaKind.FILE },
            skippedCount = skipped,
            totalBytes = totalBytes,
            sourceGroups = sourceList,
        )
    }

    private fun collectFromMediaStore(
        selectedKinds: Set<MediaKind>,
        out: MutableList<MediaCandidate>,
    ) {
        if (MediaKind.IMAGE in selectedKinds) {
            queryCollection(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaKind.IMAGE, hasDuration = false, out)
        }
        if (MediaKind.VIDEO in selectedKinds) {
            queryCollection(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, MediaKind.VIDEO, hasDuration = true, out)
        }
        if (MediaKind.AUDIO in selectedKinds) {
            queryCollection(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, MediaKind.AUDIO, hasDuration = true, out)
        }
        if (MediaKind.FILE in selectedKinds && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            queryDownloadsFiles(out)
        }
    }

    private fun queryDownloadsFiles(out: MutableList<MediaCandidate>) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val collectionUri = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val projection = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.MIME_TYPE,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED,
            MediaStore.MediaColumns.RELATIVE_PATH,
        )
        val cursor = try {
            context.contentResolver.query(
                collectionUri,
                projection,
                null,
                null,
                "${MediaStore.MediaColumns.DATE_MODIFIED} DESC",
            )
        } catch (_: SecurityException) {
            null
        } ?: return

        cursor.use { c ->
            val idIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
            val nameIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
            val mimeIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE)
            val sizeIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
            val modIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED)
            val pathIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.RELATIVE_PATH)

            while (c.moveToNext()) {
                val pathValue = c.getString(pathIdx)
                if (!ExportCore.isWeChatMediaPath(pathValue)) continue
                val name = c.getString(nameIdx) ?: continue
                val mime = c.getString(mimeIdx)
                if (ExportCore.classifyMedia(name, mime) != MediaKind.FILE) continue
                val size = c.getLong(sizeIdx)
                if (size <= 0L) continue
                val id = c.getLong(idIdx)
                val modifiedSec = c.getLong(modIdx)
                val itemUri = Uri.withAppendedPath(collectionUri, id.toString())
                out.add(
                    MediaCandidate(
                        id = itemUri.toString(),
                        uri = itemUri,
                        name = name,
                        mimeType = mime,
                        kind = MediaKind.FILE,
                        sizeBytes = size,
                        timestampMillis = if (modifiedSec > 0L) modifiedSec * 1000L else System.currentTimeMillis(),
                        durationSeconds = null,
                        sourceGroup = ExportCore.extractSourceGroup(pathValue, "Download/WeiXin"),
                    )
                )
            }
        }
    }

    private fun queryCollection(
        collectionUri: Uri,
        kind: MediaKind,
        hasDuration: Boolean,
        out: MutableList<MediaCandidate>,
    ) {
        val pathCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.MediaColumns.RELATIVE_PATH
        } else {
            @Suppress("DEPRECATION")
            MediaStore.MediaColumns.DATA
        }
        val projection = mutableListOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.MIME_TYPE,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_MODIFIED,
            pathCol,
        )
        if (hasDuration) {
            projection.add(MediaStore.MediaColumns.DURATION)
        }
        val cursor = try {
            context.contentResolver.query(
                collectionUri,
                projection.toTypedArray(),
                null,
                null,
                "${MediaStore.MediaColumns.DATE_MODIFIED} DESC",
            )
        } catch (_: SecurityException) {
            null
        } ?: return

        cursor.use { c ->
            val idIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
            val nameIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
            val mimeIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE)
            val sizeIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
            val modIdx = c.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED)
            val pathIdx = c.getColumnIndexOrThrow(pathCol)
            val durIdx = if (hasDuration) c.getColumnIndex(MediaStore.MediaColumns.DURATION) else -1

            while (c.moveToNext()) {
                val pathValue = c.getString(pathIdx)
                if (!ExportCore.isWeChatMediaPath(pathValue)) continue
                val id = c.getLong(idIdx)
                val name = c.getString(nameIdx) ?: continue
                val size = c.getLong(sizeIdx)
                if (size <= 0L) continue
                val modifiedSec = c.getLong(modIdx)
                val durationMs = if (durIdx >= 0) c.getLong(durIdx) else 0L
                val itemUri = Uri.withAppendedPath(collectionUri, id.toString())
                out.add(
                    MediaCandidate(
                        id = itemUri.toString(),
                        uri = itemUri,
                        name = name,
                        mimeType = c.getString(mimeIdx),
                        kind = kind,
                        sizeBytes = size,
                        timestampMillis = if (modifiedSec > 0L) modifiedSec * 1000L else System.currentTimeMillis(),
                        durationSeconds = if (durationMs > 0L) durationMs / 1000.0 else null,
                        sourceGroup = ExportCore.extractSourceGroup(pathValue),
                    )
                )
            }
        }
    }

    private fun collectFromDocumentTree(
        treeUri: Uri,
        selectedKinds: Set<MediaKind>,
        out: MutableList<MediaCandidate>,
    ) {
        val root = DocumentFile.fromTreeUri(context, treeUri) ?: return
        val rootLabel = root.name?.takeIf { it.isNotBlank() } ?: "自定义目录"
        fun walk(dir: DocumentFile, pathPrefix: String, depth: Int) {
            if (depth > 5 || out.size >= ExportCore.MAX_ASSETS * 2) return
            for (child in dir.listFiles()) {
                if (child.isDirectory) {
                    val subName = child.name ?: "子目录"
                    walk(child, "$pathPrefix/$subName", depth + 1)
                } else if (child.isFile) {
                    val name = child.name ?: continue
                    val kind = ExportCore.classifyMedia(name, child.type) ?: continue
                    if (kind !in selectedKinds) continue
                    val size = child.length()
                    if (size <= 0L) continue
                    out.add(
                        MediaCandidate(
                            id = child.uri.toString(),
                            uri = child.uri,
                            name = name,
                            mimeType = child.type,
                            kind = kind,
                            sizeBytes = size,
                            timestampMillis = child.lastModified().takeIf { it > 0L } ?: System.currentTimeMillis(),
                            durationSeconds = null,
                            sourceGroup = ExportCore.extractSourceGroup("$pathPrefix/$name", rootLabel),
                        )
                    )
                }
            }
        }
        walk(root, rootLabel, 0)
    }

    private fun copyUriToFile(uri: Uri, target: File): Long {
        return try {
            context.contentResolver.openInputStream(uri)?.use { input: InputStream ->
                FileOutputStream(target).use { output ->
                    input.copyTo(output, bufferSize = 32 * 1024)
                }
            } ?: 0L
        } catch (_: Exception) {
            0L
        }
    }

    private fun zipDirectory(sourceDir: File, zipFile: File) {
        ZipOutputStream(BufferedOutputStream(FileOutputStream(zipFile))).use { zos ->
            sourceDir.walkTopDown().filter { it.isFile }.forEach { file ->
                val entryName = file.relativeTo(sourceDir).path.replace('\\', '/')
                zos.putNextEntry(ZipEntry(entryName))
                file.inputStream().use { it.copyTo(zos, bufferSize = 32 * 1024) }
                zos.closeEntry()
            }
        }
    }
}
