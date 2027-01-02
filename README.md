# powerlift-traker
Мобильное приложение пауэрлифтинга

Текущий интерфейс Mini App и бизнес-логика находятся в корневом `index.html`.
`npm run build` использует Vite для создания `dist/index.html`; `src/App.tsx`
пока остаётся неиспользуемой заготовкой.

## Development

- `npm test` запускает регрессионные тесты логики без браузера.
- `npm run typecheck` проверяет заготовку TypeScript.
- `npm run build` создаёт production HTML в `dist/`.
