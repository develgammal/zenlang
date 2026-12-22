# ZenLang Architecture

ZenLang is a frontend-only Vue 3 + TypeScript + Pinia single-page application built for calm, zero-gamification Spanish vocabulary acquisition.

## Module Overview

```mermaid
flowchart TD
  App["App.vue"] --> Header["ZenHeader.vue"]
  App --> Stage["ZenStage.vue"]
  App --> Drawer["SettingsDrawer.vue"]
  App --> Keyboard["useKeyboardStream.ts"]

  Stage --> TimerLine["TimerLine.vue"]
  Stage --> EncodeTimer["useEncodeTimer.ts"]

  Header --> ZenStore["useZenStore (Pinia)"]
  Header --> SettingsStore["useSettingsStore (Pinia)"]
  Header --> StorageStore["useStorageStore (Pinia)"]

  Stage --> ZenStore
  Stage --> SettingsStore
  Drawer --> ZenStore
  Drawer --> SettingsStore
  Drawer --> StorageStore
  Keyboard --> ZenStore
  Keyboard --> SettingsStore

  ZenStore --> SRS["utils/srs.ts"]
  ZenStore --> CustomWords["utils/customWords.ts"]
  ZenStore --> Speech["utils/speech.ts"]
  ZenStore --> VocabData["data/spanish-vocab.json (5,000 words)"]

  StorageStore --> StorageUtil["utils/storage.ts"]
  StorageUtil --> LocalStorage["localStorage mirror"]
  StorageUtil --> IndexedDB["IndexedDB (DirectoryHandle)"]
  StorageUtil --> FSAPI["File System Access API (zenlang-data.json)"]
```

## Interaction State Machine

Strictly one word is presented at a time across four states with slow 300ms opacity fades and zero auto-advancing out of `MASKED` or `REVEAL`.

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> ENCODE: Play button / Space
  ENCODE --> MASKED: Encode timer expires (default 30s)
  MASKED --> REVEAL: Space / Card click (indefinite wait)
  REVEAL --> ENCODE: Remembered (Right/Space) or Forgot (Left) after 350ms debounce
```

## Spaced Repetition Priority Queue

```mermaid
flowchart LR
  Wake["Session Start / Tab Wake"] --> Hygiene{"Elapsed > 12h or Date Changed?"}
  Hygiene -- Yes --> ResetLapse["Clear lapsedToday & promote to due"]
  Hygiene -- No --> Queue
  ResetLapse --> Queue

  Queue["selectNextCard()"] --> P1{"lapsedToday & cardsSinceLapse >= 5?"}
  P1 -- Yes --> ServeRelearn["Serve oldest relearning card"]
  P1 -- No --> Interleave{"Due reviews available & reviewStreak < gradedRatio(due, fragile)?"}
  Interleave -- Yes --> ServeDue["Serve due review (ascending relative overdueness)"]
  Interleave -- No --> ServeNew["Serve next unseen word (ascending frequency rank)"]
```

- **Desirable-difficulty intervals**: `[2, 7, 20, 52, 130]` days (then `×2.5`, capped at `365`) with `±12%` dispersion fuzzing (`≥ 2` days) and a `1`-day post-sleep consolidation check reserved for lapsed words.
- **Prior-knowledge fast-track**: Marking an unseen word `known` during `ENCODE` jumps straight to Stage 3 (`20` days); marking a due review `known` applies a `1.4×` easy bonus.
- **Graded interleaving**: `1:1` (50% fresh) under normal load, tapering smoothly to `2:1`, `3:1`, and `6:1` under heavier due/fragile backlogs without ever hitting a `0%` new-word wall.

## Persistence & Local Folder Auto-Save Flow

```mermaid
sequenceDiagram
  participant User
  participant ZenStore
  participant StorageStore
  participant LocalStorage
  participant IDB as IndexedDB
  participant Disk as Local Folder (zenlang-data.json)

  User->>ZenStore: Grade card or update setting
  ZenStore->>StorageStore: persist(PersistedDataDTO)
  StorageStore->>LocalStorage: Mirror JSON snapshot
  alt Directory handle permission granted
    StorageStore->>Disk: Write zenlang-data.json
  end

  Note over User,Disk: On Page Reload
  ZenStore->>LocalStorage: Hydrate immediately
  ZenStore->>StorageStore: initFolderSync()
  StorageStore->>IDB: Load saved FileSystemDirectoryHandle
  alt Permission is 'prompt'
    StorageStore-->>User: Show "Reconnect local folder" pill
    User->>StorageStore: Click pill -> requestPermission('readwrite')
    StorageStore->>Disk: Read & sync zenlang-data.json
  else Permission is 'granted'
    StorageStore->>Disk: Read & sync zenlang-data.json
  end
```

## Vocabulary Dataset Pipeline

```mermaid
flowchart LR
  Freq["frequency.csv"] --> Script["scripts/build-vocab.mjs"]
  Dict["es-en.data"] --> Script
  Sent["sentences.tsv"] --> Script
  Script --> Output["src/data/spanish-vocab.json (5,000 entries)"]
```

- Raw files from `doozan/spanish_data` (`master`) are streamed into a gitignored `.tmp-data/` cache.
- Nouns receive definite articles (`el`/`la`/`el/la`/`los`/`las`), including stressed-`a` feminine exceptions (e.g., `el agua`).
- Glosses are cleaned for conciseness and paired with high-scoring, short Tatoeba example sentences.
