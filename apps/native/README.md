# Native client — DEP-04 open

This is a static React/Vite client and minimal Tauri 2 bridge. It does not embed a Next.js server or server secrets. The notification plugin is restricted to the local main WebView; arbitrary shell access, remote capability origins and offline writes are not enabled. Windows and Android artifacts are not built or device tested. Release signing, installer lifecycle, secure token storage, browser PKCE callback, deep links, push, file intake, microphone, keyboard/back behavior and parity remain required proof gates. UI explicitly labels disconnected state.

`ci/native-cloud-build.yml` is a dispatch-only GitHub Actions template for non-production Windows EXE and Android debug APK proof builds. Coordinator must install it under `.github/workflows` in the repository. No workflow has been dispatched or passed here. Android Tauri initialization generates its Gradle project during CI; Rust crate has the required mobile entrypoint and library targets. Signing/release/store publication remain excluded. The dependency/toolchain lock and generated Android project reproducibility require evidence from an actual successful cloud build. Debug artifact generation alone does not pass DEP-04 device acceptance.

The React client now uses a fixed build-time `VITE_API_ORIGIN` (HTTPS or loopback HTTP). It calls real customer sign-in/sign-out and organization session endpoints with credentials included, and reads threads/messages, tasks and approvals. It creates threads and sends explicitly reviewed text with a fresh server revision. Pasted voice transcripts follow the same reviewed-text flow; microphone capture and provider recognition use the separate reviewable voice flow; actual device proof remains pending. Session state is memory-only and revalidated on visibility resume. The API must allow the actual native WebView origin through credentialed CORS and its trusted-origin configuration; no cookie or token is copied to JavaScript storage. Native WebView cross-origin cookie acceptance/persistence remains unproved. Vite compilation is frontend evidence only, not authenticated/device proof or DEP-04 closure.

The API client includes Morning Brief (persisted `/api/v1/insights`) and in-app
notifications with revision-checked acknowledgement. These views do not schedule
routines or register remote push. The organization selector
uses `/api/v1/organizations` and verifies `/api/v1/session` with the chosen
organization header before displaying that workspace. Switching, signing out,
and hiding the window clear tenant-scoped records, messages, review state and
receipts; a request epoch prevents late responses from repopulating a cleared
view. Returning to the window revalidates the session. Vite build verification is
not native device, secure cookie persistence, or push delivery verification.


## Selected local OS notifications

`Show selected notification on this device` explicitly checks/requests OS permission
through the official Tauri 2 notification plugin. It verifies the authenticated
organization session before and after the prompt, reloads the selected server ID
and revision, and submits a fixed private notification without content, URLs,
actions, attachments or schedule. Unsupported browser previews report that an
installed native app is required. Submission is not display/delivery evidence.
Switching organization, sign-out, hidden-window clearing, authorization failures,
and identity/session changes invalidate pending submissions.

The npm and Rust plugin are pinned to stable 2.7.0, verified against npm/crates.io
on 2026-10-20. Official setup/security/platform guidance:
https://v2.tauri.app/plugin/notification/ (Rust >=1.90; Windows notifications
require an installed app). Capability grants only permission check/request and
notify, to window `main`, without remote origins. Cargo/Rust and Windows/Android
devices are unavailable in this environment: crate compilation, Android manifest
permission integration, installer display, permission revocation, resume and
native cookie persistence must still be demonstrated on real target builds.

Local verification: `node --test apps/native/src/notification-bridge.test.mjs`
and `npm run build --prefix apps/native`. These prove orchestration/race handling
and frontend compilation only; DEP-04 remains open.
