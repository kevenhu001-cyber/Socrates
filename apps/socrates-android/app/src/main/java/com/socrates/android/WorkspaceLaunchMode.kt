package com.socrates.android

/** Compose is always packaged. A Web workspace exists only when an SPA was bundled. */
internal fun useNativeWorkspace(
    requestedNative: Boolean?,
    previousNative: Boolean?,
    hasHybridIndex: Boolean,
    hasNativeDestination: Boolean,
): Boolean = when {
    hasNativeDestination || !hasHybridIndex -> true
    requestedNative != null -> requestedNative
    previousNative != null -> previousNative
    else -> true
}
