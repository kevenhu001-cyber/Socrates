package com.socrates.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.*
import kotlin.math.roundToInt
import com.socrates.android.R

/** Native reference geometry, normalized from 701 px captures to a 390 dp viewport.
 * System bars and the user's keyboard belong to Android, not the application.
 * Controls are built from Foundation rather than stock Material widgets.
 */
object SocratesDesign {
    // frontend-next aliases the pinned Apps SDK semantic palette. The phone roles
    // below are the floating-sheet measurements documented in app/theme.css.
    var Ink = Color(0xFF0D0D0D); private set
    var Muted = Color(0xFF5D5D5D); private set
    var Faint = Color(0xFF8F8F8F); private set
    var Accent = Color(0xFF0285FF); private set
    var Link = Color(0xFF0169CC); private set
    var Danger = Color(0xFF911E1B); private set
    var ToneInfo = Color(0xFF0169CC); private set
    var ToneSuccess = Color(0xFF00692A); private set
    var ToneWarning = Color(0xFF923B0F); private set
    var ToneDanger = Color(0xFF911E1B); private set
    var Page = Color.White; private set
    var ChatPage = Color.White; private set
    var ConversationPage = Color.White; private set
    var ChatInk = Color(0xFF0D0D0D); private set
    var Selected = Color(0x1F0D0D0D); private set
    var PillSelected = Color(0x1F0D0D0D); private set
    var Line = Color(0x1A0D0D0D); private set
    var LineSubtle = Color(0x0D0D0D0D); private set
    var LineStrong = Color(0x260D0D0D); private set
    var Focus = Color(0xFF0169CC); private set
    var InputFocus = Color(0x800D0D0D); private set
    var Disabled = Color(0xFF8F8F8F); private set
    var Placeholder = Color(0xFF767676); private set
    var ChatMuted = Color(0xFF5D5D5D); private set
    var Avatar = Color(0xFF5D5D5D); private set
    var ActivityAccent = Color(0xFF0285FF); private set
    var Surface = Color.White; private set
    var FloatSurface = Color.White; private set
    var CardSurface = Color.White; private set
    var ComposerSurface = Color.White; private set
    // Only the chat editor uses this material; existing non-composer controls
    // elsewhere still use their established ComposerSurface token.
    var ComposerGlassSurface = Color(0xFFF7F7F7); private set
    var ComposerControlSurface = Color(0xFFEDEDED); private set
    private var ComposerHighlight = Color(0x22FFFFFF)
    private var ComposerShade = Color(0x08000000)
    var ComposerPlaceholder = Color(0xFF6B6B6B); private set
    var ComposerBorder = Color(0x10000000); private set
    var ComposerBorderFocus = Color(0x24000000); private set

    /** Localized glass-like lighting over an opaque composer base; no backdrop capture or
     * RenderEffect needed, including on Android 26. Text always sits on a neutral surface. */
    val ComposerMaterial: Brush
        get() = Brush.verticalGradient(0f to ComposerHighlight, .56f to Color.Transparent, 1f to ComposerShade)
    val CodeSurface: Color get() = Color(NativeReadingColors.codeSurface)
    var UserBubble = Color(0xFFF3F3F3); private set
    var OnUserBubble = Color(0xFF0D0D0D); private set
    var SidebarSurface = Color.White; private set
    var PhoneBackdrop = Color.White; private set
    var PhoneControl = Color(0xFFF3F3F3); private set
    var PhoneNew = Color(0xFF0D0D0D); private set
    var PhoneEdge = Color(0x240D0D0D); private set
    var OnAccent = Color.White; private set
    // Native sign-in maps the Apps SDK primary soft/solid roles without changing
    // the existing chat, menu or composer surfaces.
    var AuthActionSurface = Color(0xFFEDEDED); private set
    var AuthPrimarySurface = Color(0xFF181818); private set
    var AuthPrimaryInk = Color.White; private set

    val UserBubbleRadius = 24.dp
    val Touch = 48.dp
    val PageGutter = 16.dp
    val HeaderHeight = 64.dp
    val ComposerInset = 34.dp
    val ComposerExpandedInset = 12.dp
    val ControlRadius = 10.dp
    val RowRadius = 12.dp
    val PanelRadius = 12.dp
    val FieldRadius = 16.dp
    val DialogRadius = 20.dp
    val MenuRadius = 12.dp
    val ComposerRadius = 24.dp
    val ComposerCompactRadius = 28.dp
    val ComposerRowInset = 3.dp
    val ComposerCompactTextPadding = 4.dp
    val ComposerActionVisual = 36.dp
    val FigureRadius = 20.dp

