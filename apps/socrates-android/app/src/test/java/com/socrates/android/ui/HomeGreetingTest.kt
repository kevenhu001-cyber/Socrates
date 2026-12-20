package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class HomeGreetingTest {
    @Test fun greetingFollowsTimeOfDayAndPersonalization() {
        assertEquals("Adex，早上好！", homeGreeting("Adex", 8))
        assertEquals("Adex，下午好！", homeGreeting("Adex", 16))
        assertEquals("夜深了", homeGreeting("", 2))
        assertEquals("你想先做什么？", homePrompt(true))
        assertEquals("我能为你提供什么帮助？", homePrompt(false))
    }
}
