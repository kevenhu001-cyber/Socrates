package com.socrates.android

import com.socrates.android.data.SourceLink
import com.socrates.android.data.sourceLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SourceLinkTest {
    @Test fun supportsPublicWebDestinationsWithoutRemovingPageQuery() {
        assertEquals(
            SourceLink("https://www.example.test/report?id=7", "example.test"),
            sourceLink(" HTTPS://www.example.test/report?id=7 "),
        )
    }

    @Test fun nonWebUrisAndCredentialBearingUrlsAreNotOfferedAsLaunchActions() {
        for (value in listOf("javascript:alert(1)", "file:///tmp/page", "https://name:pw@example.test/", "//example.test/a", "https:///missing-host")) {
            assertNull(value, sourceLink(value))
        }
    }
}
