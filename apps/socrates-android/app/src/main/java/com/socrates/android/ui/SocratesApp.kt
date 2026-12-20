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
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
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
import com.socrates.android.data.ChatWire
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
internal fun SyncDialogSystemBars(clearDim: Boolean = true) {
    val dark = isSystemInDarkTheme()
    val view = LocalView.current
    SideEffect {
        val window = dialogWindowFor(view) ?: return@SideEffect
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        if (clearDim) window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND)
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
    var find by remember(ui.current?.id) { mutableStateOf(false) }
    var findQuery by remember(ui.current?.id) { mutableStateOf("") }
    var findTarget by remember(ui.current?.id) { mutableStateOf<String?>(null) }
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
    var reasoningMenu by remember(ui.composerDraft.key) { mutableStateOf(false) }
    var voiceMenu by remember(ui.composerDraft.key, ui.busy, ui.streaming) { mutableStateOf(false) }
    var composerFocusRequest by remember { mutableStateOf(0) }
    val startMode = { preset: ChatModePreset ->
        vm.cancelOrdinaryOpen()
        vm.setComposerDirective(preset.instruction)
        if (vm.state.value.composerDraft.currentText.isBlank()) vm.updateComposerDraft(preset.example)
        composerFocusRequest++
        Unit
    }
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
        if (current.loggedIn && !preference.canRecord) {
            vm.error("请在语音输入偏好中重新读取并确认账号语言后再录音。")
            voiceSettings = true
            return
        }
        speech.stop()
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
    var composerHeightPx by remember { mutableStateOf(0) }
    var composerTopPx by remember { mutableStateOf(0) }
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
        if (current.incognito) { vm.error("隐秘聊天中不可用附件。"); return false }
        if (current.busy || current.streaming) { vm.error("请先等待当前操作完成，再添加附件。"); return false }
        if (current.attachments.size >= AttachmentDraft.MAX_COUNT) { vm.error("每条消息最多添加 ${AttachmentDraft.MAX_COUNT} 个附件。"); return false }
        return true
    }
    fun pickFiles() {
        if (attachmentPickerReady()) vm.beginAttachmentPicker()?.let { ticket ->
            filePickerTicket = ticket
            try { filePicker.launch(arrayOf("*/*")) }
            catch (e: Exception) { vm.cancelAttachmentPicker(ticket); filePickerTicket = null; vm.error("无法打开系统文件选择器，请重试。") }
        }
    }
    fun attach() { if (!ui.busy && !ui.streaming && !voice.active) attachmentMenu = true }
    fun record() {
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
    var pendingDraftChange by remember(ui.composerDraft.key, ui.accountName, ui.baseUrl) {
        mutableStateOf<(() -> Unit)?>(null)
    }
    fun protectDraft(action: () -> Unit) {
        if (composerDraft.isNotBlank() || vm.state.value.attachments.isNotEmpty()) pendingDraftChange = action
        else action()
    }
    fun protectForkDraft(action: () -> Unit) {
        if (!ui.incognito) protectDraft(action) else action()
    }
    val findMatches = remember(ui.messages, findQuery) {
        if (findQuery.isBlank()) emptyList()
        else ui.messages.filter { VisibleChatText.body(it.role, it.content).contains(findQuery, ignoreCase = true) }
    }
    fun closeFind() {
        find = false
        findQuery = ""
        findTarget = null
        keyboard?.hide()
    }
    fun jumpToFindMatch(message: ChatMessage) {
        findTarget = message.id
        jumpId = SearchJump(message.id)
    }
    fun moveFind(step: Int) {
        if (findMatches.isEmpty()) return
        val current = findMatches.indexOfFirst { it.id == findTarget }
        val base = if (current >= 0) current else findMatches.lastIndex
        jumpToFindMatch(findMatches[Math.floorMod(base + step, findMatches.size)])
    }
    LaunchedEffect(find, findQuery, ui.current?.id) {
        if (!find) return@LaunchedEffect
        if (findQuery.isBlank()) findTarget = null
        else findMatches.lastOrNull()?.let(::jumpToFindMatch)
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
    LaunchedEffect(ui.loggedIn, ui.accountId, ui.current == null, ui.messages.isEmpty(), ui.incognito, ui.busy) { vm.loadHomeStarterSuggestions() }
    LaunchedEffect(ui.showAuth) { if (ui.showAuth) drawer.close() }
    BackHandler(drawer.isOpen || voice.active || find || work || resource == "教学与测验") {
        when {
            drawer.isOpen -> scope.launch { drawer.close() }
            voice.active -> voice.cancel()
            resource == "教学与测验" -> { resource = null; learningId = null; learningKind = null }
            find -> closeFind()
            else -> work = false
        }
    }
    val sidebarState = key(ui.loggedIn, ui.baseUrl, ui.accountName) { rememberSaveableStateHolder() }
    SocratesNavigationDrawer(
        drawerState = drawer,
        gesturesEnabled = !voice.active && !ui.showAuth,
        drawerContent = {
            SocratesDrawerSheet(Modifier.fillMaxWidth(.88f).widthIn(max = 420.dp), drawerContainerColor = SocratesDesign.SidebarSurface, drawerShape = RoundedCornerShape(0.dp), windowInsets = WindowInsets(0, 0, 0, 0)) {
                sidebarState.SaveableStateProvider("native-sidebar") {
                    NativeSidebarSurface(ui, onNew = ::startNewChat, onSelect = ::openSidebarSession, onClose = { drawer.close() },
                        onHome = { drawer.close(); work = false }, onLearning = { openResource("教学与测验", "", "") }, onMore = { drawer.close(); work = true },
                        onProfile = { drawer.close(); profile = true }, onRefresh = vm::refresh, onSessionMenu = { sessionAction = it; sessionTitle = it.title; rename = false },
                        onRestore = vm::restoreSession,
                        onGlobalSearch = { query ->
                            if (!ui.loggedIn) vm.showAuth(true) else {
                                vm.globalSearch.edit(query, com.socrates.android.data.SearchScope.ALL)
                                globalSearch = true
                                searchOpenError = null
                                scope.launch { drawer.close() }
                            }
                        },
                        onAuth = { vm.showAuth(true) })
                }
            }
        }
    ) {
        Box(Modifier.fillMaxSize().then(if (resource != null || ui.showAuth) Modifier.clearAndSetSemantics { } else Modifier).background(if (!work && ui.messages.isNotEmpty()) SocratesDesign.ConversationPage else SocratesDesign.ChatPage)) {
            // AppSafeInsets adds the bottom gesture zone to safeDrawing; consume once at the viewport.
            Column(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets)) {
                ChatHeader(work, voice.active, ui.current, onConversationAction = { action ->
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
                        "find" -> if (!work) find = true
                        "parent" -> ui.current?.wire?.optJSONObject("branchedFrom")?.optString("sessionId")?.takeIf(String::isNotBlank)?.let { parent ->
                            protectDraft { vm.openSessionById(parent) }
                        }
                        "pin" -> ui.current?.let(vm::togglePinned)
                        "archive" -> ui.current?.let { if (com.socrates.android.data.SessionActions.isArchived(it)) vm.restoreSession(it) else vm.archiveSession(it) }
                        "project" -> if (!ui.streaming && !ui.busy) projectPicker = true
                        "files" -> uploadedFiles = true
                        "plugins" -> openResource("插件", "", "")
                        "models" -> if (ui.loggedIn) resource = "模型与服务商" else vm.showAuth(true)
                        "incognito" -> vm.toggleIncognito()
                        "manage" -> ui.current?.let { sessionAction = it; sessionTitle = it.title; rename = true }
                        "delete" -> ui.current?.let { sessionAction = it; sessionTitle = it.title; rename = false }
                    }
                }, onMenu = { focus.clearFocus(); keyboard?.hide(); scope.launch { drawer.open() } }, onNew = ::startNewChat,
                    onVoice = { voiceMenu = true }, hasConversation = ui.messages.isNotEmpty() || ui.current?.persisted == true,
                    onWorkChange = { next ->
                        if (next) { focus.clearFocus(); keyboard?.hide(); closeFind() }
                        work = next
                    })
                if (ui.openingSession != null) {
                    Text("正在打开对话…", Modifier.padding(horizontal = 16.dp, vertical = 2.dp)
                        .semantics { liveRegion = LiveRegionMode.Polite },
                        style = MaterialTheme.typography.bodySmall, color = SocratesDesign.Muted)
                }
                if (find && !work) {
                    val activeFindIndex = findMatches.indexOfFirst { it.id == findTarget }
                    ChatFindBar(
                        query = findQuery,
                        onQueryChange = { findQuery = it },
                        activeIndex = if (activeFindIndex >= 0) activeFindIndex else findMatches.lastIndex,
                        count = findMatches.size,
                        onPrevious = { moveFind(-1) },
                        onNext = { moveFind(1) },
                        onClose = ::closeFind,
                    )
                }
                if (work) NativeSurfaceEntrance(Modifier.weight(1f).fillMaxWidth()) {
                    WorkSpace(onOpenChat = { work = false }, onAttach = { work = false; attach() }, onSettings = { profile = true }, onFeature = { title -> openResource(title, "", "") })
                }
                else {
                    Transcript(ui, Modifier.weight(1f), jumpId, speech, followRequest, highlightId = if (find) findTarget else null,
                        onSurfacePrompt = { text ->
                            vm.cancelOrdinaryOpen()
                            vm.updateComposerDraft(composerPromptInsertion(vm.state.value.composerDraft.currentText, text))
                            composerFocusRequest++
                        }) { action, message ->
                        when (action) {
                            "edit" -> protectForkDraft { editMessage = message; editText = message.content }
                            "regenerate" -> protectForkDraft { vm.regenerate(message) }
                            "branch" -> protectForkDraft { vm.branch(message) }
                            "delete" -> vm.deleteMessage(message)
                            "share" -> shareTranscript(context, listOf(message), vm::error)
                            "up", "down", "none" -> vm.feedback(message, action)
                        }
                    }
                    Box(Modifier.onGloballyPositioned {
                        composerHeightPx = it.size.height
                        composerTopPx = it.localToWindow(Offset.Zero).y.roundToInt()
                    }) {
                        Composer(ui, voice, composerDraft, onDraftChange = { vm.cancelOrdinaryOpen(); vm.updateComposerDraft(it) }, onSend = { text -> vm.send(text).also { accepted -> if (accepted) followRequest++ } }, onStop = vm::stop, onAttach = ::attach, onRecord = ::record, onRemoveAttachment = vm::removeAttachment,
                        onMoveAttachment = { key, step -> vm.moveAttachment(ui.composerDraft.key, key, step) },
                        onEditAttachment = { key, original, text -> vm.editAttachmentText(ui.composerDraft.key, key, original, text) },
                        focusRequest = composerFocusRequest,
                        reasoningOpen = reasoningMenu, onReasoning = { reasoningMenu = it },
                        onEffort = vm::setReasoningEffort,
                        onModeStarter = startMode, onClearMode = { vm.setComposerDirective(null) },
                        onHomePrompt = { prompt ->
                            vm.cancelOrdinaryOpen()
                            vm.updateComposerDraft(prompt)
                            composerFocusRequest++
                        },
                        onRemoveQueuedMessage = vm::removeQueuedMessage,
                        onBeginQueuedMessageEdit = vm::beginQueuedMessageEdit,
                        onFinishQueuedMessageEdit = vm::finishQueuedMessageEdit,
                        onResumeQueuedMessages = vm::resumeQueuedMessages,
                        onVoiceOptions = { voiceMenu = true })
                    }
                }
            }
            SocratesSnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).windowInsetsPadding(AppSafeInsets.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)).padding(bottom = 88.dp, start = 12.dp, end = 12.dp))
        }
    }
    val composerBottomClearance = with(LocalDensity.current) {
        val screenHeightPx = LocalConfiguration.current.screenHeightDp.dp.roundToPx()
        val visibleBottomPx = screenHeightPx - WindowInsets.ime.getBottom(this)
        // Keep one control row of slack: attached dialog windows can under-report the
        // bottom gesture zone even when the activity composer measurement is exact.
        (visibleBottomPx - composerTopPx).coerceAtLeast(composerHeightPx).toDp() + 48.dp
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
    }, onFiles = {
        attachmentMenu = false
        pickFiles()
    }, onLibrary = {
        attachmentMenu = false
        openResource("资料库", "", "")
    }, onProjects = {
        attachmentMenu = false
        openResource("项目", "", "")
    }, onPlugins = { attachmentMenu = false; openResource("插件", "", "") }, onReasoning = { attachmentMenu = false; reasoningMenu = true }, reasoning = ui.reasoningEffort,
        directive = ui.composerDirective, incognito = ui.incognito, onIncognito = vm::toggleIncognito, onMode = { preset ->
            vm.toggleComposerMode(preset)
            if (vm.state.value.composerDirective != null) composerFocusRequest++
        }, bottomClearance = composerBottomClearance)
    if (voiceMenu) {
        val reply = ui.messages.lastOrNull { it.role == "assistant" && it.content.isNotBlank() }
        VoiceActions(
            onDismiss = { voiceMenu = false },
            onRecord = ::record,
            reading = speech.playingId != null,
            onRead = if (reply != null) ({ if (speech.playingId != null) speech.stop() else speech.toggle(reply.id, reply.content) }) else null,
            onSettings = { if (ui.loggedIn) { voiceSettings = true; vm.voicePreferences.load() } else vm.showAuth(true) },
            bottomClearance = composerBottomClearance,
        )
    }
    if (projectPicker) ui.current?.let { session -> ConversationProjectPicker(session, ui.baseUrl, onAuthLost = { scope.launch { projectPicker = false; vm.logout(); vm.showAuth(true) } }, onDismiss = { projectPicker = false }, onMoved = { moved -> vm.updateProjectAssignment(moved); projectPicker = false }, onError = vm::error) }
    if (uploadedFiles) ConversationFiles(ui.messages, onDismiss = { uploadedFiles = false }, onUseFile = { id, name, mime -> vm.useLibraryFile(id, name, mime); uploadedFiles = false })
    if (ui.showAuth) {
        val tab = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            vm.browserTabClosed()
        }
        AuthFlowSheet(
            onDismiss = { vm.showAuth(false) },
            onAuthenticated = vm::authenticated,
            onBrowserLogin = { vm.startBrowserLogin { tab.launch(it) } },
            onReset = vm::clearLoginAttempt,
            busy = ui.authBusy,
            error = ui.sheetError,
        )
    }
    if (profile) NativeSettingsDialog(
        signedIn = ui.loggedIn,
        accountName = ui.accountName,
        onClose = { profile = false },
        onAccount = { profile = false; account = true },
        onProviders = { profile = false; resource = "模型与服务商" },
        onMemory = { profile = false; resource = "记忆" },
        onVoice = { profile = false; voiceSettings = true; vm.voicePreferences.load() },
        onAuth = { profile = false; if (ui.loggedIn) vm.logout() else vm.showAuth(true) },
        onSwitchAccount = { profile = false; vm.logout(); vm.showAuth(true) },
        onPlugins = { profile = false; resource = "插件" },
    )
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
                    else -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp)) {
                        Box(Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                            SocratesIconButton(onClick = { resource = null }, modifier = Modifier.align(Alignment.CenterEnd).testTag("learning-hub-close")) {
                                ReferenceIcon(ReferenceGlyph.Close, "关闭", tint = SocratesDesign.Ink)
                            }
                        }
                        Text("教学与测验", Modifier.padding(horizontal = 8.dp).semantics { heading() },
                            style = MaterialTheme.typography.headlineSmall, color = SocratesDesign.Ink)
                        Text("用苏格拉底式提问诊断理解，或生成针对性练习。",
                            Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                            style = MaterialTheme.typography.bodyMedium, color = SocratesDesign.Muted)
                        Spacer(Modifier.height(14.dp))
                        DirectoryGroup(null, listOf(
                            SettingsEntry("创建导师诊断", ReferenceGlyph.Learning, subtitle = "对话式提问，定位薄弱环节", open = { learningKind = "tutor" }),
                            SettingsEntry("创建测验", ReferenceGlyph.Document, subtitle = "生成练习并即时反馈", open = { learningKind = "exam" }),
                        ))
                    }
                } }
            }
        }
    }
    resource?.takeUnless { it in setOf("模型与服务商", "教学与测验") }?.let { title -> FeatureSheet(title, onDismiss = { resource = null }, onAuthLost = { vm.refresh() },
        onOpenSession = { id ->
            val session = ui.sessions.firstOrNull { it.id == id } ?: com.socrates.android.data.ChatSession(id = id)
            val open: () -> Unit = {
                work = false
                if (session.kind == "exam" || session.mode == "tutor") {
                    learningId = id
                    learningKind = null
                    resource = "教学与测验"
                } else {
                    resource = null
                    vm.selectSession(session)
                }
            }
            if (id == ui.current?.id || session.kind == "exam" || session.mode == "tutor") open() else protectDraft(open)
        },
        onUseFile = { id, name, mime -> resource = null; work = false; vm.useLibraryFile(id, name, mime) },
        onUseProject = { id, title -> protectDraft { if (vm.startBoundChat(id, title)) { resource = null; work = false } } },
        onUseAssistant = { id, title, source -> protectDraft { if (vm.startBoundChat(id, title, assistant = true, source = source)) { resource = null; work = false } } },
        onDraftChat = { prompt -> protectDraft { if (vm.newChat(prompt)) { resource = null; work = false } } },
        onStartChat = { prompt -> protectDraft { if (vm.newChat(prompt)) { resource = null; work = false; vm.send(prompt) } } },
    ) }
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
    editMessage?.let { message ->
        SocratesAlert(onDismissRequest = { editMessage = null }, title = { Text("编辑并重新发送") },
            text = { Column {
                Text(if (ui.incognito) "此操作会删除本消息之后的对话，再生成新回复。" else "原对话会保留；此操作会在新对话分支中使用修改后的消息重新生成。")
                SocratesField(editText, { editText = it }, modifier = Modifier.heightIn(max = 300.dp))
            } },
            confirmButton = { SocratesTextButton(onClick = { vm.editAndReplay(message, editText); editMessage = null }, enabled = editText.isNotBlank() && !ui.streaming && !ui.busy) { Text(if (ui.incognito) "确认重发" else "在新对话中重发") } },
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


private fun Modifier.headerFloating(color: Color): Modifier =
    background(color, CircleShape)
        .border(1.dp, SocratesDesign.LineSubtle, CircleShape)

@Composable
internal fun ChatHeader(
    work: Boolean,
    recording: Boolean,
    session: com.socrates.android.data.ChatSession?,
    onConversationAction: (String) -> Unit,
    onMenu: () -> Unit,
    onNew: () -> Unit,
    onVoice: () -> Unit = {},
    hasConversation: Boolean = true,
    onWorkChange: (Boolean) -> Unit = {},
) {
    var menu by remember { mutableStateOf(false) }
    val showWorkspaceTabs = work
    val chrome = SocratesDesign.PhoneControl
    val gutter = if (showWorkspaceTabs) 4.dp else 12.dp
    BoxWithConstraints(Modifier.testTag("chat-header").fillMaxWidth().padding(horizontal = gutter).heightIn(min = 48.dp)) {
        CircleAction("打开侧边栏", onMenu, Modifier.align(Alignment.CenterStart).headerFloating(chrome), enabled = !recording) {
            ReferenceIcon(ReferenceGlyph.Menu, null, Modifier.size(20.dp), tint = SocratesDesign.ChatInk)
        }
        if (showWorkspaceTabs) {
            ChatWorkspaceTabs(work, !recording, onWorkChange, Modifier.align(Alignment.Center).width((maxWidth * .44f).coerceIn(116.dp, 218.dp)))
        }
        Row(Modifier.align(Alignment.CenterEnd).headerFloating(chrome),
            horizontalArrangement = Arrangement.spacedBy(0.dp),
            verticalAlignment = Alignment.CenterVertically) {
            if (!showWorkspaceTabs) CircleAction("语音选项", onVoice, enabled = !recording) {
                ReferenceIcon(ReferenceGlyph.VoiceWave, null, Modifier.size(20.dp), tint = SocratesDesign.ChatInk)
            }
            if (hasConversation || showWorkspaceTabs) Box {
                CircleAction("对话菜单", { menu = true }) {
                    ReferenceIcon(ReferenceGlyph.More, null, Modifier.size(20.dp), tint = SocratesDesign.ChatInk)
                }
                SocratesMenu(menu, { menu = false }, modifier = Modifier.width(206.dp)) {
                    fun action(key: String) { menu = false; onConversationAction(key) }
                    SocratesMenuItem({ Text("新建对话") }, { menu = false; onNew() }, enabled = !recording, leadingIcon = { ReferenceIcon(ReferenceGlyph.NewChat) })
                    SocratesMenuItem({ Text("隐秘聊天") }, { action("incognito") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.EyeOff) })
                    if (session?.persisted == true) SocratesMenuItem({ Text("分享会话链接") }, { action("link") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Share) })
                    val parentId = session?.wire?.optJSONObject("branchedFrom")?.optString("sessionId")?.takeIf(String::isNotBlank)
                    if (parentId != null) SocratesMenuItem({ Text("原始对话") }, { action("parent") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Branch) })
                    if (session != null) {
                        SocratesMenuItem({ Text(if (com.socrates.android.data.SessionActions.isPinned(session)) "取消置顶" else "置顶") }, { action("pin") }, leadingIcon = { ReferenceIcon(if (com.socrates.android.data.SessionActions.isPinned(session)) ReferenceGlyph.PinFilled else ReferenceGlyph.Pin) })
                        SocratesMenuItem({ Text("添加到项目") }, { action("project") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Folder) })
                    }
                    SocratesMenuItem({ Text("插件") }, { action("plugins") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Plugin) })
                    SocratesMenuItem({ Text("模型与服务商") }, { action("models") }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Reasoning) })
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

