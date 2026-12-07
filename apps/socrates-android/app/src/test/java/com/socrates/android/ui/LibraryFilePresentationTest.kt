package com.socrates.android.ui

import com.socrates.android.data.FeatureItem
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class LibraryFilePresentationTest {
    private fun file(title: String, mime: String = "", collection: String = "files") =
        FeatureItem("id", title, raw = JSONObject().put("_collection", collection).put("mimeType", mime))

    @Test fun imageDetectionPrefersExplicitMimeAndUsesExtensionOnlyForUnknownFiles() {
        assertTrue(isLibraryImage(file("课程图", " IMAGE/PNG ; charset=binary")))
        assertTrue(isLibraryImage(file("课程图.JPG", "application/octet-stream")))
        assertFalse(isLibraryImage(file("课程图.png", "application/pdf")))
        assertFalse(isLibraryImage(file("图.png", "image/png", "artifacts")))
    }

    @Test fun labelsSeparateFormatFromCollectionWithoutDisplayingMimeStrings() {
        assertEquals("作品", libraryFormatLabel(file("研究笔记.pdf", "application/pdf", "artifacts")))
        assertEquals("PDF 文档", libraryFormatLabel(file("讲义", "application/pdf")))
        assertEquals("DOCX 文件", libraryFormatLabel(file("笔记.DOCX")))
        assertEquals("文件", libraryFormatLabel(file("未命名")))
    }
}
