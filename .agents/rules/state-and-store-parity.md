---
trigger: glob
globs: "src/store/**/*.ts"
---

# Zustand Store & Onchain Mapping Parity Rules

## 1. Store Architecture & Naming
* **Primary Stores:**
  * `src/store/useShowcaseStore.ts` — Core economy, inventory, gacha odds, Forge, Showcase slots, and Calendar state (persisted under `loot-showcase-gameplay-state`).
  * `src/store/useQuestStore.ts` — Daily (5-slot: 2 Easy, 2 Medium, 1 Hard) and Weekly (3-slot) quests plus HUD toast queue (persisted under `archiver-quest-board`).
  * `src/store/useFeedStore.ts` — Ephemeral in-memory live ticker feed (`SEED_EVENTS` + player broadcasts, capped at 12 items; never persisted to `localStorage`).
* **Contract Mapping Parity:** Keep `badges` (`Record<string, Badge>`) and `slots` (`Record<number, Badge | null>`) as object dictionaries rather than arrays to mirror Solidity/Cairo storage mappings 1:1.

## 2. Reducer Purity & Side-Effect Isolation
* Zustand `set((state) => ...)` updaters must remain pure synchronous state transitions.
* Always execute cross-store telemetry and broadcasts (`useQuestStore.getState().reportActionProgress(...)`, `reportBadgeAcquired(...)`, `useFeedStore.getState().addEvent(...)`) **outside** `set(...)` after reading the updated state.

## 3. Persistence Hygiene (`partialize`)
* **`useShowcaseStore`:** Exclude transient UI staging fields (`stagedSlotId`, `stagedBadgeId`) from `partialize` so page reloads never restore half-staged inscription bars.
* **`useQuestStore`:** Exclude `activeToast`, `deferredToast`, and `isToastPaused` from `partialize` so stale HUD banners never rehydrate on session reload.

## 4. Gameplay Invariants & Sorting
* **Wildcard Inscription Barrier:** `inscribe()` and `confirmInscription()` must strictly reject badges where `projectId === 'wildcard' || shape === 'wildcard'`. Wildcards are Forge-only catalysts.
* **Toast Deferral:** Pack unsealing (`PackOpeningStage.tsx`) and Forge hammer animations (`Forge.tsx`) must call `pauseQuestToasts()` before animation start and `resumeQuestToasts()` upon reveal so completion banners never spoil unrevealed drops.
* **Symmetric Array Sorting:** Every `.sort((a, b) => ...)` comparator must accept both `a` and `b` and satisfy strict weak ordering.