    internal fun applyPalette(dark: Boolean) {
        if (dark) {
            Ink = Color.White; Muted = Color(0xFFAFAFAF); Faint = Color(0xFF8F8F8F)
            Accent = Color(0xFF0285FF); Link = Color(0xFF66B5FF); Danger = Color(0xFFE02E2A)
            ToneInfo = Color(0xFF66B5FF); ToneSuccess = Color(0xFF04B84C)
            ToneWarning = Color(0xFFE25507); ToneDanger = Color(0xFFE02E2A)
            ChatPage = Color.Black; ConversationPage = ChatPage; ChatInk = Color.White
            Page = Color(0xFF171716); Selected = Color(0x29FFFFFF); PillSelected = Color(0x29FFFFFF)
            Line = Color(0x1FFFFFFF); LineSubtle = Color(0x0FFFFFFF); LineStrong = Color(0x33FFFFFF)
            Focus = Color(0xFF0285FF); InputFocus = Color(0x80FFFFFF); Disabled = Color(0xFF5D5D5D); Placeholder = Color(0xFFBEBEBE)
            ChatMuted = Color(0xFFBEBEBE)
            Avatar = Color(0xFFAFAFAF); Surface = Color(0xFF212121); FloatSurface = Color(0xFF303030)
            CardSurface = Color(0xFF212121); ComposerSurface = Color(0xFF303030)
            ComposerGlassSurface = Color(0xFF252525)
            ComposerControlSurface = Color(0xFF383838)
            ComposerHighlight = Color(0x0FFFFFFF); ComposerShade = Color(0x0C000000)
            ComposerPlaceholder = Color(0xFFA3A3A3)
            ComposerBorder = Color(0x10FFFFFF); ComposerBorderFocus = Color(0x1AFFFFFF)
            // Socrates uses neutral user bubbles that sit with the quiet composer surface.
            UserBubble = Color(0xFF303030); OnUserBubble = Color.White
            SidebarSurface = Color(0xFF212121); PhoneBackdrop = Color(0xFF111110)
            PhoneControl = Color(0xFF303030); PhoneNew = Color.White; PhoneEdge = Color(0x24FFFFFF)
            AuthActionSurface = Color(0xFF303030); AuthPrimarySurface = Color(0xFFF3F3F3); AuthPrimaryInk = Color(0xFF0D0D0D)
            NativeReadingColors.apply(
                0xFFFFFFFF.toInt(), 0xFFAFAFAF.toInt(), 0xFF8F8F8F.toInt(),
                0x0FFFFFFF, 0x1FFFFFFF, 0x33FFFFFF, 0xFF212121.toInt(),
            )
        } else {
            Ink = Color(0xFF0D0D0D); Muted = Color(0xFF5D5D5D); Faint = Color(0xFF8F8F8F)
            Accent = Color(0xFF0285FF); Link = Color(0xFF0169CC); Danger = Color(0xFF911E1B)
            ToneInfo = Color(0xFF0169CC); ToneSuccess = Color(0xFF00692A)
            ToneWarning = Color(0xFF923B0F); ToneDanger = Color(0xFF911E1B)
            ChatPage = Color.White; ConversationPage = Color.White; ChatInk = Color(0xFF0D0D0D)
            Page = Color.White; Selected = Color(0x1F0D0D0D); PillSelected = Color(0x1F0D0D0D)
            Line = Color(0x1A0D0D0D); LineSubtle = Color(0x0D0D0D0D); LineStrong = Color(0x260D0D0D)
            Focus = Color(0xFF0169CC); InputFocus = Color(0x800D0D0D); Disabled = Color(0xFF8F8F8F); Placeholder = Color(0xFF767676)
            ChatMuted = Color(0xFF5D5D5D)
            Avatar = Color(0xFF5D5D5D); Surface = Color.White; FloatSurface = Color.White
            CardSurface = Color(0xFFF3F3F3); ComposerSurface = Color.White
            ComposerGlassSurface = Color(0xFFF7F7F7)
            ComposerControlSurface = Color(0xFFEDEDED)
            ComposerHighlight = Color(0x22FFFFFF); ComposerShade = Color(0x05000000)
            ComposerPlaceholder = Color(0xFF737373)
            ComposerBorder = Color(0x10000000); ComposerBorderFocus = Color(0x1A000000)
            UserBubble = Color(0xFFF3F3F3); OnUserBubble = Color(0xFF0D0D0D)
            SidebarSurface = Color.White; PhoneBackdrop = Color.White
            PhoneControl = Color(0xFFF3F3F3); PhoneNew = Color(0xFF0D0D0D); PhoneEdge = Color(0x240D0D0D)
            AuthActionSurface = Color(0xFFEDEDED); AuthPrimarySurface = Color(0xFF181818); AuthPrimaryInk = Color.White
            NativeReadingColors.apply(
                0xFF0D0D0D.toInt(), 0xFF5D5D5D.toInt(), 0xFF8F8F8F.toInt(),
                0x0D0D0D0D, 0x1A0D0D0D, 0x260D0D0D, 0xFFF3F3F3.toInt(),
            )
        }
    }
}

@Composable
internal fun SocratesIncognitoIcon(modifier: Modifier = Modifier, tint: Color = LocalContentColor.current) {
    Icon(painterResource(R.drawable.ic_incognito), contentDescription = null, modifier = modifier.size(24.dp), tint = tint)
}

/** safeDrawing plus the bottom gesture exclusion area. Some gesture-navigation devices
 * report a zero navigationBars inset while still reserving a swipe zone at the screen
 * edge; without it, scrolling content and the drawer footer render under the system bar.
 * Only the bottom side is unioned so the left/right gesture zones do not inset content.
 */
internal val AppSafeInsets: WindowInsets
    @Composable get() = WindowInsets.safeDrawing.union(WindowInsets.systemGestures.only(WindowInsetsSides.Bottom))

@Composable
fun SocratesButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    shape: Shape = CircleShape, containerColor: Color? = null, contentColor: Color? = null,
    disabledContainerColor: Color = SocratesDesign.Selected, disabledContentColor: Color = SocratesDesign.Disabled,
    contentPadding: PaddingValues = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
    content: @Composable RowScope.() -> Unit) {
    val background = if (enabled) containerColor ?: SocratesDesign.Ink else disabledContainerColor
    val foreground = if (!enabled) disabledContentColor else contentColor ?: if (containerColor == null) SocratesDesign.Page else SocratesDesign.OnAccent
    var focused by remember { mutableStateOf(false) }
    CompositionLocalProvider(LocalContentColor provides foreground) {
        ProvideTextStyle(MaterialTheme.typography.bodyMedium) {
            Row(modifier.heightIn(min = 48.dp).clip(shape).background(background)
                .border(if (focused) 2.dp else 0.dp, if (focused) SocratesDesign.Focus else Color.Transparent, shape)
                .onFocusChanged { focused = it.isFocused }
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .padding(contentPadding),
                horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically, content = content)
        }
    }
}

