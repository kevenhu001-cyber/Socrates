@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.socrates.android.ui

import android.app.Activity
import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.DialogWindowProvider
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.socrates.android.data.ChatMessage
import com.socrates.android.data.SessionHistory
import com.socrates.android.data.publicReasoningSummary
import com.socrates.android.data.publicReasoningDurationMs
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

private tailrec fun dialogWindowFor(view: android.view.View, parent: android.view.ViewParent? = view.parent): android.view.Window? {
    if (view is DialogWindowProvider) return view.window
    if (parent == null) return null
    if (parent is DialogWindowProvider) return parent.window
    return dialogWindowFor(view, parent.parent)
}

@Composable
private fun SyncDialogSystemBars() {
    val dark = isSystemInDarkTheme()
    val view = LocalView.current
    SideEffect {
        val window = dialogWindowFor(view) ?: return@SideEffect
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        window.setLayout(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)
        WindowCompat.getInsetsController(window, view).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SocratesApp(vm: ChatViewModel = viewModel()) {
    val ui by vm.state.collectAsStateWithLifecycle()
    val composerDraft = ui.composerDraft.currentText
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val drawer = rememberSocratesDrawerState()
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val snackbar = remember { SnackbarHostState() }
    var work by rememberSaveable { mutableStateOf(false) }
    var settings by rememberSaveable { mutableStateOf(false) }
    var resource by rememberSaveable { mutableStateOf<String?>(null) }
    var profile by rememberSaveable { mutableStateOf(false) }
    var account by remember { mutableStateOf(false) }
    var voiceSettings by remember(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf(false) }
    val voicePreferences by vm.voicePreferences.state.collectAsStateWithLifecycle()
    DisposableEffect(vm, voiceSettings) {
        val wasOpen = voiceSettings
        onDispose { if (wasOpen) vm.voicePreferences.dismiss() }
    }
    var learningKind by remember { mutableStateOf<String?>(null) }
    var learningId by remember { mutableStateOf<String?>(null) }
    var shareSession by remember { mutableStateOf<String?>(null) }
    val exportState by vm.transcriptExport.state.collectAsStateWithLifecycle()
    var exportPickerTicket by rememberSaveable { mutableStateOf<String?>(null) }
    val exportPicker = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val ticket = exportPickerTicket
        exportPickerTicket = null
        val uri = result.data?.data?.takeIf { result.resultCode == Activity.RESULT_OK && it.scheme == "content" }
        vm.transcriptExport.picked(ticket, if (uri == null) null else { bytes ->
            com.socrates.android.data.TranscriptExport.write(bytes) { context.contentResolver.openOutputStream(uri, "wt") }
        })
    }
    DisposableEffect(vm, ui.composerDraft.key) {
        onDispose { vm.transcriptExport.clear() }
    }
    var find by remember { mutableStateOf(false) }
    var findQuery by remember { mutableStateOf("") }
    var jumpId by remember(ui.current?.id) { mutableStateOf(ui.searchJump) }
    var globalSearch by remember { mutableStateOf(false) }
    var searchOpenError by remember { mutableStateOf<String?>(null) }
    var pendingSearchHit by remember { mutableStateOf<com.socrates.android.data.SearchHit?>(null) }
    val searchState by vm.globalSearch.state.collectAsStateWithLifecycle()
    LaunchedEffect(ui.searchJump) { ui.searchJump?.let { jumpId = it } }
    DisposableEffect(vm, globalSearch) {
        val wasOpen = globalSearch
        onDispose { if (wasOpen) { vm.cancelSearchOpening(); vm.globalSearch.clear() } }
    }
    var editMessage by remember { mutableStateOf<ChatMessage?>(null) }
    var editText by remember { mutableStateOf("") }
    var sessionAction by remember { mutableStateOf<com.socrates.android.data.ChatSession?>(null) }
    var tagSession by remember(ui.loggedIn, ui.baseUrl, ui.accountName) { mutableStateOf<com.socrates.android.data.ChatSession?>(null) }
    var rename by remember { mutableStateOf(false) }
    var sessionTitle by remember { mutableStateOf("") }
    val voice = remember { VoiceInput(context.applicationContext, vm::error) }
    val speech = remember { SpeechPlayback(context.applicationContext, vm::error) }
    var followRequest by rememberSaveable { mutableIntStateOf(0) }
    var reasoningMenu by remember { mutableStateOf(false) }
    var projectPicker by remember { mutableStateOf(false) }
    var uploadedFiles by remember { mutableStateOf(false) }
    val lifecycle = LocalLifecycleOwner.current
    DisposableEffect(lifecycle, voice) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) voice.cancel().also { speech.stop() } }
        lifecycle.lifecycle.addObserver(observer)
        onDispose { lifecycle.lifecycle.removeObserver(observer); voice.cancel(); speech.dispose() }
    }
    DisposableEffect(voice, ui.composerDraft.key) { onDispose { voice.cancel() } }
    var microphoneTicket by rememberSaveable { mutableStateOf<String?>(null) }
    fun beginRecording() {
        val current = vm.state.value
        val preference = vm.voicePreferences.state.value
        if (current.streaming || current.busy) return
        if (current.loggedIn && !preference.canRecord) {
            vm.error("请在语音输入偏好中重新读取并确认账号语言后再录音。")
            voiceSettings = true
            return
        }
        voice.start(if (current.loggedIn) preference.confirmed!! else com.socrates.android.data.VoiceLanguage.AUTO)
    }
    val audioPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val sameDraft = microphoneTicket == vm.state.value.composerDraft.key
        microphoneTicket = null
        if (sameDraft && granted) beginRecording()
        else if (sameDraft) vm.error("麦克风权限未开启，可以继续使用文字输入。")
    }
    var filePickerTicket by rememberSaveable { mutableStateOf<String?>(null) }
    var photoPickerTicket by rememberSaveable { mutableStateOf<String?>(null) }
    var cameraTicket by rememberSaveable { mutableStateOf<String?>(null) }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        val ticket = filePickerTicket; filePickerTicket = null
        if (ticket != null) vm.attachPicked(uris, ticket)
    }
    var attachmentMenu by remember { mutableStateOf(false) }
    var fileSourceMenu by remember { mutableStateOf(false) }
    var capturedUri by rememberSaveable { mutableStateOf<String?>(null) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        val ticket = cameraTicket; cameraTicket = null
        if (ticket != null) vm.attachPicked(if (saved) capturedUri?.let { listOf(android.net.Uri.parse(it)) }.orEmpty() else emptyList(), ticket)
        capturedUri = null
    }
    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        val ticket = photoPickerTicket; photoPickerTicket = null
        if (ticket != null) vm.attachPicked(uris, ticket)
    }
    fun attachmentPickerReady(): Boolean {
        val current = vm.state.value
        if (!current.loggedIn) { vm.showAuth(true); return false }
        if (current.busy || current.streaming) { vm.error("请先等待当前操作完成，再添加附件。"); return false }
        if (current.attachments.size >= AttachmentDraft.MAX_COUNT) { vm.error("每条消息最多添加 ${AttachmentDraft.MAX_COUNT} 个附件。"); return false }
        return true
    }
    fun attach() { if (attachmentPickerReady()) attachmentMenu = true }
    fun record() {
        if (ui.streaming || ui.busy) return
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) beginRecording() else {
            microphoneTicket = ui.composerDraft.key
            audioPermission.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    fun openResource(title: String, path: String, key: String) {
        scope.launch { drawer.close() }
        if (!ui.loggedIn) { vm.showAuth(true); return }
        resource = title
    }
    var composerFocusRequest by remember { mutableStateOf(0) }
    var pendingDraftChange by remember(ui.composerDraft.key, ui.accountName, ui.baseUrl) {
        mutableStateOf<(() -> Unit)?>(null)
    }
    fun protectDraft(action: () -> Unit) {
        if (composerDraft.isNotBlank() || vm.state.value.attachments.isNotEmpty()) pendingDraftChange = action
        else action()
    }
    fun startNewChat() = protectDraft { if (vm.newChat()) { work = false; drawer.close() } }
    fun openSidebarSession(session: com.socrates.android.data.ChatSession) {
        val state = vm.state.value
        val learning = session.kind == "exam" || session.mode == "tutor"
        val open: () -> Unit = {
            drawer.close()
            work = false
            if (learning) {
                learningId = session.id
                learningKind = null
                resource = "教学与测验"
            } else vm.selectSession(session)
        }
        if (learning || state.current?.id == session.id) open() else protectDraft(open)
    }
    fun openGlobalResult(hit: com.socrates.android.data.SearchHit) {
        searchOpenError = null
        vm.openSearchHit(hit, onOpened = { session, unlocated ->
            globalSearch = false; vm.globalSearch.clear(); work = false
            if (session.kind == "exam" || session.mode == "tutor") { learningId = session.id; learningKind = null; resource = "教学与测验" }
            if (unlocated) vm.error(if (session.kind == "exam" || session.mode == "tutor") "已打开学习会话；该视图暂不支持消息定位。" else "已打开会话，但匹配消息已变化或不存在。")
        }, onFailure = { searchOpenError = it })
    }
    LaunchedEffect(ui.loggedIn, ui.baseUrl) { if (!ui.loggedIn) { globalSearch = false; pendingSearchHit = null; searchOpenError = null; jumpId = null; projectPicker = false; uploadedFiles = false; reasoningMenu = false; resource = null; account = false; shareSession = null; learningId = null; learningKind = null } }
    LaunchedEffect(ui.error) { ui.error?.let { snackbar.showSnackbar(it); vm.clearError() } }
    BackHandler(drawer.isOpen || voice.active || work || resource == "教学与测验") {
        when {
            drawer.isOpen -> scope.launch { drawer.close() }
            voice.active -> voice.cancel()
            resource == "教学与测验" -> { resource = null; learningId = null; learningKind = null }
            else -> work = false
        }
    }
    SocratesNavigationDrawer(
        drawerState = drawer,
        gesturesEnabled = !voice.active,
        drawerContent = {
            SocratesDrawerSheet(Modifier.fillMaxWidth(), drawerContainerColor = SocratesDesign.SidebarSurface.copy(alpha = .76f), drawerShape = RoundedCornerShape(0.dp), windowInsets = WindowInsets(0, 0, 0, 0)) {
                NativeSidebarSurface(ui, onNew = ::startNewChat, onSelect = ::openSidebarSession, onClose = { drawer.close() },
                    onHome = ::startNewChat, onLearning = { openResource("教学与测验", "", "") }, onMore = { drawer.close(); work = true },
                    onAccount = { drawer.close(); account = true }, onProfile = { profile = true }, onRefresh = vm::refresh, onSessionMenu = { sessionAction = it; sessionTitle = it.title; rename = false },
                    onRestore = vm::restoreSession,
                    onGlobalSearch = { query ->
                        if (!ui.loggedIn) vm.showAuth(true) else {
                            vm.globalSearch.edit(query, com.socrates.android.data.SearchScope.ALL)
                            globalSearch = true
                            searchOpenError = null
                            scope.launch { drawer.close() }
                        }
                    })
            }
        }
    ) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
            // AppSafeInsets adds the bottom gesture zone to safeDrawing; consume once at the viewport.
            Column(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets)) {
                ChatHeader(work, voice.active, ui.messages.isNotEmpty(), ui.current, onConversationAction = { action ->
                    when (action) {
                        "share" -> shareTranscript(context, ui.messages, vm::error)
                        "export" -> vm.openTranscriptExport()
                        "link" -> ui.current?.let { if (!ui.streaming && !ui.busy) shareSession = it.id }
                        "home" -> ui.current?.let { session ->
                            val shortcutIntent = Intent(context, com.socrates.android.MainActivity::class.java)
                                .setAction(com.socrates.android.MainActivity.ACTION_OPEN_SESSION)
                                .putExtra(com.socrates.android.MainActivity.EXTRA_SESSION_ID, session.id)
                                .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                            val shortcut = ShortcutInfoCompat.Builder(context, "session-${session.id}")
                                .setShortLabel(session.title.ifBlank { "Socrates 对话" }.take(25))
                                .setLongLabel(session.title.ifBlank { "打开 Socrates 对话" }.take(45))
                                .setIcon(IconCompat.createWithResource(context, com.socrates.android.R.drawable.ic_socrates))
                                .setIntent(shortcutIntent)
                                .build()
                            if (!ShortcutManagerCompat.requestPinShortcut(context, shortcut, null)) vm.error("设备暂不支持添加会话快捷方式。")
                        }
                        "find" -> find = true
                        "pin" -> ui.current?.let(vm::togglePinned)
                        "archive" -> ui.current?.let { if (com.socrates.android.data.SessionActions.isArchived(it)) vm.restoreSession(it) else vm.archiveSession(it) }
                        "project" -> if (!ui.streaming && !ui.busy) projectPicker = true
                        "files" -> uploadedFiles = true
                        "plugins" -> openResource("插件", "", "")
                        "models" -> if (ui.loggedIn) resource = "模型与服务商" else vm.showAuth(true)
                        "manage" -> ui.current?.let { sessionAction = it; sessionTitle = it.title; rename = true }
                        "delete" -> ui.current?.let { sessionAction = it; sessionTitle = it.title; rename = false }
                    }
                }, onMenu = { focus.clearFocus(); keyboard?.hide(); scope.launch { drawer.open() } }, onNew = ::startNewChat)
                if (ui.openingSession != null) {
                    Text("正在打开对话…", Modifier.padding(horizontal = 16.dp, vertical = 2.dp)
                        .semantics { liveRegion = LiveRegionMode.Polite },
                        style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
                }
                if (work) NativeSurfaceEntrance(Modifier.weight(1f).fillMaxWidth()) {
                    WorkSpace(onOpenChat = { work = false }, onAttach = { work = false; attach() }, onSettings = { settings = true }, onFeature = { title -> openResource(title, "", "") })
                }
                else {
                    Transcript(ui, Modifier.weight(1f), jumpId, speech, followRequest, onSurfacePrompt = { text -> vm.cancelOrdinaryOpen(); vm.updateComposerDraft(text); composerFocusRequest++ }) { action, message ->
                        when (action) {
                            "edit" -> { editMessage = message; editText = message.content }
                            "regenerate" -> vm.regenerate(message)
                            "branch" -> vm.branch(message)
                            "share" -> shareTranscript(context, listOf(message), vm::error)
                            "up", "down", "none" -> vm.feedback(message, action)
                        }
                    }
                    Composer(ui, voice, composerDraft, onDraftChange = { vm.cancelOrdinaryOpen(); vm.updateComposerDraft(it) }, onSend = { text -> vm.send(text).also { accepted -> if (accepted) followRequest++ } }, onStop = vm::stop, onAttach = ::attach, onRecord = ::record, onRemoveAttachment = vm::removeAttachment,
                        onMoveAttachment = { key, step -> vm.moveAttachment(ui.composerDraft.key, key, step) },
                        onEditAttachment = { key, original, text -> vm.editAttachmentText(ui.composerDraft.key, key, original, text) },
                        focusRequest = composerFocusRequest,
                        reasoningOpen = reasoningMenu, onReasoning = { reasoningMenu = true })
                }
                if (WindowInsets.ime.getBottom(LocalDensity.current) == 0) {
                    PhoneSectionDock(
                        selected = when {
                            resource == "教学与测验" -> 1
                            work -> 2
                            else -> 0
                        },
                        onChat = { work = false },
                        onLearning = { openResource("教学与测验", "", "") },
                        onMore = { work = true },
                    )
                }
            }
            SocratesSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).windowInsetsPadding(AppSafeInsets.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)).padding(bottom = 90.dp, start = 12.dp, end = 12.dp))
        }
    }
    if (attachmentMenu) AttachmentSheet(onDismiss = { attachmentMenu = false }, onCamera = {
        attachmentMenu = false
        if (attachmentPickerReady()) try {
            val captures = java.io.File(context.cacheDir, "captures").apply { mkdirs() }
            captures.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86_400_000 }?.forEach { it.delete() }
            val image = java.io.File.createTempFile("camera-", ".jpg", captures)
            val uri = androidx.core.content.FileProvider.getUriForFile(context, context.packageName + ".files", image)
            val ticket = vm.beginAttachmentPicker()
            if (ticket != null) { capturedUri = uri.toString(); cameraTicket = ticket; camera.launch(uri) }
        } catch (e: Exception) { vm.cancelAttachmentPicker(cameraTicket); cameraTicket = null; capturedUri = null; vm.error("无法打开相机，请选择照片或文件。") }
    }, onPhoto = {
        attachmentMenu = false
        if (attachmentPickerReady()) vm.beginAttachmentPicker()?.let { ticket ->
            photoPickerTicket = ticket
            try { photoPicker.launch(arrayOf("image/*")) }
            catch (e: Exception) { vm.cancelAttachmentPicker(ticket); photoPickerTicket = null; vm.error("无法打开照片选择器，请尝试从设备选择。") }
        }
    }, onFileSources = {
        attachmentMenu = false
        if (ui.loggedIn) fileSourceMenu = true else vm.showAuth(true)
    }, onPlugins = { attachmentMenu = false; openResource("插件", "", "") }, onReasoning = { attachmentMenu = false; reasoningMenu = true }, reasoning = ui.reasoningEffort)
    if (fileSourceMenu) FileSourceSheet(onDismiss = { fileSourceMenu = false }, onDevice = {
        fileSourceMenu = false
        if (attachmentPickerReady()) vm.beginAttachmentPicker()?.let { ticket ->
            filePickerTicket = ticket
            try { filePicker.launch(arrayOf("*/*")) }
            catch (e: Exception) { vm.cancelAttachmentPicker(ticket); filePickerTicket = null; vm.error("无法打开系统文件选择器，请重试。") }
        }
    }, onLibrary = { fileSourceMenu = false; openResource("资料库", "", "") })
    if (reasoningMenu) ReasoningPicker(ui.reasoningEffort, !ui.streaming && !ui.busy, onSelect = { vm.setReasoningEffort(it); reasoningMenu = false }, onDismiss = { reasoningMenu = false })
    if (projectPicker) ui.current?.let { session -> ConversationProjectPicker(session, ui.baseUrl, onAuthLost = { scope.launch { projectPicker = false; vm.logout(); vm.showAuth(true) } }, onDismiss = { projectPicker = false }, onMoved = { moved -> vm.updateProjectAssignment(moved); projectPicker = false }, onError = vm::error) }
    if (uploadedFiles) ConversationFiles(ui.messages, onDismiss = { uploadedFiles = false }, onUseFile = { id, name, mime -> vm.useLibraryFile(id, name, mime); uploadedFiles = false })
    if (ui.showAuth) AuthFlowSheet(onDismiss = { vm.showAuth(false) }, onAuthenticated = { user -> vm.authenticated(user) }, baseUrl = ui.baseUrl)
    if (profile) NativeSettingsDialog(
        signedIn = ui.loggedIn,
        accountName = ui.accountName,
        baseUrl = ui.baseUrl,
        onClose = { profile = false },
        onAccount = { profile = false; account = true },
        onProviders = { profile = false; resource = "模型与服务商" },
        onMemory = { profile = false; resource = "记忆" },
        onVoice = { profile = false; voiceSettings = true; vm.voicePreferences.load() },
        onConnection = { settings = true },
        onAuth = { profile = false; if (ui.loggedIn) vm.logout() else vm.showAuth(true) },
    )
    // The real connection editor opens above General. Dismissing it returns
    // to General instead of resetting the settings route or navigation.
    if (settings) ConnectionSheet(ui.baseUrl, ui.authBusy, ui.sheetError, { vm.configure(it) { settings = false } }, { settings = false })
    if (voiceSettings && ui.loggedIn) VoicePreferencesSheet(voicePreferences, vm.voicePreferences::edit,
        vm.voicePreferences::save, vm.voicePreferences::load, { voiceSettings = false })
    if (account) AccountProfileSheet(onDismiss = { account = false })
    if (resource == "模型与服务商") ProviderSheet(accountKey = ui.accountName, onDismiss = { resource = null })
    if (resource == "教学与测验") androidx.compose.ui.window.Dialog(
        onDismissRequest = { resource = null; learningId = null; learningKind = null },
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        /* A dialog owns its own window, so the Activity-level transparent
           edge-to-edge bars do not reach it without this synchronization. */
        SyncDialogSystemBars()
        Box(Modifier.fillMaxSize().background(SocratesDesign.Page)) {
            Box(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets)) {
                CompositionLocalProvider(LocalContentColor provides SocratesDesign.Ink) { when {
                    learningId != null -> LearningSessionScreen(learningId!!, onTutorChat = { id -> resource = null; learningId = null; vm.selectSession(com.socrates.android.data.ChatSession(id = id)); work = false }, onClose = { resource = null; learningId = null; learningKind = null }, onAuthLost = { vm.refresh() })
                    learningKind != null -> LearningSetupScreen(learningKind!!, onCreated = { id -> learningId = id; vm.refresh() }, onClose = { learningKind = null }, onAuthLost = { vm.refresh() })
                    else -> Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Text("教学与测验", style = MaterialTheme.typography.headlineMedium)
                        SocratesButton(onClick = { learningKind = "tutor" }) { Text("创建导师诊断") }
                        SocratesButton(onClick = { learningKind = "exam" }) { Text("创建测验") }
                        SocratesTextButton(onClick = { resource = null }) { Text("返回") }
                    }
                } }
            }
        }
    }
    resource?.takeUnless { it in setOf("模型与服务商", "教学与测验") }?.let { title -> FeatureSheet(title, onDismiss = { resource = null }, onAuthLost = { vm.refresh() },
        onOpenSession = { id -> resource = null; work = false; val session = ui.sessions.firstOrNull { it.id == id }; if (session?.kind == "exam" || session?.mode == "tutor") { learningId = id; resource = "教学与测验" } else vm.selectSession(com.socrates.android.data.ChatSession(id = id)) },
        onUseFile = { id, name, mime -> resource = null; work = false; vm.useLibraryFile(id, name, mime) },
        onUseProject = { id, title -> if (vm.startBoundChat(id, title)) { resource = null; work = false } },
        onUseAssistant = { id, title, source -> if (vm.startBoundChat(id, title, assistant = true, source = source)) { resource = null; work = false } },
        onDraftChat = { prompt -> if (vm.newChat(prompt)) { resource = null; work = false } }, onStartChat = { prompt ->
        resource = null; work = false; vm.newChat(); vm.send(prompt)
    }) }
    shareSession?.let { id -> SessionShareSheet(id) { shareSession = null } }
    if (exportState.isOpen) SessionExportSheet(exportState,
        onFormat = vm.transcriptExport::choose,
        onSave = { vm.transcriptExport.prepare { request ->
            exportPickerTicket = request.ticket
            exportPicker.launch(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = request.mimeType
                putExtra(Intent.EXTRA_TITLE, request.fileName)
            })
        } }, onDismiss = vm.transcriptExport::dismiss)
    tagSession?.takeIf { ui.loggedIn }?.let { session ->
        SessionTagEditor(session, SessionHistory.knownTags(ui.sessions), ui.tagsSaving, !ui.busy && !ui.streaming,
            ui.tagsError, onSave = { tags -> vm.saveSessionTags(session, tags) { tagSession = null } }, onDismiss = { tagSession = null })
    }
    if (globalSearch && ui.loggedIn) GlobalSearchSheet(searchState, ui.sessions, ui.searchOpening, !ui.streaming && !ui.busy && !ui.tagsSaving,
        searchOpenError, onEdit = { query, filter -> searchOpenError = null; vm.cancelSearchOpening(); vm.globalSearch.edit(query, filter) },
        onSubmit = { searchOpenError = null; vm.cancelSearchOpening(); vm.globalSearch.submit() }, onOpen = { hit ->
            if (hit.sessionId != ui.current?.id && (composerDraft.isNotBlank() || ui.attachments.isNotEmpty())) pendingSearchHit = hit
            else openGlobalResult(hit)
        }, onDismiss = { globalSearch = false; pendingSearchHit = null; searchOpenError = null; vm.cancelSearchOpening(); vm.globalSearch.clear() })
    pendingSearchHit?.takeIf { globalSearch && ui.loggedIn }?.let { hit ->
        SocratesAlert(onDismissRequest = { pendingSearchHit = null }, title = { Text("离开当前聊天？") },
            text = { Text("当前有未发送文字或附件。切换到另一普通聊天会清空这些内容；打开失败或进入学习页面则保留。") },
            confirmButton = { SocratesTextButton(onClick = { pendingSearchHit = null; openGlobalResult(hit) }, enabled = !ui.busy && !ui.streaming && !ui.tagsSaving) { Text("打开会话") } },
            dismissButton = { SocratesTextButton(onClick = { pendingSearchHit = null }) { Text("取消") } })
    }
    pendingDraftChange?.let { action ->
        SocratesAlert(onDismissRequest = { pendingDraftChange = null }, title = { Text("离开当前聊天？") },
            text = { Text("当前有未发送的文字或附件。你可以保留草稿，也可以继续打开另一对话。") },
            confirmButton = { SocratesTextButton(onClick = { pendingDraftChange = null; action() }) { Text("继续") } },
            dismissButton = { SocratesTextButton(onClick = { pendingDraftChange = null }) { Text("保留草稿") } })
    }
    if (find) SocratesSheet(onDismissRequest = { find = false }) {
        Column(Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()).padding(20.dp)) {
            SocratesField(findQuery, { findQuery = it }, label = { Text("搜索当前会话") }, modifier = Modifier.fillMaxWidth())
            val matches = ui.messages.filter { findQuery.isNotBlank() && it.content.contains(findQuery, true) }
            Text(if (findQuery.isBlank()) "输入关键词" else "找到 ${matches.size} 条消息")
            LazyColumn(Modifier.heightIn(max = 400.dp)) {
                items(matches, key = { it.id }) { message ->
                    SocratesTextButton(onClick = { jumpId = SearchJump(message.id); find = false }) { Text(message.content, maxLines = 3, overflow = TextOverflow.Ellipsis) }
                }
            }
        }
    }
    editMessage?.let { message ->
        SocratesAlert(onDismissRequest = { editMessage = null }, title = { Text("编辑并重新发送") },
            text = { Column { Text("此操作会删除本消息之后的对话，再生成新回复。"); SocratesField(editText, { editText = it }, modifier = Modifier.heightIn(max = 300.dp)) } },
            confirmButton = { SocratesTextButton(onClick = { vm.editAndReplay(message, editText); editMessage = null }, enabled = editText.isNotBlank() && !ui.streaming && !ui.busy) { Text("确认重发") } },
            dismissButton = { SocratesTextButton(onClick = { editMessage = null }) { Text("取消") } })
    }
    sessionAction?.let { session ->
        if (rename) SocratesAlert(onDismissRequest = { sessionAction = null }, title = { Text("重命名会话") },
            text = { SocratesField(sessionTitle, { sessionTitle = it }, label = { Text("会话名称") }, singleLine = true) },
            confirmButton = { SocratesTextButton(onClick = { vm.renameSession(session, sessionTitle); sessionAction = null }, enabled = sessionTitle.isNotBlank()) { Text("保存") } },
            dismissButton = { SocratesTextButton(onClick = { sessionAction = null }) { Text("取消") } })
        else SocratesAlert(onDismissRequest = { sessionAction = null }, title = { Text(session.title.ifBlank { "会话管理" }) },
            text = { Column {
                SocratesTextButton(onClick = { rename = true }) { Text("重命名") }
                SocratesTextButton(onClick = { vm.clearTagsError(); tagSession = session; sessionAction = null }, enabled = !ui.busy && !ui.streaming) { Text("管理标签") }
                Text("删除将永久移除此会话及其关联数据，无法撤销。")
            } },
            confirmButton = { SocratesTextButton(onClick = { vm.deleteSession(session); sessionAction = null }, enabled = !ui.streaming) { Text("永久删除", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { SocratesTextButton(onClick = { sessionAction = null }) { Text("取消") } })
    }
}

@Composable
internal fun PhoneSectionDock(selected: Int, onChat: () -> Unit, onLearning: () -> Unit, onMore: () -> Unit) {
    val tabs = listOf(
        Triple("主页", ReferenceGlyph.Home, onChat),
        Triple("学习中心", ReferenceGlyph.Learning, onLearning),
        Triple("更多", ReferenceGlyph.MoreApps, onMore),
    )
    val density = LocalDensity.current
    val systemBottom = with(density) { AppSafeInsets.getBottom(this).toDp() }
    val extraBottom = (13.dp - systemBottom).coerceAtLeast(0.dp)
    BoxWithConstraints(Modifier.fillMaxWidth().height(46.dp + extraBottom).testTag("phone-section-dock")) {
        val view = LocalView.current
        val gutter = maxWidth * .095f
        val tabWidth = (maxWidth - gutter * 2) / tabs.size
        val targetX = gutter + tabWidth * selected.coerceIn(0, tabs.lastIndex)
        val indicatorX by animateDpAsState(targetX, SocratesMotion.enter(), label = "section indicator")
        Box(Modifier.fillMaxWidth().height(46.dp).align(Alignment.TopCenter)) {
            Box(Modifier.offset(x = indicatorX).width(tabWidth).fillMaxHeight(), contentAlignment = Alignment.Center) {
                Box(Modifier.widthIn(max = 70.dp).fillMaxWidth(.86f).height(46.dp).background(SocratesDesign.CardSurface, CircleShape))
            }
            Row(Modifier.fillMaxSize().padding(horizontal = gutter)) {
                tabs.forEachIndexed { index, (label, glyph, action) ->
                    val active = index == selected
                    val color by animateColorAsState(if (active) SocratesDesign.Ink else SocratesDesign.Ink.copy(alpha = .8f), tween(SocratesMotion.FastMillis), label = "section color")
                    val interaction = remember { MutableInteractionSource() }
                    val pressed by interaction.collectIsPressedAsState()
                    val scale by animateFloatAsState(if (pressed) .88f else 1f, tween(SocratesMotion.FastMillis), label = "section press scale")
                    Box(
                        Modifier.weight(1f).fillMaxHeight().clip(CircleShape)
                            .selectable(selected = active, role = Role.Tab, interactionSource = interaction, indication = null, onClick = {
                                view.performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP)
                                action()
                            })
                            .semantics { contentDescription = label },
                        contentAlignment = Alignment.Center,
                    ) {
                        ReferenceIcon(glyph, null, Modifier.size(26.dp).graphicsLayer { scaleX = scale; scaleY = scale }, color)
                    }
                }
            }
        }
    }
}

@Composable
internal fun ChatHeader(work: Boolean, recording: Boolean, hasMessages: Boolean, session: com.socrates.android.data.ChatSession?, onConversationAction: (String) -> Unit, onMenu: () -> Unit, onNew: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box(Modifier.testTag("chat-header").fillMaxWidth().heightIn(min = SocratesDesign.HeaderHeight).padding(horizontal = 16.dp, vertical = 10.dp)) {
        CircleAction("打开侧边栏", onMenu, Modifier.align(Alignment.CenterStart), well = true) { ReferenceIcon(ReferenceGlyph.Menu) }
        session?.title?.takeIf { it.isNotBlank() }?.let {
            Text(it, Modifier.align(Alignment.Center).padding(horizontal = 104.dp).alpha(0f),
                maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Row(Modifier.align(Alignment.CenterEnd), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
            CircleAction(if (hasMessages) "新建对话" else "模型设置", if (hasMessages) onNew else { { onConversationAction("models") } }, well = true, enabled = !recording) {
                ReferenceIcon(if (hasMessages) ReferenceGlyph.NewChat else ReferenceGlyph.Reasoning, null, Modifier.size(22.dp), tint = if (recording) SocratesDesign.Disabled else SocratesDesign.Ink)
            }
            if (hasMessages && !work) Box {
                CircleAction("对话菜单", { menu = true }, well = true) { ReferenceIcon(ReferenceGlyph.More, null, Modifier.size(22.dp)) }
                SocratesMenu(menu, { menu = false }, modifier = Modifier.width(206.dp)) {
                    session?.title?.takeIf { it.isNotBlank() }?.let { Text(it, Modifier.padding(horizontal = 24.dp, vertical = 8.dp), color = SocratesDesign.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    fun action(key: String) { menu = false; onConversationAction(key) }
                    SocratesMenuItem({ Text("分享会话链接") }, { action("link") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Share) })
                    if (session != null) {
                        SocratesMenuItem({ Text(if (com.socrates.android.data.SessionActions.isPinned(session)) "取消置顶" else "置顶") }, { action("pin") }, leadingIcon = { ReferenceIcon(if (com.socrates.android.data.SessionActions.isPinned(session)) ReferenceGlyph.PinFilled else ReferenceGlyph.Pin) })
                        SocratesMenuItem({ Text("添加到项目") }, { action("project") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Folder) })
                    }
                    SocratesMenuItem({ Text("插件") }, { action("plugins") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Plugin) })
                    SocratesMenuItem({ Text("已上传文件") }, { action("files") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Paperclip) })
                    SocratesMenuItem({ Text("在聊天中查找") }, { action("find") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Search) })
                    SocratesMenuItem({ Text("分享聊天文本") }, { action("share") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Share) })
                    SocratesMenuItem({ Text("导出聊天文件") }, { action("export") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Archive) })
                    if (session != null) {
                        SocratesMenuItem({ Text("添加到主屏幕") }, { action("home") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Plus) })
                        SocratesMenuItem({ Text("重命名") }, { action("manage") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Compose) })
                        SocratesMenuItem({ Text(if (com.socrates.android.data.SessionActions.isArchived(session)) "取消归档" else "归档") }, { action("archive") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Archive) })
                        SocratesMenuItem({ Text("删除", color = SocratesDesign.Danger) }, { action("delete") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Trash, tint = SocratesDesign.Danger) })
                    }
                }
            }
        }
    }
}