/** In-place chat search: typing, keyboard search and system back all keep the reader in context. */
@Composable
private fun ChatFindBar(
    query: String,
    onQueryChange: (String) -> Unit,
    activeIndex: Int,
    count: Int,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onClose: () -> Unit,
) {
    val focusRequester = remember { FocusRequester() }
    LaunchedEffect(Unit) { focusRequester.requestFocus() }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)
            .heightIn(min = 48.dp).clip(CircleShape)
            .background(SocratesDesign.FloatSurface).border(1.dp, SocratesDesign.Line, CircleShape)
            .testTag("chat-find-bar"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(14.dp))
        ReferenceIcon(ReferenceGlyph.Search, null, Modifier.size(18.dp), tint = SocratesDesign.Muted)
        Spacer(Modifier.width(8.dp))
        BasicTextField(
            query,
            onQueryChange,
            modifier = Modifier.weight(1f).focusRequester(focusRequester).testTag("chat-find-input"),
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyLarge.copy(color = SocratesDesign.Ink),
            cursorBrush = SolidColor(SocratesDesign.Ink),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { onNext() }),
            decorationBox = { inner ->
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
                    if (query.isEmpty()) Text("在聊天中查找", color = SocratesDesign.Placeholder, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    inner()
                }
            },
        )
        if (query.isNotBlank()) {
            Spacer(Modifier.width(8.dp))
            Text(
                if (count == 0) "无结果" else "${(activeIndex + 1).coerceIn(1, count)}/$count",
                Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.labelMedium,
                color = SocratesDesign.Muted,
                maxLines = 1,
            )
        }
        SocratesIconButton(onClick = onPrevious, enabled = count > 0) {
            ReferenceIcon(ReferenceGlyph.ArrowUp, "上一个匹配", Modifier.size(19.dp), tint = if (count > 0) SocratesDesign.Ink else SocratesDesign.Disabled)
        }
        SocratesIconButton(onClick = onNext, enabled = count > 0) {
            ReferenceIcon(ReferenceGlyph.ArrowDown, "下一个匹配", Modifier.size(19.dp), tint = if (count > 0) SocratesDesign.Ink else SocratesDesign.Disabled)
        }
        SocratesIconButton(onClick = onClose) {
            ReferenceIcon(ReferenceGlyph.Close, "关闭查找", Modifier.size(20.dp), tint = SocratesDesign.Ink)
        }
        Spacer(Modifier.width(2.dp))
    }
}

