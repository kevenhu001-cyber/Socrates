package com.socrates.android.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class NativeLatexPluginTest {
    @Test fun cacheNormalizationCollapsesHorizontalWhitespaceButKeepsCommentTerminatingLines() {
        assertEquals(
            "a=1 % comment\nb=2",
            normalizeNativeLatexKey("  a=1   % comment  \n\t b=2  "),
        )
    }

    @Test fun cacheNormalizationCanonicalizesLineEndingsWithoutFlatteningThem() {
        assertEquals("a=1\nb=2", normalizeNativeLatexKey("a=1\r\nb=2"))
    }
}
