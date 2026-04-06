# Ancestor-Archive

## Development

Enter the dev shell:

```bash
nix-shell
```

Install dependencies:

```bash
npm install
```

Build TypeScript:

```bash
npm run build
```

Run the compiled app:

```bash
npm start
```

Watch and rebuild on changes:

```bash
npm run dev
```

Lint the project:

```bash
npm run lint
```

Auto-fix lint issues:

```bash
npm run lint:fix
```

Format all files:

```bash
npm run format
```

Check formatting without changing files:

```bash
npm run format:check
```

## Git Hooks

This project uses a pre-commit hook via Husky + lint-staged.

On each commit, staged files are auto-formatted and linted:

- `*.{ts,mts,cts,js,mjs,cjs}` → `eslint --fix` and `prettier --write`
- `*.{json,md,yml,yaml}` → `prettier --write`

If hooks are not installed yet, run:

```bash
npm run prepare
```
