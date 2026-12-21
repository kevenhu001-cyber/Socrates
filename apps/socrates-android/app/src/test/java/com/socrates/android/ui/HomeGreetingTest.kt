package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class HomeGreetingTest {
    @Test fun greetingUsesTheQuietMobileWelcomeCopy() {
        assertEquals("Adex，欢迎！", homeGreeting("Adex"))
        assertEquals("Adex，欢迎！", homeGreeting("Adex"))
        assertEquals("欢迎！", homeGreeting(""))
        assertEquals("有什么想聊的吗？", homePrompt(true))
        assertEquals("有什么想聊的吗？", homePrompt(false))
    }
}
