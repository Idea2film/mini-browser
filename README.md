# Tauri + Vanilla

This template should help get you started developing with Tauri in vanilla HTML, CSS and Javascript.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)

## Автономная браузерная ОС (первый срез)

Mini-browser — лёгкое ядро-оболочка на Tauri поверх встроенного WebView системы.
Страницы и приложения открываются во вкладках-вебвью, оболочка при этом не теряется.
Функции наращиваются плагинами, а не встраиваются в ядро.

### Плагин с паспортом

Плагин — один JSON-файл `*.plugin.json`:

```json
{
  "manifest": {
    "id": "example.hello",
    "name": "Привет, страница",
    "version": "1.0.0",
    "description": "Что делает плагин",
    "permissions": ["page:inject"],
    "services": [],
    "dependsOn": []
  },
  "code": "/* JavaScript */"
}
```

Перед установкой ядро показывает паспорт и разрешения; код не запускается,
пока пользователь не подтвердил. Старые плагины одним `.js` файлом тоже
устанавливаются, но помечаются как legacy и требуют явного подтверждения.

Разрешения первого среза: `page:inject`, `storage:own`, `files:read`,
`files:write`, `device:camera`, `device:microphone`, `device:serial`,
`network:fetch`. Пока реально enforced только `page:inject`; остальные —
зафиксированный словарь для следующих срезов (папки и устройства).

Пример: `examples/hello.plugin.json`.

### Профиль системы

Кнопки «Профиль ↓ / ↑» экспортируют и импортируют `mini-browser-profile.json`:
какие плагины установлены, каких версий и с какими разрешениями. Один профиль
переносит комплектацию между компьютером, смартфоном и сервером; импорт честно
показывает, каких плагинов не хватает на этой машине.

### Проверка логики ядра

```bash
node tests/core.test.mjs
```

### Запуск приложения

```bash
npm install
npm run tauri dev
```
