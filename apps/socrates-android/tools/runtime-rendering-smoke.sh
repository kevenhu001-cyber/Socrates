#!/usr/bin/env bash
# Uses APKs built by this very workflow, not a separate/rebuilt web preview.
set -euo pipefail
mkdir -p native-runtime-results
app_apk=$(find native-runtime-apks -name 'app-debug.apk' -print -quit)
test_apk=$(find native-runtime-apks -name 'app-debug-androidTest.apk' -print -quit)
test -n "$app_apk" && test -n "$test_apk"
adb install -r -t "$app_apk"
adb install -r -t "$test_apk"
adb shell getprop ro.build.version.sdk > native-runtime-results/android-api.txt
pkg=com.socrates.android
light=(
  "$pkg.NativeLoginUiTest#openingTheSheetShowsNativeCredentialLoginWithoutBrowserHandoff"
  "$pkg.NativeLoginUiTest#passwordLoginSubmitsTheEnteredCredentials"
  "$pkg.NativeLoginUiTest#emailCodeModeCanSendCodeThenSubmitIt"
  "$pkg.NativeLoginUiTest#registerModeSubmitsCredentialsAndHidesOAuth"
  "$pkg.NativeLoginUiTest#oauthButtonsInvokeTheirOwnProvidersOnlyWhenTapped"
  "$pkg.LoginLayoutUiTest#largeTextErrorKeepsRetryReachable"
  "$pkg.LoginLayoutUiTest#surfaceFillsTheViewportWithCloseControlAndCredentialFields"
  "$pkg.MarkdownRenderingTest#normalizedInlineAndDisplayMathProduceLatexDrawableSpansNotTexText"
  "$pkg.MarkdownRenderingTest#webMacrosInsideRepairedEnvironmentFinishNativeDrawing"
  "$pkg.MarkdownRenderingTest#tableMathPipesRestoreOriginalTexAndFinishNativeDrawables"
  "$pkg.MarkdownRenderingTest#settlingStreamKeepsTableHostAndHorizontalScroll"
  "$pkg.MarkdownRenderingTest#completedFormulaSurvivesStreamingTailReparseWithoutRecompilation"
  "$pkg.MarkdownRenderingTest#codePanelKeepsTrailingSpacesAndBlankLines"
  "$pkg.NativeReadingTypographyUiTest#streamingToFinalRetainsPolicyAndSoftBreaks"
  "$pkg.NativeUiTest#composerRestsAsOneCapsuleThenExpandsAfterFocus"
  "$pkg.NativeUiTest#attachmentMenuActivatesWritingModeWithoutPresetDraft"
  "$pkg.NativeUiTest#reasoningPickerUsesRealSupportedValuesAndKeepsDraft"
  "$pkg.NativeUiTest#compactComposerConnectedAppsUsesTheExistingAccountGate"
  "$pkg.NavigationLayoutUiTest#animatedDrawerReleasesUnderlyingActionsOnlyAfterItCloses"
  "$pkg.AgentActivityUiTest#completionReplacesRunningLabelWithoutResettingExpandedActivity"
)
dark=(
  "$pkg.NativeUiTest#compactComposerConnectedAppsUsesTheExistingAccountGate"
  "$pkg.NativeReadingColorsUiTest#themeRolesSharePaletteAndNativeBodyListQuoteAndTableCellsUsePrimaryText"
  "$pkg.NativeReadingColorsUiTest#markdownSourcePreviewAndStreamingToFinalRevisionRemainStable"
  "$pkg.NativeUiTest#tappingTranscriptReturnsSingleLineDraftToCompactComposer"
  "$pkg.NativeUiTest#attachmentMenuActivatesWritingModeWithoutPresetDraft"
)
run_suite() {
  local name=$1; shift
  local tests
  tests=$(IFS=,; echo "$*")
  adb shell am instrument -w -r -e class "$tests" "$pkg.test/androidx.test.runner.AndroidJUnitRunner" | tee "native-runtime-results/$name.log"
  # am instrument can exit successfully even when the test runner reports failures.
  grep -Eq '^OK \([0-9]+ tests?\)' "native-runtime-results/$name.log"
  ! grep -Eq 'FAILURES!!!|INSTRUMENTATION_FAILED|shortMsg=' "native-runtime-results/$name.log"
}
collect_evidence() {
  adb exec-out screencap -p > native-runtime-results/emulator-last-screen.png || true
  mkdir -p native-runtime-results/screenshots
  # Debug app files contain only the explicit offline UI-test screenshots.
  adb exec-out run-as "$pkg" tar -cf - files/ui-evidence | tar -xf - -C native-runtime-results/screenshots || true
}
trap collect_evidence EXIT
adb shell cmd uimode night no
run_suite light "${light[@]}"
# The first suite retains the emulator's narrow default screen. Compare the
# dark composer against the web reference at a measured 393dp phone width.
adb shell wm size 393x852
adb shell wm density 160
adb shell wm size > native-runtime-results/dark-viewport.txt
adb shell wm density >> native-runtime-results/dark-viewport.txt
adb shell cmd uimode night yes
run_suite dark "${dark[@]}"
