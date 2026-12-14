package com.socrates.android

import android.animation.ValueAnimator
import android.content.Intent
import android.graphics.drawable.Animatable
import android.os.Build
import android.os.Bundle
import android.widget.ImageView
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.lifecycle.ViewModelProvider
import com.socrates.android.ui.ChatViewModel
import com.socrates.android.ui.HybridWorkspace
import com.socrates.android.ui.SocratesApp
import com.socrates.android.ui.SocratesTheme
import com.socrates.android.ui.SocratesMotion

class MainActivity : ComponentActivity() {
    private var nativeWorkspace = true

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null && ValueAnimator.areAnimatorsEnabled()) {
            // The first ready frame is the only gate; never wait for login, network or a timer.
            splash.setOnExitAnimationListener { screen ->
                val markDuration = resources.getInteger(R.integer.socrates_splash_motion_ms).toLong()
                // Keep only the unplayed portion of the system mark. A slow start
                // must not replay it, and a fast first frame must not cut it off.
                val remaining = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val elapsed = (System.currentTimeMillis() - screen.iconAnimationStartMillis).coerceAtLeast(0L)
                    (screen.iconAnimationDurationMillis - elapsed).coerceIn(0L, markDuration)
                } else {
                    val icon = screen.iconView as? ImageView
                    icon?.setImageResource(R.drawable.socrates_splash)
                    (icon?.drawable as? Animatable)?.let { drawable ->
                        drawable.start()
                        markDuration
                    } ?: 0L
                }
                screen.view.animate().alpha(0f)
                    .setStartDelay(remaining)
                    .setDuration(SocratesMotion.FastMillis.toLong())
                    .setInterpolator(SocratesMotion.platformEaseOut())
                    .withEndAction { screen.remove() }
                    .start()
            }
        }
        nativeWorkspace = chooseWorkspace(
            intent,
            savedInstanceState?.takeIf { it.containsKey(STATE_NATIVE_WORKSPACE) }
                ?.getBoolean(STATE_NATIVE_WORKSPACE),
        )
        val transparent = android.graphics.Color.TRANSPARENT
        val initialBarStyle = SystemBarStyle.auto(transparent, transparent)
        enableEdgeToEdge(statusBarStyle = initialBarStyle, navigationBarStyle = initialBarStyle)
        if (nativeWorkspace) {
            val chatViewModel = ViewModelProvider(this)[ChatViewModel::class.java]
            setContent { SocratesTheme { SocratesApp(chatViewModel) } }
            handleShortcut(intent, chatViewModel)
            handleCallback(intent)
        } else {
            setContent {
                SocratesTheme {
                    HybridWorkspace(
                        onBackExit = { finish() },
                        onThemeMode = { dark ->
                            WindowCompat.getInsetsController(window, window.decorView).apply {
                                isAppearanceLightStatusBars = !dark
                                isAppearanceLightNavigationBars = !dark
                            }
                        }
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (chooseWorkspace(intent, nativeWorkspace) != nativeWorkspace) {
            // Recreate rather than retaining a hidden WebView or a second Compose hierarchy.
            recreate()
            return
        }
        if (nativeWorkspace) {
            handleShortcut(intent, ViewModelProvider(this)[ChatViewModel::class.java])
            handleCallback(intent)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean(STATE_NATIVE_WORKSPACE, nativeWorkspace)
        super.onSaveInstanceState(outState)
    }

    private fun chooseWorkspace(launch: Intent, previousNative: Boolean?): Boolean {
        val requested = launch.takeIf { it.hasExtra(EXTRA_USE_NATIVE_COMPOSE) }
            ?.getBooleanExtra(EXTRA_USE_NATIVE_COMPOSE, true)
        val nativeDestination = sessionShortcut(launch) != null || isBrowserReturn(launch)
        val hasHybridIndex = if (requested == false || previousNative == false) {
            runCatching { assets.open("index.html").use { it.read() != -1 } }.getOrDefault(false)
        } else false
        return useNativeWorkspace(requested, previousNative, hasHybridIndex, nativeDestination)
    }

    private fun sessionShortcut(launch: Intent?): String? =
        launch?.takeIf { it.action == ACTION_OPEN_SESSION }?.getStringExtra(EXTRA_SESSION_ID)
            ?.takeIf { it.isNotBlank() && it.length <= 128 }

    private fun isBrowserReturn(launch: Intent): Boolean =
        launch.action == Intent.ACTION_VIEW && launch.data?.let { uri ->
            uri.scheme == "https" && uri.encodedAuthority == "app.topodrive.top" &&
                uri.encodedPath == "/auth/android/callback"
        } == true

    private fun handleShortcut(shortcutIntent: Intent?, vm: ChatViewModel) {
        val sessionId = sessionShortcut(shortcutIntent) ?: return
        shortcutIntent?.removeExtra(EXTRA_SESSION_ID)
        vm.openSessionById(sessionId)
    }

    private fun handleCallback(callbackIntent: Intent?) {
        if (callbackIntent == null || !isBrowserReturn(callbackIntent)) return
        val uri = callbackIntent.data
        // Do not retain a code-bearing Intent through Activity recreation.
        callbackIntent.data = null
        ViewModelProvider(this)[ChatViewModel::class.java].finishBrowserLogin(uri)
    }

    companion object {
        private const val STATE_NATIVE_WORKSPACE = "native_workspace"
        const val ACTION_OPEN_SESSION = "com.socrates.android.OPEN_SESSION"
        const val EXTRA_SESSION_ID = "com.socrates.android.extra.SESSION_ID"
        const val EXTRA_USE_NATIVE_COMPOSE = "com.socrates.android.extra.USE_NATIVE_COMPOSE"
    }
}
