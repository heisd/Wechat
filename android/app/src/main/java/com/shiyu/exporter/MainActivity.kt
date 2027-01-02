package com.shiyu.exporter

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import com.google.android.material.chip.Chip
import com.google.android.material.progressindicator.LinearProgressIndicator
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()
    private var customTreeUri: Uri? = null
    private var lastSummary: ExportSummary? = null
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var webLoaded = false

    private lateinit var panelExport: View
    private lateinit var panelGuide: View
    private lateinit var webView: WebView
    private lateinit var bottomNav: BottomNavigationView

    private lateinit var chipImages: Chip
    private lateinit var chipVideos: Chip
    private lateinit var chipVoices: Chip
    private lateinit var chipFiles: Chip
    private lateinit var textSourceFolder: TextView
    private lateinit var buttonPickFolder: MaterialButton
    private lateinit var buttonOneClickExport: MaterialButton
    private lateinit var progressExport: LinearProgressIndicator
    private lateinit var textStatus: TextView
    private lateinit var cardResult: MaterialCardView
    private lateinit var textResultSummary: TextView

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            runOneClickExport()
        }

    private val folderPickerLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
            if (uri != null) {
                try {
                    contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (_: SecurityException) {
                    // Temporary read access is still sufficient for immediate export.
                }
                customTreeUri = uri
                textSourceFolder.text = "来源：微信本地目录 + 已选自定义文件夹"
            }
        }

    private val webFileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = pendingFileCallback
            pendingFileCallback = null
            if (callback == null) return@registerForActivityResult
            val data = result.data
            val uris = when {
                result.resultCode != RESULT_OK || data == null -> null
                data.clipData != null -> {
                    val clip = data.clipData!!
                    Array(clip.itemCount) { idx -> clip.getItemAt(idx).uri }
                }
                data.data != null -> arrayOf(data.data!!)
                else -> null
            }
            callback.onReceiveValue(uris)
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        panelExport = findViewById(R.id.panelExport)
        panelGuide = findViewById(R.id.panelGuide)
        webView = findViewById(R.id.webView)
        bottomNav = findViewById(R.id.bottomNav)

        chipImages = findViewById(R.id.chipImages)
        chipVideos = findViewById(R.id.chipVideos)
        chipVoices = findViewById(R.id.chipVoices)
        chipFiles = findViewById(R.id.chipFiles)
        textSourceFolder = findViewById(R.id.textSourceFolder)
        buttonPickFolder = findViewById(R.id.buttonPickFolder)
        buttonOneClickExport = findViewById(R.id.buttonOneClickExport)
        progressExport = findViewById(R.id.progressExport)
        textStatus = findViewById(R.id.textStatus)
        cardResult = findViewById(R.id.cardResult)
        textResultSummary = findViewById(R.id.textResultSummary)

        setupWebView()

        buttonPickFolder.setOnClickListener { folderPickerLauncher.launch(null) }
        buttonOneClickExport.setOnClickListener { ensurePermissionsAndExport() }
        findViewById<MaterialButton>(R.id.buttonShareZip).setOnClickListener { shareLastExport() }
        findViewById<MaterialButton>(R.id.buttonOpenWeb).setOnClickListener {
            bottomNav.selectedItemId = R.id.nav_web
        }

        bottomNav.setOnItemSelectedListener { item ->
            when (item.itemId) {
                R.id.nav_export -> showTab(export = true)
                R.id.nav_web -> showTab(web = true)
                R.id.nav_guide -> showTab(guide = true)
            }
            true
        }
        showTab(export = true)
    }

    private fun showTab(export: Boolean = false, web: Boolean = false, guide: Boolean = false) {
        panelExport.visibility = if (export) View.VISIBLE else View.GONE
        webView.visibility = if (web) View.VISIBLE else View.GONE
        panelGuide.visibility = if (guide) View.VISIBLE else View.GONE
        if (web && !webLoaded) {
            webLoaded = true
            webView.loadUrl(getString(R.string.web_url))
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        webView.webViewClient = WebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = filePathCallback
                val intent = try {
                    fileChooserParams.createIntent().apply {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                } catch (_: Exception) {
                    Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
                webFileChooserLauncher.launch(intent)
                return true
            }
        }
    }

    private fun selectedKinds(): Set<MediaKind> = buildSet {
        if (chipImages.isChecked) add(MediaKind.IMAGE)
        if (chipVideos.isChecked) add(MediaKind.VIDEO)
        if (chipVoices.isChecked) add(MediaKind.AUDIO)
        if (chipFiles.isChecked) add(MediaKind.FILE)
    }

    private fun requiredPermissions(kinds: Set<MediaKind>): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            buildList {
                if (MediaKind.IMAGE in kinds) add(Manifest.permission.READ_MEDIA_IMAGES)
                if (MediaKind.VIDEO in kinds) add(Manifest.permission.READ_MEDIA_VIDEO)
                if (MediaKind.AUDIO in kinds) add(Manifest.permission.READ_MEDIA_AUDIO)
            }.toTypedArray()
        } else {
            arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    private fun ensurePermissionsAndExport() {
        val kinds = selectedKinds()
        if (kinds.isEmpty()) {
            textStatus.text = "请至少勾选一种要导出的媒体类型（图片、视频、语音或文件）。"
            return
        }
        val missing = requiredPermissions(kinds).filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty() && customTreeUri == null) {
            permissionLauncher.launch(missing.toTypedArray())
        } else {
            runOneClickExport()
        }
    }

    private fun runOneClickExport() {
        val kinds = selectedKinds()
        buttonOneClickExport.isEnabled = false
        buttonPickFolder.isEnabled = false
        progressExport.visibility = View.VISIBLE
        cardResult.visibility = View.GONE
        textStatus.text = "正在扫描并打包媒体文件，请稍候…"

        val exporter = AndroidMediaExporter(applicationContext)
        executor.execute {
            try {
                val summary = exporter.export(kinds, customTreeUri) { msg ->
                    runOnUiThread { textStatus.text = msg }
                }
                runOnUiThread {
                    lastSummary = summary
                    val mb = String.format(Locale.ROOT, "%.1f", summary.totalBytes / (1024.0 * 1024.0))
                    textStatus.text = "已完成一键导出，导出目录：${summary.exportDir.absolutePath}"
                    textResultSummary.text =
                        "共整理 ${summary.totalCount} 个媒体（图片 ${summary.imageCount} / 视频 ${summary.videoCount} / 语音 ${summary.audioCount} / 文件 ${summary.fileCount}），" +
                            "总大小 $mb MB，跳过 ${summary.skippedCount} 个。\n\n" +
                            "已生成 JSON：${summary.jsonFile.name}\nZIP 导出包：${summary.zipFile.name}"
                    cardResult.visibility = View.VISIBLE
                }
            } catch (e: Exception) {
                runOnUiThread {
                    textStatus.text = "导出未完成：${e.message ?: e.javaClass.simpleName}"
                }
            } finally {
                runOnUiThread {
                    progressExport.visibility = View.GONE
                    buttonOneClickExport.isEnabled = true
                    buttonPickFolder.isEnabled = true
                }
            }
        }
    }

    private fun shareLastExport() {
        val zip = lastSummary?.zipFile ?: return
        val uri = FileProvider.getUriForFile(this, "${applicationContext.packageName}.fileprovider", zip)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/zip"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "拾语微信媒体导出包")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(intent, "分享拾语导出包"))
    }

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }
}
