# Contributing

1. Branch from `dev`: `git switch -c feature/short-name dev`.
2. Make small, focused commits using Conventional Commits.
3. Run `npm run check` (and `npm run format`) before pushing.
4. Open a PR into `dev`. Describe what changed and how you tested it. Mention if it was tried on a headset.

Code style is enforced by ESLint and Prettier. Put physics in `src/sim` with a unit test, and keep rendering code out
of it. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
