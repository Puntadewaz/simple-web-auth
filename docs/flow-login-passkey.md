# Flow: Login dengan Passkey

> Dokumentasi internal — sumber kebenaran: kode di `frontend/` dan `backend/` (termasuk `backend/vendor/laravel/passkeys`) per commit terakhir di branch `main`. Bagian yang tidak berhasil diverifikasi dari kode ditandai eksplisit `[PERLU VERIFIKASI]`.

## 1. Overview

**Tujuan bisnis.** Memungkinkan user login tanpa password menggunakan passkey (WebAuthn) — kredensial berbasis kriptografi publik-privat yang terikat ke device fisik, sebagai alternatif setara login password biasa.

**Aktor yang terlibat:**
- **User** — memicu ceremony WebAuthn lewat prompt OS/browser (fingerprint, PIN, Touch ID, atau security key eksternal, tergantung platform authenticator device).
- **Frontend (Next.js, `localhost:3000`)** — mengorkestrasi pemanggilan WebAuthn browser API dan komunikasi ke backend.
- **Backend (Laravel + `laravel/passkeys` + Fortify + Sanctum, `localhost:8000`)** — menerbitkan challenge, memverifikasi signature, membuat sesi.
- **Browser WebAuthn API** (`navigator.credentials.get()`) — dipanggil oleh library `@simplewebauthn/browser` di dalam paket `@laravel/passkeys`.

**Precondition:**
- User sudah pernah registrasi minimal satu passkey untuk akunnya (lihat kebijakan satu-passkey-per-akun di README).
- Browser mendukung WebAuthn (`PublicKeyCredential` tersedia); untuk dev/testing tanpa device fisik, dipakai Virtual Authenticator Chromium DevTools.
- User belum memiliki sesi aktif — kedua route login (`GET /passkeys/login/options`, `POST /passkeys/login`) dilindungi middleware `guest:web`, jadi user yang sudah login akan ditolak masuk ke alur ini.

**Postcondition (sukses):**
- Sesi Laravel (guard `web`) aktif untuk user tersebut, session ID diregenerasi (mencegah session fixation).
- Kolom `passkeys.last_used_at` dan `passkeys.sign_count` (credential yang dipakai) ter-update di database.
- Event `Laravel\Passkeys\Events\PasskeyVerified` dan `Illuminate\Auth\Events\Login` terdispatch (dicatat oleh `AuditLogServiceProvider` sebagai `auth.login.passkey`).
- Frontend redirect ke `/dashboard`.

---

## 2. High-level Flow

1. User klik tombol "Login dengan Passkey" di halaman login.
2. Frontend memastikan CSRF cookie tersedia (`ensureCsrfCookie()`).
3. Frontend memanggil `verify()` dari client `@laravel/passkeys`:
   1. Cek dukungan WebAuthn browser (**titik kegagalan**: `NotSupportedError` jika browser tidak mendukung).
   2. GET `/passkeys/login/options` ke backend → backend generate challenge, simpan opsi verifikasi di session server (key `passkey.verification_options`), balas JSON opsi.
   3. Browser menjalankan `navigator.credentials.get()` (WebAuthn ceremony) — OS/browser menampilkan prompt verifikasi user.
      - **Titik keputusan/kegagalan**: user membatalkan prompt → `NotAllowedError` / `UserCancelledError`.
   4. Frontend POST hasil assertion ke `/passkeys/login`.
4. Backend (`PasskeyLoginController::store`):
   1. Ambil & hapus opsi verifikasi dari session (**titik kegagalan**: sesi/opsi expired atau hilang → `ValidationException` "Passkey verification session expired").
   2. Validasi bentuk JSON credential (**titik kegagalan**: format invalid → `ValidationException` "Invalid credential format").
   3. `VerifyPasskey` action dijalankan dalam DB transaction:
      - Cari passkey by `credential_id` (**titik kegagalan**: tidak ditemukan → "Passkey not recognized").
      - Verifikasi signature kriptografi via `WebAuthn::assertionValidator()` (**titik kegagalan kritis**: signature tidak valid — lihat catatan error handling di §4, exception ini TIDAK dibungkus rapi).
      - Update `sign_count` dan `last_used_at`.
   4. Cek `Passkeys::allowsLogin()` (**titik keputusan**: false → "Unable to sign in with this account").
   5. `$guard->login($passkey->user, $remember)` + `session()->regenerate()`.
   6. Balas JSON `{ redirect: '/' }` (atau target `intended()` sebelumnya).