@Composable
fun SocratesTextButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    contentPadding: PaddingValues = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
    horizontalArrangement: Arrangement.Horizontal = Arrangement.Center,
    shape: Shape = RoundedCornerShape(SocratesDesign.ControlRadius),
    content: @Composable RowScope.() -> Unit) {
    var focused by remember { mutableStateOf(false) }
    CompositionLocalProvider(LocalContentColor provides if (enabled) SocratesDesign.Ink else SocratesDesign.Disabled) {
        ProvideTextStyle(MaterialTheme.typography.bodyMedium) {
            Row(modifier.heightIn(min = 48.dp).clip(shape)
                .border(if (focused) 2.dp else 0.dp, if (focused) SocratesDesign.Focus else Color.Transparent, shape)
                .onFocusChanged { focused = it.isFocused }
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .padding(contentPadding), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = horizontalArrangement, content = content)
        }
    }
}

@Composable
fun SocratesOutlinedButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    shape: Shape = CircleShape,
    content: @Composable RowScope.() -> Unit) {
    SocratesTextButton(onClick, modifier.border(1.dp, SocratesDesign.Line, shape), enabled, shape = shape, content = content)
}

/** The quiet circular navigation action used by full-screen native pages. */
@Composable
fun SocratesHeaderButton(onClick: () -> Unit, description: String, modifier: Modifier = Modifier, enabled: Boolean = true,
    plain: Boolean = false, content: @Composable () -> Unit) {
    SocratesIconButton(onClick, modifier.semantics { contentDescription = description }, enabled) {
        val face = Modifier.size(40.dp).alpha(if (enabled) 1f else .38f)
        Box(
            if (plain) face else face.background(SocratesDesign.PhoneControl, CircleShape)
                .border(Dp.Hairline, SocratesDesign.PhoneEdge, CircleShape),
            contentAlignment = Alignment.Center,
        ) { content() }
    }
}

/** Shared subpage header: a quiet circular back action, left-aligned title, and balanced trailing slot. */
@Composable
fun SocratesPageHeader(title: String, onBack: () -> Unit, modifier: Modifier = Modifier,
    backDescription: String = "返回", backModifier: Modifier = Modifier, backEnabled: Boolean = true,
    trailing: (@Composable () -> Unit)? = null) {
    Row(modifier.fillMaxWidth().heightIn(min = SocratesDesign.HeaderHeight).padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically) {
        SocratesHeaderButton(onBack, backDescription, backModifier, enabled = backEnabled) {
            ReferenceIcon(ReferenceGlyph.Back, null, Modifier.size(22.dp), tint = SocratesDesign.Ink)
        }
        Text(title, Modifier.weight(1f).padding(start = 8.dp).semantics { heading() },
            color = SocratesDesign.Ink, fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
        Box(Modifier.widthIn(min = SocratesDesign.Touch), contentAlignment = Alignment.Center) { trailing?.invoke() }
    }
}

@Composable
fun SocratesIconButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Box(modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).clip(CircleShape)
        .border(if (focused) 2.dp else 0.dp, if (focused) SocratesDesign.Focus else Color.Transparent, CircleShape)
        .onFocusChanged { focused = it.isFocused }
        .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
        .semantics { if (!enabled) this.disabled() },
        contentAlignment = Alignment.Center) {
        CompositionLocalProvider(LocalContentColor provides if (enabled) LocalContentColor.current else SocratesDesign.Disabled) { content() }
    }
}

/** Feedback occupies exactly the same target as the copy icon, including while streaming. */
@Composable
internal fun TranscriptCopyButton(value: String, label: String, tint: Color = SocratesDesign.Muted, iconSize: Dp = 18.dp) {
    val clipboard = LocalClipboardManager.current
    var copied by remember(value) { mutableStateOf<Boolean?>(null) }
    val state = copied
    if (state != null) LaunchedEffect(state) {
        kotlinx.coroutines.delay(1600)
        copied = null
    }
    SocratesIconButton(
        onClick = {
            copied = try {
                clipboard.setText(AnnotatedString(value))
                true
            } catch (_: Exception) {
                false
            }
        },
        enabled = value.isNotEmpty(),
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        when (state) {
            true -> ReferenceIcon(ReferenceGlyph.Check, "已复制", Modifier.size(iconSize), SocratesDesign.Ink)
            false -> ReferenceIcon(ReferenceGlyph.Alert, "复制失败，请重试", Modifier.size(iconSize), MaterialTheme.colorScheme.error)
            null -> ReferenceIcon(ReferenceGlyph.Copy, label, Modifier.size(iconSize), tint)
        }
    }
}

