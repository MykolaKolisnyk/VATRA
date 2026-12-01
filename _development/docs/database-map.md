# Карта бази та аудит назв

Знімок метаданих робочої бази: 30.11.2026. Лише читання, без зміни даних.

## Де шукати

- public — 47 таблиць, 2 представлення; дані соціальної мережі.
- admin_private — account_restrictions, admin_audit, admin_staff.
- auth — 27 системних таблиць авторизації. Не редагувати паролі, токени та сесії вручну.
- storage — метадані файлів; файли керуються через Storage, не SQL.
- private — лічильник і черга очищення медіа.
- cron, realtime, net, extensions, graphql, vault — службові механізми.

| Розділ | Таблиці public |
| --- | --- |
| Акаунти | accounts, account_states, member_directory, onboarding_done |
| Профілі | public_profiles, profile_details, profile_media, profile_preferences, profile_presence |
| Аватари | avatar_comments, avatar_comment_likes, avatar_likes, avatar_photo_descriptions, avatar_photo_tags |
| Друзі | friendships, member_blocks |
| Сповіщення | member_notifications |
| Стрічка | feed_posts, scheduled_feed_posts, post_comments, post_comment_likes, post_likes, post_like_members, post_saves |
| Опитування | post_poll_counts, post_poll_visible_choices, post_poll_votes |
| Спільноти | communities, community_follows, community_posts |
| Альбоми | photo_albums, album_photos, album_photo_likes, photo_album_comments |
| Історії | stories, story_views, story_reactions |
| Подарунки | profile_gifts |
| Маркетплейс | marketplace_listings, marketplace_cases, marketplace_moderation_history, marketplace_moderators, marketplace_suspensions |
| Модерація та верифікація | profile_reports, verified_accounts, verification_requests |
| Технічний режим | site_maintenance |

Представлення: photo_album_summaries, post_poll_voters.

Сховища: avatars, covers (публічні); album-photos, clips, marketplace-images, post-images, stories, videos (приватні).

## Аудит застарілих назв

| Тип | На початку | Усередині | Разом |
| --- | ---: | ---: | ---: |
| Схеми | 7 | 0 | 7 |
| Таблиці | 2 | 0 | 2 |
| Функції | 28 | 2 | 30 |
| Поля | 13 | 33 | 46 |
| Обмеження | 132 | 21 | 153 |
| Індекси | 55 | 8 | 63 |
| Політики | 89 | 0 | 89 |
| Тригери | 16 | 2 | 18 |
| Послідовності | 1 | 0 | 1 |
| Разом | 343 | 66 | 409 |

Повторні назви політик на різних таблицях і зв'язані індекси та constraints пораховані окремо. SQL для повторного аудиту: ../supabase/database-naming-audit.sql.

## Порядок очищення

1. Нові ідентифікатори — без префікса з назвою платформи.
2. Схеми: guest_private, internal, market_private, restriction_private, scheduler, security_private, session_api. Ці назви вільні на дату аудиту. Є 15 текстових посилань у функціях (за схемами, із можливими повтореннями) та одне завдання cron; перевірити також API конфігурацію.
3. Перевірити перейменування індексів, обмежень, політик і тригерів у тестовій базі. Назви обмежень можуть бути використані клієнтами або SQL ON CONFLICT ON CONSTRAINT; імена тригерів впливають на порядок їх запуску.
4. Дві внутрішні таблиці, послідовність та RPC: оновити всі тіла функцій, конфігурацію, виклики клієнтів та фонові завдання разом із міграцією.
5. Поля ідентифікаторів (46 входжень у 41 таблиці/представленні): окремий узгоджений перехід клієнтів, RLS, RPC, зовнішніх ключів та API. Публічну назву VATRA ID для користувача не змінювати.
6. Повторити аудит, перевірити повний CI та ролі доступу. Не видаляти схеми, не вимикати RLS, не виконувати DROP CASCADE. Історичні застосовані міграції не переписувати.

Статус: аудит виконано; перейменування робочої бази ще не застосовувалось.