@Composable
private fun ChatWorkspaceTabs(
    work: Boolean,
    enabled: Boolean,
    onWorkChange: (Boolean) -> Unit,
    modifier: Modifier,
) {
    val dark = isSystemInDarkTheme()
    val track = if (dark) Color(0xFF272728) else Color(0xFFF6F6F6)
    val thumb = if (dark) Color(0xFF2D2D2D) else Color(0xFFFEFDFE)
    val outline = if (dark) Color(0xFF3E3E3E) else Color(0xFFEDECED)
    val displacement = animateFloatAsState(if (work) 1f else 0f, SocratesMotion.enter(SocratesMotion.FastMillis), label = "chat-work-tab")
    BoxWithConstraints(modifier.heightIn(min = SocratesDesign.Touch).selectableGroup(), contentAlignment = Alignment.CenterStart) {
        Box(Modifier.fillMaxWidth().height(34.dp).background(track, CircleShape))
        val halfWidth = maxWidth / 2
        Box(Modifier.offset { androidx.compose.ui.unit.IntOffset((halfWidth.toPx() * displacement.value).roundToInt(), 0) }
            .width(halfWidth).height(36.dp)
            .shadow(if (dark) 0.dp else 2.dp, CircleShape)
            .background(thumb, CircleShape).border(1.dp, outline, CircleShape))
        Row(Modifier.fillMaxWidth()) {
            listOf(false to "聊天", true to "工作").forEach { (target, label) ->
                val active = target == work
                Box(Modifier.weight(1f).heightIn(min = SocratesDesign.Touch).clip(CircleShape)
                    .selectable(active, enabled = enabled, role = Role.Tab) { onWorkChange(target) }
                    .padding(horizontal = 2.dp, vertical = 4.dp), contentAlignment = Alignment.Center) {
                    Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 14.sp, lineHeight = 18.sp,
                        fontWeight = FontWeight.Medium,
                        color = if (active) SocratesDesign.ChatInk else if (dark) Color(0xFFD4D4D4) else Color(0xFF46474A))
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


internal fun homeGreeting(accountName: String?, hour: Int): String {
    val period = when (hour.coerceIn(0, 23)) {
        in 5..10 -> "早上好"
        in 11..13 -> "中午好"
        in 14..17 -> "下午好"
        in 18..22 -> "晚上好"
        else -> "夜深了"
    }
    val name = accountName?.trim().orEmpty()
    return if (name.isEmpty()) period else "$name，$period！"
}

internal fun homePrompt(named: Boolean): String = if (named) "你想先做什么？" else "我能为你提供什么帮助？"

@Composable
internal fun Transcript(ui: ChatUiState, modifier: Modifier = Modifier, jumpId: SearchJump? = null, speech: SpeechPlayback, followRequest: Int = 0, highlightId: String? = null, onSurfacePrompt: (String) -> Unit = {}, onMessageAction: (String, ChatMessage) -> Unit = { _, _ -> }) {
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
    var recentScroll by remember { mutableStateOf(false) }
    LaunchedEffect(list.isScrollInProgress) {
        if (list.isScrollInProgress) recentScroll = true
        else {
            delay(1500)
            recentScroll = false
        }
    }
    val edgeColor = if (ui.messages.isEmpty()) SocratesDesign.ChatPage else SocratesDesign.ConversationPage
    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    Box(modifier.fillMaxWidth().pointerInput(Unit) {
        detectTapGestures(onTap = {
            focusManager.clearFocus()
            keyboard?.hide()
        })
    }) {
        if (ui.messages.isEmpty()) {
            BoxWithConstraints(
                Modifier.fillMaxSize().padding(horizontal = 16.dp).testTag("chat-transcript"),
            ) {
                val named = !ui.incognito && ui.loggedIn && ui.accountName.isNotBlank() && ui.accountName != "登录"
                val greeting = homeGreeting(ui.accountName.takeIf { named }, java.time.LocalTime.now().hour)
                val compact = maxWidth < 360.dp
                val availableHeight = maxHeight
                if (availableHeight >= 56.dp) NativeSurfaceEntrance(distance = 4.dp, duration = SocratesMotion.MediumMillis) {
                    Box(Modifier.fillMaxSize()) {
                        Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                greeting, color = SocratesDesign.ChatInk,
                                fontSize = if (compact) 20.sp else 22.sp,
                                lineHeight = if (compact) 28.sp else 30.sp,
                                fontWeight = FontWeight.Normal, textAlign = TextAlign.Center,
                                maxLines = 1, overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 12.dp).semantics { heading() },
                            )
                            Spacer(Modifier.height(5.dp))
                            Text(
                                homePrompt(named), color = SocratesDesign.Muted,
                                fontSize = if (compact) 18.sp else 20.sp,
                                lineHeight = if (compact) 26.sp else 28.sp,
                                fontWeight = FontWeight.Normal, textAlign = TextAlign.Center,
                                maxLines = 1, overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 12.dp),
                            )
                        }
                    }
                }
            }
        } else LazyColumn(
            state = list,
            modifier = Modifier.fillMaxSize().wrapContentWidth(Alignment.CenterHorizontally)
                .widthIn(max = 720.dp).fillMaxWidth().nestedScroll(gesture).testTag("chat-transcript"),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 64.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            items(ui.messages, key = { "${ui.current?.id ?: "transient"}:${ChatWire.renderKey(it)}" }, contentType = { it.role }) { message ->
                val lastMessageId = ui.messages.lastOrNull()?.id
                val durableConversation = !ui.incognito && ui.current?.persisted == true
                MessageBubble(message,
                    streaming = ui.streaming && message.id == lastMessageId,
                    actionsEnabled = !ui.streaming && !ui.busy,
                    durableActionsEnabled = durableConversation,
                    canRegenerate = if (ui.incognito) message.id == lastMessageId else durableConversation,
                    regenerateInNewChat = durableConversation && message.id != lastMessageId,
                    speech = speech,
                    feedback = ui.feedbackRatings["${ui.current?.id}:${message.id}"] ?: message.wire?.optString("feedback")?.takeIf { it in setOf("up", "down") } ?: "none",
                    onAction = onMessageAction,
                    onSurfacePrompt = onSurfacePrompt,
                    fresh = message.role == "user" && message.id == ui.freshUserMessageId,
                    highlighted = message.id == highlightId,
                    baseUrl = ui.baseUrl)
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
        AnimatedVisibility(
            visible = ui.messages.size >= 4 && follow != TranscriptFollow.Pinned && list.canScrollBackward && recentScroll && !list.isScrollInProgress,
            modifier = Modifier.align(Alignment.CenterEnd).padding(end = 7.dp),
            enter = fadeIn(SocratesMotion.enter(SocratesMotion.FastMillis)) + slideInHorizontally(SocratesMotion.enter(SocratesMotion.FastMillis)) { it / 3 },
            exit = fadeOut(SocratesMotion.exit()) + slideOutHorizontally(SocratesMotion.exit()) { it / 3 },
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                TranscriptJumpButton("跳转到第一条消息", doubleArrow = true) {
                    follow = TranscriptFollow.Reading
                    scope.launch { list.animateScrollToItem(0) }
                }
                TranscriptJumpButton("上一条我的消息", glyph = ReferenceGlyph.ArrowUp) {
                    val target = TranscriptNavigation.previousUserTarget(ui.messages, list.firstVisibleItemIndex)
                    follow = TranscriptFollow.Reading
                    scope.launch { list.animateScrollToItem(target) }
                }
                TranscriptJumpButton("下一条我的消息", glyph = ReferenceGlyph.ArrowDown) {
                    val target = TranscriptNavigation.nextUserTarget(ui.messages, list.firstVisibleItemIndex)
                    scope.launch {
                        list.animateScrollToItem(target)
                        if (target >= ui.messages.size) follow = TranscriptFollow.Pinned
                    }
                }
            }
        }
        AnimatedVisibility(list.canScrollForward && (follow != TranscriptFollow.Pinned || !ui.streaming) && ui.messages.isNotEmpty(), Modifier.align(Alignment.BottomCenter), enter = fadeIn(SocratesMotion.enter()) + slideInVertically(SocratesMotion.enter()) { it / 4 }, exit = fadeOut(SocratesMotion.exit())) {
            CircleAction("滚动到底部", {
                scope.launch {
                    list.animateScrollToItem(ui.messages.size)
                    follow = TranscriptFollow.Pinned
                }
            }, Modifier.background(SocratesDesign.Surface, CircleShape).border(1.dp, SocratesDesign.Line, CircleShape)) { ReferenceIcon(ReferenceGlyph.ArrowDown, null, Modifier.size(20.dp), tint = SocratesDesign.Ink) }
        }
    }
}

@Composable
private fun TranscriptJumpButton(description: String, glyph: ReferenceGlyph? = null, doubleArrow: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).background(SocratesDesign.Surface.copy(alpha = .94f))
            .border(1.dp, SocratesDesign.Line, CircleShape)
            .clickable(role = Role.Button, onClickLabel = description, onClick = onClick)
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        if (doubleArrow) {
            Box(Modifier.size(20.dp), contentAlignment = Alignment.Center) {
                ReferenceIcon(ReferenceGlyph.ArrowUp, null, Modifier.size(13.dp).offset(y = (-3).dp), SocratesDesign.Ink)
                ReferenceIcon(ReferenceGlyph.ArrowUp, null, Modifier.size(13.dp).offset(y = 4.dp), SocratesDesign.Ink)
            }
        } else ReferenceIcon(glyph ?: ReferenceGlyph.ArrowUp, null, Modifier.size(18.dp), tint = SocratesDesign.Ink)
    }
}

