# Contributing to SendHome API

## Setup
```bash
pnpm install
cp .env.example .env
docker compose up -d postgres
pnpm prisma:generate && pnpm prisma:migrate && pnpm prisma:seed
pnpm start:dev
```

## Claiming an Issue
1. Pick an unassigned issue from `ISSUES.md` or GitHub Issues and comment to claim it.
2. Branch from `main` using `<type>/<short-description>`.

## Conventional Commits
Use `feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:` with optional scope like `feat(anchor): ...`.

## PR Checklist
- [ ] `pnpm lint` passes
- [ ] `pnpm typecheck` passes
- [ ] `pnpm test` passes
- [ ] `pnpm build` succeeds
- [ ] Linked issue with `Closes #N`
