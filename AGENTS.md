# dw

Плагин Claude Code (Dev Workflow) без зависимостей; Node нужен только для тестов.

## Проверки перед pull request
- Node: версия из `.nvmrc` (mise читает его сам).
- Тесты: `npm test` (`node --test` для хуков).
- Проверка плагина: `npm run validate` (нужен `claude` CLI).
- Один раз после клонирования: `npm run setup` (git hooks).

## Правила для агентов
- Изменения только через отдельную ветку и pull request.
- Не сливать pull request, не включать auto-merge, не использовать --admin.
- Не коммитить секреты, токены и .env.