@Composable
private fun MessageBubble(message: ChatMessage, streaming: Boolean, actionsEnabled: Boolean = true, durableActionsEnabled: Boolean = actionsEnabled, canRegenerate: Boolean = true, regenerateInNewChat: Boolean = false, speech: SpeechPlayback, feedback: String, onAction: (String, ChatMessage) -> Unit = { _, _ -> }, onSurfacePrompt: (String) -> Unit = {}, fresh: Boolean = false, highlighted: Boolean = false, baseUrl: String) {
    val user = message.role == "user"
    val visibleText = remember(message.role, message.content) { VisibleChatText.body(message.role, message.content) }
    val searchHighlight = if (!user && highlighted) Modifier.drawBehind {
        val horizontal = 10.dp.toPx()
        val vertical = 5.dp.toPx()
        drawRoundRect(
            SocratesDesign.Accent.copy(alpha = .10f),
            topLeft = Offset(-horizontal, -vertical),
            size = Size(size.width + horizontal * 2, size.height + vertical * 2),
            cornerRadius = CornerRadius(18.dp.toPx()),
        )
    } else Modifier
    Column(Modifier.fillMaxWidth().then(searchHighlight), horizontalAlignment = if (user) Alignment.End else Alignment.Start) {
        if (user) {
            MessageAttachmentList(message)
            if (visibleText.isNotBlank()) {
                var showActions by remember(message.id) { mutableStateOf(false) }
                val bubble: @Composable () -> Unit = {
                    BoxWithConstraints(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                        Box(Modifier.widthIn(max = maxWidth * .82f)) {
                            // Tap for turn actions; a long press still selects the native text.
                            SelectionContainer {
                                Text(visibleText, Modifier.clip(RoundedCornerShape(SocratesDesign.UserBubbleRadius))
                                    .background(SocratesDesign.UserBubble, RoundedCornerShape(SocratesDesign.UserBubbleRadius))
                                    .then(if (highlighted) Modifier.border(2.dp, SocratesDesign.Accent, RoundedCornerShape(SocratesDesign.UserBubbleRadius)) else Modifier)
                                    .clickable(onClickLabel = "用户消息操作") { showActions = true }
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                    fontSize = 16.sp, lineHeight = 26.sp, color = SocratesDesign.OnUserBubble)
                            }
                            SocratesMenu(showActions, { showActions = false }, modifier = Modifier.width(252.dp)) {
                                val clipboard = LocalClipboardManager.current
                                fun action(key: String) {
                                    showActions = false
                                    onAction(key, message)
                                }
                                SocratesMenuItem({ Text("复制消息") }, {
                                    showActions = false
                                    clipboard.setText(AnnotatedString(visibleText))
                                }, leadingIcon = { ReferenceIcon(ReferenceGlyph.Copy, modifier = Modifier.size(18.dp)) })
                                SocratesMenuItem({ Text("分享消息文本") }, { action("share") },
                                    leadingIcon = { ReferenceIcon(ReferenceGlyph.Share, modifier = Modifier.size(18.dp)) })
                                SocratesMenuItem({ Text("编辑并重发") }, { action("edit") }, enabled = actionsEnabled,
                                    leadingIcon = { ReferenceIcon(ReferenceGlyph.Edit, modifier = Modifier.size(18.dp)) })
                                if (durableActionsEnabled) SocratesMenuItem({ Text("从此处创建分支") }, { action("branch") }, enabled = actionsEnabled,
                                    leadingIcon = { ReferenceIcon(ReferenceGlyph.Branch, modifier = Modifier.size(18.dp)) })
                                SocratesMenuItem({ Text("删除消息", color = SocratesDesign.Danger) }, { action("delete") }, enabled = actionsEnabled,
                                    leadingIcon = { ReferenceIcon(ReferenceGlyph.Trash, modifier = Modifier.size(18.dp), tint = SocratesDesign.Danger) })
                            }
                        }
                    }
                }
                if (fresh) NativeSurfaceEntrance(Modifier.fillMaxWidth(), distance = 0.dp, duration = SocratesMotion.MediumMillis, initialAlpha = .65f) { bubble() }
                else bubble()
            }
        } else {
            val publicSummary = remember(message.wire) { publicReasoningSummary(message.wire) }
            val turnSegments = remember(message.content, message.wire) { AssistantTurnLayout.build(message.content, message.wire, streaming) }
            val surfaceNodes = remember(message.wire) { intelligentUiSurfaceMap(message.wire) }
            val toolRecords = remember(message.wire) { intelligentUiToolRecords(message.wire) }
            val publicDuration = remember(message.wire) { publicReasoningDurationMs(message.wire) }
            if (!streaming && (publicDuration != null || publicSummary != null)) {
                val seconds = ((publicDuration ?: 0L) / 1000L).coerceAtLeast(0)
                val label = if (seconds > 0) "思考了 ${seconds}s" else "已完成思考"
                val summaryColor = if (isSystemInDarkTheme()) SocratesDesign.Muted else SocratesDesign.Faint
                if (publicSummary != null) {
                    var expandedSummary by remember(message.id) { mutableStateOf(false) }
                    SocratesTextButton(
                        onClick = { expandedSummary = !expandedSummary },
                        modifier = Modifier.padding(bottom = 8.dp).semantics { stateDescription = if (expandedSummary) "已展开" else "已折叠" },
                        contentPadding = PaddingValues(0.dp),
                    ) {
                        Text(label, style = MaterialTheme.typography.bodyLarge, color = summaryColor)
                        Spacer(Modifier.width(2.dp))
                        val chevronRotation by animateFloatAsState(if (expandedSummary) 90f else 0f, SocratesMotion.enter(SocratesMotion.FastMillis), label = "reasoning chevron")
                        ReferenceIcon(ReferenceGlyph.ChevronRight, null, Modifier.size(16.dp).graphicsLayer { rotationZ = chevronRotation }, tint = summaryColor)
                    }
                    AnimatedVisibility(expandedSummary,
                        enter = expandVertically(SocratesMotion.enter(180)) + fadeIn(SocratesMotion.enter(180)),
                        exit = shrinkVertically(SocratesMotion.exit()) + fadeOut(SocratesMotion.exit())) {
                        NativeMarkdown(publicSummary, Modifier.fillMaxWidth().padding(bottom = 10.dp))
                    }
                } else {
                    Text(label, Modifier.padding(top = 10.dp, bottom = 18.dp), style = MaterialTheme.typography.bodyLarge, color = summaryColor)
                }
            }
            var textStart = 0
            turnSegments.forEachIndexed { index, segment ->
                val identity = when (segment) {
                    is AssistantTurnSegment.Text -> {
                        val start = textStart
                        textStart += segment.value.length
                        "text:$start"
                    }
                    is AssistantTurnSegment.Tool -> "tool:${segment.call.optString("id").ifBlank { index.toString() }}"
                    is AssistantTurnSegment.ToolGroup -> "tool-group:${segment.calls.joinToString("-") { it.optString("id").ifBlank { "x" } }}"
                    is AssistantTurnSegment.LegacyActivity -> "legacy:${segment.position}:${segment.name}"
                }
                key(identity) {
                    // Keep the same composition when a stream settles; never replay old turns on scroll.
                    val arriving = remember { streaming }
                    val body: @Composable () -> Unit = {
                        when (segment) {
                            is AssistantTurnSegment.Text -> if (segment.value.isNotBlank()) NativeMarkdown(
                                segment.value, Modifier.fillMaxWidth(), streaming = AssistantTurnLayout.isLiveTextTail(turnSegments, index, streaming), onPrompt = onSurfacePrompt, toolRecords = toolRecords
                            )
                            is AssistantTurnSegment.Tool -> ToolActivityCard(segment.call, surfaceNodes[segment.call.optString("id")].orEmpty(), onSurfacePrompt, toolRecords, baseUrl)
                            is AssistantTurnSegment.ToolGroup -> WebActivityRunCard(segment.kind, segment.calls, onSurfacePrompt, toolRecords, baseUrl)
                            is AssistantTurnSegment.LegacyActivity -> LegacyActivityRow(segment.name, segment.label)
                        }
                    }
                    // Incoming answer tokens are content, not orientation changes: they must not
                    // restart alpha/translation motion. Tool cards are discrete surfaces and may enter once.
                    if (arriving && segment !is AssistantTurnSegment.Text) {
                        NativeSurfaceEntrance(Modifier.fillMaxWidth(), distance = 0.dp, initialAlpha = .65f) { body() }
                    } else body()
                }
            }
        }
        if (!streaming) {
            MessageDetails(message.wire, baseUrl)
            if (!user) MessageAttachmentList(message)
        }
        // Same height during and after generation: finishing a reply must not move the last line.
        // Tool-only assistant rows still need their overflow menu even without answer text.
        val hasToolActivity = (message.wire?.optJSONArray("toolCalls")?.length() ?: 0) > 0
        val hasTurnActions = if (user) message.content.isNotBlank() && visibleText.isBlank()
            else message.content.isNotBlank() || hasToolActivity
        if (hasTurnActions) {
            val placement = if (user) Modifier else Modifier.padding(top = 6.dp, bottom = 2.dp).offset(x = (-12).dp)
            Box(placement.heightIn(min = SocratesDesign.Touch)) {
                if (!streaming) TurnActions(message, visibleText, actionsEnabled, durableActionsEnabled, canRegenerate, regenerateInNewChat, speech, feedback, onAction)
            }
        }
    }
}