@Composable
fun SocratesField(value: String, onValueChange: (String) -> Unit, modifier: Modifier = Modifier,
    enabled: Boolean = true, label: (@Composable () -> Unit)? = null, placeholder: (@Composable () -> Unit)? = null,
    leadingIcon: (@Composable () -> Unit)? = null, trailingIcon: (@Composable () -> Unit)? = null,
    singleLine: Boolean = false, minLines: Int = 1, maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    shape: Shape = if (singleLine) CircleShape else RoundedCornerShape(SocratesDesign.FieldRadius), minHeight: Dp = 44.dp, visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default, keyboardActions: KeyboardActions = KeyboardActions.Default,
    filled: Boolean = true,
    isError: Boolean = false, quiet: Boolean = false, textStyle: TextStyle? = null,
    supportingText: (@Composable () -> Unit)? = null) {
    var focused by remember { mutableStateOf(false) }
    Column(modifier.alpha(if (enabled) 1f else .45f).semantics {
        if (isError) error("输入有误")
        if (!enabled) this.disabled()
    }) {
        BasicTextField(value, onValueChange, enabled = enabled, singleLine = singleLine, minLines = minLines,
            maxLines = maxLines, visualTransformation = visualTransformation, keyboardOptions = keyboardOptions, keyboardActions = keyboardActions,
            textStyle = (textStyle ?: MaterialTheme.typography.bodyLarge).copy(color = SocratesDesign.Ink), cursorBrush = SolidColor(SocratesDesign.Ink),
            modifier = Modifier.fillMaxWidth().heightIn(min = minHeight).onFocusChanged { focused = it.isFocused },
            decorationBox = { inner ->
                /* The label stays inside the decoration box so BasicTextField's
                   merged semantics announce it with the editable node. */
                Column(Modifier.fillMaxWidth()) {
                    if (label != null) {
                        CompositionLocalProvider(LocalContentColor provides SocratesDesign.Muted) { ProvideTextStyle(MaterialTheme.typography.bodySmall) { Box(Modifier.padding(start = 4.dp, bottom = 7.dp)) { label() } } }
                    }
                    val fieldFill = if (quiet) SocratesDesign.CardSurface else if (filled) SocratesDesign.ComposerSurface else Color.Transparent
                    val fieldBorder = if (quiet && !focused && !isError) Modifier else Modifier.border(
                        1.dp, if (isError) SocratesDesign.Danger else if (focused) SocratesDesign.InputFocus else SocratesDesign.Line, shape,
                    )
                    Row(Modifier.fillMaxWidth().then(if (quiet) Modifier.heightIn(min = 48.dp) else Modifier)
                        .clip(shape).background(fieldFill).then(fieldBorder)
                        .padding(horizontal = if (quiet) 16.dp else 12.dp, vertical = if (quiet) 0.dp else 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (leadingIcon != null) { CompositionLocalProvider(LocalContentColor provides SocratesDesign.Muted) { leadingIcon() }; Spacer(Modifier.width(12.dp)) }
                        Box(Modifier.weight(1f)) {
                            if (value.isEmpty() && placeholder != null) CompositionLocalProvider(LocalContentColor provides if (quiet) SocratesDesign.Muted else SocratesDesign.Placeholder) { placeholder() }
                            inner()
                        }
                        if (trailingIcon != null) { Spacer(Modifier.width(8.dp)); trailingIcon() }
                    }
                }
            })
        if (supportingText != null) Box(Modifier.padding(start = 4.dp, top = 6.dp)) { supportingText() }
    }
}

@Composable
fun SocratesFilterChip(selected: Boolean, onClick: () -> Unit, label: @Composable () -> Unit,
    modifier: Modifier = Modifier, enabled: Boolean = true) {
    CompositionLocalProvider(LocalContentColor provides if (selected) SocratesDesign.Ink else SocratesDesign.Muted) {
        ProvideTextStyle(MaterialTheme.typography.bodyMedium) {
            Box(modifier.heightIn(min = 48.dp).clip(CircleShape).background(if (selected) SocratesDesign.PillSelected else Color.Transparent)
                .selectable(selected, enabled = enabled, role = Role.Tab, onClick = onClick).padding(horizontal = 16.dp, vertical = 11.dp), contentAlignment = Alignment.Center) { label() }
        }
    }
}

@Composable
fun SocratesInputChip(selected: Boolean, onClick: () -> Unit, label: @Composable () -> Unit,
    leadingIcon: (@Composable () -> Unit)? = null, trailingIcon: (@Composable () -> Unit)? = null) {
    Row(Modifier.padding(bottom = 8.dp).clip(CircleShape).background(SocratesDesign.Surface)
        .border(1.dp, SocratesDesign.Line, CircleShape).selectable(selected, role = Role.Button, onClick = onClick)
        .padding(start = 12.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        leadingIcon?.invoke(); Spacer(Modifier.width(8.dp)); Box(Modifier.weight(1f, fill = false)) { label() }; trailingIcon?.invoke()
    }
}

@Composable
fun SocratesCard(modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(SocratesDesign.DialogRadius),
    containerColor: Color = SocratesDesign.CardSurface, contentColor: Color = SocratesDesign.Ink,
    disabledContainerColor: Color = containerColor, disabledContentColor: Color = contentColor.copy(alpha = .45f),
    onClick: (() -> Unit)? = null, enabled: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    val base = modifier.clip(shape).background(if (enabled) containerColor else disabledContainerColor)
    CompositionLocalProvider(LocalContentColor provides if (enabled) contentColor else disabledContentColor) {
        val cardModifier = if (onClick != null) base.clickable(enabled = enabled, role = Role.Button) { onClick() } else base
        Column(cardModifier, content = content)
    }
}

@Composable
fun SocratesOutlinedCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    SocratesCard(modifier.border(1.dp, SocratesDesign.Line, RoundedCornerShape(SocratesDesign.DialogRadius)), content = content)
}

private class MenuPosition(
    private val alignEnd: Boolean,
    private val pointerAnchor: Boolean,
    private val margin: Int,
) : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
        val endAligned = if (layoutDirection == LayoutDirection.Ltr) alignEnd else !alignEnd
        val x = if (endAligned) anchorBounds.right - popupContentSize.width else anchorBounds.left
        val below = if (pointerAnchor) anchorBounds.top else anchorBounds.bottom
        val above = anchorBounds.top - popupContentSize.height
        val space = IntSize((windowSize.width - popupContentSize.width).coerceAtLeast(0), (windowSize.height - popupContentSize.height).coerceAtLeast(0))
        val y = if (below <= space.height - margin || above < margin) below else above
        fun fit(value: Int, available: Int): Int {
            val inset = minOf(margin, available / 2)
            return value.coerceIn(inset, available - inset)
        }
        return IntOffset(fit(x, space.width), fit(y, space.height))
    }
}

