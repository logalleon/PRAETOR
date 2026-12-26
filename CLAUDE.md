# PRAETOR

Read README.md first: it covers the files, the effect format and which rules are still assumptions.

- To rebalance, edit `data/game.json`. Run `npm run report` before and after, and tell Logan which builds changed or stopped being legal.
- Logan may have the sandbox open. The page reloads the data files by itself, so there is no need to restart the server.
- When a bonus has both `text` and `effects`, keep them in agreement.
- Read DECISIONS.md before changing combat. Record new decisions there and open questions in TODOS.md.
- Keep `sandbox/engine.ts`, `sandbox/combat.ts`, `sandbox/hex.ts`, `sandbox/enemy-logic.ts` and `sandbox/enemy-styles.ts` free of DOM and file access.
- When an enemy style changes, update `ENEMY_STYLES.md` and `sandbox/enemy-styles.ts` together.
- TypeScript with Vite. When the shape of the data changes, update `sandbox/types.ts` and the checks in `sandbox/engine.ts` together. Run `npm test` after changing code or data; it checks types too.
- Import with the `.ts` ending, and use only syntax Node can strip, so no enums. `npm run report` runs without a build.