@Composable
private fun CircleAction(description: String, onClick: () -> Unit, modifier: Modifier = Modifier, accent: Boolean = false, well: Boolean = false, enabled: Boolean = true, content: @Composable () -> Unit) {
    Box(modifier.size(48.dp).clip(CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = description }, contentAlignment = Alignment.Center) {
        val fill = when {
            accent -> SocratesDesign.Accent
            well -> SocratesDesign.PhoneControl
            else -> Color.Transparent
        }
        Box(
            Modifier.size(if (accent) 36.dp else 44.dp)
                .background(fill, CircleShape)
                .border(if (well) 1.dp else 0.dp, if (well) SocratesDesign.PhoneEdge else Color.Transparent, CircleShape),
            contentAlignment = Alignment.Center,
        ) { content() }
    }
}

@Composable
internal fun Transcript(ui: ChatUiState, modifier: Modifier = Modifier, jumpId: SearchJump? = null, speech: SpeechPlayback, followRequest: Int = 0, onSurfacePrompt: (String) -> Unit = {}, onMessageAction: (String, ChatMessage) -> Unit = { _, _ -> }) {
    val list = key(ui.current?.id) { rememberLazyListState() }
    // Remember intent, not a 64dp proximity heuristic: even a short upward drag owns the viewport.
    var follow by rememberSaveable(ui.current?.id) { mutableStateOf(TranscriptFollow.Pinned) }
    var handledJump by rememberSaveable(ui.current?.id) { mutableStateOf<String?>(null) }
    var handledRequest by rememberSaveable(ui.current?.id) { mutableIntStateOf(followRequest) }
    val jumpIndex = remember(jumpId, ui.current?.id, ui.messages.size) {
        if (jumpId == null) -1 else ui.messages.indexOfFirst { it.id == jumpId.messageId }
    }
    val pendingJump = jumpId != null && jumpIndex >= 0 && handledJump != jumpId.key
    LaunchedEffect(list, pendingJump, jumpId?.key) {
        if (pendingJump) {
            follow = TranscriptFollow.Reading
            list.scrollToItem(jumpIndex)
            handledJump = jumpId?.key
        }
    }
    LaunchedEffect(list, followRequest) {
        if (handledRequest != followRequest) {
            handledRequest = followRequest
            follow = TranscriptFollow.Pinned
        }
    }
    val gesture = remember(list) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (source == NestedScrollSource.UserInput && available.y != 0f) {
                    follow = follow.drag(available.y, list.canScrollBackward || list.canScrollForward)
                }
                return Offset.Zero
            }
        }
    }
    val streaming by rememberUpdatedState(ui.streaming)
    val blockFollow by rememberUpdatedState(pendingJump)
    // Observe the measured viewport, not tokens. Tool results, wrapped lines and the IME change
    // geometry independently of content length. Do not repin on a reader's idle disclosure.
    LaunchedEffect(list) {
        val tracker = TranscriptPinTracker()
        val frames = snapshotFlow { list.layoutInfo to FollowFrame(follow, list.isScrollInProgress, list.canScrollForward, streaming, blockFollow) }
        frames.collect { (layout, frame) ->
            val first = layout.visibleItemsInfo.firstOrNull()
            val decision = tracker.measure(frame, layout.totalItemsCount, layout.viewportSize.height, first?.index, first?.offset)
            follow = decision.intent
            // The terminal spacer is a real target, even when a single reply is taller than the screen.
            if (decision.scrollToEnd) list.scrollToItem(layout.totalItemsCount - 1)
        }
    }
    val scope = rememberCoroutineScope()
    val edgeColor = MaterialTheme.colorScheme.background
    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    Box(modifier.fillMaxWidth().pointerInput(Unit) {
        detectTapGestures(onTap = {
            focusManager.clearFocus()
            keyboard?.hide()
        })
    }) {
        if (ui.messages.isEmpty()) {
            Column(
                Modifier.fillMaxSize().padding(horizontal = 32.dp).testTag("chat-transcript"),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
                NativeSurfaceEntrance(distance = 5.dp, duration = 350) {
                    Text(
                        if (hour < 6 || hour >= 18) "晚上好" else if (hour < 12) "早上好" else "下午好",
                        color = SocratesDesign.Ink, fontSize = 20.sp, lineHeight = 24.sp,
                        fontWeight = FontWeight.Normal,
                    )
                }
                Spacer(Modifier.height(10.dp))
                NativeSurfaceEntrance(distance = 5.dp, duration = 350, delayMillis = 65) {
                    Text("今天想学些什么？", color = SocratesDesign.Ink.copy(alpha = .68f), fontSize = 20.sp, lineHeight = 24.sp)
                }
            }
        } else LazyColumn(state = list, modifier = Modifier.fillMaxSize().nestedScroll(gesture).testTag("chat-transcript"), contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 64.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            items(ui.messages, key = { it.id }, contentType = { it.role }) { message ->
                MessageBubble(message, ui.streaming && message.id == ui.messages.lastOrNull()?.id, !ui.streaming && !ui.busy, speech, ui.feedbackRatings["${ui.current?.id}:${message.id}"] ?: message.wire?.optString("feedback")?.takeIf { it in setOf("up", "down") } ?: "none", onMessageAction, onSurfacePrompt, fresh = message.role == "user" && message.id == ui.freshUserMessageId)
                if (ui.streaming && message.role == "assistant" && message.id == ui.messages.lastOrNull()?.id && message.content.isBlank()) {
                    val tools = message.wire?.optJSONArray("toolCalls")?.length() ?: 0
                    val completed = completedToolCount(message.wire)
                    when {
                        tools == 0 -> ComposerActivityStrip(ui.activity.ifBlank { "正在思考" }, 0)
                        completed == tools -> ComposerActivityStrip("等待后续回复", completed)
                    }
                }
            }
            item(key = 0) { Spacer(Modifier.fillMaxWidth().height(1.dp).testTag("chat-transcript-end")) }
        }
        // Paint only the viewport boundaries, leaving the list's text and touch targets intact.
        AnimatedVisibility(list.canScrollBackward, Modifier.align(Alignment.TopCenter), enter = fadeIn(SocratesMotion.enter(SocratesMotion.FastMillis)), exit = fadeOut(SocratesMotion.exit())) {
            Box(Modifier.fillMaxWidth().height(12.dp).background(Brush.verticalGradient(listOf(edgeColor, Color.Transparent))))
        }
        AnimatedVisibility(list.canScrollBackward || list.canScrollForward, Modifier.align(Alignment.BottomCenter), enter = fadeIn(SocratesMotion.enter(SocratesMotion.FastMillis)), exit = fadeOut(SocratesMotion.exit())) {
            Box(Modifier.fillMaxWidth().height(12.dp).background(Brush.verticalGradient(listOf(Color.Transparent, edgeColor))))
        }
        if (ui.busy) BrandLoading(Modifier.align(Alignment.TopCenter).padding(12.dp), size = 24.dp)
        AnimatedVisibility(list.canScrollForward && (follow != TranscriptFollow.Pinned || !ui.streaming) && ui.messages.isNotEmpty(), Modifier.align(Alignment.BottomCenter), enter = fadeIn(SocratesMotion.enter()) + slideInVertically(SocratesMotion.enter()) { it / 4 }, exit = fadeOut(SocratesMotion.exit())) {
            CircleAction("滚动到底部", {
                scope.launch {
                    list.animateScrollToItem(ui.messages.size)
                    follow = TranscriptFollow.Pinned
                }
            }, Modifier.background(SocratesDesign.Surface, CircleShape).border(1.dp, SocratesDesign.Line, CircleShape)) { ReferenceIcon(ReferenceGlyph.ArrowDown, null, Modifier.size(20.dp)) }
        }
    }
}

