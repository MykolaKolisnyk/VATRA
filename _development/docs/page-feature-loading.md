# VATRA: завантаження функцій за потреби (2026-11-22)

## Контракт сторінок

`profile.html` і `feed.html` містять основні для маршруту JS/CSS та невеликий
`assets/js/shared/feature-loader.js`. На старті **не** завантажують редактор історій,
додатковий інтерфейс редактора публікації або його стилі. Профіль також не
завантажує код/стилі альбомів, доки користувач не відкриє вкладку.

- `story` → `story-editor.css` → `story-editor.js`, після кнопки «Створити історію»
- `composer` → `post-composer.css` → `post-composer-ui.js`, після відкриття редактора допису
- `albums` → `photo-albums.css` → `photo-albums.js`, після вкладки «Фотографії»
- `profile-gallery` → `profile-gallery.js` (без окремого CSS), лише після
  переходу до вкладок «Фотографії», «Відео» або «Кліпи»
- `avatar-comment-row` → `profile-avatar-comment-row.js` (без окремого CSS),
  лише коли перегляд аватара отримав коментарі для відображення.
  Побудова карток, вподобання і видалення власних коментарів винесені
  без зміни RPC, RLS та перевірки `author_id`. Якщо коментарів немає,
  модуль взагалі не завантажується.
- `avatar-editor` → `profile-avatar-editor.js` (без окремого CSS), лише після
  вибору нового зображення аватара. Перегляд фото, коментарі, лайки,
  видалення/відновлення й обмеження доступу залишаються в основному профілі.
- `cover-viewer` → `profile-cover-viewer.js` (без окремого CSS), лише після
  відкриття поточної обкладинки. Профіль продовжує відображати мініатюру
  без окремого переглядача; анімація, оригінал і кнопка закриття всередині модуля.
- `cover-editor` → `profile-cover-editor.js` (без окремого CSS), після вибору
  файлу нової обкладинки профілю. Перегляд наявної обкладинки не залежить
  від цього модуля, оскільки потрібний лише власнику для кадрування.
- `gift` → `gifts.css` → `gift-viewer.js`, лише після натискання на подарунок.
  Каталог `gift-catalog.js` залишається на початковому маршруті; на `gifts.html`
  CSS вже підключений для карток і не запитується вдруге
- Запит `?album=<uuid>&photo=<uuid>` на профілі одразу підключає альбоми, з
  перевіркою доступу у Supabase RLS, без копіювання приватних даних у кеш.

Спільний завантажувач підтримує функції без окремого CSS та запам'ятовує Promise для кожної функції, щоб дві
одночасні дії не завантажували однаковий JS/CSS вдруге; чекає на готовність
CSS перед запуском JS; після мережевої помилки дозволяє повторити дію.
Додавання нової функції до loader не означає її автоматичне завантаження.

## Межі поточної оптимізації

- Повноекранний переглядач подарунків і галерею профілю винесено в окремі
  модулі. Початковий профіль зберігає лише компактний каталог подарунків та
  обробники відкриття медіавкладок; перевірка доступу `locked` залишається
  в основному коді до ініціалізації галереї.
- Картки коментарів переглядача аватара винесені окремо:
  `profile.js` зберігає отримання коментарів, лічильник лайків,
  порядок і кеш сторінок та перевірку застарілих відповідей.
  UI-картки підвантажуються лише якщо RPC повернув непорожній список;
  на кожному повторному відкритті використовується той самий модуль.
- Повноекранний переглядач обкладинки відокремлено від аватара й
  початкового `profile.js`. Перший клік завантажує окремий модуль і
  запускає ту саму анімацію обкладинки; повторний клік використовує
  готовий модуль, а приватність перевіряє основний профіль.
- Редактор аватара відокремлено від початкового `profile.js`.
  Перший вибір файлу ініціалізує модуль один раз; при наступних відкриттях
  він повторно використовується. Під час завантаження одного редактора
  інший не відкривається; правила завантаження 30 МБ, публікації
  допису/історії за бажанням користувача та історія фото не змінені.
- Редактор обкладинки відокремлено від початкового `profile.js`.
  Вибір зображення викликає спільний завантажувач, після чого редактор
  ініціалізується один раз; статуси зайнятості запобігають одночасному
  кадруванню аватара й обкладинки. Обрізання та збереження не змінені.
- `post-media.js`, `post-interactions.js` та `profile.js` поки залишені
  як залежності основних сторінок. Подальше дроблення можливе після
  аудиту ініціалізації, підписок і підписаних медіапосилань.
- Основні CSS сторінки залишаються в HTML, щоб не спричинити стрибки
  верстки (FOUC). CSS модальних редакторів підключається **до** їх відкриття.