@Composable
fun SocratesMenu(expanded: Boolean, onDismissRequest: () -> Unit, modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(SocratesDesign.MenuRadius), containerColor: Color = SocratesDesign.FloatSurface,
    alignEnd: Boolean = true, pointerAnchor: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    // Keep the popup only until Compose settles; wall-clock delays race with a reversed transition
    // and leave an invisible focusable window when system animations are disabled.
    val visible = remember { MutableTransitionState(false) }
    visible.targetState = expanded
    if (!expanded && visible.isIdle && !visible.currentState) return
    val margin = with(LocalDensity.current) { 8.dp.roundToPx() }
    val position = remember(alignEnd, pointerAnchor, margin) { MenuPosition(alignEnd, pointerAnchor, margin) }
    Popup(popupPositionProvider = position, onDismissRequest = onDismissRequest, properties = PopupProperties(focusable = true)) {
        AnimatedVisibility(visibleState = visible,
            enter = fadeIn(SocratesMotion.enter(SocratesMotion.FastMillis)) +
                scaleIn(initialScale = .975f, animationSpec = SocratesMotion.enter(SocratesMotion.FastMillis)),
            exit = fadeOut(SocratesMotion.exit()) + scaleOut(targetScale = .985f, animationSpec = SocratesMotion.exit())) {
            Box(if (expanded) Modifier else Modifier.clearAndSetSemantics {}) {
                Column(modifier.widthIn(min = 220.dp, max = 300.dp).heightIn(max = 520.dp)
                    .shadow(4.dp, shape, clip = false).nativeGlassSurface(containerColor, shape)
                    .verticalScroll(rememberScrollState()).padding(vertical = 6.dp), content = content)
                if (!expanded) Box(Modifier.matchParentSize().blockPointerFallthrough())
            }
        }
    }
}

@Composable
fun SocratesMenuItem(text: @Composable () -> Unit, onClick: () -> Unit,
    modifier: Modifier = Modifier, leadingIcon: (@Composable () -> Unit)? = null, trailingIcon: (@Composable () -> Unit)? = null, enabled: Boolean = true) {
    Row(modifier.fillMaxWidth().heightIn(min = 48.dp).alpha(if (enabled) 1f else .35f).clickable(enabled = enabled, role = Role.Button, onClick = onClick)
        .padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        if (leadingIcon != null) { Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) { leadingIcon() }; Spacer(Modifier.width(12.dp)) }
        Box(Modifier.weight(1f)) { ProvideTextStyle(MaterialTheme.typography.bodyMedium) { text() } }
        trailingIcon?.invoke()
    }
}

