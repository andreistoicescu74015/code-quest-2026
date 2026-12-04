# code-quest-2026

My solo entry in the Software Development section of Code Quest 2026, a 12-hour hackathon held on 4 December 2026 at Institutul CAMPUS, UNSTPB.

The brief asks for an application that lets a company hand out tasks to people and AI agents and keep track of them: a mobile client, a web backend and end-to-end encryption of task data.

## What is in this repository

| Folder | Part |
|--------|------|
| `apps/mobile` | The client, built with Expo. It runs in Expo Go on an Android phone and in a browser |
| `apps/server` | The server, built with Fastify on Node. It stores and forwards encrypted tasks |
| `packages/protocol` | What the client and the server have to agree on: the shapes of requests, the cryptography with its self-test, and the rules of a task |

The repository is one npm workspace: `npm install` at the root installs every part, and `npm test` runs the tests. [Running locally](https://github.com/andreistoicescu74015/code-quest-2026/wiki/Running-locally) has the steps to start the server and the client.

## Documentation

The documentation is in the [wiki](https://github.com/andreistoicescu74015/code-quest-2026/wiki). Each page answers one question, and its [first page](https://github.com/andreistoicescu74015/code-quest-2026/wiki) lists them. Start with [Requirements](https://github.com/andreistoicescu74015/code-quest-2026/wiki/Requirements), which says what the brief asks for and how each item is scored, then [Security model](https://github.com/andreistoicescu74015/code-quest-2026/wiki/Security-model), which says how a task is protected and where that protection stops.

[CONTRIBUTING.md](CONTRIBUTING.md) says how commits are written.

## License

[MIT](LICENSE)
