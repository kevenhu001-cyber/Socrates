package com.socrates.android.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SettingsQueryTest {
    @Test fun matchesAllTokensAcrossLabelAndValueWithoutDependingOnOrder() {
        val fields = arrayOf("连接设置", "socrates.example", "server endpoint")
        assertTrue(settingsQueryMatches("  EXAMPLE   设置 server ", *fields))
        assertFalse(settingsQueryMatches("example 密钥", *fields))
    }

    @Test fun matchesNativeAndEnglishNamesAndTreatsPunctuationAsLiteral() {
        val fields = arrayOf("模型与服务商", "供应商 提供商 provider API key")
        assertTrue(settingsQueryMatches("API\tKey", *fields))
        assertTrue(settingsQueryMatches("供应商", *fields))
        assertFalse(settingsQueryMatches(".*", *fields))
        assertTrue(settingsQueryMatches(" ", *fields))
    }
}
