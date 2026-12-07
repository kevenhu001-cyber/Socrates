package com.socrates.android

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkspaceLaunchModeTest {
    @Test fun launcherUsesComposeEvenWhenAnSpaIsPackaged() {
        assertTrue(useNativeWorkspace(null, null, true, false))
    }

    @Test fun explicitHybridNeedsBundledHtml() {
        assertFalse(useNativeWorkspace(false, true, true, false))
        assertTrue(useNativeWorkspace(false, null, false, false))
    }

    @Test fun warmAndColdNativeDestinationsAreNeverSentToHybrid() {
        assertTrue(useNativeWorkspace(false, false, true, true))
        assertTrue(useNativeWorkspace(null, null, true, true))
    }

    @Test fun recreationPreservesAnExistingChoiceUnlessAnExplicitModeArrives() {
        assertFalse(useNativeWorkspace(null, false, true, false))
        assertTrue(useNativeWorkspace(true, false, true, false))
    }
}
