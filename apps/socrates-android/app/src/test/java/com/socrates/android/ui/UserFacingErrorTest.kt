package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

class UserFacingErrorTest {
    @Test fun networkFailuresAreActionableAndDoNotExposeEndpoints() {
        assertEquals("无法连接服务器。请检查网络或服务器地址后重试。", userFacingError(ConnectException("Failed to connect to /10.0.2.2:8787")))
        assertEquals("连接服务器超时。请检查网络后重试。", userFacingError(SocketTimeoutException("timeout")))
        assertEquals("无法解析服务器地址。请检查网络或服务器地址后重试。", userFacingError(UnknownHostException("api.example.test")))
    }

    @Test fun serverMessagesRemainVisible() {
        assertEquals("登录已过期", userFacingError(IllegalStateException("登录已过期")))
    }
}
