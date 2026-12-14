## What changes for users

<!-- Describe the behaviour change, new option or fix. Link the issue: "Fixes #123". -->

## How it was tested

<!-- New or changed tests, and anything checked by hand. -->

## Checklist

- [ ] `npm run typecheck && npm test && npm run build && npm run test:dist` pass locally
- [ ] `npm run size` keeps the core under 15 KB min+gz
- [ ] Tests cover the change and fail without it
- [ ] No new runtime dependency, and no network access without opt-in
- [ ] README updated for any change in behaviour, options or results
- [ ] Entry added to the top section of `CHANGELOG.md`