- При зміні fingerprints оновлювати шляхи у `feature-loader.js` та його
  `?rev=` в HTML, щоб уникати застарілих файлів у кеші браузера.

Тести: `feature-loader-smoke.mjs`, `photo-albums-smoke.mjs`,
`media-viewer-layout-smoke.mjs`, аудит `check-layout.mjs` та Playwright у GitHub Actions. Жодних змін Supabase,
Redis Secrets, даних користувачів або RLS для цієї оптимізації не потрібно.

## Live story viewer

The view counter, playback progress and reactions runtimes are loaded in parallel by `VATRA_FEATURES.loadStoryViewer()` only when a live story is opened on Feed or Profile (including direct story links). The existing viewer CSS stays eager to preserve the layout; navigation reuses the cached modules. A failed first load can be retried. Stale tile requests, superseded openings and sign-out must not open an outdated story.

## Generated route asset map

`build-summary.json` now contains `assetMap.routes` (ordered direct local JS/CSS references for each HTML page), `assetMap.consumers` (reverse index of pages referencing each canonical asset) and counts. The structure audit and build share the same extractor, including `/VATRA/` absolute paths. Missing or repeated direct local references fail the build. Assets with no direct consumer can be lazy or loaded dynamically; never delete them solely because this list is empty. This development report is not shipped into the public `dist/` directory and adds no browser requests. It is not a complete runtime dependency graph, and does not yet replace the HTML tags.

## Public-name request batching

Public-name reads from independent callers are collected within the same microtask window and issued in batches of at most 48 unique IDs per client. Existing 90-second positive TTL, 15-second negative TTL, LRU cap of 256 and viewer-bound tab cache remain unchanged. Sign-out and viewer changes reject queued/in-flight callers immediately and suppress stale Edge fallback queries. No change to RLS, schema, Redis enablement or server permissions. This optimizes concurrent requests, not sequential requests separated by network waits.

## Avatar path batching

The existing avatar path cache merges independent callers within one microtask, with at most 100 unique IDs per PostgREST request. Keep the 15-second positive and 5-second missing TTLs, 256-entry LRU, path ownership-prefix validation and per-client session isolation. Invalidating an avatar resolves its older pending caller without stale data; session changes reject queued and pending reads. No schema or policy changes. Account-state caching remains separate because its data and failure semantics differ.

## Comment metadata and gift style revisions

Comment and reply metadata (author details, viewer likes, and root reply counts) is requested in parallel after the authorized page result. Check the existing comment-cache viewer generation before rendering and before deep-link follow-up actions. Do not change RLS or query scope. Gift styles use the same content revision in the collection route and lazy feature loader so one stylesheet is reused and production revisions stay synchronized.

Presence heartbeat timers now suspend when the browser reports offline, in addition to hidden-page and BFCache suspension. Reconnection uses existing single-flight, cross-tab lock and retry throttling. A request already in flight is still governed by its existing timeout and session checks; offline status is a browser hint, not proof of network reachability.

Lazy feature prerequisites now load concurrently with the feature's own stylesheet when independent. The feature script still waits for both its stylesheet and all dependency initialization to complete. This reduces sequential network waiting without changing CSS cascade order: the feature stylesheet is appended first, as before.

Lazy stylesheet requests share a URL-keyed pending Promise, not merely a matching link element. A dependency retry must still wait for outstanding CSS. Existing loaded styles are reused; existing unfinished styles are observed. A 15-second CSS deadline removes failed links so the next explicit feature action can retry. The gift card hover translation is disabled only for reduced-motion preferences; the ordinary design is unchanged.

Account-state reads coalesce concurrent calls for a normalized account ID. Transient read failures remain retryable on the next explicit session check, while a completed response preserves existing UI behavior. Sign-out or a changed context invalidates unfinished checks. This client-side guard supplements, but does not replace, server authorization.

## Service notice lifecycle

Service notices accept only explicitly declared codes. Detached or superseded dialog actions are ignored; a late retry failure cannot recreate a notice after a newer dialog has been shown. Current retry failures still surface, and ordinary network errors cannot displace a locked notice. Shared notice styles use safe vertical alignment when supported to keep overflowing content reachable on short viewports. This is client UI hardening, not a replacement for server authorization.

## Public static cache boundaries

The worker caches only the known static asset categories and explicit offline-shell paths. Authenticated header requests, byte-range requests, no-store requests and arbitrary query parameters bypass runtime caching. Runtime writes require a complete, non-redirected 200 response without private/no-store directives or sensitive Vary headers. Failed public revalidation attempts are throttled for one minute; the previous public snapshot remains usable during a network outage. The cache namespace is advanced to discard old entries. Fingerprint mismatches retain the existing network-response behavior but never enter the versioned cache. These are public asset cache safeguards, not an authorization mechanism.