@Composable
private fun MessageBubble(message: ChatMessage, streaming: Boolean, actionsEnabled: Boolean = true, speech: SpeechPlayback, feedback: String, onAction: (String, ChatMessage) -> Unit = { _, _ -> }, onSurfacePrompt: (String) -> Unit = {}, fresh: Boolean = false) {
    val user = message.role == "user"
    val clipboard = LocalClipboardManager.current
    val publicSummary = remember(message.wire) { publicReasoningSummary(message.wire) }
    val turnSegments = remember(message.content, message.wire) { AssistantTurnLayout.build(message.content, message.wire) }
    val surfaceNodes = remember(message.wire) { intelligentUiSurfaceMap(message.wire) }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = if (user) Alignment.End else Alignment.Start) {
        MessageAttachmentList(message)
        if (user) {
            val bubble: @Composable () -> Unit = {
                BoxWithConstraints(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                    Column(Modifier.widthIn(max = maxWidth * .78f).background(SocratesDesign.UserBubble, RoundedCornerShape(SocratesDesign.UserBubbleRadius)).padding(horizontal = 16.dp, vertical = 12.dp)) {
                        SelectionContainer { Text(VisibleChatText.body(message.role, message.content), fontSize = 16.sp, lineHeight = 24.sp, color = SocratesDesign.Ink) }
                    }
                }
            }
            if (fresh) NativeSurfaceEntrance(Modifier.fillMaxWidth(), distance = 5.dp, duration = SocratesMotion.MediumMillis, initialAlpha = .65f) { bubble() }
            else bubble()
        } else {
            val publicDuration = remember(message.wire) { publicReasoningDurationMs(message.wire) }
            if (!streaming && (publicDuration != null || publicSummary != null)) {
                val seconds = ((publicDuration ?: 0L) / 1000L).coerceAtLeast(0)
                val label = if (seconds > 0) "思考了 ${seconds} 秒" else "已完成思考"
                if (publicSummary != null) {
                    var expandedSummary by remember(message.id) { mutableStateOf(false) }
                    SocratesTextButton(onClick = { expandedSummary = !expandedSummary }, contentPadding = PaddingValues(horizontal = 0.dp, vertical = 0.dp)) {
                        ReferenceIcon(ReferenceGlyph.Reasoning, null, Modifier.size(15.dp), tint = SocratesDesign.Muted)
                        Spacer(Modifier.width(8.dp))
                        Text(label, style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
                        Spacer(Modifier.width(6.dp))
                        val chevronRotation by animateFloatAsState(if (expandedSummary) 90f else 0f, SocratesMotion.enter(SocratesMotion.FastMillis), label = "reasoning chevron")
                        ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(13.dp).graphicsLayer { rotationZ = chevronRotation }, tint = SocratesDesign.Muted)
                    }
                    if (expandedSummary) NativeMarkdown(publicSummary, Modifier.fillMaxWidth())
                } else {
                    Text(label, Modifier.padding(bottom = 6.dp), style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
                }
            }
            turnSegments.forEachIndexed { index, segment ->
                key(index) {
                    NativeSurfaceEntrance(Modifier.fillMaxWidth(), distance = 5.dp, duration = 350) {
                        when (segment) {
                            is AssistantTurnSegment.Text -> if (segment.value.isNotBlank()) NativeMarkdown(
                                segment.value, Modifier.fillMaxWidth(), streaming = AssistantTurnLayout.isLiveTextTail(turnSegments, index, streaming), onPrompt = onSurfacePrompt
                            )
                            is AssistantTurnSegment.Tool -> ToolActivityCard(segment.call, surfaceNodes[segment.call.optString("id")].orEmpty(), onSurfacePrompt)
                        }
                    }
                }
            }
            if (!streaming && message.content.isNotBlank()) {
                var menu by remember { mutableStateOf(false) }
                Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    SocratesIconButton(onClick = { clipboard.setText(AnnotatedString(message.content)) }, modifier = Modifier.size(36.dp, 44.dp)) { ReferenceIcon(ReferenceGlyph.Copy, "复制回复", Modifier.size(19.dp), SocratesDesign.Muted) }
                    listOf("up", "down").forEach { value ->
                        val glyph = when (value) {
                            "up" -> if (feedback == value) ReferenceGlyph.ThumbUpFilled else ReferenceGlyph.ThumbUp
                            else -> if (feedback == value) ReferenceGlyph.ThumbDownFilled else ReferenceGlyph.ThumbDown
                        }
                        SocratesIconButton(onClick = { val next = if (feedback == value) "none" else value; onAction(next, message) }, enabled = actionsEnabled, modifier = Modifier.size(36.dp, 44.dp)) { ReferenceIcon(glyph, if (value == "up") "有帮助" else "没有帮助", Modifier.size(19.dp), if (feedback == value) SocratesDesign.Ink else SocratesDesign.Muted) }
                    }
                    SocratesIconButton(onClick = { speech.toggle(message.id, message.content) }, modifier = Modifier.size(36.dp, 44.dp)) { ReferenceIcon(ReferenceGlyph.Speaker, if (speech.playingId == message.id) "停止朗读" else "朗读回复", Modifier.size(19.dp), if (speech.playingId == message.id) SocratesDesign.Ink else SocratesDesign.Muted) }
                    SocratesIconButton(onClick = { onAction("share", message) }, modifier = Modifier.size(36.dp, 44.dp)) { ReferenceIcon(ReferenceGlyph.Share, "分享回复文本", Modifier.size(19.dp), SocratesDesign.Muted) }
                    Box {
                        SocratesIconButton(onClick = { menu = true }, modifier = Modifier.size(36.dp, 44.dp)) { ReferenceIcon(ReferenceGlyph.More, "消息操作", Modifier.size(19.dp), SocratesDesign.Muted) }
                        SocratesMenu(menu, { menu = false }) {
                            SocratesMenuItem({ Text("重新生成（移除后续消息）") }, { menu = false; onAction("regenerate", message) }, enabled = actionsEnabled)
                            SocratesMenuItem({ Text("从此处创建分支") }, { menu = false; onAction("branch", message) }, enabled = actionsEnabled)
                            SocratesMenuItem({ Text("清除反馈") }, { menu = false; onAction("none", message) }, enabled = actionsEnabled)
                        }
                    }
                }
            }
        }
        MessageDetails(message.wire)
        if (user && actionsEnabled && message.content.isNotBlank()) {
            var userMenu by remember { mutableStateOf(false) }
            Box(Modifier.align(Alignment.End)) {
                SocratesIconButton(onClick = { userMenu = true }, modifier = Modifier.size(36.dp)) { ReferenceIcon(ReferenceGlyph.More, "用户消息操作", Modifier.size(17.dp), SocratesDesign.Muted) }
                SocratesMenu(userMenu, { userMenu = false }) {
                    SocratesMenuItem({ Text("编辑并重发") }, { userMenu = false; onAction("edit", message) })
                    SocratesMenuItem({ Text("从此处创建分支") }, { userMenu = false; onAction("branch", message) })
                }
            }
        }
    }
}

