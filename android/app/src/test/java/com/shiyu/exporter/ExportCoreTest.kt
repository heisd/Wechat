package com.shiyu.exporter

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ExportCoreTest {

    @Test
    fun classifiesImagesVideosVoicesAndFiles() {
        assertEquals(MediaKind.IMAGE, ExportCore.classifyMedia("sunset.jpg", "image/jpeg"))
        assertEquals(MediaKind.VIDEO, ExportCore.classifyMedia("trip.mp4", null))
        assertEquals(MediaKind.AUDIO, ExportCore.classifyMedia("voice.wav", "application/octet-stream"))
        assertEquals(MediaKind.AUDIO, ExportCore.classifyMedia("msg.silk", null))
        assertEquals(MediaKind.FILE, ExportCore.classifyMedia("plan.pdf", "application/pdf"))
    }

    @Test
    fun detectsWeChatLocalMediaPaths() {
        assertTrue(ExportCore.isWeChatMediaPath("Pictures/WeiXin/"))
        assertTrue(ExportCore.isWeChatMediaPath("Movies/WeChat/clip.mp4"))
        assertTrue(ExportCore.isWeChatMediaPath("Download/MicroMsg/voice.mp3"))
        assertFalse(ExportCore.isWeChatMediaPath("DCIM/Camera/IMG_001.jpg"))
    }

    @Test
    fun normalizesTargetUserAndBuildsUserScopedNames() {
        assertEquals("小满", ExportCore.normalizeUserName("  小满 \n "))
        assertEquals(ExportCore.DEFAULT_USER_NAME, ExportCore.normalizeUserName("   "))
        assertEquals("小满-001.json", ExportCore.buildJsonFileName("小满"))
        assertEquals("小满-20270102-120000", ExportCore.buildExportFolderName("小满", "20270102-120000"))
    }

    @Test
    fun extractsSourceGroupsAndWeChatAccountHashes() {
        assertEquals(
            "微信账号 (01234567)",
            ExportCore.extractSourceGroup("MicroMsg/0123456789abcdef0123456789abcdef/image2/a.jpg")
        )
        assertEquals(
            "Pictures/WeiXin",
            ExportCore.extractSourceGroup("Pictures/WeiXin/mmexport001.jpg")
        )
    }

    @Test
    fun filtersMediaByDaysLimit() {
        val now = 1793500000000L
        val threeDaysAgo = now - 3L * 24L * 60L * 60L * 1000L
        val fortyDaysAgo = now - 40L * 24L * 60L * 60L * 1000L
        assertTrue(ExportCore.matchesDaysLimit(threeDaysAgo, 7, now))
        assertFalse(ExportCore.matchesDaysLimit(fortyDaysAgo, 30, now))
        assertTrue(ExportCore.matchesDaysLimit(fortyDaysAgo, null, now))
    }

    @Test
    fun sanitizesUnsafeFilenamesAndBuildsCategorizedRelativePaths() {
        assertFalse(ExportCore.safeFileName("../bad:name?.mp4").contains('/'))
        assertTrue(ExportCore.safeFileName("CON.txt").startsWith("_"))
        assertEquals(
            "media/videos/000007/clip.mp4",
            ExportCore.buildRelativePath(MediaKind.VIDEO, 7, "clip.mp4")
        )
    }

    @Test
    fun generatesValidUserScopedShiyuJsonAndReport() {
        val records = listOf(
            ExportedMediaRecord(
                sender = "小满",
                timestampMillis = 1793498460000L,
                kind = MediaKind.VIDEO,
                fileName = "sunset.mp4",
                relativePath = "media/videos/000002/sunset.mp4",
                sizeBytes = 20480,
                mimeType = "video/mp4",
                durationSeconds = 8.4,
            ),
            ExportedMediaRecord(
                sender = "小满",
                timestampMillis = 1793498400000L,
                kind = MediaKind.AUDIO,
                fileName = "note.wav",
                relativePath = "media/voices/000001/note.wav",
                sizeBytes = 4096,
                mimeType = "audio/wav",
                durationSeconds = 3.2,
            ),
        )
        val json = ExportCore.buildShiyuJson(records)
        assertTrue(json.startsWith("[") && json.endsWith("]"))
        assertTrue(json.contains("\"sender\":\"小满\""))
        assertTrue(json.indexOf("\"type\":\"audio\"") < json.indexOf("\"type\":\"video\""))
        assertTrue(json.contains("\"path\":\"media/videos/000002/sunset.mp4\""))
        assertTrue(json.contains("\"duration\":8.4"))
        assertTrue(json.contains("\"content\":\"[语音]\""))

        val report = ExportCore.buildExportReport(
            name = "小满",
            records = records,
            skipped = 1,
            totalBytes = 24576L,
            jsonFileName = "小满-001.json",
            sourceGroups = listOf("Movies/WeiXin", "Download/WeiXin"),
        )
        assertTrue(report.contains("\"selected_user\": \"小满\""))
        assertTrue(report.contains("\"source_groups\": [\"Movies/WeiXin\", \"Download/WeiXin\"]"))
    }
}