## Profile editor startup

The owner editor still creates its navigation shell during profile initialization, but no longer renders the first group's controls or starts its preview observers until the editor is opened. Closing after confirming any unsaved changes clears the fields and lets the existing detached-preview observer cleanup run. Country labels lazily reuse one Intl.DisplayNames region formatter per active locale, replacing it when locale changes. The profile hero uses the existing card radius token (16px). No access policy, field validation or translation changes.

Profile media gallery and album bootstrap now use one MutationObserver each across their relevant tabs. After successful mounting (and the albums readiness marker), the bootstrap observer and click triggers are removed; the mounted feature retains its own lifecycle handlers. Failed loads retain retry triggers. This reduces redundant observation without changing media visibility or server access.

Other-user profile presence reads now suspend the 30-second timer while hidden, offline or in BFCache, and resume it when available. A pending read suppresses overlapping refreshes; responses arriving while suspended or disposed cannot update the caption. Non-persisted page exit removes the lifecycle listeners. Own-profile presence and server authorization are unchanged; the shared presence read cache still governs network requests.

When a post has neither an engagement snapshot nor a page-level engagement promise, one visibility observer now schedules the saved state, likes and social counts together. It disconnects on its first matching visible entry; detached cards are ignored. The existing social-count margin of 220px also applies to saved state and likes (previously 160px). Snapshot-backed posts retain their existing loading path and require no engagement observer. The no-observer fallback remains immediate. Existing single-flight/cache and authorization behavior is unchanged.

Engagement visibility hydration shares one IntersectionObserver across pending cards on the page. A single MutationObserver tracks DOM removals while the pool is active; cards removed before hydration are unobserved. Connected cards moved within the same mutation batch remain eligible. Initially detached cards may mount later and retain eligibility. Both observers disconnect once the pool is empty. Without MutationObserver, cleanup relies on intersection delivery; without IntersectionObserver, existing immediate hydration remains. The pool does not change request scopes or cache invalidation.

Pending post media now listens for Network Information changes while the viewport pool is active. Save-Data or 2G/3G changes rebuild the observer with a zero margin, while faster connections restore the existing 440px margin and eager first-media policy. Old observer deliveries are ignored. The connection listener is removed when the pending pool becomes empty. Browsers without this API retain the previous default policy. In-flight downloads are not aborted or restarted by this change.

The clips viewer now distinguishes a persisted pagehide (BFCache) from permanent navigation. It pauses the current video without removing its source for BFCache, resumes only the same previously playing clip after restoration when visible, and respects a user-paused clip. Permanent exit invalidates pending render tickets, clears the search debounce, and releases video sources and preview observation. New playback is suppressed while suspended. A clip whose initial signing finishes during suspension may still require an explicit play action after restoration. This does not change Storage authorization or clip pagination.

The engagement pool now bounds the wait for initially detached cards to 15 seconds, matching the existing media mount timeout. Only initially detached cards allocate a timer; connection or release cancels it. Abandoned targets are unobserved without hydration, and the last target releases both observers. A card first mounted after its detached registration expires no longer receives automatic visibility hydration from that registration; normal interaction handlers remain available. The timeout is a browser timer, not a hard real-time deadline.

Post likes now paint their tentative state and count immediately after a reliable viewer snapshot is available. The button remains disabled during its write. Existing authenticated INSERT and affected-row-verified DELETE remain authoritative. A failed write restores the previous state exactly, invalidates the engagement cache and forces a fresh viewer-scoped read before the next attempted toggle. Successful likes retain the existing sound after confirmation. This is per-card optimistic presentation, not cross-tab synchronization or offline writes; an ambiguous network failure may have reached the server, so the next interaction reconciles with the authoritative state.

Post bookmarks reuse the optimistic engagement transaction shared with post likes. Once the saved state is known, the button label and pressed state update immediately. Existing owner/post-scoped writes and affected-row verification remain authoritative; errors restore the prior value and invalidate the affected engagement entry. A subsequent click bypasses the initial snapshot and reads the saved state again before mutating. The button remains disabled during the write. No offline writes or cross-tab synchronization are introduced.

Comment and reply likes now reuse the shared optimistic engagement transaction. Failed writes roll back, invalidate comment-page cache entries, and require a fresh viewer-scoped like lookup plus RLS-scoped count before the next mutation. Unknown initial reaction state (including failed metadata reads and direct-linked comments) also requires reconciliation before writing. Session-generation guards prevent stale comment controls from initiating mutations after an authentication change. Count and own-state reads are parallel, not an atomic snapshot. Existing INSERT/verified DELETE and permission policies are unchanged; cross-tab synchronization and offline writes remain outside this phase.