@Composable
private fun TurnActions(message: ChatMessage, visibleText: String, enabled: Boolean, durableEnabled: Boolean, canRegenerate: Boolean, regenerateInNewChat: Boolean, speech: SpeechPlayback,
                        feedback: String, onAction: (String, ChatMessage) -> Unit) {
    val playing = speech.playingId == message.id
    var menu by remember(message.id) { mutableStateOf(false) }
    BoxWithConstraints {
        val compact = maxWidth < SocratesDesign.Touch * 6
        Row(Modifier.align(Alignment.Center), verticalAlignment = Alignment.CenterVertically) {
            if (visibleText.isNotBlank()) TranscriptCopyButton(visibleText, "复制回复")
            if (durableEnabled) {
                TurnIcon(if (feedback == "up") ReferenceGlyph.ThumbUpFilled else ReferenceGlyph.ThumbUp,
                    if (feedback == "up") "撤回有用评价" else "有帮助", enabled, feedback == "up") {
                    onAction(if (feedback == "up") "none" else "up", message)
                }
                TurnIcon(if (feedback == "down") ReferenceGlyph.ThumbDownFilled else ReferenceGlyph.ThumbDown,
                    if (feedback == "down") "撤回负面评价" else "没有帮助", enabled, feedback == "down") {
                    onAction(if (feedback == "down") "none" else "down", message)
                }
            }
            if (visibleText.isNotBlank()) TurnIcon(if (playing) ReferenceGlyph.SpeakerOff else ReferenceGlyph.Speaker,
                if (playing) "停止朗读" else "朗读回复", active = playing) { speech.toggle(message.id, visibleText) }
            if (!compact && visibleText.isNotBlank()) TurnIcon(ReferenceGlyph.Share, "分享回复文本") { onAction("share", message) }
            Box {
                TurnIcon(ReferenceGlyph.MoreHorizontal, "消息操作", active = menu) { menu = true }
                SocratesMenu(menu, { menu = false }) {
                    if (compact && visibleText.isNotBlank()) SocratesMenuItem({ Text("分享回复文本") }, { menu = false; onAction("share", message) },
                        leadingIcon = { ReferenceIcon(ReferenceGlyph.Share, modifier = Modifier.size(18.dp)) })
                    if (canRegenerate) SocratesMenuItem({ Text(if (regenerateInNewChat) "在新对话中重新生成" else "重新生成") }, { menu = false; onAction("regenerate", message) },
                        leadingIcon = { ReferenceIcon(ReferenceGlyph.Refresh, modifier = Modifier.size(18.dp)) }, enabled = enabled)
                    if (durableEnabled) SocratesMenuItem({ Text("从此处创建分支") }, { menu = false; onAction("branch", message) },
                        leadingIcon = { ReferenceIcon(ReferenceGlyph.Branch, modifier = Modifier.size(18.dp)) }, enabled = enabled)
                    if (durableEnabled && feedback != "none") SocratesMenuItem({ Text("清除反馈") }, { menu = false; onAction("none", message) },
                        leadingIcon = { ReferenceIcon(ReferenceGlyph.Close, modifier = Modifier.size(18.dp)) }, enabled = enabled)
                    SocratesMenuItem({ Text("删除消息", color = SocratesDesign.Danger) }, { menu = false; onAction("delete", message) },
                        leadingIcon = { ReferenceIcon(ReferenceGlyph.Trash, modifier = Modifier.size(18.dp), tint = SocratesDesign.Danger) }, enabled = enabled)
                }
            }
        }
    }
}