@Composable
fun SocratesAlert(onDismissRequest: () -> Unit, confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier, title: (@Composable () -> Unit)? = null, text: (@Composable () -> Unit)? = null,
    dismissButton: (@Composable () -> Unit)? = null) {
    // The caller may refuse (busy) or ask for confirmation. Let the dialog window own
    // dismissal instead of unmounting the editor first and then replaying its entrance.
    Dialog(onDismissRequest, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        NativeSurfaceEntrance(distance = 0.dp, duration = SocratesMotion.FastMillis, initialAlpha = .8f, initialScale = .985f) {
            Column(modifier.widthIn(max = 400.dp).fillMaxWidth().padding(20.dp).clip(RoundedCornerShape(SocratesDesign.DialogRadius)).background(SocratesDesign.FloatSurface)
                .padding(20.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                if (title != null) ProvideTextStyle(MaterialTheme.typography.headlineSmall) { title() }
                if (text != null) Box(Modifier.heightIn(max = 340.dp).verticalScroll(rememberScrollState())) { text() }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) { dismissButton?.invoke(); Spacer(Modifier.width(8.dp)); confirmButton() }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SocratesSheet(onDismissRequest: () -> Unit, modifier: Modifier = Modifier,
    containerColor: Color = SocratesDesign.FloatSurface, sheetState: SheetState? = null,
    floating: Boolean = false, cornerRadius: Dp = SocratesDesign.DialogRadius,
    floatingOffset: Dp = (-36).dp, floatingBottomPadding: Dp = 0.dp, dimBehind: Boolean = true,
    compactComposerMenu: Boolean = false,
    content: @Composable ColumnScope.() -> Unit) {
    // SheetState is accepted for source compatibility. Dismissal remains owned by each caller,
    // including its busy guard. No stock Material sheet, shape or drag handle is rendered.
    Dialog(onDismissRequest, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        SyncDialogSystemBars(clearDim = !dimBehind, animateWindow = !compactComposerMenu)
        // Sheets own their IME avoidance once. Without this, opening a picker while the
        // composer keyboard is visible leaves the bottom sheet underneath the keyboard.
        Box(Modifier.fillMaxSize().windowInsetsPadding(AppSafeInsets).imePadding(), contentAlignment = Alignment.BottomCenter) {
            Box(Modifier.matchParentSize().clickable(interactionSource = remember { MutableInteractionSource() },
                indication = null, onClickLabel = "关闭面板", onClick = onDismissRequest))
            // Attached dialog windows can under-report the bottom gesture zone.
            Box(Modifier.align(if (compactComposerMenu) Alignment.BottomStart else Alignment.BottomCenter)
                .then(if (floating) Modifier.padding(horizontal = if (compactComposerMenu) 16.dp else 14.dp) else Modifier)
                .offset(y = if (floating) floatingOffset else 0.dp)) {
                Column {
                    // An undimmed composer sheet must never fade the dialog surface
                    // over the transcript: even brief translucency produces ghost text.
                    // Retain its anchored translation and the glass material itself.
                    NativeSurfaceEntrance(distance = if (floating) 8.dp else 12.dp,
                        initialAlpha = if (floating && !dimBehind) 1f else .72f) {
                        val shape = if (floating) RoundedCornerShape(cornerRadius)
                            else RoundedCornerShape(topStart = cornerRadius, topEnd = cornerRadius)
                        Column(modifier.widthIn(max = 600.dp).fillMaxWidth().heightIn(max = 720.dp)
                            .then(if (floating) Modifier.shadow(10.dp, shape, clip = false,
                                ambientColor = Color.Black.copy(alpha = .12f), spotColor = Color.Black.copy(alpha = .18f)) else Modifier)
                            .then(if (floating) Modifier.nativeGlassSurface(containerColor, shape, opaqueBackdrop = compactComposerMenu)
                                else Modifier.clip(shape).background(containerColor))
                            .blockPointerFallthrough()
                            .padding(top = if (floating) 8.dp else 16.dp,
                                bottom = if (compactComposerMenu) 8.dp else if (floating) 20.dp else 0.dp)) {
                            content()
                        }
                    }
                    if (floatingBottomPadding > 0.dp) Spacer(Modifier.height(floatingBottomPadding))
                }
            }
        }
    }
}

@Composable
fun SocratesSwitch(checked: Boolean, onCheckedChange: (Boolean) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val offset by animateDpAsState(if (checked) 13.dp else 3.dp, label = "switch")
    val dark = isSystemInDarkTheme()
    val trackColor = when {
        !enabled -> if (dark) Color(0xFF303030) else Color(0xFFEDEDED)
        checked -> if (dark) SocratesDesign.Accent else Color(0xFF181818)
        else -> if (dark) Color(0xFF414141) else Color(0xFFDFDFDF)
    }
    val thumbColor = when {
        !enabled -> if (dark) Color(0xFFCDCDCD) else Color.White
        else -> Color.White
    }
    Box(modifier.size(50.dp, 48.dp).clip(CircleShape).toggleable(checked, enabled = enabled, role = Role.Switch, onValueChange = onCheckedChange), contentAlignment = Alignment.Center) {
        Box(Modifier.size(32.dp, 19.dp).background(trackColor, CircleShape)) {
            Box(Modifier.offset { IntOffset(offset.roundToPx(), 3.dp.roundToPx()) }.size(13.dp)
                .shadow(1.dp, CircleShape).background(thumbColor, CircleShape))
        }
    }
}

@Composable
fun SocratesRadio(selected: Boolean, onClick: (() -> Unit)?, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val control = if (onClick == null) modifier.size(48.dp).semantics { this.selected = selected; role = Role.RadioButton }
        else modifier.size(48.dp).selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = onClick)
    Canvas(control) {
        val radioColor = if (enabled) SocratesDesign.Ink else SocratesDesign.Disabled
        if (selected) {
            drawCircle(radioColor, 8.dp.toPx())
            drawCircle(SocratesDesign.Page, 3.dp.toPx())
        } else {
            drawCircle(if (enabled) SocratesDesign.LineStrong else SocratesDesign.Line, 8.dp.toPx(), style = Stroke(1.dp.toPx()))
        }
    }
}

@Composable
fun SocratesSpinner(modifier: Modifier = Modifier, color: Color = SocratesDesign.Muted, strokeWidth: Dp = 2.dp) {
    val angle = if (android.animation.ValueAnimator.areAnimatorsEnabled()) {
        val transition = rememberInfiniteTransition(label = "loading")
        transition.animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing)), label = "spin")
    } else null
    Canvas(modifier.size(24.dp).semantics { contentDescription = "正在加载"; progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate }) {
        drawArc(color.copy(alpha = .15f), 0f, 360f, false, style = Stroke(strokeWidth.toPx(), cap = StrokeCap.Round))
        drawArc(color, angle?.value ?: 0f, 90f, false, style = Stroke(strokeWidth.toPx(), cap = StrokeCap.Round))
    }
}

@Composable
fun SocratesProgress(progress: () -> Float, modifier: Modifier = Modifier, color: Color = SocratesDesign.Ink) {
    val value = progress().coerceIn(0f, 1f)
    Canvas(modifier.fillMaxWidth().height(3.dp).semantics { progressBarRangeInfo = ProgressBarRangeInfo(value, 0f..1f) }) {
        drawLine(SocratesDesign.Line, Offset(0f, size.height / 2), Offset(size.width, size.height / 2), size.height, StrokeCap.Round)
        drawLine(color, Offset(0f, size.height / 2), Offset(size.width * value, size.height / 2), size.height, StrokeCap.Round)
    }
}

