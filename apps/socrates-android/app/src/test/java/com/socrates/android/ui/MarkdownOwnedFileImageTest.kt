package com.socrates.android.ui

import org.commonmark.node.Image
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MarkdownOwnedFileImageTest {
    @Test
    fun `exact relative raw file paths rewrite to the owned scheme`() {
        assertEquals(
            "socrates-file://abc-123_DEF",
            MarkdownImagesPlugin.ownedFileSchemeUrl("/api/files/abc-123_DEF/raw"),
        )
        assertEquals(
            "socrates-file://abc-123_DEF",
            MarkdownImagesPlugin.ownedFileSchemeUrl("/api/v2/files/abc-123_DEF/raw"),
        )
    }

    @Test
    fun `non-matching destinations are left untouched`() {
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl("https://evil.example/api/files/abc/raw"))
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl("/api/files/../raw"))
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl("/api/files/abc/raw?x=1"))
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl("/api/files/abc/content"))
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl("/other/files/abc/raw"))
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl("data:image/png;base64,AAAA"))
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl(null))
        assertNull(MarkdownImagesPlugin.ownedFileSchemeUrl(""))
    }

    @Test
    fun `rewrite plugin rewrites image nodes before rendering`() {
        val parser = org.commonmark.parser.Parser.builder().build()
        val document = parser.parse("![p](/api/files/f-1/raw)\n\n![x](https://ok.test/a.png)") as org.commonmark.node.Document
        val plugin = MarkdownImagesPlugin.createOwnedFileRewritePlugin()
        plugin.beforeRender(document)
        val images = mutableListOf<Image>()
        document.accept(object : org.commonmark.node.AbstractVisitor() {
            override fun visit(image: Image) {
                images += image
                super.visit(image)
            }
        })
        assertEquals(2, images.size)
        assertEquals("socrates-file://f-1", images[0].destination)
        assertEquals("https://ok.test/a.png", images[1].destination)
    }
}
