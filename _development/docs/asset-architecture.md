# VATRA — робоча структура та збірка

Сторінки `*.html`, `sw.js` та `assets/` зберігаються в корені — ці адреси потрібні сайту GitHub Pages. Розробницькі файли відокремлені в `_development/`.

```text
VATRA/
├── 404.html, offline.html, maintenance.html, sw.js
├── assets/
│   ├── js/                JavaScript сайту
│   ├── css/               Стилі сторінок
│   ├── i18n/              Переклади
│   ├── logo/, vatryk/     Графіка
│   └── fonts/             Шрифти
├── _development/
│   ├── tests/smoke/       Функціональні перевірки
│   ├── tests/audit/       Аудити CSS, SEO, перекладів, продуктивності
│   ├── tools/             Збірка і контроль версій JS/CSS
│   ├── supabase/          SQL-міграції, функції, операції
│   ├── docs/              Технічні рішення та обмеження
│   └── email-templates/   Шаблони листів Supabase
└── .github/workflows/     Автоматичні перевірки до релізу
```

## Правила

- Не створювати повторних HTML, JS або CSS під іменами `v2`, `final` тощо.
- Поведінка сторінок — в `assets/js/`, стилі — в `assets/css/`; спільний код не дублювати.
- Тести, SQL та пояснення не завантажуються браузером як частина UI.
- Історичні міграції не видаляти зі сховища до надійного резервного копіювання й завершення розробки.
- Продовжувати працювати з `_development/` до релізу; після видалення цієї папки CI автоматично пропускає службові тести; workflow можна прибрати окремо.

## Команди з кореня

```bash
node _development/tools/revision-assets.mjs
npm install --no-save --no-package-lock esbuild@0.28.2
python3 -m pip install fonttools==4.63.0 brotli==1.2.0
node _development/tools/build-static.mjs
```

Збірка `dist/` містить тільки публічні файли сайту: HTML, `assets/`, `sw.js` та необхідні маніфести. `_development/` і `.github/` до `dist/` не потрапляють. Перед зміною способу публікації GitHub Pages необхідна окрема перевірка.

`_development/supabase/` — лише вихідні файли, не сама база даних. Видалення папки з GitHub не видаляє вже застосовані SQL-міграції, базу та розгорнуті Edge Functions у Supabase.



## Section directories

Each runtime and stylesheet has one canonical path. Shared resources remain in `shared/`; loading order, lazy loaders and fingerprints are independent of directory organization. The `feed/` stylesheet still contains shared member-shell styles and must remain available to its existing consumers. The settings and VATRA ID controllers remain shared within `settings/` until a separately tested decomposition.

| Directory under `assets/` | Files |
|---|---|
| `css/albums/` | `photo-albums.css` |
| `css/clips/` | `clips.css` |
| `css/communities/` | `communities.css` |
| `css/create-account/` | `create-account.css` |
| `css/errors/` | `maintenance.css`, `not-found.css`, `offline.css` |
| `css/feed/` | `feed.css` |
| `css/friends/` | `friends.css` |
| `css/gifts/` | `gifts.css` |
| `css/legal/` | `legal.css` |
| `css/log-in/` | `log-in.css` |
| `css/marketplace/` | `marketplace.css` |
| `css/media/` | `vatra-player.css` |
| `css/onboarding/` | `onboarding.css` |
| `css/posts/` | `article.css`, `post-composer.css` |
| `css/profile/` | `profile.css` |
| `css/recovery/` | `recovery.css` |
| `css/settings/` | `settings.css` |
| `css/shared/` | `base.css`, `core.css`, `external-links.css`, `form-select.css`, `guest-view.css` |
| `css/stories/` | `story-editor.css`, `story-viewer.css` |
| `css/verify/` | `verify.css` |
| `js/albums/` | `photo-albums.js` |
| `js/clips/` | `clip-composer.js`, `clips.js` |
| `js/communities/` | `club.js`, `communities.js`, `community-core.js` |
| `js/create-account/` | `create-account.js` |
| `js/errors/` | `maintenance.js`, `not-found.js`, `offline.js` |
| `js/feed/` | `feed.js` |
| `js/friends/` | `friends.js` |
| `js/gifts/` | `gift-catalog.js`, `gift-viewer.js`, `gifts.js` |
| `js/legal/` | `legal-navigation.js` |
| `js/log-in/` | `hero.js`, `log-in.js` |
| `js/marketplace/` | `marketplace-editor.js`, `marketplace.js` |
| `js/media/` | `vatra-player.js` |
| `js/notifications/` | `notifications.js` |
| `js/onboarding/` | `onboarding.js` |
| `js/posts/` | `article-model.js`, `article-persistence.js`, `article-ui.js`, `comment-picker.js`, `post-composer-ui.js`, `post-interactions.js`, `post-media.js` |
| `js/profile/` | `profile-avatar-comment-row.js`, `profile-avatar-editor.js`, `profile-cover-editor.js`, `profile-cover-viewer.js`, `profile-gallery.js`, `profile.js` |
| `js/recovery/` | `recovery.js` |
| `js/settings/` | `settings.js` |
| `js/shared/` | `account-guard.js`, `ads.js`, `auth-core.js`, `avatar.js`, `captcha.js`, `core.js`, `external-links.js`, `feature-loader.js`, `form-select.js`, `guest-view.js`, `host.js`, `lang.js`, `network.js`, `presence.js`, `public-name-cache.js`, `scroll-rail.js`, `social-shell.js`, `toast.js`, `verified.js` |
| `js/stories/` | `story-editor.js`, `story-reactions.js`, `story-view-progress.js`, `story-views.js` |
| `js/verify/` | `verify.js` |

