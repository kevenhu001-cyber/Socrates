package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class HomeGreetingTest {
    @Test fun greetingFollowsTimeOfDayAndPersonalization() {
        assertEquals("早上好，Adex", homeGreeting("Adex", 8))
        assertEquals("下午好，Adex", homeGreeting("Adex", 16))
        assertEquals("夜深了，准备好开始了吗？", homeGreeting("", 2))
    }
}
