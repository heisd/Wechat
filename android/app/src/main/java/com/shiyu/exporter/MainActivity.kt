package com.shiyu.exporter

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract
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
import com.google.android.material.chip.ChipGroup
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.textfield.TextInputEditText
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private enum class PendingAction { DIRECT_EXPORT, SCAN_AND_PICK }

    private val executor = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences(PREFS_NAME, MODE_PRIVATE) }
    private var customTreeUri: Uri? = null
    private var lastSummary: ExportSummary? = null
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingAction: PendingAction = PendingAction.DIRECT_EXPORT
    private var webLoaded = false
    private val savedUsers = mutableListOf<String>()

    private lateinit var panelExport: View
    private lateinit var panelGuide: View
    private lateinit var webView: WebView
    private lateinit var bottomNav: BottomNavigationView

    private lateinit var inputUserName: TextInputEditText
    private lateinit var buttonPickContact: MaterialButton
    private lateinit var buttonSaveUser: MaterialButton
    private lateinit var chipGroupUsers: ChipGroup

    private lateinit var chipImages: Chip
    private lateinit var chipVideos: Chip
    private lateinit var chipVoices: Chip
    private lateinit var chipFiles: Chip
    private lateinit var chipGroupRange: ChipGroup
    private lateinit var textSourceFolder: TextView
    private lateinit var buttonPickFolder: MaterialButton
    private lateinit var buttonScanAndPick: MaterialButton
    private lateinit var buttonOneClickExport: MaterialButton
    private lateinit var progressExport: LinearProgressIndicator
    private lateinit var textStatus: TextView
    private lateinit var cardResult: MaterialCardView
    private lateinit var textResultSummary: TextView

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            when (pendingAction) {
                PendingAction.DIRECT_EXPORT -> runOneClickExport()
                PendingAction.SCAN_AND_PICK -> runScanAndPick()
            }
        }

    private val contactPickerLauncher =
        registerForActivityResult(ActivityResultContracts.PickContact()) { contactUri ->
            if (contactUri == null) return@registerForActivityResult
            val pickedName = resolveContactDisplayName(contactUri)
            if (!pickedName.isNullOrBlank()) {
                selectUser(pickedName, persist = true)
                textStatus.text = "已从通讯录选择目标用户：「$pickedName」"
            } else {
                textStatus.text = "未能读取所选联系人姓名，请直接手动输入用户名称。"
            }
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
                textSourceFolder.text = "来源：微信本地目录 + 已选自定义/微信账号文件夹"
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

        inputUserName = findViewById(R.id.inputUserName)
        buttonPickContact = findViewById(R.id.buttonPickContact)
        buttonSaveUser = findViewById(R.id.buttonSaveUser)
        chipGroupUsers = findViewById(R.id.chipGroupUsers)

        chipImages = findViewById(R.id.chipImages)
        chipVideos = findViewById(R.id.chipVideos)
        chipVoices = findViewById(R.id.chipVoices)
        chipFiles = findViewById(R.id.chipFiles)
        chipGroupRange = findViewById(R.id.chipGroupRange)
        textSourceFolder = findViewById(R.id.textSourceFolder)
        buttonPickFolder = findViewById(R.id.buttonPickFolder)
        buttonScanAndPick = findViewById(R.id.buttonScanAndPick)
        buttonOneClickExport = findViewById(R.id.buttonOneClickExport)
        progressExport = findViewById(R.id.progressExport)
        textStatus = findViewById(R.id.textStatus)
        cardResult = findViewById(R.id.cardResult)
        textResultSummary = findViewById(R.id.textResultSummary)

        setupWebView()
        loadSavedUsers()

        buttonPickContact.setOnClickListener {
            try {
                contactPickerLauncher.launch(null)
            } catch (_: Exception) {
                textStatus.text = "当前设备无法打开系统通讯录，请直接输入目标用户名称。"
            }
        }
        buttonSaveUser.setOnClickListener {
            val raw = inputUserName.text?.toString().orEmpty().trim()
            if (raw.isEmpty()) {
                textStatus.text = "请先输入目标用户或联系人名称再保存。"
                return@setOnClickListener
            }
            val clean = ExportCore.normalizeUserName(raw)
            selectUser(clean, persist = true)
            textStatus.text = "已保存并切换到目标用户：「$clean」"
        }

        buttonPickFolder.setOnClickListener { folderPickerLauncher.launch(null) }
        buttonScanAndPick.setOnClickListener { ensurePermissionsAndRun(PendingAction.SCAN_AND_PICK) }
        buttonOneClickExport.setOnClickListener { ensurePermissionsAndRun(PendingAction.DIRECT_EXPORT) }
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

    private fun loadSavedUsers() {
        val stored = prefs.getString(KEY_SAVED_USERS, null)
            ?.split('\n')
            ?.map { it.trim() }
            ?.filter { it.isNotEmpty() }
            .orEmpty()
        savedUsers.clear()
        if (stored.isEmpty()) {
            savedUsers.addAll(listOf("微信好友", "家人群", "文件传输助手"))
        } else {
            savedUsers.addAll(stored.distinct())
        }
        val active = prefs.getString(KEY_ACTIVE_USER, null)?.takeIf { it.isNotBlank() }
            ?: savedUsers.first()
        inputUserName.setText(active)
        renderUserChips(active)
    }

    private fun persistUsers(activeUser: String) {
        prefs.edit()
            .putString(KEY_SAVED_USERS, savedUsers.joinToString("\n"))
            .putString(KEY_ACTIVE_USER, activeUser)
            .apply()
    }

    private fun selectUser(name: String, persist: Boolean) {
        val clean = ExportCore.normalizeUserName(name)
        inputUserName.setText(clean)
        inputUserName.setSelection(clean.length)
        if (persist && clean !in savedUsers) {
            savedUsers.add(0, clean)
            if (savedUsers.size > 16) {
                savedUsers.removeAt(savedUsers.lastIndex)
            }
        }
        persistUsers(clean)
        renderUserChips(clean)
    }

    private fun renderUserChips(activeUser: String) {
        chipGroupUsers.removeAllViews()
        for (user in savedUsers) {
            val chip = Chip(this).apply {
                text = user
                isCheckable = true
                isChecked = user == activeUser
                isCloseIconVisible = savedUsers.size > 1
                setOnClickListener {
                    inputUserName.setText(user)
                    inputUserName.setSelection(user.length)
                    persistUsers(user)
                }
                setOnCloseIconClickListener {
                    if (savedUsers.size > 1) {
                        savedUsers.remove(user)
                        val nextActive = if (currentUserName() == user) savedUsers.first() else currentUserName()
                        inputUserName.setText(nextActive)
                        persistUsers(nextActive)
                        renderUserChips(nextActive)
                    }
                }
            }
            chipGroupUsers.addView(chip)
        }
    }

    private fun currentUserName(): String {
        val name = ExportCore.normalizeUserName(inputUserName.text?.toString())
        persistUsers(name)
        return name
    }

    private fun resolveContactDisplayName(contactUri: Uri): String? {
        return try {
            contentResolver.query(
                contactUri,
                arrayOf(ContactsContract.Contacts.DISPLAY_NAME),
                null,
                null,
                null,
            )?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0)?.trim() else null
            }
        } catch (_: Exception) {
            null
        }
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

    private fun selectedDaysLimit(): Int? = when (chipGroupRange.checkedChipId) {
        R.id.chipRange7d -> 7
        R.id.chipRange30d -> 30
        R.id.chipRange90d -> 90
        else -> null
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

    private fun ensurePermissionsAndRun(action: PendingAction) {
        val kinds = selectedKinds()
        if (kinds.isEmpty()) {
            textStatus.text = "请至少勾选一种要导出的媒体类型（图片、视频、语音或文件）。"
            return
        }
        pendingAction = action
        val missing = requiredPermissions(kinds).filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty() && customTreeUri == null) {
            permissionLauncher.launch(missing.toTypedArray())
        } else {
            when (action) {
                PendingAction.DIRECT_EXPORT -> runOneClickExport()
                PendingAction.SCAN_AND_PICK -> runScanAndPick()
            }
        }
    }

    private fun setBusy(busy: Boolean) {
        buttonOneClickExport.isEnabled = !busy
        buttonScanAndPick.isEnabled = !busy
        buttonPickFolder.isEnabled = !busy
        buttonPickContact.isEnabled = !busy
        buttonSaveUser.isEnabled = !busy
        progressExport.visibility = if (busy) View.VISIBLE else View.GONE
    }

    private fun runScanAndPick() {
        val userName = currentUserName()
        val kinds = selectedKinds()
        val daysLimit = selectedDaysLimit()
        setBusy(true)
        cardResult.visibility = View.GONE
        textStatus.text = "正在为「$userName」扫描可勾选的媒体文件…"

        val exporter = AndroidMediaExporter(applicationContext)
        executor.execute {
            try {
                val scanned = exporter.scan(kinds, customTreeUri, daysLimit) { msg ->
                    runOnUiThread { textStatus.text = msg }
                }
                runOnUiThread {
                    setBusy(false)
                    if (scanned.isEmpty()) {
                        textStatus.text = "未扫描到符合条件的媒体文件。可放宽时间范围，或点击选择自定义文件夹。"
                    } else {
                        val groups = scanned.map { it.sourceGroup }.distinct()
                        if (groups.size > 1) {
                            showSourceGroupPicker(userName, scanned, groups)
                        } else {
                            showMediaChecklistDialog(userName, scanned)
                        }
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    setBusy(false)
                    textStatus.text = "扫描失败：${e.message ?: e.javaClass.simpleName}"
                }
            }
        }
    }

    private fun showSourceGroupPicker(
        userName: String,
        allCandidates: List<MediaCandidate>,
        groups: List<String>,
    ) {
        val labels = groups.map { group ->
            val count = allCandidates.count { it.sourceGroup == group }
            "$group（$count 个文件）"
        }.toTypedArray()
        val checked = BooleanArray(groups.size) { true }

        MaterialAlertDialogBuilder(this)
            .setTitle("选择「$userName」的来源目录 / 账号")
            .setMultiChoiceItems(labels, checked) { _, which, isChecked ->
                checked[which] = isChecked
            }
            .setNeutralButton("直接全选导出") { _, _ ->
                exportSelectedCandidates(userName, allCandidates)
            }
            .setNegativeButton("取消", null)
            .setPositiveButton("下一步：勾选具体媒体") { _, _ ->
                val chosenGroups = groups.filterIndexed { index, _ -> checked[index] }.toSet()
                val filtered = allCandidates.filter { it.sourceGroup in chosenGroups }
                if (filtered.isEmpty()) {
                    textStatus.text = "未勾选任何来源目录。"
                } else {
                    showMediaChecklistDialog(userName, filtered)
                }
            }
            .show()
    }

    private fun showMediaChecklistDialog(userName: String, candidates: List<MediaCandidate>) {
        val displayList = candidates.take(200)
        val dateFmt = SimpleDateFormat("MM-dd HH:mm", Locale.ROOT)
        val labels = displayList.map { item ->
            val kb = (item.sizeBytes / 1024L).coerceAtLeast(1L)
            val sizeText = if (kb >= 1024L) {
                String.format(Locale.ROOT, "%.1fMB", kb / 1024.0)
            } else {
                "${kb}KB"
            }
            "${item.kind.label} ${item.name}\n${dateFmt.format(Date(item.timestampMillis))} · $sizeText · ${item.sourceGroup}"
        }.toTypedArray()
        val checked = BooleanArray(displayList.size) { true }

        val titleSuffix = if (candidates.size > displayList.size) {
            "（展示最新 ${displayList.size} / 共 ${candidates.size} 项）"
        } else {
            "（共 ${displayList.size} 项）"
        }

        MaterialAlertDialogBuilder(this)
            .setTitle("勾选「$userName」的媒体$titleSuffix")
            .setMultiChoiceItems(labels, checked) { _, which, isChecked ->
                checked[which] = isChecked
            }
            .setNeutralButton("全部导出 (${candidates.size})") { _, _ ->
                exportSelectedCandidates(userName, candidates)
            }
            .setNegativeButton("取消", null)
            .setPositiveButton("导出已勾选") { _, _ ->
                val chosen = displayList.filterIndexed { idx, _ -> checked[idx] }
                if (chosen.isEmpty()) {
                    textStatus.text = "请至少勾选一个媒体文件再导出。"
                } else {
                    exportSelectedCandidates(userName, chosen)
                }
            }
            .show()
    }

    private fun runOneClickExport() {
        val userName = currentUserName()
        val kinds = selectedKinds()
        val daysLimit = selectedDaysLimit()
        setBusy(true)
        cardResult.visibility = View.GONE
        textStatus.text = "正在为「$userName」扫描并打包媒体文件，请稍候…"

        val exporter = AndroidMediaExporter(applicationContext)
        executor.execute {
            try {
                val summary = exporter.export(userName, kinds, customTreeUri, daysLimit) { msg ->
                    runOnUiThread { textStatus.text = msg }
                }
                runOnUiThread { showExportResult(summary) }
            } catch (e: Exception) {
                runOnUiThread {
                    textStatus.text = "导出未完成：${e.message ?: e.javaClass.simpleName}"
                }
            } finally {
                runOnUiThread { setBusy(false) }
            }
        }
    }

    private fun exportSelectedCandidates(userName: String, chosen: List<MediaCandidate>) {
        setBusy(true)
        cardResult.visibility = View.GONE
        textStatus.text = "正在为「$userName」打包已选 ${chosen.size} 个媒体文件…"

        val exporter = AndroidMediaExporter(applicationContext)
        executor.execute {
            try {
                val summary = exporter.exportCandidates(userName, chosen) { msg ->
                    runOnUiThread { textStatus.text = msg }
                }
                runOnUiThread { showExportResult(summary) }
            } catch (e: Exception) {
                runOnUiThread {
                    textStatus.text = "导出未完成：${e.message ?: e.javaClass.simpleName}"
                }
            } finally {
                runOnUiThread { setBusy(false) }
            }
        }
    }

    private fun showExportResult(summary: ExportSummary) {
        lastSummary = summary
        val mb = String.format(Locale.ROOT, "%.1f", summary.totalBytes / (1024.0 * 1024.0))
        val sourcesText = if (summary.sourceGroups.isNotEmpty()) {
            "\n来源目录：${summary.sourceGroups.joinToString("、")}"
        } else {
            ""
        }
        textStatus.text = "已为「${summary.userName}」完成导出，目录：${summary.exportDir.absolutePath}"
        textResultSummary.text =
            "归属用户：${summary.userName}\n" +
                "共整理 ${summary.totalCount} 个媒体（图片 ${summary.imageCount} / 视频 ${summary.videoCount} / 语音 ${summary.audioCount} / 文件 ${summary.fileCount}），" +
                "总大小 $mb MB，跳过 ${summary.skippedCount} 个。$sourcesText\n\n" +
                "已生成 JSON：${summary.jsonFile.name}\nZIP 导出包：${summary.zipFile.name}"
        cardResult.visibility = View.VISIBLE
    }

    private fun shareLastExport() {
        val summary = lastSummary ?: return
        val uri = FileProvider.getUriForFile(this, "${applicationContext.packageName}.fileprovider", summary.zipFile)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/zip"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "拾语导出包 - ${summary.userName}")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(intent, "分享「${summary.userName}」的拾语导出包"))
    }

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }

    companion object {
        private const val PREFS_NAME = "shiyu_android_exporter"
        private const val KEY_SAVED_USERS = "saved_users"
        private const val KEY_ACTIVE_USER = "active_user"
    }
}