@Composable
private fun Composer(ui: ChatUiState, voice: VoiceInput, draft: String, onDraftChange: (String) -> Unit, onSend: (String) -> Boolean, onStop: () -> Unit, onAttach: () -> Unit, onRecord: () -> Unit, onRemoveAttachment: (String) -> Unit,
    onMoveAttachment: (String, Int) -> Unit, onEditAttachment: (String, String, String) -> String?,
    focusRequest: Int = 0, reasoningOpen: Boolean, onReasoning: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = SocratesDesign.PageGutter).padding(top = 8.dp, bottom = 10.dp)) {
        key(ui.composerDraft.key) {
            AttachmentStrip(ui.attachments, !ui.busy && !ui.streaming && !voice.active, onRemoveAttachment, onMoveAttachment, onEditAttachment)
        }
        val recording = voice.active
        val focusRequester = remember { FocusRequester() }
        LaunchedEffect(ui.composerDraft.key) {
            if (ui.composerDraft.initialText.isNotEmpty()) focusRequester.requestFocus()
        }
        LaunchedEffect(focusRequest) {
            if (focusRequest > 0) focusRequester.requestFocus()
        }
        val shape = RoundedCornerShape(SocratesDesign.ComposerRadius)
        // Keep the same editor composed AND placed during recording. Removing it would close the IME.
        // It reports zero height and is hidden from paint/accessibility; the real voice row takes its place.
        val hiddenEditor = if (recording) Modifier.alpha(0f).clearAndSetSemantics { } else Modifier
        var editing by remember { mutableStateOf(false) }
        var input by remember(ui.composerDraft.key) { mutableStateOf(TextFieldValue(draft, TextRange(draft.length))) }
        LaunchedEffect(draft) {
            if (draft != input.text) input = TextFieldValue(draft, TextRange(draft.length))
        }
        fun updateInput(next: TextFieldValue) {
            input = next
            if (!recording && next.text != draft) onDraftChange(next.text)
        }
        fun wrapSelection(marker: String) {
            val start = input.selection.min
            val end = input.selection.max
            if (start == end) return
            val selected = input.text.substring(start, end)
            val next = input.text.replaceRange(start, end, marker + selected + marker)
            input = TextFieldValue(next, TextRange(start + marker.length, end + marker.length))
            onDraftChange(next)
        }
        val expanded = recording || editing || draft.isNotBlank() || ui.attachments.isNotEmpty() || reasoningOpen
        val expansion = animateFloatAsState(if (expanded) 1f else 0f, SocratesMotion.enter(), label = "composer expansion")
        val dark = isSystemInDarkTheme()
        val composerBorder by animateColorAsState(
            if (editing) SocratesDesign.ComposerBorderFocus else SocratesDesign.ComposerBorder,
            tween(SocratesMotion.FastMillis, easing = CubicBezierEasing(.2f, .8f, .2f, 1f)),
            label = "composer focus border",
        )
        val composerElevation by animateDpAsState(
            when {
                editing && dark -> 6.dp
                editing -> 5.dp
                dark -> 1.dp
                else -> 2.dp
            },
            tween(SocratesMotion.FastMillis, easing = CubicBezierEasing(.2f, .8f, .2f, 1f)),
            label = "composer focus shadow",
        )
        val composerPaddingX by animateDpAsState(if (expanded) 6.dp else 2.dp, SocratesMotion.enter(), label = "composer horizontal padding")
        val composerPaddingY by animateDpAsState(if (expanded) 5.dp else 1.dp, SocratesMotion.enter(), label = "composer vertical padding")
        androidx.compose.ui.layout.Layout(
            modifier = Modifier.fillMaxWidth().then(hiddenEditor).layout { measurable, constraints ->
                val editor = measurable.measure(constraints)
                layout(editor.width, if (recording) 0 else editor.height) { editor.placeRelative(0, 0) }
            }.shadow(composerElevation, shape, clip = false).clip(shape).background(SocratesDesign.ComposerSurface).border(1.dp, composerBorder, shape)
                .padding(horizontal = composerPaddingX, vertical = composerPaddingY),
            content = {
                DraftField(input, ::updateInput,
                    if (ui.messages.isEmpty()) "询问 Socrates" else "回复 Socrates",
                    Modifier.fillMaxWidth().focusRequester(focusRequester)
                        .onFocusChanged { editing = it.isFocused }
                        .padding(horizontal = 8.dp, vertical = 4.dp).heightIn(min = 26.dp, max = 216.dp)
                        .animateContentSize(SocratesMotion.enter(SocratesMotion.FastMillis)),
                    alignmentBias = -expansion.value)
                val ready = !recording && !ui.busy && !ui.streaming
                SocratesIconButton(onClick = onAttach, enabled = ready, modifier = Modifier.size(48.dp)) {
                    ReferenceIcon(ReferenceGlyph.Plus, "添加附件")
                }
                val effort = when (ui.reasoningEffort) { "none" -> "关"; "low" -> "低"; "high" -> "高"; else -> "中" }
                Box(Modifier.graphicsLayer {
                    alpha = expansion.value
                    translationY = (1f - expansion.value) * 12f
                }) {
                    SocratesTextButton(onClick = onReasoning, enabled = ready,
                        modifier = Modifier.width(112.dp).heightIn(min = 48.dp)
                            .background(if (reasoningOpen) SocratesDesign.PillSelected else Color.Transparent, CircleShape)
                            .semantics { contentDescription = "推理强度"; stateDescription = effort },
                        contentPadding = PaddingValues(horizontal = 6.dp)) {
                        Text("思考 · $effort", style = MaterialTheme.typography.bodyMedium,
                            color = if (ready) SocratesDesign.Muted else SocratesDesign.Disabled, maxLines = 2)
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (!input.selection.collapsed && ready) {
                        ComposerFormatButton("B", "加粗所选文本", FontWeight.Bold) { wrapSelection("**") }
                        ComposerFormatButton("I", "斜体所选文本", null, FontFamily.Serif) { wrapSelection("*") }
                        ComposerFormatButton("</>", "将所选文本标记为代码", null, FontFamily.Monospace) { wrapSelection("`") }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ComposerActions(draft, ui, onRecord, onStop) { if (onSend(draft)) onDraftChange("") }
                }
            },
        ) { measurables, constraints ->
            val width = constraints.maxWidth
            val loose = constraints.copy(minWidth = 0, minHeight = 0)
            val attach = measurables[1].measure(loose)
            val reasoning = measurables[2].measure(loose)
            val formatting = measurables[3].measure(loose)
            val actions = measurables[4].measure(loose)
            val morph = expansion.value
            val collapsedInputWidth = (width - attach.width - actions.width).coerceAtLeast(0)
            val inputWidth = (collapsedInputWidth + (width - collapsedInputWidth) * morph).roundToInt()
            val input = measurables[0].measure(loose.copy(minWidth = inputWidth, maxWidth = inputWidth))
            val formattingHeight = (if (formatting.width == 0) 0 else formatting.height) * morph
            val rowHeight = maxOf(attach.height, reasoning.height, actions.height)
            val collapsedHeight = maxOf(input.height, attach.height, actions.height)
            val expandedHeight = input.height + formattingHeight.roundToInt() + rowHeight
            val height = (collapsedHeight + (expandedHeight - collapsedHeight) * morph).roundToInt()
            layout(width, height) {
                fun mixed(start: Int, end: Int) = (start + (end - start) * morph).roundToInt()
                val rowY = input.height + formattingHeight.roundToInt()
                val inputX = mixed(attach.width, 0)
                val inputY = mixed((collapsedHeight - input.height) / 2, 0)
                val attachY = mixed((collapsedHeight - attach.height) / 2, rowY + (rowHeight - attach.height) / 2)
                val actionsY = mixed((collapsedHeight - actions.height) / 2, rowY + (rowHeight - actions.height) / 2)
                input.placeRelative(inputX, inputY)
                attach.placeRelative(0, attachY)
                actions.placeRelative(width - actions.width, actionsY)
                if (morph > .01f && formatting.width != 0) formatting.placeRelative(0, input.height)
                if (morph > .01f) {
                    reasoning.placeRelative(width - actions.width - reasoning.width,
                        mixed((collapsedHeight - reasoning.height) / 2, rowY + (rowHeight - reasoning.height) / 2))
                }
            }
        }
        if (recording) VoiceComposer(voice) { phrase ->
            // Dictation is input, not a send command. Keep the original draft and attachments for review.
            onDraftChange(ChatComposerInteraction.withDictation(draft, phrase))
            focusRequester.requestFocus()
        }
    }
}

/** A compact, real-event-backed status surface, not a fabricated terminal preview. */
@Composable
internal fun ComposerActivityStrip(label: String, completedTools: Int) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("composer-activity-strip"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val pulse = if (android.animation.ValueAnimator.areAnimatorsEnabled()) {
            rememberInfiniteTransition(label = "activity pulse").animateFloat(
                .68f, 1f, infiniteRepeatable(tween(1650), RepeatMode.Reverse), label = "activity pulse alpha",
            ).value
        } else 1f
        Box(Modifier.size(18.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.size(16.dp).background(SocratesDesign.ActivityAccent.copy(alpha = .13f), CircleShape))
            Box(Modifier.size(8.dp).graphicsLayer { alpha = pulse; scaleX = .86f + pulse * .14f; scaleY = .86f + pulse * .14f }
                .background(SocratesDesign.ActivityAccent, CircleShape))
        }
        Spacer(Modifier.width(8.dp))
        Text(label, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted,
            maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (completedTools > 0) {
            Spacer(Modifier.width(8.dp))
            Text("已完成 $completedTools 项", style = MaterialTheme.typography.labelSmall, color = SocratesDesign.Muted)
        }
    }
}

@Composable
private fun DraftField(value: TextFieldValue, onValue: (TextFieldValue) -> Unit, placeholder: String, modifier: Modifier, alignmentBias: Float = -1f) {
    BasicTextField(value = value, onValueChange = onValue, textStyle = TextStyle(fontSize = 16.sp, lineHeight = 26.sp, color = SocratesDesign.Ink), cursorBrush = androidx.compose.ui.graphics.SolidColor(SocratesDesign.Ink), modifier = modifier.semantics { contentDescription = "消息输入框" }, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), maxLines = 8, visualTransformation = remember { MarkdownInputTransformation() }, decorationBox = { inner ->
        Box(Modifier.fillMaxWidth(), contentAlignment = if (value.text.isEmpty()) BiasAlignment(alignmentBias, 0f) else Alignment.CenterStart) {
            if (value.text.isEmpty()) Text(placeholder, fontSize = 16.sp, color = SocratesDesign.Placeholder)
            inner()
        }
    })
}

