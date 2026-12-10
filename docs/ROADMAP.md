# Roadmap
- [x] Согласовать основные продуктовые требования
- [x] Создать локальную документацию и стартовый каркас
- [x] Создать публичный GitHub-репозиторий
- [ ] Выбрать лицензию
- [ ] Настроить Supabase и секреты, протестировать миграции
- [ ] Реализовать RPC, RLS read projections, recovery и Realtime
- [ ] Реализовать комнаты, общий экран, пульт, все 44 карточки, промежуточный и финальный рейтинг, rematch
- [ ] Подготовить и вычитать полный пул вопросов, оригинальные иллюстрации
- [ ] E2E, безопасность, нагрузка, мобильные устройства
- [ ] GitHub Actions и публикация GitHub Pages

## Multiplayer backend progress
- [x] Add migration 002 with transactional room, join, recovery, start, advance, answer, close, snapshot, rematch and history RPCs.
- [x] Add safe Realtime revision signal with membership RLS.
- [x] Add SQL smoke-test scenarios (not executed yet).
- [ ] Execute migrations and tests against isolated Supabase/PostgreSQL; verify grants, concurrency, recovery, cross-room isolation and Realtime delivery.
- [ ] Implement client RPC adapter, anonymous authentication, shared screen and player controller.
- [ ] Seed reviewed question catalog (at least 3 EASY, 5 MEDIUM, 3 HARD per round), original images and rematch coverage.
- [ ] Add production abuse controls for anonymous auth and recovery, and verify deployment configuration.

## Client adapter progress
- [x] Add framework-independent RPC transport, persisted anonymous session, refresh and cancellable snapshot polling; verify with HTTP unit tests.
- [ ] Connect shared screen, private host controls and player controller to the adapter.
- [ ] Verify against real Supabase and replace polling with Realtime revision subscriptions.


## Реализация приложения (10 декабря 2026)
- [x] Проверить 22 unit/transport/content/QR теста и экспорт серверного каталога.
- [ ] Подтвердить подключённые экраны комнаты, ведущего, общего экрана, игрока и истории браузерными тестами (код добавлен).
- [ ] Прогнать миграцию 003, полный SQL-цикл 44 карточек, права и восстановление (код и тесты добавлены).
- [ ] Подтвердить Realtime и несколько клиентов на настоящем Supabase (транспорт и opt-in E2E добавлены).
- [ ] Выполнить штатные typecheck/build после полной установки зависимостей.
- [ ] Вычитать 154 черновые карточки и утвердить иллюстрации; импортировать production-каталог отдельно.
- [ ] Настроить abuse controls, провести нагрузочные и мобильные проверки, выбрать лицензию и опубликовать.

Подробные результаты и ограничения: [VERIFICATION.md](VERIFICATION.md). Неотмеченные этапы не считаются завершёнными только по наличию кода.
