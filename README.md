# ZenLang

A minimalist, frontend-only single-page web application for effortless, zero-gamification Spanish vocabulary acquisition during brief gaps in a workday.

Inspired by **wabi-sabi** and Japanese hinoki wood & washi paper minimalism: generous whitespace, matte surfaces, slow 300ms opacity fades, and zero streaks, charts, counters, or nagging notifications.

## Features

- **Strict 4-State Stream**: `IDLE` → `ENCODE` (default 30s, 2px shrinking wood-tone line) → `MASKED` (indefinite calm wait) → `REVEAL` (350ms input debounce to prevent accidental double-tap grading).
- **Web Speech Pronunciation**: Vocal Mode auto-plays Spanish (`es-ES` / `es-MX`) on encode and reveal; Silent Mode stays quiet; clicking the speaker icon always plays on demand.
- **Two Tactile Themes**: *Washi & Hinoki* (light default) and *Sumi & Charred Cedar* (dark).
- **Psychologically Grounded SRS**: Invisible priority queue with desirable-difficulty expanding intervals (`2 → 7 → 20 → 52 → 130` days), prior-knowledge fast-tracking during `ENCODE`, weekend/holiday overdue spacing bonuses, partial stability preservation (`recoveryIntervalDays`), 2-lapse stubborn-word dampening, and graded review-to-new interleaving (`1:1` in steady state, tapering smoothly under backlog without a `0%` new-word wall).
- **Local Folder Auto-Save**: Persists progress, settings, and custom words to `zenlang-data.json` via the File System Access API (with IndexedDB handle recovery) plus automatic `localStorage` mirroring and manual JSON Export/Import fallback.
- **5,000-Word Frequency Dataset**: Built from open-source `doozan/spanish_data` (lemmatised frequency rankings, Wiktionary glosses + noun gender articles, and Tatoeba sentence pairs).

## Keyboard Controls

| State | Key | Action |
| --- | --- | --- |
| `IDLE` | `Space` | Begin stream |
| `MASKED` | `Space` | Reveal Spanish word |
| `REVEAL` | `Right Arrow` or `Space` | Grade **Remembered** (after 350ms debounce) |
| `REVEAL` | `Left Arrow` | Grade **Forgot** (after 350ms debounce) |
| Drawer Open | `Escape` | Close settings drawer |

## Development

```bash
npm install
npm run dev
```

### Quality & Verification Scripts

```bash
npm run typecheck      # Strict TypeScript checking (vue-tsc)
npm run lint           # ESLint (Vue 3 + strict TypeScript, no explicit any)
npm run format:check   # Prettier formatting check
npm run test:unit      # Vitest unit tests (SRS, composables, stores, parsers)
npm run build          # Production build (with compiled vue-i18n bundles)
npm run test:e2e       # Playwright E2E tests against production preview
```

### Rebuilding the 5,000-Word Dataset

```bash
npm run build:vocab
```

Downloads source files into gitignored `.tmp-data/` and regenerates `src/data/spanish-vocab.json`.

## Architecture & Deployment

- See [ARCHITECTURE.md](./ARCHITECTURE.md) for Mermaid.js diagrams of the module graph, state machine, SRS scheduler, and persistence pipeline.
- GitHub Pages deployment is configured via `.github/workflows/deploy.yml` (runs typecheck, lint, unit tests, production build with dynamic repository subpath, and deploys `dist/`).