@Composable
private fun TurnIcon(glyph: ReferenceGlyph, label: String, enabled: Boolean = true, active: Boolean? = null, onClick: () -> Unit) {
    SocratesIconButton(onClick = onClick, enabled = enabled,
        modifier = Modifier.semantics { if (active != null) selected = active }) {
        val tint = when {
            !enabled -> SocratesDesign.Disabled
            active == true -> SocratesDesign.Ink
            else -> SocratesDesign.Muted
        }
        ReferenceIcon(glyph, label, Modifier.size(18.dp), tint)
    }
}

@Composable
private fun ModeDirectiveBanner(preset: ChatModePreset, canUseExample: Boolean, onUseExample: () -> Unit, onClear: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 42.dp).padding(bottom = 7.dp).clip(RoundedCornerShape(20.dp))
            .background(SocratesDesign.Selected)
            .clickable(enabled = canUseExample, role = Role.Button, onClickLabel = "使用${preset.label}示例", onClick = onUseExample)
            .padding(start = 12.dp, end = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ReferenceIcon(preset.icon, null, Modifier.size(17.dp), tint = SocratesDesign.Accent)
        Spacer(Modifier.width(9.dp))
        val detail = if (canUseExample) preset.example else preset.hint
        val label = remember(preset, detail) {
            AnnotatedString.Builder().apply {
                pushStyle(SpanStyle(color = SocratesDesign.ChatInk, fontWeight = FontWeight.Medium))
                append("${preset.label}模式")
                pop()
                pushStyle(SpanStyle(color = SocratesDesign.Faint))
                append("  ·  ")
                pop()
                pushStyle(SpanStyle(color = SocratesDesign.Muted))
                append(detail)
                pop()
            }.toAnnotatedString()
        }
        Text(label, Modifier.weight(1f), fontSize = 13.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        SocratesIconButton(onClick = onClear, modifier = Modifier.size(40.dp)) {
            ReferenceIcon(ReferenceGlyph.Close, "关闭${preset.label}模式", Modifier.size(16.dp), SocratesDesign.Muted)
        }
    }
}

@Composable
private fun QueuedMessagesPanel(
    queue: List<QueuedChatMessage>, paused: Boolean,
    onRemove: (String) -> Unit,
    onBeginEdit: (String) -> String?,
    onFinishEdit: (String, String?) -> Unit,
    onResume: () -> Unit,
) {
    if (queue.isEmpty()) return
    var editingId by remember { mutableStateOf<String?>(null) }
    var editingText by remember { mutableStateOf("") }
    Column(
        Modifier.fillMaxWidth().padding(bottom = 8.dp).clip(RoundedCornerShape(18.dp))
            .background(SocratesDesign.PhoneControl).border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(18.dp))
            .padding(horizontal = 12.dp, vertical = 3.dp).testTag("queued-messages-panel"),
    ) {
        Row(Modifier.fillMaxWidth().heightIn(min = 38.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (paused) "已暂停 · ${queue.size} 条待发送" else "${queue.size} 条消息排队中",
                Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
                fontSize = 12.sp, lineHeight = 16.sp, color = SocratesDesign.Muted, maxLines = 1,
            )
            if (paused) QueueTextAction("继续", onResume)
        }
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 104.dp)) {
            itemsIndexed(queue, key = { _, queued -> queued.id }) { index, queued ->
                Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${index + 1}. ${queued.text}", Modifier.weight(1f), fontSize = 13.sp, lineHeight = 18.sp,
                        color = SocratesDesign.Ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    QueueTextAction("编辑") {
                        onBeginEdit(queued.id)?.let { initial ->
                            editingId = queued.id
                            editingText = initial
                        }
                    }
                    QueueTextAction("移除") { onRemove(queued.id) }
                }
            }
        }
    }
    editingId?.let { id ->
        val finishEdit by rememberUpdatedState(onFinishEdit)
        DisposableEffect(id) { onDispose { finishEdit(id, null) } }
        SocratesAlert(
            onDismissRequest = {
                onFinishEdit(id, null)
                editingId = null
            },
            title = { Text("编辑排队消息") },
            text = {
                SocratesField(editingText, { editingText = it }, Modifier.fillMaxWidth(),
                    placeholder = { Text("消息内容") }, minLines = 3, maxLines = 7)
            },
            confirmButton = {
                SocratesTextButton(onClick = {
                    onFinishEdit(id, editingText)
                    editingId = null
                }, enabled = editingText.isNotBlank()) { Text("保存") }
            },
            dismissButton = {
                SocratesTextButton(onClick = {
                    onFinishEdit(id, null)
                    editingId = null
                }) { Text("取消") }
            },
        )
    }
}