@Composable
private fun ComposerFormatButton(label: String, description: String, weight: FontWeight?, family: FontFamily? = null, onClick: () -> Unit) {
    SocratesTextButton(onClick = onClick, modifier = Modifier.widthIn(min = 48.dp).heightIn(min = 48.dp),
        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)) {
        Text(label, fontSize = 13.sp, fontWeight = weight, fontFamily = family, color = SocratesDesign.Muted,
            modifier = Modifier.semantics { contentDescription = description })
    }
}

/** Lightweight input-time Markdown affordance. Offsets are unchanged, so selection,
 * composition and dictionary behaviour remain the platform text field's own. */
private class MarkdownInputTransformation : VisualTransformation {
    private val heading = Regex("(?m)^#{1,6}\\s[^\\n]*")
    private val bold = Regex("\\*\\*[^*\\n]+\\*\\*")
    private val italic = Regex("(?<!\\*)\\*[^*\\n]+\\*(?!\\*)")
    private val code = Regex("`[^`\\n]+`")
    private val math = Regex("\\$\\$?[^$\\n]+\\$\\$?")
    private val link = Regex("!?\\[[^]\\n]+]\\([^)\\n]+\\)")

    override fun filter(text: AnnotatedString): TransformedText {
        val styled = AnnotatedString.Builder(text)
        heading.findAll(text.text).forEach {
            styled.addStyle(SpanStyle(fontWeight = FontWeight.Bold, color = SocratesDesign.Accent), it.range.first, it.range.last + 1)
        }
        bold.findAll(text.text).forEach {
            styled.addStyle(SpanStyle(fontWeight = FontWeight.Bold), it.range.first, it.range.last + 1)
        }
        italic.findAll(text.text).forEach {
            styled.addStyle(SpanStyle(fontStyle = androidx.compose.ui.text.font.FontStyle.Italic), it.range.first, it.range.last + 1)
        }
        code.findAll(text.text).forEach {
            styled.addStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = SocratesDesign.CodeSurface), it.range.first, it.range.last + 1)
        }
        math.findAll(text.text).forEach {
            styled.addStyle(SpanStyle(color = SocratesDesign.Accent, fontFamily = FontFamily.Serif), it.range.first, it.range.last + 1)
        }
        link.findAll(text.text).forEach {
            styled.addStyle(SpanStyle(color = SocratesDesign.Link), it.range.first, it.range.last + 1)
        }
        return TransformedText(styled.toAnnotatedString(), OffsetMapping.Identity)
    }
}

