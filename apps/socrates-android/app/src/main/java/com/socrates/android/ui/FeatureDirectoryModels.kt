package com.socrates.android.ui

import com.socrates.android.data.FeatureItem

/** Filtering uses only fields present in the corresponding API resources. */
internal object FeatureDirectoryModels {
    fun libraryFilters(items: List<FeatureItem>) = buildList {
        addAll(listOf("全部", "文件", "图像", "作品"))
        if (items.any { isFavorite(it) }) add("收藏")
        if (items.any { it.raw.optString("kind") == "folder" }) add("文件夹")
    }

    private fun isFavorite(item: FeatureItem) = item.raw.optBoolean("pinned") || item.raw.optBoolean("favorite")

    fun filter(items: List<FeatureItem>, query: String, kind: String, taskFilter: String, libraryFilter: String, projectFilter: String = "全部"): List<FeatureItem> {
        val search = query.trim()
        return items.filter { item ->
            val queryMatch = search.isBlank() || item.title.contains(search, true) || item.description.contains(search, true) ||
                (kind == "定时任务" && item.raw.optString("prompt").contains(search, true))
            val status = item.raw.optString("status").lowercase()
            val taskMatch = kind != "定时任务" || when (taskFilter) {
                "已开启" -> status == "pending" || status == "active"
                "已暂停" -> status == "paused"
                "已完成" -> status == "completed"
                "执行失败" -> status == "failed"
                else -> true
            }
            val libraryMatch = kind != "资料库" || when (libraryFilter) {
                "收藏" -> isFavorite(item)
                "文件夹" -> item.raw.optString("kind") == "folder"
                "图像" -> isLibraryImage(item)
                "作品" -> !DocumentPreviewPolicy.isFile(item.raw)
                "文件" -> DocumentPreviewPolicy.isFile(item.raw) && item.raw.optString("kind") != "folder" && !isLibraryImage(item)
                else -> true
            }
            val shared = item.raw.optBoolean("shared") || item.raw.optBoolean("isShared") || item.raw.optString("visibility") == "shared"
            val projectMatch = kind != "项目" || when (projectFilter) {
                "我创建的" -> !shared
                "与你共享" -> shared
                else -> true
            }
            queryMatch && taskMatch && libraryMatch && projectMatch
        }
    }
}