@Composable
fun SocratesSlider(value: Float, onValueChange: (Float) -> Unit, range: ClosedFloatingPointRange<Float>, step: Float = 0f, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val min = range.start
    val max = range.endInclusive
    val width = (max - min).takeIf { it > 0f } ?: 1f
    val normalized = ((value - min) / width).coerceIn(0f, 1f)
    fun snapped(raw: Float): Float {
        val clamped = raw.coerceIn(min, max)
        if (step <= 0f) return clamped
        val count = ((clamped - min) / step).roundToInt()
        return (min + count * step).coerceIn(min, max)
    }
    val currentValue = rememberUpdatedState(value)
    val haptic = LocalHapticFeedback.current
    val dark = isSystemInDarkTheme()
    val trackColor = if (dark) Color(0xFF414141) else Color(0xFFDFDFDF)
    val rangeColor = if (dark) Color(0xFF8F8F8F) else Color(0xFF767676)
    val thumbColor = if (dark) Color(0xFF0D0D0D) else Color.White
    BoxWithConstraints(modifier.fillMaxWidth().height(48.dp).semantics {
        progressBarRangeInfo = ProgressBarRangeInfo(normalized, 0f..1f)
        if (enabled) setProgress { target ->
            onValueChange(snapped(min + target.coerceIn(0f, 1f) * width))
            true
        }
    }) {
        val density = LocalDensity.current
        val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
        val widthPx = with(density) { maxWidth.toPx() }.coerceAtLeast(1f)
        fun update(x: Float) {
            if (!enabled) return
            val fraction = (x / widthPx).coerceIn(0f, 1f).let { if (rtl) 1f - it else it }
            val next = snapped(min + fraction * width)
            if (next != currentValue.value) haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
            onValueChange(next)
        }
        Box(Modifier.matchParentSize().pointerInput(enabled, widthPx, min, max, step) {
            detectTapGestures { offset -> update(offset.x) }
        }.pointerInput(enabled, widthPx, min, max, step) {
            detectDragGestures(onDragStart = { offset -> update(offset.x) }) { change, _ ->
                change.consume()
                update(change.position.x)
            }
        })
        Canvas(Modifier.fillMaxSize()) {
            val centerY = size.height / 2f
            val thumbRadius = 7.dp.toPx()
            val trackStart = thumbRadius
            val trackEnd = (size.width - thumbRadius).coerceAtLeast(trackStart)
            val usable = trackEnd - trackStart
            val thumbX = if (rtl) trackEnd - usable * normalized else trackStart + usable * normalized
            drawLine(trackColor, Offset(trackStart, centerY), Offset(trackEnd, centerY), 4.dp.toPx(), StrokeCap.Round)
            if (rtl) drawLine(rangeColor, Offset(thumbX, centerY), Offset(trackEnd, centerY), 4.dp.toPx(), StrokeCap.Round)
            else drawLine(rangeColor, Offset(trackStart, centerY), Offset(thumbX, centerY), 4.dp.toPx(), StrokeCap.Round)
            drawCircle(thumbColor, thumbRadius, Offset(thumbX, centerY))
            drawCircle(rangeColor, thumbRadius - 1.dp.toPx(), Offset(thumbX, centerY), style = Stroke(2.dp.toPx()))
        }
    }
}

@Stable
class SocratesDrawerState {
    var isOpen by mutableStateOf(false)
        private set
    fun open() { isOpen = true }
    fun close() { isOpen = false }
}

@Composable
fun rememberSocratesDrawerState(): SocratesDrawerState = remember { SocratesDrawerState() }

@Composable
fun SocratesNavigationDrawer(drawerState: SocratesDrawerState, gesturesEnabled: Boolean = true,
    scrimColor: Color = Color.Black.copy(alpha = .48f), drawerContent: @Composable () -> Unit, content: @Composable () -> Unit) {
    val direction = if (LocalLayoutDirection.current == LayoutDirection.Ltr) 1f else -1f
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val open = drawerState.isOpen
    val settled = remember(drawerState) { Animatable(if (open) 1f else 0f) }
    var dragged by remember(drawerState) { mutableStateOf<Float?>(null) }
    var panelWidth by remember(drawerState) { mutableIntStateOf(0) }
    var release by remember(drawerState) { mutableIntStateOf(0) }
    // Read fractional progress in the layer, not in the transcript's composition.
    val progress = remember(drawerState) { derivedStateOf { dragged ?: settled.value } }
    val overlayVisible by remember(drawerState) { derivedStateOf { drawerState.isOpen || progress.value > 0f } }
    LaunchedEffect(drawerState, open, release) {
        val target = if (open) 1f else 0f
        dragged?.let { settled.snapTo(it); dragged = null }
        val remaining = kotlin.math.abs(target - settled.value)
        if (remaining == 0f) return@LaunchedEffect
        if (!android.animation.ValueAnimator.areAnimatorsEnabled()) settled.snapTo(target)
        else settled.animateTo(target, SocratesMotion.drawer(remaining))
    }
    // A swipe and a header tap must both relinquish the previous editor (chat or
    // sidebar search); leave the keyboard alone on an uncommitted drag.
    LaunchedEffect(drawerState, open) {
        if (open || progress.value > 0f) {
            focus.clearFocus()
            keyboard?.hide()
        }
    }
    val swipe = if (!gesturesEnabled) Modifier else Modifier.pointerInput(drawerState, open, direction) {
        detectDrawerSwipe(open, direction, panelWidth = { panelWidth }, progress = { progress.value },
            onDrag = { dragged = it }, onRelease = { target ->
                if (target != null && drawerState.isOpen == open) {
                    if (target) drawerState.open() else drawerState.close()
                }
                // A cancelled drag settles too, even if its open/closed target didn't change.
                release++
            })
    }
    Box(Modifier.fillMaxSize().then(swipe)) {
        Box(Modifier.fillMaxSize().then(if (overlayVisible) Modifier.clearAndSetSemantics {} else Modifier)) { content() }
        if (overlayVisible) {
            BackHandler { drawerState.close() }
            Box(Modifier.testTag("drawer-overlay").fillMaxSize()
                .then(if (drawerState.isOpen) Modifier else Modifier.clearAndSetSemantics {})) {
                Box(Modifier.testTag("drawer-scrim").matchParentSize()
                    .graphicsLayer { alpha = progress.value }
                    .background(scrimColor)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = drawerState::close)
                    .semantics { contentDescription = "关闭侧边栏" })
                Box(Modifier.align(Alignment.CenterStart).onSizeChanged { panelWidth = it.width }.graphicsLayer {
                    translationX = -direction * size.width * (1f - progress.value)
                }.blockPointerFallthrough().semantics { paneTitle = "侧边栏" }) { drawerContent() }
                if (!drawerState.isOpen) Box(Modifier.matchParentSize().blockPointerFallthrough())
            }
        }
    }
}

