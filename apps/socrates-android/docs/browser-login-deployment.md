# Browser login App Links deployment

The Android callback is the exact verified HTTPS App Link `https://app.topodrive.top/auth/android/callback`. Android opens a non-ephemeral Custom Tab in a supported installed browser, preferring the default. The browser (not Socrates) owns its HttpOnly `sid` and can reuse its signed-in session; after explicit account confirmation, the web app supplies a five-minute, one-use code bound to the native PKCE verifier. Neither `sid` nor bearer/refresh credentials appear in the return URL. Pending native requests expire after ten minutes. A matching pending request is consumed before exchange; stale or mismatched returns cannot clear a newer request.

## Required production configuration

Set both server variables:

- `ANDROID_APP_LINKS_PACKAGE_NAME=com.socrates.android`
- `ANDROID_APP_LINKS_SHA256_FINGERPRINTS`: the actual release signing certificate SHA-256 fingerprint, in colon-separated hexadecimal format; comma-separate multiple active release certificates.

For Play distribution, use the **Play App Signing certificate**, not merely the upload certificate. Do not invent a fingerprint or associate a debug key with the production domain. Missing/invalid configuration returns an empty association array (fail closed).

Install `ops/nginx/app-assetlinks-proxy.conf.example` inside the `app.topodrive.top` HTTPS server block so `/.well-known/assetlinks.json` reaches Express rather than the SPA fallback. Keep `/auth/android/callback` available as a SPA route for a safe browser-only fallback. Serve the association directly as JSON over HTTPS without redirects or authentication. Consult `server/README.md` for server configuration details.

## Native safety and release verification

Browser login is allowed only when the native connection is `https://app.topodrive.top/api/v2`. A custom API connection is rejected with a user-visible message; it is not silently overwritten and cannot receive the production code, verifier, or credentials. The app rechecks the connection before persisting credentials.

Cold-start and already-running callbacks use the same strict origin/path/state validation. Invalid, expired or replayed callbacks do not sign in. A successful exchange updates the native authenticated UI and reloads account data. There is no embedded login WebView intercepting navigation: the browser delegates the verified App Link to Android, which returns control to the existing app task. If Android leaves a link in a browser, the browser fallback removes the code from the current URL and directs the user to enable supported-link handling and restart from the app; it never downgrades to a custom scheme.

Before release, verify the association against the exact signed APK/AAB and inspect Android's routing (API 31 or newer):

```sh
adb shell pm verify-app-links --re-verify com.socrates.android
adb shell pm get-app-links com.socrates.android
```

Check that the host is verified. Exercise return to the same app task on Chrome and another default Custom Tabs browser, both with and without a prior Socrates web session. Check closing the tab, switching accounts, expiry/replay, and supported links disabled. A test APK signed with a debug certificate not listed on the domain cannot verify that production association; do not add debug fingerprints to the production domain. Successful builds and JVM checks are not device or deployment verification.
