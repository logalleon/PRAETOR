# PRAETOR

Read README.md first: it covers the files, the effect format and which rules are still assumptions.

- To rebalance, edit `data/game.json`. Run `npm run report` before and after, and tell Logan which builds changed or stopped being legal.
- Logan may have the sandbox open. The page reloads the data files by itself, so there is no need to restart the server.
- When a bonus has both `text` and `effects`, keep them in agreement.
- Read DECISIONS.md before changing combat. Record new decisions there and open questions in TODOS.md.
- Keep `sandbox/engine.js`, `sandbox/combat.js` and `sandbox/hex.js` free of DOM and file access. Enemy logic is planned and will build on them.
- Plain JavaScript with no dependencies and no build step. Run `npm test` after changing code.
