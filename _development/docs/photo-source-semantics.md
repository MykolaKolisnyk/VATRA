# VATRA фотографії: джерело, коментарі, прогресивне завантаження

Завантажена користувачем відеодемонстрація VK (2026-11-22, 142 с) показує
просте завантаження фотографій, створення і редагування альбомів, вибір
видимості та вкладку «Фотографії». VATRA має зберігати зв’язок із джерелом.

| Джерело фотографії | Підпис у переглядачі | Коментарі | Реакції |
| --- | --- | --- | --- |
| Аватар / історія аватарів | Фото профілю | `avatar_comments`, ключ `owner_vatra_id+avatar_path` | `avatar_likes` |
| Фото з допису | Фото з публікації | `post_comments` за `post_kind+post_id` | `post_likes` за тим самим дописом |
| Пряме додавання без публікації | Фото користувача | `photo_album_comments.photo_id` | `album_photo_likes.photo_id` |
| Фото з вибраного альбому | Фото з альбому «Назва» | `photo_album_comments.photo_id` | `album_photo_likes.photo_id` |
| Обговорення самого альбому | Коментарі альбому | `photo_album_comments.photo_id IS NULL` | немає |

Вкладка «Фотографії» показує джерела за окремими блоками; наступний крок
після регресійних перевірок — один відсортований за часом потік з єдиною
курсорної пагінацією. Джерела не копіюються у другу таблицю коментарів;
при відкритті повторно використовуються оригінальні дозволи RLS.

Пряме додавання автоматично створює приватно-керований системою альбом
`is_personal=true` лише один раз на власника. Користувач не зобов’язаний
спочатку створювати альбом чи публікацію. Вміст зберігається в
`album-photos` з чинними Storage RLS.

Історія аватарів вантажиться порціями по 24 записи з Storage.list.
Фото альбомів вантажаться по 18, вибірки джерел за публікаціями по 6,
попередні фото з альбомів по 12, коментарі до фото — по 10.
Усі медіафайли завантажуються лише під час наближення до видимої області;
одночасні завантаження нових фото обмежені двома. Під час додавання
коментаря створюється локальний рядок «Публікується…», який після успіху
замінюється фактичним коментарем без повного повторного завантаження.
Немає загального «1000 за раз» на звичайних сторінках; guard на 1000
під час *видалення альбому* — захист від неповного очищення, не пагінація.

Права доступу залишаються у Supabase RLS; Redis Cloud Free без TLS
не отримує приватні альбоми, медіа-посилання, коментарі чи лайки.

## Дії з фотографією та однаковий переглядач

- Фотографії альбомів і прямі фотографії користувача використовують таку
  саму структуру переглядача, як фотографії публікацій: велике зображення
  зліва, інформація про автора та взаємодії справа, нижня панель дій.
- На кожній мініатюрі альбомного фото доступне меню `•••`; у
  повноекранному перегляді — `Більше`. Дії:
  **Завантажити** (через авторизоване Storage.download),
  **Перейти до альбому**, **Поділитися** (посилання на фото),
  **Закріпити/Відкріпити** (лише власник),
  **Видалити** (лише власник, з підтвердженням).
- `album_photos.pinned_at` індексується за альбомом. Політика UPDATE
  доступна лише власнику, а тригер забороняє зміну ідентичності фото,
  альбому, шляху файлу та часу створення через API.
- Посилання `?album=<uuid>&photo=<uuid>` відкриває конкретне фото лише
  після проходження RLS-перевірки запиту. Публічних URL приватних
  фотографій у клієнті немає; тимчасові підписані URL залишаються тільки
  у пам'яті поточного користувача.
- Для фото профілю у `Більше` додані **Завантажити** та **Перейти до
  альбому**. Автор власного коментаря на аватарі може його видалити;
  запит DELETE додатково обмежений `author_id=auth.uid()` через RLS.

## Завантаження і швидкодія

- Після вибору файлів користувач бачить реальні картки зображень та статус
  кожного файлу: у черзі, завантажується, завантажено або помилка.
- Індикатор показує число завершених файлів (загалом не більше 8),
  **не вигаданий байтовий відсоток**: стандартний Supabase Storage
  `upload()` у цій реалізації не надає побайтових подій прогресу.
- Паралельно йдуть максимум два файли. Помилка одного файлу не
  приховує підсумок інших і не вимагає перезавантаження сторінки.
- Поки тимчасова URL для перегляду фото підписується і зображення
  завантажується, показується стан «Завантаження фотографії…».

- Для зміни фото профілю (після кадрування) також є окремий статус
  **оригінал → мініатюра → збережено у профілі**, без вигаданих
  байтових відсотків. Після успіху не потрібне повне перезавантаження:
  відправляється подія `vatra:profile-media-changed`.

## Avatar viewer design refinement

The owner footer shows the profile-photo label, Delete and Download; More exposes Photo editor (the existing avatar crop/publish workflow) and Open original. Visitors receive direct Download, Report and Open original actions, using the existing avatar-specific moderation path and authorized Storage downloads. Original files are preferred, with fallback only for an absent original. Existing photo-history navigation is unchanged. Older multi-value life-priority fields remain readable, but new choices use the native single-select model. The feed right rail hides its scrollbar while retaining vertical scrolling; this does not remove content or change permissions. The profile avatar ring is reduced from a 6px inset to 3px plus the existing outline. Small-avatar story propagation, album/post attachment reporting, general-purpose photo editing, and structured profile record forms are separate follow-ups.

Album and personal photo viewers now use the Photograph caption (first name for visitors), direct Download, and freshly authorized Open original. The owner retains existing More tools, including original; visitors have no More menu. Publication photographs opened specifically from the Photos tab use Photograph from a post and receive a separate original action, while existing post navigation/actions remain. General photo-editor replacement and attachment-specific reports are not yet implemented; no avatar report endpoint is reused for other source types.

Feed post-author avatars now show a two-pixel active-story ring based solely on the existing visibility-filtered story sequence. A single timer removes expired rings; failed story loads and auth changes clear the snapshot. No extra per-avatar query. This is a feed pilot, not a global story indicator for comments, search or friend lists; the existing 60-story limit can omit some eligible authors. Avatar clicks still open profiles.

Education now has independent secondary/additional and higher-education tabs and scoped add/edit dialogs. Existing profile_details fields and saved values are preserved; this is not yet a multi-record education database or a city/institution directory. Career and service dialogs have section-specific add labels. Empty military service, political views and worldview inputs default to Only me; existing visibility settings are not changed. This is a UI default, not a new server-side privacy guarantee or explicit-consent flow.
