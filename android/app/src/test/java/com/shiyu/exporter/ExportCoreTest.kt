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
    fun sanitizesUnsafeFilenamesAndBuildsCategorizedRelativePaths() {
        assertFalse(ExportCore.safeFileName("../bad:name?.mp4").contains('/'))
        assertTrue(ExportCore.safeFileName("CON.txt").startsWith("_"))
        assertEquals(
            "media/videos/000007/clip.mp4",
            ExportCore.buildRelativePath(MediaKind.VIDEO, 7, "clip.mp4")
        )
    }

    @Test
    fun generatesValidShiyuJsonSortedByTimestamp() {
        val records = listOf(
            ExportedMediaRecord(
                sender = "微信本地媒体",
                timestampMillis = 1793498460000L,
                kind = MediaKind.VIDEO,
                fileName = "sunset.mp4",
                relativePath = "media/videos/000002/sunset.mp4",
                sizeBytes = 20480,
                mimeType = "video/mp4",
                durationSeconds = 8.4,
            ),
            ExportedMediaRecord(
                sender = "微信本地媒体",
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
        assertTrue(json.indexOf("\"type\":\"audio\"") < json.indexOf("\"type\":\"video\""))
        assertTrue(json.contains("\"path\":\"media/videos/000002/sunset.mp4\""))
        assertTrue(json.contains("\"duration\":8.4"))
        assertTrue(json.contains("\"content\":\"[语音]\""))
    }
}