@Composable
private fun ComposerActions(draft: String, ui: ChatUiState, onRecord: () -> Unit, onStop: () -> Unit, onSend: () -> Unit) {
    val action = ChatComposerInteraction.action(draft, ui.attachments.isNotEmpty(), ui.streaming, ui.busy)
    val label = when (action) {
        ComposerAction.Stop -> "停止回复"
        ComposerAction.Send -> "发送消息"
        ComposerAction.Record -> "语音输入"
        ComposerAction.Busy -> "正在处理"
    }
    AnimatedVisibility(action == ComposerAction.Send,
        enter = expandHorizontally(SocratesMotion.enter(SocratesMotion.FastMillis)) + fadeIn(tween(SocratesMotion.FastMillis)),
        exit = shrinkHorizontally(SocratesMotion.exit()) + fadeOut(tween(SocratesMotion.FastMillis))) {
        SocratesIconButton(onClick = onRecord, modifier = Modifier.size(48.dp)) {
            ReferenceIcon(ReferenceGlyph.Mic, "语音输入", Modifier.size(20.dp), SocratesDesign.Muted)
        }
    }
    val view = LocalView.current
    CircleAction(label, {
        view.performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP)
        when (action) {
            ComposerAction.Stop -> onStop()
            ComposerAction.Send -> onSend()
            ComposerAction.Record -> onRecord()
            ComposerAction.Busy -> Unit
        }
    }, accent = true, enabled = action != ComposerAction.Busy) {
        AnimatedContent(action, transitionSpec = {
            (fadeIn(tween(SocratesMotion.FastMillis)) + scaleIn(initialScale = .82f, animationSpec = tween(SocratesMotion.FastMillis)))
                .togetherWith(fadeOut(tween(SocratesMotion.FastMillis)) + scaleOut(targetScale = .82f, animationSpec = tween(SocratesMotion.FastMillis)))
        }, label = "composer action") { current ->
            when (current) {
                ComposerAction.Stop -> ReferenceIcon(ReferenceGlyph.Stop, modifier = Modifier.size(20.dp), tint = SocratesDesign.OnAccent)
                ComposerAction.Send -> ReferenceIcon(ReferenceGlyph.ArrowUp, null, Modifier.size(20.dp), tint = SocratesDesign.OnAccent)
                ComposerAction.Record -> ReferenceIcon(ReferenceGlyph.Mic, null, Modifier.size(20.dp), tint = SocratesDesign.OnAccent)
                ComposerAction.Busy -> SocratesSpinner(Modifier.size(18.dp), color = SocratesDesign.OnAccent, strokeWidth = 2.dp)
            }
        }
    }
}