5. Frontend `onSuccess` callback → `router.push('/dashboard')`.
6. Jika gagal di titik mana pun, hook mengembalikan pesan error string generik yang ditampilkan di halaman login — lihat gap di §4 soal granularitas error di sisi frontend.

---

## 3. Technical Flow → Function Mapping

| Step | Layer | Function/Method | File/Path | Input | Output | Error handling |
|---|---|---|---|---|---|---|
| 1 | Frontend (UI) | `handlePasskeyLogin` (onClick) | `frontend/app/login/page.tsx:54-57` | klik user | memanggil `ensureCsrfCookie()` lalu `verify()` | tidak ada, delegasi ke hook |
| 2 | Frontend (client) | `ensureCsrfCookie()` | `frontend/lib/api.ts:29-31` | — | GET `${API_URL}/sanctum/csrf-cookie`, `credentials: include` | tidak eksplisit di-catch, promise di-`await` langsung |
| 3 | Frontend (hook) | `usePasskeyVerify()` → `verify()` | `frontend/node_modules/@laravel/passkeys/dist/react.js:3-73` (wrapper) → `dist/passkeys-BQIvBaZd.js:156-174` (core) | `routes: loginRoutes`, `remember` | set `isLoading`, panggil `onSuccess`/`onError` | ya, lihat baris berikutnya |
| 3a | Frontend (client) | `isSupported()` check | `passkeys-BQIvBaZd.js` (dalam `verify()`) | — | boolean | throw `NotSupportedError` jika WebAuthn tidak didukung browser |
| 3b | Frontend (client) | GET options — fungsi internal `u()` | `passkeys-BQIvBaZd.js:74-83`, route dari `frontend/lib/passkeys.ts:19-22` (`loginRoutes.options` = `${API_URL}/passkeys/login/options`) | header `Accept: application/json` | JSON challenge options | non-ok response → `m()` (line 98-105) throw `Error` dari field `message` JSON |
| 3c | Browser API | `startAuthentication()` (dari `@simplewebauthn/browser`) → `navigator.credentials.get()` | `passkeys-BQIvBaZd.js` line 1 (import), dipanggil di `verify()` | `optionsJSON` | assertion credential | `NotAllowedError` (user cancel), `InvalidStateError`, dll — dinormalisasi oleh `c()` (lines 30-47) |
| 3d | Frontend (client) | POST submit — fungsi internal `l()` | `passkeys-BQIvBaZd.js:84-97`, route `loginRoutes.submit` = `${API_URL}/passkeys/login` | `{ credential, remember }`, header CSRF dari `T()` (lines 62-73, baca meta tag atau cookie `XSRF-TOKEN`) | JSON redirect target | sama seperti 3b |
| 4 | Backend (routing) | route `passkey.login-options` | `backend/vendor/laravel/passkeys/routes/routes.php:17-19` | — | — | middleware `guest:web` + `throttle:6,1` |
| 5 | Backend (controller) | `PasskeyLoginController::index()` | `backend/vendor/laravel/passkeys/src/Http/Controllers/PasskeyLoginController.php:27-38` | — | JSON `{ options }`, simpan opsi ke session key `passkey.verification_options` | via `GenerateVerificationOptions` action (tidak ditelusuri detail) |
| 6 | Backend (routing) | route `passkey.login` | `routes.php:21-23` | — | — | middleware `guest:web` + `throttle:6,1` |
| 7 | Backend (controller) | `PasskeyLoginController::store()` | `PasskeyLoginController.php:43-67` | `$request->credential()`, `$request->verificationOptions()` | `PasskeyLoginResponse` | lihat §4 |
| 8 | Backend (request validation) | `PasskeyVerificationRequest::verificationOptions()` | `backend/vendor/laravel/passkeys/src/Http/Requests/PasskeyVerificationRequest.php:89-93` | session key `passkey.verification_options` | opsi tersimpan | `ValidationException` "session expired" jika key hilang |
| 9 | Backend (request validation) | `PasskeyVerificationRequest::passedValidation()` | `PasskeyVerificationRequest.php:49-61` | JSON credential mentah | `WebAuthn::fromJson()` object | catch `Throwable` → `ValidationException` "Invalid credential format" |
| 10 | Backend (action) | `VerifyPasskey::__invoke()` | `backend/vendor/laravel/passkeys/src/Actions/VerifyPasskey.php:27-50` | credential, verification options | `Passkey` model | dibungkus `DB::transaction` |
| 10a | Backend (action) | `VerifyPasskey::getResponse()` | `VerifyPasskey.php:57-64` | assertion response | — | `InvalidPasskeyException` jika bukan `AuthenticatorAssertionResponse` |
| 10b | Backend (action, DB) | `VerifyPasskey::getPasskey()` | `VerifyPasskey.php:71-83` | `credential_id` (base64url dari `rawId`) | `Passkey` row (`lockForUpdate`) | `InvalidPasskeyException` "Passkey not recognized" jika tidak ditemukan |
| 10c | Backend (action, kripto) | `validate()` → `WebAuthn::assertionValidator()->check()` | `VerifyPasskey.php:106-123` | public key tersimpan, signature dari browser | boolean/void | **[GAP]** exception dari `web-auth/webauthn-lib` TIDAK di-catch/wrap — propagasi mentah, kemungkinan jadi 500 generik, bukan 422 rapi |
| 10d | Backend (action, DB) | `VerifyPasskey::updatePasskey()` | `VerifyPasskey.php:131-137` | `sign_count`, `last_used_at` | update row `passkeys` | — |
| 10e | Backend (event) | `PasskeyVerified::dispatch()` | `VerifyPasskey.php:44` | `$user`, `$passkey` | event | ditangkap `AuditLogServiceProvider.php:45-52` → log `auth.login.passkey` |
| 11 | Backend (controller) | `Passkeys::allowsLogin($request, $passkey)` | `PasskeyLoginController.php:58-60` | request, passkey | boolean | `InvalidPasskeyException` "Unable to sign in with this account" jika false |
| 12 | Backend (auth) | `$guard->login($passkey->user, $request->remember())` | `PasskeyLoginController.php:62` | user, remember flag | sesi aktif | guard resolusi dari `Auth::guard(config('passkeys.guard'))` = `web`; `RuntimeException` jika guard bukan `StatefulGuard` |
| 13 | Backend (session) | `$request->session()->regenerate()` | `PasskeyLoginController.php:64` | — | session ID baru | mencegah session fixation |
| 14 | Backend (response) | `PasskeyLoginResponse::toResponse()` | `backend/vendor/laravel/passkeys/src/Http/Responses/PasskeyLoginResponse.php:20-29` | request | JSON `{ redirect }` jika `wantsJson()` | `config('passkeys.redirect')` default `/` |
| 15 | Frontend (UI) | `onSuccess` callback | `frontend/app/login/page.tsx:19-26` | — | `router.push('/dashboard')` | — |

