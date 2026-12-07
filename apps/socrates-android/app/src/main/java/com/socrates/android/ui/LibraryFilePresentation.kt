package com.socrates.android.ui

import com.socrates.android.data.FeatureItem

private val fileExtension = Regex("[a-zA-Z0-9]{1,8}")
private val imageExtensions = setOf("jpg", "jpeg", "png", "webp", "gif", "bmp", "heif", "heic", "avif", "svg")

internal fun isLibraryImage(item: FeatureItem): Boolean {
    if (!DocumentPreviewPolicy.isFile(item.raw)) return false
    val mime = DocumentPreviewPolicy.mime(item.raw)
    return mime.startsWith("image/") || ((mime.isBlank() || mime == "application/octet-stream") &&
        (item.raw.optString("kind") == "image" || item.title.substringAfterLast('.', "").lowercase() in imageExtensions))
}

internal fun libraryFormatLabel(item: FeatureItem): String {
    if (!DocumentPreviewPolicy.isFile(item.raw)) return "作品"
    if (item.raw.optString("kind") == "folder") return "文件夹"
    return when {
        isLibraryImage(item) -> "图片"
        DocumentPreviewPolicy.isPdf(item.raw) -> "PDF 文档"
        else -> item.title.substringAfterLast('.', "").takeIf { it.matches(fileExtension) }?.uppercase()?.let { "$it 文件" } ?: "文件"
    }
}