@Composable
private fun VoiceComposer(voice: VoiceInput, onInsert: (String) -> Unit) {
    val bars = remember { mutableStateListOf<Float>().apply { repeat(36) { add(0f) } } }
    LaunchedEffect(voice.active) { while (voice.active) { bars.removeAt(0); bars.add(if (voice.listening) voice.amplitude else 0f); delay(75) } }
    Column {
        if (voice.transcript.isNotBlank()) Text(voice.transcript, Modifier.padding(12.dp).heightIn(max = 100.dp).verticalScroll(rememberScrollState()), color = SocratesDesign.Muted, fontSize = 14.sp)
        Row(Modifier.fillMaxWidth().height(48.dp).clip(CircleShape).background(SocratesDesign.ComposerSurface).padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            SocratesIconButton(onClick = voice::cancel) { ReferenceIcon(ReferenceGlyph.Close, "取消语音", Modifier.size(24.dp)) }
            Canvas(Modifier.weight(1f).height(28.dp).semantics { contentDescription = if (voice.listening) "录音音量波形" else "语音识别已停止" }) {
                bars.forEachIndexed { index, value -> val x = size.width * (index + .5f) / bars.size; val height = (3.dp.toPx() + value * (size.height - 3.dp.toPx())); drawLine(if (index < 18) Color(0xFFCCCCCC) else Color(0xFF888888), androidx.compose.ui.geometry.Offset(x, (size.height - height) / 2), androidx.compose.ui.geometry.Offset(x, (size.height + height) / 2), 2.5.dp.toPx(), StrokeCap.Round) }
            }
            SocratesIconButton(onClick = voice::stop, enabled = voice.listening) { Box(Modifier.size(15.dp).background(SocratesDesign.Ink, RoundedCornerShape(4.dp)).semantics { contentDescription = "停止录音" }) }
            CircleAction("完成听写，插入输入框", { voice.send(onInsert) }, accent = true, enabled = voice.listening || voice.transcript.isNotBlank()) {
                ReferenceIcon(ReferenceGlyph.Check, null, Modifier.size(20.dp), tint = SocratesDesign.OnAccent)
            }
        }
    }
}