The directory inventory does not imply that every module is loaded on every route. Do not copy modules between feature folders.

## Startup performance measurements

`build-summary.json` includes `routePayloads` for every public HTML page: raw and estimated gzip sizes of the HTML and its distinct direct local JS/CSS references in the minified build. The report does not measure network timings, external resources, lazy assets, or cache hits. Use it to compare startup payload changes before adopting module bundles or preloads; do not interpret these estimates as actual transferred bytes. The profile language catalog is initialized on first use by the profile editor and reused during the page lifetime, rather than built during ordinary profile startup.

## Onest production font

The release build converts the existing licensed variable TTF to lossless WOFF2 without subsetting, verifies glyphs, cmap, metrics and variation axes, rewrites font preload, CSS and service-worker references in `dist/`, and keeps the original OFL license. Only WOFF2 ships in `dist/`; source files keep the original TTF until a separately verified deployment migration. Set `PYTHON` to the Python executable if `python3` is unavailable. `build-summary.json` reports font bytes saved separately from JS/CSS.

## Section design tokens

The shared `core.css` declares the semantic section palette on `body.vatra-section-page`. Marketplace and Clips use the same seven color tokens for borders, soft and selected backgrounds, and action/info/error/link text. Their initial values are identical to the previous literals. Keep page-specific selectors and intentional distinct colors; use shared tokens only where the semantic role matches. The cascade audit checks the definitions and migrated consumers.

## Production architecture policy

VATRA is designed for production scalability and security independently of subscription tier. The current free development environment is not an architectural limit. Preserve RLS, authorization, data isolation, bounded request concurrency and resilient failure handling at every scale. Enable infrastructure capabilities based on verified operational readiness, measured load and security requirements; do not introduce temporary tier-specific workarounds or remove product features to fit development quotas. A later subscription upgrade must not itself require rewriting application logic; infrastructure sizing and deployment configuration remain separate concerns.

The shared photo editor is loaded on demand from the profile avatar viewer. It renders bounded-size previews locally, exports at original pixel dimensions, and passes edited output to the existing avatar crop workflow while keeping the untouched original. This first integration creates a new profile photo rather than modifying historical photo records. Album, post, cover and article integrations remain separate work. No stickers or automatic beautification.

The shared lazy feature loader bounds both stylesheet and script waits at 15 seconds, removes unsuccessful elements, releases event handlers and timers, and allows retry without duplicating successful dependency downloads. This is a failure-recovery bound, not a measured speed improvement.

Shared avatar story indicators cover friends, profile friend cards, notifications, post comments and authenticated header/account-panel avatars. They wait for an authenticated session before reading author ID and expiration through existing RLS, use bounded 32-author batches, a 30-second refresh window and shared expiry scheduling. Detached nodes are pruned; hidden pages do not launch subsequent batches. Existing feed and profile story viewers retain their own navigation. No new production database policy or Redis cache is introduced.


Public-name lookup retains its existing per-client cache, 48-ID batch size and RLS-scoped fallback. At most three batches are dispatched concurrently per current session generation; waiting batches are discarded on account change. Already-started old-session requests may finish but cannot populate the new cache. This is a concurrency bound, not a measured production speedup.

The article model is staged and not loaded by any public page until the database access contract and article routes are integrated. It contains no network requests or HTML execution. The proposed article limit is 200,000 Unicode code points; server-side enforcement is still required.

Staged article UI uses an injected authenticated persistence adapter, text-only rendering, eight localized label sets, deferred comment mounting and a dedicated stylesheet. No production route is enabled until the full storage, draft, media and interaction contracts are implemented and reviewed.

Staged article persistence uses an authenticated client and owner-scoped queries, bounded metadata-only draft listing (30 default, 50 maximum), serialized writes, server-maintained draft revisions and conditional updates. Publishing checks the saved revision inside the locked transaction. A real public route and production migration remain gated; the adapter contract is tested with an isolated client double, and SQL authorization/revisions are tested on disposable PostgreSQL.

The staged article workspace reuses the existing editor, persistence adapter and stylesheet. Draft list pages contain at most 30 metadata records; the selected draft alone loads full text. Leaving a modified editor or a converted post requires successful save; failed saves retain the current editor. The workspace is not yet attached to a production route.
