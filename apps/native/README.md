# Native client — DEP-04 open

This is a static React/Vite client and minimal Tauri 2 bridge. It does not embed a Next.js server or server secrets. No privileged plugins, arbitrary shell access, remote code or offline writes are enabled. Windows and Android artifacts are not built or device tested. Release signing, installer lifecycle, secure token storage, browser PKCE callback, deep links, push, file intake, microphone, keyboard/back behavior and parity remain required proof gates. UI explicitly labels disconnected state.

`ci/native-cloud-build.yml` is a dispatch-only GitHub Actions template for non-production Windows EXE and Android debug APK proof builds. Coordinator must install it under `.github/workflows` in the repository. No workflow has been dispatched or passed here. Android Tauri initialization generates its Gradle project during CI; Rust crate has the required mobile entrypoint and library targets. Signing/release/store publication remain excluded. The dependency/toolchain lock and generated Android project reproducibility require evidence from an actual successful cloud build. Debug artifact generation alone does not pass DEP-04 device acceptance.

The React client now uses a fixed build-time `VITE_API_ORIGIN` (HTTPS or loopback HTTP). It calls real customer sign-in/sign-out and organization session endpoints with credentials included, and reads threads/messages, tasks and approvals. It creates threads and sends explicitly reviewed text with a fresh server revision. Pasted voice transcripts follow the same reviewed-text flow; microphone capture and provider recognition are not implemented. Session state is memory-only and revalidated on visibility resume. The API must allow the actual native WebView origin through credentialed CORS and its trusted-origin configuration; no cookie or token is copied to JavaScript storage. Native WebView cross-origin cookie acceptance/persistence remains unproved. Vite compilation is frontend evidence only, not authenticated/device proof or DEP-04 closure.

The API client includes Morning Brief (persisted `/api/v1/insights`) and in-app
notifications with revision-checked acknowledgement. These views do not schedule
routines or request operating-system push permission. The organization selector
uses `/api/v1/organizations` and verifies `/api/v1/session` with the chosen
organization header before displaying that workspace. Switching, signing out,
and hiding the window clear tenant-scoped records, messages, review state and
receipts; a request epoch prevents late responses from repopulating a cleared
view. Returning to the window revalidates the session. Vite build verification is
not native device, secure cookie persistence, or push delivery verification.