// Claim otherwise empty panel space without turning it into a clickable/accessible element.
internal fun Modifier.blockPointerFallthrough() = pointerInput(Unit) {
    awaitPointerEventScope { while (true) awaitPointerEvent() }
}

// Observe edge gestures from the parent rather than placing an invisible sibling above buttons.
private suspend fun PointerInputScope.detectDrawerSwipe(
    open: Boolean,
    direction: Float,
    panelWidth: () -> Int,
    progress: () -> Float,
    onDrag: (Float) -> Unit,
    onRelease: (Boolean?) -> Unit,
) {
    val edge = 16.dp.toPx()
    val fling = 900.dp.toPx()
    val slop = viewConfiguration.touchSlop
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        val start = if (direction > 0f) down.position.x else size.width - down.position.x
        if (!open && start > edge) return@awaitEachGesture
        val velocity = VelocityTracker().apply { addPosition(down.uptimeMillis, down.position) }
        var origin: Float? = null
        var target: Boolean? = null
        try {
            while (true) {
                val pointer = awaitPointerEvent().changes.singleOrNull() ?: break
                if (pointer.id != down.id || pointer.isConsumed) break
                velocity.addPosition(pointer.uptimeMillis, pointer.position)
                if (!pointer.pressed) {
                    if (origin != null) {
                        val speed = direction * velocity.calculateVelocity().x
                        target = when {
                            speed >= fling -> true
                            speed <= -fling -> false
                            else -> progress() >= if (open) .68f else .32f
                        }
                        pointer.consume()
                    }
                    break
                }
                val delta = pointer.position - down.position
                val x = delta.x * direction * if (open) -1f else 1f
                if (origin == null) {
                    val y = kotlin.math.abs(delta.y)
                    if ((y > slop && y > x) || x < -slop) break
                    if (x <= slop) continue
                    origin = progress()
                }
                pointer.consume()
                val width = panelWidth().takeIf { it > 0 } ?: size.width.coerceAtLeast(1)
                val travel = (x - slop).coerceAtLeast(0f) / width
                onDrag((origin + if (open) -travel else travel).coerceIn(0f, 1f))
            }
        } finally {
            // Multiple pointers, cancellation and interrupted gestures must never strand a panel.
            if (origin != null) onRelease(target)
        }
    }
}

@Composable
fun SocratesDrawerSheet(modifier: Modifier = Modifier, drawerContainerColor: Color = SocratesDesign.SidebarSurface,
    drawerShape: Shape = RoundedCornerShape(0.dp), windowInsets: WindowInsets = WindowInsets(0, 0, 0, 0),
    content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxHeight().clip(drawerShape).background(drawerContainerColor)
        .background(androidx.compose.ui.graphics.Brush.horizontalGradient(
            0f to SocratesDesign.Ink.copy(alpha = .08f),
            .62f to Color.Transparent,
            1f to Color.Transparent,
        ))
        .windowInsetsPadding(windowInsets), content = content)
}

@Composable
fun SocratesDivider(modifier: Modifier = Modifier, color: Color = SocratesDesign.LineSubtle, thickness: Dp = 1.dp) {
    Box(modifier.fillMaxWidth().height(thickness).background(color))
}

@Composable
fun SocratesTabs(selectedTabIndex: Int, modifier: Modifier = Modifier, tabs: @Composable () -> Unit) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) { tabs() }
}

@Composable
fun SocratesTab(selected: Boolean, onClick: () -> Unit, text: @Composable () -> Unit) {
    SocratesFilterChip(selected, onClick, label = text)
}

@Composable
fun SocratesSnackbarHost(hostState: SnackbarHostState, modifier: Modifier = Modifier) {
    val data = hostState.currentSnackbarData
    val accessibility = LocalAccessibilityManager.current
    LaunchedEffect(data, accessibility) {
        if (data != null && data.visuals.duration != SnackbarDuration.Indefinite) {
            val duration = when (data.visuals.duration) {
                SnackbarDuration.Short -> 4000L
                SnackbarDuration.Long -> 10000L
                SnackbarDuration.Indefinite -> null
            }
            if (duration != null) kotlinx.coroutines.delay(
                accessibility?.calculateRecommendedTimeoutMillis(duration, containsIcons = true, containsText = true, containsControls = true)
                    ?: duration,
            )
            data.dismiss()
        }
    }
    if (data != null) Row(modifier.widthIn(max = 520.dp).fillMaxWidth()
        .clip(RoundedCornerShape(SocratesDesign.DialogRadius)).background(SocratesDesign.FloatSurface)
        .border(1.dp, SocratesDesign.LineSubtle, RoundedCornerShape(SocratesDesign.DialogRadius)).padding(start = 18.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(data.visuals.message, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, color = SocratesDesign.Ink, style = MaterialTheme.typography.bodyMedium)
        val actionLabel = data.visuals.actionLabel
        if (actionLabel != null) {
            SocratesTextButton(onClick = data::performAction) {
                Text(actionLabel, color = SocratesDesign.Ink, maxLines = 1)
            }
        }
        SocratesIconButton(onClick = data::dismiss) { ReferenceIcon(ReferenceGlyph.Close, "关闭提示", tint = SocratesDesign.Ink) }
    }
}

/** A single settings navigation grammar shared by the account and provider surfaces. */
@Composable
internal fun SettingsGroupLabel(label: String) {
    Text(label, Modifier.padding(top = 12.dp, bottom = 4.dp).semantics { heading() },
        style = MaterialTheme.typography.labelMedium, color = SocratesDesign.Muted)
}
