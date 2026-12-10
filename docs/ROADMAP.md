# Roadmap
- [x] Согласовать основные продуктовые требования
- [x] Создать локальную документацию и стартовый каркас
- [x] Создать публичный GitHub-репозиторий
- [ ] Выбрать лицензию
- [x] Настроить тестовый Supabase и публичную конфигурацию, протестировать миграции в PostgreSQL 15
- [ ] Реализовать RPC, RLS read projections, recovery и Realtime
- [x] Реализовать комнаты, общий экран, пульт, 40 вопросов без разминки, промежуточный и финальный рейтинг, rematch; подтвердить облачным E2E
- [ ] Подготовить и вычитать полный пул вопросов, оригинальные иллюстрации
- [ ] E2E, безопасность, нагрузка, мобильные устройства
- [x] GitHub Actions и публикация пробной версии в GitHub Pages; полный CI и создание комнаты на опубликованном сайте проверены

## Multiplayer backend progress
- [x] Add migration 002 with transactional room, join, recovery, start, advance, answer, close, snapshot, rematch and history RPCs.
- [x] Add safe Realtime revision signal with membership RLS.
- [x] Add SQL smoke-test scenarios (not executed yet).
- [ ] Execute migrations and tests against isolated Supabase/PostgreSQL; verify grants, concurrency, recovery, cross-room isolation and Realtime delivery.
- [x] Implement client RPC adapter, anonymous authentication, shared screen and player controller; verify against real Supabase.
- [ ] Seed reviewed question catalog (at least 3 EASY, 5 MEDIUM, 3 HARD per round), original images and rematch coverage.
- [ ] Add production abuse controls for anonymous auth and recovery, and verify deployment configuration.

## Client adapter progress
- [x] Add framework-independent RPC transport, persisted anonymous session, refresh and cancellable snapshot polling; verify with HTTP unit tests.
- [x] Connect shared screen, private host controls and player controller to the adapter; pass browser and cloud E2E tests.
- [ ] Verify against real Supabase and replace polling with Realtime revision subscriptions.


## Реализация приложения (10 декабря 2026)
- [x] Проверить 22 unit/transport/content/QR теста и экспорт серверного каталога.
- [x] Подтвердить подключённые экраны комнаты, ведущего, общего экрана, игрока и истории браузерными тестами и настоящим Supabase.
- [x] Прогнать миграции 001–004, полный SQL-цикл 44 карточек, права, восстановление и конкурирующие записи в CI.
- [ ] Подтвердить Realtime и несколько клиентов на настоящем Supabase (транспорт и opt-in E2E добавлены).
- [x] Выполнить штатные typecheck/build после полной установки зависимостей на GitHub runner.
- [ ] Вычитать 154 черновые карточки и утвердить иллюстрации; импортировать production-каталог отдельно.
- [ ] Настроить abuse controls, провести нагрузочные и мобильные проверки, выбрать лицензию и опубликовать.

Подробные результаты и ограничения: [VERIFICATION.md](VERIFICATION.md). Неотмеченные этапы не считаются завершёнными только по наличию кода.

## Проверено после изменения игрового цикла (10 декабря 2026)
- [x] Миграция 005: убрать новые разминки, сохранить старые ответы и историю; после четвёртого раунда сразу открывать финальный рейтинг.
- [x] 40 вопросов / 100 баллов: unit, TypeScript/build, аудит bundle, Playwright, SQL, конкурирующие соединения и legacy-совместимость.
- [x] Реальный Supabase E2E и публикация: [успешный запуск CI and Pages](https://github.com/B10nicle/mom-now-i-understand/actions/runs/48547549527).

Проверка 100 участников, физические устройства, независимое сканирование QR, отдельное доказательство доставки Realtime без polling и лингвистическая вычитка остаются незавершёнными.


## Опубликованные иллюстрации (10 декабря 2026)
- [x] Добавить 44 согласованных предмета для раундов 2–3 и шесть просмотренных сцен раунда 4; очистить сами PNG от служебного текста и проверить обрезку отдельных картинок.
- [x] Проверить TypeScript/build, 23 unit-теста, пять браузерных сценариев, SQL, настоящую Supabase-партию и опубликованный общий экран: [CI and Pages](https://github.com/B10nicle/mom-now-i-understand/actions/runs/48560236166).
- [x] Подготовить и опубликовать оставшиеся 16 сцен; языковая вычитка и независимое визуальное одобрение остаются отдельной задачей.

## Продолжение проверки контента (10 декабря 2026)
- [x] Подтвердить подключение 66 из 66 иллюстраций для 154 карточек без SVG-fallback и закрыть обход проверки иллюстрации при APPROVED для раунда 4; 27 тестов и аудит каталога прошли.
- [x] Опубликовать все 66 иллюстраций после успешных build, SQL/конкурентных проверок, шести Playwright-сценариев и облачного E2E: [CI 48577199218](https://github.com/B10nicle/mom-now-i-understand/actions/runs/48577199218).
- [x] Применить миграцию 006 в существующем preview Supabase; проверить три исправленные версии 2, сохранение исходных версий и привязки ответов.
- [x] Повторить проверки приложения, SQL/конкурентных запросов и настоящий E2E после применения облачной миграции 006: [CI 48578300773](https://github.com/B10nicle/mom-now-i-understand/actions/runs/48578300773).
- [ ] Получить независимую языковую вычитку: все 154 карточки остаются DRAFT, production-допуск заблокирован.
