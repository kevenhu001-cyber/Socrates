package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class HomeGreetingTest {
    @Test fun greetingUsesTheTimeOfDayMobileWelcomeCopy() {
        assertEquals("早上好! ☕", homeGreeting(8))
        assertEquals("中午好! ☀️", homeGreeting(12))
        assertEquals("下午好! ☀️", homeGreeting(16))
        assertEquals("晚上好! 🌙", homeGreeting(20))
        assertEquals("夜深了! 🌙", homeGreeting(2))
        assertEquals("今天有什么安排?", homePrompt())
    }
}
