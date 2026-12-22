# PRAETOR

Read README.md first: it covers the files, the effect format and which rules are still assumptions.

- To rebalance, edit `data/game.json`. Run `npm run report` before and after, and tell Logan which builds changed or stopped being legal.
- Logan may have the sandbox open. The page reloads the data files by itself, so there is no need to restart the server.
- When a bonus has both `text` and `effects`, keep them in agreement.
- Keep `sandbox/engine.js` free of DOM and file access. A combat simulator with enemy units is planned and will build on it.
- Plain JavaScript with no dependencies and no build step. Run `npm test` after changing code.