**Dependency eksternal:**
- `@simplewebauthn/browser` (npm) — implementasi `startAuthentication()`, dipanggil dari dalam `@laravel/passkeys`.
- `web-auth/webauthn-lib` (composer, transitive lewat `laravel/passkeys`) — verifikasi signature kriptografi sisi server (`WebAuthn::assertionValidator()`).
- Tidak ada queue/cron job yang terlibat di flow login ini (murni synchronous request/response).

---

## 4. Edge Cases & Failure Modes

| Kegagalan | Lokasi | Perilaku saat ini |
|---|---|---|
| Browser tidak dukung WebAuthn | frontend, `isSupported()` check | throw `NotSupportedError`, tidak sempat memanggil backend |
| User batalkan prompt OS/browser | browser API | `NotAllowedError` → dinormalisasi jadi `UserCancelledError` di client |
| Sesi verifikasi expired/hilang (jeda lama antara GET options dan POST submit) | `PasskeyVerificationRequest::verificationOptions()` | `ValidationException` "Passkey verification session expired. Please try again." — user harus ulang dari awal (fetch options baru) |
| `credential_id` tidak dikenal (device/browser lain, atau passkey sudah dihapus) | `VerifyPasskey::getPasskey()` | `InvalidPasskeyException` "Passkey not recognized. It may have been removed from your account." |
| Signature tidak valid / counter mismatch (indikasi cloning authenticator) | `WebAuthn::assertionValidator()->check()` | **[GAP — belum diverifikasi]** Tidak dibungkus try/catch di `VerifyPasskey`; exception dari `webauthn-lib` propagasi mentah ke default exception handler Laravel. Kemungkinan besar user melihat error generik (500) alih-alih pesan validasi yang jelas. Perlu dites langsung untuk memastikan status code dan pesan aktual yang diterima frontend. |
| Rate limit terlampaui | middleware `throttle:6,1` pada kedua route | HTTP 429 standar Laravel + header `Retry-After`; tidak ada handling custom |
| Partial failure di tengah `VerifyPasskey` (mis. update `sign_count` gagal) | `DB::transaction` di `VerifyPasskey::__invoke()` | Otomatis rollback oleh transaction Laravel — tidak ada state passkey yang ter-update jika step manapun di dalam action gagal |
| Race condition: dua request login paralel pakai passkey yang sama | `getPasskey()` memakai `lockForUpdate()` | Row lock DB mencegah race pada update `sign_count`/`last_used_at` secara konkuren |
| **[GAP]** Rate limiter bernama `passkeys` di `FortifyServiceProvider.php:48-54` (10/menit, keyed by credential ID + IP) tampaknya **tidak dipakai** — config route memakai literal `throttle:6,1`, bukan `throttle:passkeys`. Perlu konfirmasi apakah ini technical debt/bug atau memang disengaja. | `backend/app/Providers/FortifyServiceProvider.php` vs `backend/config/passkeys.php:102` | dead code kemungkinan besar |

