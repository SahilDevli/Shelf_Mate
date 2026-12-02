# React + TypeScript + Vite

## ShelfMate store admin

The `/admin` page lets you sign in to either configured store, search that
store's products and orders, and view a 7, 30, or 60 day summary.

Admin API calls are made **only** with server-side store tokens:

- `SHOPIFY_URBANTHREAD_TOKEN`
- `SHOPIFY_GLOWLAB_TOKEN`

The selected store is saved in an encrypted HttpOnly cookie session after admin
password login. Admin API credentials stay on the server. The dashboard does
not request or display customer contact details.

### Shopify and Vercel setup

1. Add server environment variables from `.env.example`:
  `SHOPIFY_URBANTHREAD_TOKEN`, `SHOPIFY_GLOWLAB_TOKEN`,
  `SHOPIFY_URBANTHREAD_SHOP`, `SHOPIFY_GLOWLAB_SHOP`,
  `ADMIN_SESSION_SECRET` and optional `SHOPIFY_ADMIN_API_VERSION`.
2. Set `ADMIN_PASSWORD` (or fallback default is `sahil@123`).
3. Deploy the Vite site and the `api/admin` serverless routes to Vercel. The
   admin page is at `/admin`; the storefront remains at `/`.
4. Use `npm run dev:vercel` for local end-to-end work, with the same variables
   in `.env`. Plain `npm run dev` starts Vite only and does not run the admin
   API routes. Install the Vercel CLI if needed (`npm install --global vercel`).

Admin access is scoped to the store selected at sign-in. Order reports cover up to the most recent
60 days (the standard `read_orders` window). When a report has more than 2,000
matching orders, the order count remains exact while order value and fulfillment
totals are marked partial (those metrics are capped at the first 500 orders).

## Development

Run `npm run dev` to start the Vite storefront without serverless API routes,
or `npm run dev:vercel` to run the app and its Vercel API routes together.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
