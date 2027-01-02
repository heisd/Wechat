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
)

private data class MediaCandidate(
    val uri: Uri,
    val name: String,
    val mimeType: String?,
    val kind: MediaKind,
    val sizeBytes: Long,
    val timestampMillis: Long,
    val durationSeconds: Double?,
)

class AndroidMediaExporter(private val context: Context) {

    fun export(
        selectedKinds: Set<MediaKind>,
        customTreeUri: Uri?,
        onProgress: (String) -> Unit,
    ): ExportSummary {
        require(selectedKinds.isNotEmpty()) { "请至少选择一种媒体类型（图片/视频/语音/文件）" }
        onProgress("正在扫描本机微信图片、视频与语音…")

        val candidates = mutableListOf<MediaCandidate>()
        if (customTreeUri != null) {
            collectFromDocumentTree(customTreeUri, selectedKinds, candidates)
        }
        collectFromMediaStore(selectedKinds, candidates)

        val deduped = candidates
            .distinctBy { "${it.name}:${it.sizeBytes}:${it.timestampMillis / 1000L}" }
            .sortedByDescending { it.timestampMillis }

        if (deduped.isEmpty()) {
            throw IllegalStateException("未在微信相册/下载目录找到可导出的媒体文件。请先在微信中保存或查看图片/视频，或点击上方选择自定义文件夹。")
        }

        val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date())
        val rootParent = File(context.getExternalFilesDir(null) ?: context.cacheDir, "ShiyuExports")
        val exportDir = File(rootParent, "shiyu-media-$stamp").apply { mkdirs() }
        val zipFile = File(rootParent, "shiyu-media-$stamp.zip")

        val records = mutableListOf<ExportedMediaRecord>()
        var totalBytes = 0L
        var skipped = 0
        var index = 0

        for (item in deduped) {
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
            records.add(
                ExportedMediaRecord(
                    sender = "微信本地媒体",
                    timestampMillis = item.timestampMillis,
                    kind = item.kind,
                    fileName = safeName,
                    relativePath = relativePath,
                    sizeBytes = copied,
                    mimeType = item.mimeType,
                    durationSeconds = item.durationSeconds,
                )
            )
            if (records.size % 10 == 0 || records.size == deduped.size) {
                onProgress("已整理 ${records.size} / ${deduped.size} 个媒体文件…")
            }
        }

        if (records.isEmpty()) {
            throw IllegalStateException("扫描到 ${deduped.size} 个文件，但均无法读取或超过单文件 50 MB / 总计 200 MB 限制。")
        }

        val jsonName = "微信媒体记录-001.json"
        val jsonFile = File(exportDir, jsonName)
        jsonFile.writeText(ExportCore.buildShiyuJson(records), Charsets.UTF_8)

        val reportFile = File(exportDir, "导出报告.json")
        reportFile.writeText(
            ExportCore.buildExportReport("微信本地媒体", records, skipped, totalBytes, jsonName),
            Charsets.UTF_8
        )
        File(exportDir, "导出说明.txt").writeText(ExportCore.buildReadmeText(), Charsets.UTF_8)

        onProgress("正在生成可分享的 ZIP 导出包…")
        zipDirectory(exportDir, zipFile)

        return ExportSummary(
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
                        uri = itemUri,
                        name = name,
                        mimeType = c.getString(mimeIdx),
                        kind = kind,
                        sizeBytes = size,
                        timestampMillis = if (modifiedSec > 0L) modifiedSec * 1000L else System.currentTimeMillis(),
                        durationSeconds = if (durationMs > 0L) durationMs / 1000.0 else null,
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
        fun walk(dir: DocumentFile, depth: Int) {
            if (depth > 5 || out.size >= ExportCore.MAX_ASSETS * 2) return
            for (child in dir.listFiles()) {
                if (child.isDirectory) {
                    walk(child, depth + 1)
                } else if (child.isFile) {
                    val name = child.name ?: continue
                    val kind = ExportCore.classifyMedia(name, child.type) ?: continue
                    if (kind !in selectedKinds) continue
                    val size = child.length()
                    if (size <= 0L) continue
                    out.add(
                        MediaCandidate(
                            uri = child.uri,
                            name = name,
                            mimeType = child.type,
                            kind = kind,
                            sizeBytes = size,
                            timestampMillis = child.lastModified().takeIf { it > 0L } ?: System.currentTimeMillis(),
                            durationSeconds = null,
                        )
                    )
                }
            }
        }
        walk(root, 0)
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