**Rollback mechanism:** Ada, tapi hanya untuk kegagalan di dalam `VerifyPasskey` (DB transaction). Tidak ada rollback/kompensasi untuk kegagalan setelah `$guard->login()` dipanggil (mis. jika response gagal dikirim setelah sesi dibuat) — **[PERLU VERIFIKASI]**, tidak ditelusuri lebih lanjut di trace ini.

---

## 5. Dependencies & Risks

**Single point of failure:**
- `web-auth/webauthn-lib` (verifikasi signature) — jika library ini gagal/exception tidak tertangani rapi, seluruh flow login passkey gagal dengan pesan tidak jelas ke user (lihat gap di §4).
- Konfigurasi CORS/Sanctum cross-origin (`backend/config/cors.php`, `backend/config/sanctum.php`, `SANCTUM_STATEFUL_DOMAINS`) — README mencatat sebagian besar bug historis proyek ini berakar dari sini; salah konfigurasi domain/origin akan mematahkan seluruh flow secara silent (cookie tidak terkirim, bukan error yang jelas).

**Test coverage:**
- **Tidak ada automated test** (unit/feature/e2e) untuk flow login passkey ini di `backend/tests/` maupun `frontend/`, per pengecekan saat ini. Ini risiko signifikan mengingat kompleksitas cross-origin cookie/CSRF yang disebutkan README rawan regresi diam-diam.

**Technical debt relevan:**
- Error handling sisi backend tidak konsisten: sebagian kegagalan (`InvalidPasskeyException`, `ValidationException`) menghasilkan 422 rapi dengan pesan jelas, sementara kegagalan verifikasi signature kemungkinan menghasilkan 500 generik tanpa pesan yang berguna bagi user maupun untuk debugging.
- Rate limiter kustom `passkeys` di `FortifyServiceProvider` tampak tidak terpakai (lihat gap di §4) — berpotensi membingungkan pembaca kode yang mengira limiter ini aktif.
- Frontend tidak membedakan jenis error dari backend secara granular — semua error server-side jatuh ke branch generik (`c()` di `passkeys-BQIvBaZd.js` hanya memetakan `DOMException` browser-native, bukan pesan JSON dari backend), sehingga user melihat pesan mentah tanpa styling/kategori UX yang berbeda (mis. "session expired" vs "signature invalid" tampil sama saja di UI).

---

## Catatan metodologi

Dokumen ini disusun dari pembacaan langsung kode di repo (frontend + backend + `vendor/laravel/passkeys`), bukan asumsi dari dokumentasi umum WebAuthn atau paket. Bagian yang ditandai **[GAP]** atau **[PERLU VERIFIKASI]** butuh pengujian manual/log nyata untuk dipastikan, terutama:
1. Response HTTP aktual (status code + body) saat signature verification gagal.
2. Apakah rate limiter `passkeys` di Fortify benar-benar dead code atau dipakai di tempat lain yang belum tercakup grep ini.
3. Perilaku sistem jika `$guard->login()` sukses tapi response gagal terkirim ke client.
