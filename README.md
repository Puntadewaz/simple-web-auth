# Passkey Authentication — Riset Imigrasi

Implementasi login passwordless menggunakan **passkey (WebAuthn)** sebagai alternatif setara dari login password biasa, di atas Laravel Fortify + Sanctum + `laravel/passkeys` (backend) dan Next.js App Router (frontend).

Frontend dan backend sengaja dijalankan di **origin terpisah** (`localhost:3000` vs `localhost:8000`) untuk meniru kondisi produksi (app.domain.com vs api.domain.com). Ini berdampak besar ke cookie, CORS, dan CSRF — sebagian besar catatan di dokumen ini berkutat di area tersebut.

## Daftar isi

- [Arsitektur](#arsitektur)
- [Instalasi backend](#instalasi-backend)
- [Instalasi frontend](#instalasi-frontend)
- [Konfigurasi environment](#konfigurasi-environment)
- [Alur implementasi](#alur-implementasi)
- [Masalah & perbaikan](#masalah--perbaikan)
- [Setting browser & OS untuk testing](#setting-browser--os-untuk-testing)
- [Cara testing end-to-end](#cara-testing-end-to-end)
- [Kebijakan satu passkey per akun](#kebijakan-satu-passkey-per-akun)
- [Verifikasi passkey di database](#verifikasi-passkey-di-database)
- [Status & langkah lanjut](#status--langkah-lanjut)

## Arsitektur

| Komponen | Peran | Lokasi |
|---|---|---|
| Next.js App Router | UI login/dashboard, fetch API dengan `credentials: include` | `frontend/app/` |
| `@laravel/passkeys/react` | Hook `usePasskeyRegister` / `usePasskeyVerify` — bungkus WebAuthn browser API | `frontend/lib/passkeys.ts` |
| Server Component fetch | Render halaman terproteksi (dashboard) di server, forward cookie manual | `frontend/lib/server-api.ts` |
| Laravel Fortify | Login/logout password, two-factor pipeline | `backend/app/Providers/FortifyServiceProvider.php` |
| Laravel Sanctum | Sesi cookie stateful untuk SPA cross-origin, CSRF via XSRF-TOKEN | `backend/config/sanctum.php` |
| `laravel/passkeys` | Endpoint register/verify passkey, relying party config | `backend/config/passkeys.php` |

> Karena frontend dan backend beda origin, autentikasi **tidak bisa** mengandalkan cookie session begitu saja — perlu CORS yang benar, domain cookie yang tepat, dan header Referer/Origin yang dikenali Sanctum. Hampir semua bug di bagian [Masalah & perbaikan](#masalah--perbaikan) berakar dari sini.

## Instalasi backend

Laravel + Fortify + Sanctum + `laravel/passkeys`.

1. Install dependency inti:

   ```bash
   composer require laravel/fortify laravel/sanctum laravel/passkeys
   ```

2. Publish konfigurasi Fortify dan Sanctum seperti biasa, lalu **wajib publish juga konfigurasi passkeys** — paket ini menyediakan default config, tapi tidak otomatis ter-publish ke `config/passkeys.php` proyek. Tanpa file ini, variabel `PASSKEYS_*` di `.env` diam-diam diabaikan (lihat [Bug 1](#bug-1--passkey-ditolak-origin-browser-tidak-dikenali)).

   ```bash
   php artisan vendor:publish --tag=passkeys-config
   ```

3. Daftarkan action Fortify di `app/Providers/FortifyServiceProvider.php` (create user, update password, dst) dan rate limiter untuk `login`, `two-factor`, dan `passkeys`.

4. Pastikan `bootstrap/app.php` memanggil `$middleware->statefulApi()` agar route di grup `api` ikut memakai sesi cookie Sanctum, bukan hanya token.

## Instalasi frontend

Next.js + client library resmi Laravel.

1. Install client library:

   ```bash
   npm install @laravel/passkeys
   ```

2. Konfigurasi ulang `routes` secara eksplisit ke URL absolut backend — library ini secara default fetch ke path relatif, yang hanya aman kalau frontend dan API satu origin. Karena di sini beda origin, semua `routes` di-override (lihat `frontend/lib/passkeys.ts`).

3. Buat wrapper `apiFetch` (client) dan `serverApiFetch` (server component) yang konsisten menyertakan `credentials: 'include'`, header `Accept: application/json`, dan token CSRF dari cookie `XSRF-TOKEN` untuk request non-GET.

## Konfigurasi environment

Nilai yang sudah terverifikasi bekerja untuk setup dev cross-port di satu host (`localhost`).

**`backend/.env`**

```env
APP_URL=http://localhost:8000
FRONTEND_URL=http://localhost:3000

SESSION_DRIVER=database
SESSION_DOMAIN=localhost
SESSION_SECURE_COOKIE=false
SESSION_SAME_SITE=lax
SESSION_HTTP_ONLY=true
SESSION_PATH=/

SANCTUM_STATEFUL_DOMAINS=localhost:3000
CORS_ALLOWED_ORIGINS=http://localhost:3000

PASSKEYS_RELYING_PARTY_ID=localhost
PASSKEYS_ALLOWED_ORIGINS=http://localhost:3000
```

**`frontend/.env.local`**

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

> **Catatan.** `SESSION_DOMAIN=localhost` (tanpa port) sengaja dipakai karena cookie browser **tidak membedakan port** — cookie yang di-set backend (`:8000`) tetap terkirim ke frontend (`:3000`) selama domain host-nya sama-sama `localhost`. Jangan tulis `localhost:8000` di sini, itu bukan format domain cookie yang valid.

> **Jangan pernah** set `SESSION_HTTP_ONLY=false` secara permanen. Ini sempat dipakai sebagai tes diagnostik sementara saat debugging (lihat [Bug 3](#bug-3--login-sukses-tapi-dashboard-selalu-lempar-balik-ke-login)) dan sudah dikembalikan ke `true` — HttpOnly wajib aktif di semua environment supaya session cookie tidak bisa dicuri lewat XSS.

## Alur implementasi

### Registrasi passkey (menambah passkey baru)

1. User harus login dulu dan **konfirmasi ulang password** (middleware `password.confirm` dari Fortify) — standar keamanan sebelum menambah credential baru ke akun.
2. Frontend memanggil `ensureCsrfCookie()` lalu hook `usePasskeyRegister` mengambil *challenge options* dari `GET /user/passkeys/options`.
3. Browser menjalankan `navigator.credentials.create()` lewat WebAuthn — di titik ini OS/browser menampilkan prompt verifikasi (fingerprint, PIN, password device, atau security key eksternal).
4. Hasilnya dikirim ke `POST /user/passkeys` untuk disimpan.

### Login dengan passkey

1. `usePasskeyVerify` mengambil challenge dari `GET /passkeys/login/options`.
2. Browser menjalankan `navigator.credentials.get()`.
3. Hasil verifikasi dikirim ke `POST /passkeys/login` — kalau valid, Laravel memanggil `$guard->login()` dan meregenerasi sesi, persis seperti login password biasa.
4. Frontend redirect ke `/dashboard` setelah `onSuccess`.

## Masalah & perbaikan

Log kronologis dari sesi debugging — referensi kalau masalah serupa muncul lagi.

### Bug 1 — Passkey ditolak: origin browser tidak dikenali

**Status:** ✅ Sudah diperbaiki

**Gejala.** Proses passkey (register/login) gagal secara diam-diam di level WebAuthn, terlihat seperti "tidak ada respons".

**Akar masalah.** `config/passkeys.php` tidak pernah di-publish ke proyek, jadi Laravel memakai default paket: `relying_party_id` dan `allowed_origins` diturunkan dari `config('app.url')` (backend, `localhost:8000`) — bukan dari env `PASSKEYS_RELYING_PARTY_ID`/`PASSKEYS_ALLOWED_ORIGINS` yang sudah benar di `.env`. Browser melakukan ceremony dari origin frontend (`localhost:3000`), yang tidak ada di whitelist backend.

**Perbaikan.** Publish `config/passkeys.php` dan ubah agar membaca dari env:

```php
'relying_party_id' => env('PASSKEYS_RELYING_PARTY_ID', parse_url(config('app.url'), PHP_URL_HOST)),
'allowed_origins'  => array_filter(explode(',', env('PASSKEYS_ALLOWED_ORIGINS', config('app.url')))),
```

### Bug 2 — CORS "Missing Allow Origin" ke `http://localhost:8000/`

**Status:** ✅ Sudah dipahami

**Gejala.** Setelah login, muncul error *Cross-Origin Request Blocked* ke path root backend (`/`), padahal tidak ada kode yang secara eksplisit fetch ke path itu.

**Akar masalah.** Laravel/Fortify membalas dengan `redirect()->intended($default)` setiap kali `$request->wantsJson()` bernilai `false`. Method `intended()` memakai URL yang tersimpan di session key `url.intended` kalau ada — dan key itu sempat ter-set ke `/` dari percobaan manual sebelumnya (mengakses backend langsung, guest-redirect, dst). Karena `/` tidak terdaftar di `cors.php` → `paths`, request follow-redirect ini diblokir CORS.

**Perbaikan.** Bukan bug permanen — `session()->pull('url.intended')` otomatis menghapus key itu setelah sekali dipakai, jadi percobaan login berikutnya normal kembali. Yang membuatnya terasa berulang adalah **state sesi lama yang menumpuk** dari banyak percobaan manual.

> **Pelajaran.** Kalau CORS ke path aneh muncul saat debugging, clear cookies dulu sebelum curiga ke kode.

### Bug 3 — Login sukses tapi dashboard selalu lempar balik ke `/login`

**Status:** ⚠️ Perlu verifikasi ulang

**Gejala.** `POST /login` berhasil (200, session cookie ter-`Set-Cookie` dengan benar), `router.push('/dashboard')` jalan, tapi halaman langsung kembali ke `/login`.

**Akar masalah.** `Dashboard` adalah Server Component yang memanggil `getServerUser()` → `serverApiFetch('/api/user')`, meneruskan cookie secara manual (server Next.js tidak otomatis mewarisi cookie jar browser). Sanctum punya middleware `EnsureFrontendRequestsAreStateful` yang **hanya mempercayai session cookie kalau request membawa header `Referer` atau `Origin`** yang cocok dengan `SANCTUM_STATEFUL_DOMAINS`. `fetch()` Node.js (dipakai di server component) **tidak pernah** menyertakan header itu secara otomatis — berbeda dari `fetch` di browser. Akibatnya Sanctum menganggap request bukan dari frontend, jatuh ke autentikasi token, gagal → 401 → `redirect('/login')`.

**Perbaikan.** `frontend/lib/server-api.ts`:

```ts
const incoming = await nextHeaders();
const host = incoming.get('host');
if (host) {
  headers.set('Referer', `${incoming.get('x-forwarded-proto') ?? 'http'}://${host}/`);
}
```

> **Belum final.** **Langkah lanjut wajib:** ulangi login password dari kondisi bersih (clear cookies, restart kedua server) dan konfirmasi dashboard benar-benar tampil tanpa bounce.

## Setting browser & OS untuk testing

Windows dan macOS punya platform authenticator bawaan (Windows Hello, Touch ID) yang otomatis menampilkan prompt sesuai metode verifikasi yang tersedia di device (fingerprint, face, PIN, atau password) — tidak perlu setup tambahan.

Untuk development/testing tanpa perlu menyentuh perangkat fisik sama sekali, browser Chromium (Chrome/Brave/Edge) menyediakan **Virtual Authenticator** lewat DevTools:

1. Buka halaman aplikasi, buka DevTools (F12).
2. Klik menu titik-tiga DevTools → **More tools** → **WebAuthn**.
3. Centang **"Enable virtual authenticator environment"**.
4. Klik **Add**: Protocol `ctap2`, Transport `internal`, centang *Supports resident keys* dan *Supports user verification*.
5. Jalankan flow register/login passkey seperti biasa — ceremony akan otomatis "berhasil" tanpa prompt fisik.

## Kebijakan satu passkey per akun

Keputusan produk: setiap akun hanya boleh punya satu passkey aktif, terkunci ke satu device fisik. Ganti device wajib lewat reset eksplisit, bukan otomatis timpa.

> WebAuthn sendiri tidak tahu konsep "jumlah device per akun" — itu murni aturan aplikasi. Kalau hanya dicegah di frontend (misal sembunyikan tombol create), siapa pun yang memanggil endpoint API langsung tetap bisa daftar passkey kedua. Makanya pembatasan ini ditanam di server, bukan cuma UI.

### Implementasi backend

`backend/app/Actions/Passkeys/EnforceSinglePasskeyStore.php`:

```php
class EnforceSinglePasskeyStore extends StorePasskey
{
    public function __invoke(Authenticatable $user, string $name, ...): Passkey
    {
        if ($user->passkeys()->exists()) {
            throw InvalidPasskeyException::make(
                'This account already has a passkey. Reset it before registering a new device.'
            );
        }

        return parent::__invoke($user, $name, $credential, $options);
    }
}
```

Di-bind menggantikan action bawaan package lewat `AppServiceProvider::register()`:

```php
$this->app->bind(StorePasskey::class, EnforceSinglePasskeyStore::class);
```

— sehingga tidak perlu mengubah kode vendor sama sekali.

Endpoint baru `GET /user/passkeys` (`backend/routes/web.php`) ditambahkan karena package tidak menyediakan endpoint listing — frontend butuh ini untuk tahu status "sudah punya passkey atau belum" sebelum menampilkan UI yang sesuai.

### Alur reset (ganti device)

1. User membuka `/security/passkeys` saat sudah punya passkey → halaman otomatis menampilkan info device terdaftar + tombol **Reset passkey** (bukan form create).
2. Klik Reset → wajib reconfirm password (memakai endpoint `/user/confirm-password` yang sama seperti alur registrasi pertama).
3. Setelah confirm, frontend memanggil `DELETE /user/passkeys/{id}` — route ini sudah dilindungi `password.confirm` middleware oleh package secara default.
4. Passkey lama terhapus dari database, halaman kembali ke form **Create passkey** untuk device baru.

> **Belum diverifikasi.** Fitur ini baru diimplementasikan, belum sempat dites end-to-end. Skenario yang perlu dicoba: (1) halaman langsung tampil "Your passkey" saat sudah ada satu, (2) reset berhasil menghapus dari DB, (3) create kedua tanpa reset ditolak backend dengan pesan error yang jelas.

## Verifikasi passkey di database

Cara membuktikan passkey tersimpan benar dan benar-benar terhubung ke user yang tepat — bukan cuma asumsi dari tampilan UI.

### Struktur tabel `passkeys`

| Kolom | Isi |
|---|---|
| `user_id` | Foreign key ke tabel `users` |
| `credential_id` | ID unik hasil WebAuthn, dipakai untuk mencari passkey saat login |
| `credential` | JSON berisi public key + sign counter |
| `last_used_at` | `NULL` sampai passkey pernah dipakai login sekali |

### Query cek kepemilikan

```bash
sqlite3 backend/database/database.sqlite \
  "SELECT p.id, p.name, u.email, p.credential_id, p.last_used_at
   FROM passkeys p JOIN users u ON u.id = p.user_id;"
```

`last_used_at` yang terisi timestamp setelah percobaan login adalah bukti paling kuat: itu artinya backend benar-benar berhasil memverifikasi signature kriptografi, bukan cuma UI yang terlihat sukses.

### Bagaimana backend membuktikan kecocokan user ↔ passkey

Bukan sekadar lookup baris di tabel. Empat lapis di action `VerifyPasskey`:

1. **Cari by `credential_id`** — bukan email/username, browser hanya kirim ID credential hasil WebAuthn.
2. **Cocokkan `user_id`** (kalau konteksnya re-auth spesifik user).
3. **Verifikasi signature kriptografi** — bukti nyata: signature yang dikirim browser harus valid terhadap public key tersimpan, dan hanya bisa dihasilkan dari private key yang tidak pernah meninggalkan device. Ini yang benar-benar membuktikan kepemilikan, bukan lapis 1–2.
4. **Update `sign_count`** — deteksi authenticator kloningan di percobaan berikutnya.

## Status & langkah lanjut

**Selesai**
- Konfigurasi relying party/origin passkey (Bug 1)
- Pemahaman penyebab CORS root (Bug 2)
- Pembuatan passkey pertama lewat DevTools Virtual Authenticator di Brave
- Implementasi kebijakan satu-passkey-per-akun (backend + UI reset)

---