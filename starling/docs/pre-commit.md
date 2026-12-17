# Pre-commit hook

Every commit runs ESLint on staged JavaScript and TypeScript files, followed by the Jest suite. ESLint warnings are allowed, but ESLint errors and failing tests block the commit. Formatting is not checked by the pre-commit hook.

## Skip the hook

Use this only when you need to commit without those checks:

```bash
git commit -m "message" --no-verify
```

`--no-verify` skips both lint-staged and `npm test` for that commit.