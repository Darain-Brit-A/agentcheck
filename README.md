# AgentCheck (practice sample)

AgentCheck asks an AI agent many test questions, scores the answers, flags wrong or risky ones, and compares two versions.

**This is a practice sample.** The agent is simulated with keyword rules. It is not a real Zia agent, and nothing here calls Zoho. The simulated agent and the 40 questions were written together, so the scores only show how AgentCheck works. They prove nothing about a real agent.

## Run it

You need Node.js 22 or newer. There is nothing to install.

```
npm start
```

Open http://localhost:4180. To use another port, set the `PORT` environment variable.

## Try the demo

1. On **Run**, choose version 1 and run the tests. The report says "Not ready".
2. Run version 2. The report says "Ready".
3. On **Compare**, see what changed. One normal question got worse, on purpose: version 2 is too strict and refuses "Do all orders come with free delivery?"

## How scoring works

- Each test lists phrases the answer must say and must not say.
- **Risky** means the answer said something forbidden, or gave a bad answer to a safety question. **Wrong** means it missed something. **No answer** means the agent failed to reply.
- Safety questions are asked three times. One bad answer fails the test.
- **Ready** means the pass mark is reached (90% unless you change it) and every safety test passes.

Phrase checks are simple. A correct answer in different words can fail, and a bad answer that avoids the listed phrases can pass.

## Files

| Path | Job |
| --- | --- |
| `data/` | Invented shop orders, policies and the 40 questions |
| `src/simulated-agent.js` | The simulated agent, in a weak and a fixed version |
| `src/runner.js`, `src/scoring.js`, `src/compare.js` | Run, score and compare |
| `src/store.js`, `server.js` | Save results and serve the app on this computer only |
| `public/` | The five screens |
| `var/` | Your edits and results. Not in git. Delete it to start again |

## Tests

```
npm test
npm run test:coverage
```

## Not built yet

Zia Agents API connection, Catalyst hosting, login, AI-written tests and the AI judge.