@Composable
private fun QueueTextAction(label: String, onClick: () -> Unit) {
    Box(
        Modifier.widthIn(min = 44.dp).heightIn(min = 44.dp).clip(RoundedCornerShape(SocratesDesign.ControlRadius))
            .clickable(role = Role.Button, onClick = onClick)
            .clearAndSetSemantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Text(label, Modifier.padding(horizontal = 8.dp), fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium,
            color = SocratesDesign.Accent, maxLines = 1)
    }
}

@Composable
private fun HomeLaunchpad(prompts: List<String>, onPrompt: (String) -> Unit, onMode: (ChatModePreset) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 1.dp).horizontalScroll(rememberScrollState())
            .testTag("home-launchpad"),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // Stable mode targets stay anchored while personalized prompts arrive asynchronously;
        // new chips append after them instead of moving a control the user is about to tap.
        ChatModePresets.homeStarters.forEach { preset ->
            HomeChip(onClick = { onMode(preset) }, description = "使用${preset.label}模式") {
                ReferenceIcon(preset.icon, null, Modifier.size(15.dp), SocratesDesign.Accent)
                Spacer(Modifier.width(6.dp))
                Text(preset.label, fontSize = 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium,
                    color = SocratesDesign.Ink, maxLines = 1)
            }
        }
        prompts.forEach { prompt ->
            HomeChip(onClick = { onPrompt(prompt) }, description = "使用建议：$prompt") {
                Text(prompt, fontSize = 13.sp, lineHeight = 17.sp, color = SocratesDesign.Ink,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun HomeChip(onClick: () -> Unit, description: String, content: @Composable RowScope.() -> Unit) {
    Box(
        Modifier.height(44.dp).clip(CircleShape).background(SocratesDesign.PhoneControl)
            .border(1.dp, SocratesDesign.LineSubtle, CircleShape)
            .clickable(role = Role.Button, onClick = onClick)
            .clearAndSetSemantics { contentDescription = description },
        contentAlignment = Alignment.CenterStart,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Spacer(Modifier.width(13.dp))
            content()
            Spacer(Modifier.width(13.dp))
        }
    }
}

@Composable
private fun Composer(ui: ChatUiState, voice: VoiceInput, draft: String, onDraftChange: (String) -> Unit, onSend: (String) -> Boolean, onStop: () -> Unit, onAttach: () -> Unit, onRecord: () -> Unit, onRemoveAttachment: (String) -> Unit,
    onMoveAttachment: (String, Int) -> Unit, onEditAttachment: (String, String, String) -> String?,
    focusRequest: Int = 0, reasoningOpen: Boolean, onReasoning: (Boolean) -> Unit,
    onEffort: (String) -> Unit,
    onModeStarter: (ChatModePreset) -> Unit = {}, onClearMode: () -> Unit = {},
    onHomePrompt: (String) -> Unit = {},
    onRemoveQueuedMessage: (String) -> Unit = {},
    onBeginQueuedMessageEdit: (String) -> String? = { null },
    onFinishQueuedMessageEdit: (String, String?) -> Unit = { _, _ -> },
    onResumeQueuedMessages: () -> Unit = {}, onVoiceOptions: () -> Unit = {}) {
    Column(Modifier.fillMaxWidth().wrapContentWidth(Alignment.CenterHorizontally).widthIn(max = 720.dp)
        .fillMaxWidth().padding(horizontal = SocratesDesign.PageGutter).padding(top = 8.dp, bottom = 12.dp)) {
        QueuedMessagesPanel(ui.queuedMessages, ui.queuedMessagesPaused,
            onRemove = onRemoveQueuedMessage, onBeginEdit = onBeginQueuedMessageEdit,
            onFinishEdit = onFinishQueuedMessageEdit, onResume = onResumeQueuedMessages)
        key(ui.composerDraft.key) {
            AttachmentStrip(ui.attachments, !ui.busy && !ui.streaming && !voice.active, onRemoveAttachment, onMoveAttachment, onEditAttachment)
        }
        val modePreset = ChatModePresets.forDirective(ui.composerDirective)
        if (modePreset != null) ModeDirectiveBanner(modePreset, draft.isBlank(), { onModeStarter(modePreset) }, onClearMode)
        val recording = voice.active
        val focusRequester = remember { FocusRequester() }
        LaunchedEffect(ui.composerDraft.key) {
            if (ui.composerDraft.initialText.isNotEmpty() && ui.composerDraft.focusInitial) focusRequester.requestFocus()
        }
        LaunchedEffect(focusRequest) {
            if (focusRequest > 0) focusRequester.requestFocus()
        }
        // Keep the same editor composed AND placed during recording. Removing it would close the IME.
        // It reports zero height and is hidden from paint/accessibility; the real voice row takes its place.
        val hiddenEditor = if (recording) Modifier.alpha(0f).clearAndSetSemantics { } else Modifier
        var editing by remember { mutableStateOf(false) }
        val shape = RoundedCornerShape(SocratesDesign.ComposerRadius)
        var input by remember(ui.composerDraft.key) { mutableStateOf(TextFieldValue(draft, TextRange(draft.length))) }
        LaunchedEffect(draft) {
            if (draft != input.text) input = TextFieldValue(draft, TextRange(draft.length))
        }
        fun updateInput(next: TextFieldValue) {
            input = next
            if (!recording && next.text != draft) onDraftChange(next.text)
        }
        // ChatGPT keeps the editor and action rail in two rows even when empty: the
        // prompt starts at the upper left and plus/mode/voice controls stay anchored below.
        val composerBorder by animateColorAsState(
            if (editing) SocratesDesign.ComposerBorderFocus else SocratesDesign.ComposerBorder,
            tween(SocratesMotion.FastMillis, easing = CubicBezierEasing(.2f, .8f, .2f, 1f)),
            label = "composer focus border",
        )
        // The visible shell is quieter than the action targets; key copy-affecting inputs
        // to avoid a stale captured placeholder.
        key(ui.composerDraft.key, ui.incognito, modePreset?.id) {
        Box(Modifier.fillMaxWidth()) {
        val placeholder = if (ui.streaming || ui.queuedMessages.isNotEmpty()) "继续跟进" else if (ui.incognito) "隐秘聊天，不会被保存" else when (modePreset?.id) {
            "research" -> "描述想调研的问题"
            "image" -> "描述想生成的图像"
            "site" -> "描述想创建的页面"
            "write" -> "描述想写的内容"
            "study" -> "描述想学习的主题"
            "analyze" -> "描述想分析的问题"
            else -> "询问 Socrates"
        }
        androidx.compose.ui.layout.Layout(
            modifier = Modifier.fillMaxWidth().then(hiddenEditor).layout { measurable, constraints ->
                val editor = measurable.measure(constraints)
                layout(editor.width, if (recording) 0 else editor.height) { editor.placeRelative(0, 0) }
            }.animateContentSize(SocratesMotion.enter(SocratesMotion.FastMillis))
                .shadow(10.dp, shape, clip = false, ambientColor = Color.Black.copy(alpha = .12f), spotColor = Color.Black.copy(alpha = .18f))
                .clip(shape).background(SocratesDesign.ComposerSurface).border(1.dp, composerBorder, shape),
            content = {
                DraftField(input, ::updateInput, placeholder,
                    Modifier.fillMaxWidth().focusRequester(focusRequester)
                        .onFocusChanged { editing = it.isFocused }
                        .padding(start = 15.dp, end = 15.dp, top = 7.dp)
                        .heightIn(min = 44.dp, max = 208.dp),
                    alignmentBias = -1f)
                val ready = !recording && !ui.busy && !ui.streaming
                SocratesIconButton(onClick = onAttach, enabled = ready, modifier = Modifier.size(48.dp)) {
                    Box(Modifier.size(36.dp).background(SocratesDesign.PhoneControl, CircleShape), contentAlignment = Alignment.Center) {
                        ReferenceIcon(ReferenceGlyph.Plus, "聊天工具", Modifier.size(21.dp),
                            tint = if (ready) SocratesDesign.ChatInk else SocratesDesign.Faint)
                    }
                }
                Box {
                    ReasoningControl(ui.reasoningEffort, enabled = ready, expanded = reasoningOpen,
                        onExpanded = onReasoning, onSelect = onEffort, showTrigger = true)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ComposerActions(draft, ui, onRecord, onStop, onVoiceOptions) {
                        if (onSend(draft)) onDraftChange("")
                    }
                }
            },
        ) { measurables, constraints ->
            val width = constraints.maxWidth
            val loose = constraints.copy(minWidth = 0, minHeight = 0)
            val attach = measurables[1].measure(loose)
            val actions = measurables[3].measure(loose)
            val remaining = (width - attach.width - actions.width).coerceAtLeast(0)
            val reasoning = measurables[2].measure(loose.copy(maxWidth = remaining))
            val fieldWidth = width
            val input = measurables[0].measure(loose.copy(minWidth = fieldWidth, maxWidth = fieldWidth))
            val rowHeight = maxOf(attach.height, reasoning.height, actions.height)
            layout(width, rowHeight + input.height) {
                val rowY = input.height
                input.placeRelative(0, 0)
                attach.placeRelative(0, rowY + (rowHeight - attach.height) / 2)
                reasoning.placeRelative((width - actions.width - reasoning.width).coerceAtLeast(attach.width), rowY + (rowHeight - reasoning.height) / 2)
                actions.placeRelative(width - actions.width, rowY + (rowHeight - actions.height) / 2)
            }
        }
        }
        }
        if (recording) VoiceComposer(voice, if (ui.streaming) onStop else null) { phrase ->
            // Dictation is input, not a send command. Keep the original draft and attachments for review.
            onDraftChange(ChatComposerInteraction.withDictation(draft, phrase))
            focusRequester.requestFocus()
        }
        val showHomeLaunchpad = ui.current == null && ui.messages.isEmpty() && draft.isBlank() &&
            ui.attachments.isEmpty() && !ui.streaming && !ui.busy && !recording && modePreset == null
        if (showHomeLaunchpad) HomeLaunchpad(ui.homeStarterSuggestions, onHomePrompt, onModeStarter)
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
            if (value.text.isEmpty()) Text(placeholder, fontSize = 15.sp, lineHeight = 22.sp,
                color = if (isSystemInDarkTheme()) Color(0xFF929396) else Color(0xFF77797C),
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            inner()
        }
    })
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
private fun ComposerActions(draft: String, ui: ChatUiState, onRecord: () -> Unit,
    onStop: () -> Unit, onVoiceOptions: () -> Unit, onSend: () -> Unit) {
    val action = ChatComposerInteraction.action(draft, ui.attachments.isNotEmpty(), ui.streaming, ui.busy)
    val label = when (action) {
        ComposerAction.Stop -> "停止回复"
        ComposerAction.Send -> "发送消息"
        ComposerAction.Record -> "语音选项"
        ComposerAction.Busy -> "正在处理"
    }
    val canDictate = action != ComposerAction.Busy
    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
        AnimatedVisibility(canDictate, enter = fadeIn(SocratesMotion.enter()), exit = fadeOut(SocratesMotion.exit())) {
            SocratesIconButton(onClick = onRecord, enabled = canDictate) {
                ReferenceIcon(ReferenceGlyph.Mic, "语音输入", Modifier.size(19.dp), SocratesDesign.ChatInk)
            }
        }
    }
    val view = LocalView.current
    AnimatedVisibility(true,
        enter = fadeIn(SocratesMotion.enter()) + expandHorizontally(SocratesMotion.enter(), expandFrom = Alignment.End),
        exit = fadeOut(SocratesMotion.exit()) + shrinkHorizontally(SocratesMotion.exit(), shrinkTowards = Alignment.End)) {
        SocratesIconButton(onClick = {
            view.performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP)
            when (action) {
                ComposerAction.Stop -> onStop()
                ComposerAction.Send -> onSend()
                ComposerAction.Record -> onVoiceOptions()
                ComposerAction.Busy -> Unit
            }
        }, modifier = Modifier.size(48.dp).semantics { contentDescription = label }, enabled = action != ComposerAction.Busy) {
            val actionSurface = if (action == ComposerAction.Stop || action == ComposerAction.Record) SocratesDesign.Accent else SocratesDesign.ChatInk
            val actionInk = if (action == ComposerAction.Stop || action == ComposerAction.Record) SocratesDesign.OnAccent else SocratesDesign.ChatPage
            Box(Modifier.size(36.dp).background(actionSurface, CircleShape), contentAlignment = Alignment.Center) {
                AnimatedContent(action, transitionSpec = {
                    (fadeIn(SocratesMotion.enter()) + scaleIn(initialScale = .85f, animationSpec = SocratesMotion.enter()))
                        .togetherWith(fadeOut(SocratesMotion.exit()) + scaleOut(targetScale = .85f, animationSpec = SocratesMotion.exit()))
                }, contentAlignment = Alignment.Center, label = "composer action") { current ->
                    when (current) {
                        ComposerAction.Stop -> ReferenceIcon(ReferenceGlyph.Stop, modifier = Modifier.size(18.dp), tint = actionInk)
                        ComposerAction.Send -> ReferenceIcon(ReferenceGlyph.ArrowUp, null, Modifier.size(20.dp), tint = actionInk)
                        ComposerAction.Record -> ReferenceIcon(ReferenceGlyph.VoiceWave, null, Modifier.size(19.dp), tint = actionInk)
                        ComposerAction.Busy -> SocratesSpinner(Modifier.size(18.dp), color = actionInk, strokeWidth = 2.dp)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun VoiceActions(
    onDismiss: () -> Unit, onRecord: () -> Unit, reading: Boolean, onRead: (() -> Unit)?, onSettings: () -> Unit,
    bottomClearance: androidx.compose.ui.unit.Dp,
) {
    SocratesSheet(onDismissRequest = onDismiss, floating = true, cornerRadius = 24.dp,
        floatingOffset = 0.dp, floatingBottomPadding = bottomClearance, dimBehind = false) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 12.dp)) {
            SocratesMenuItem({ Text("开始听写") }, { onDismiss(); onRecord() },
                leadingIcon = { ReferenceIcon(ReferenceGlyph.Mic) })
            if (onRead != null) SocratesMenuItem({ Text(if (reading) "停止朗读" else "朗读最新回复") },
                { onDismiss(); onRead() }, leadingIcon = { ReferenceIcon(if (reading) ReferenceGlyph.Stop else ReferenceGlyph.Speaker) })
            SocratesMenuItem({ Text("语音输入偏好") }, { onDismiss(); onSettings() },
                leadingIcon = { ReferenceIcon(ReferenceGlyph.Settings) })
        }
    }
}

@Composable
private fun VoiceComposer(voice: VoiceInput, onStopReply: (() -> Unit)?, onInsert: (String) -> Unit) {
    val bars = remember { mutableStateListOf<Float>().apply { repeat(36) { add(0f) } } }
    LaunchedEffect(voice.active) { while (voice.active) { bars.removeAt(0); bars.add(if (voice.listening) voice.amplitude else 0f); delay(75) } }
    Column {
        if (onStopReply != null) Row(Modifier.fillMaxWidth().padding(start = 6.dp, end = 6.dp, bottom = 4.dp), horizontalArrangement = Arrangement.End) {
            SocratesButton(onClick = onStopReply, shape = CircleShape, containerColor = SocratesDesign.PhoneControl,
                contentColor = SocratesDesign.Ink, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)) {
                ReferenceIcon(ReferenceGlyph.Stop, null, Modifier.size(13.dp), tint = SocratesDesign.Ink)
                Spacer(Modifier.width(6.dp))
                Text("停止回复", fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Medium)
            }
        }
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
