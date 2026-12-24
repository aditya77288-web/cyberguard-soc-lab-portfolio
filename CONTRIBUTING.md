# Contributing to CyberGuard SOC Lab

Thank you for contributing to CyberGuard SOC Lab. Please read [AGENTS.md](AGENTS.md) for architecture, security invariants, and code conventions before opening a pull request.

## Local Setup

Requires **Bun** (`1.1+`, recommended) or **Node.js** (`20+`).

```bash
git clone https://github.com/aditya77288-web/cyberguard-soc-lab-portfolio.git
cd cyberguard-soc-lab-portfolio
bun install --frozen-lockfile
bun run dev
```

## Validation Before Opening a PR

Run the combined validation suite (unit/API tests, TypeScript check, and Vite production build):

```bash
bun run check   # or: npm run check
```

Also verify no server-side secrets use a `VITE_` prefix and that `src/components/live/` does not touch `localStorage` or `sessionStorage`.

## Branch & PR Rules

- Never commit directly to `main`; use a dedicated feature branch (e.g., `fix/...`, `feat/...`, `docs/...`, `chore/...`).
- Keep `bun.lock` synchronized whenever `package.json` dependencies change (do not commit `package-lock.json`).
- Use explicit `.js` extensions for all relative imports reachable from `api/` (required by Node.js ESM on Vercel).
- Include regression tests for every bug or security fix.
- Never commit secrets, real telemetry, or credentials.

## Reporting Security Issues

See [SECURITY.md](SECURITY.md) for responsible disclosure guidance.
