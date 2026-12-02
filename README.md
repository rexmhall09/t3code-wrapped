# T3 Code Wrapped

**Your year in [T3 Code](https://github.com/pingdotgg/t3code), Wrapped.** Top projects, favorite models, your 2 AM prompting habit, peak parallel agents, lines shipped, and a shareable card.

👉 **https://rexmhall09.github.io/t3code-wrapped/**

> Unofficial fan project. Not affiliated with or endorsed by the T3 Code team.

## How "signing in" works

T3 Code keeps your history locally in a SQLite database, not on a server, so there's no account to log in to. Instead you sign in by opening your own data file:

| OS | Path |
| --- | --- |
| macOS / Linux | `~/.t3/userdata/statev2.sqlite` |
| Windows | `%USERPROFILE%\.t3\userdata\statev2.sqlite` |

Older T3 Code versions name it `state.sqlite`; both schemas are supported. For the freshest numbers, quit T3 Code first. Otherwise select both `statev2.sqlite` and `statev2.sqlite-wal`, and the write-ahead log is merged in.

## Privacy

Everything happens in your browser. See [SECURITY.md](SECURITY.md) for the full threat model. In short:

- SQLite runs as WebAssembly in a Web Worker, and a custom **read-only VFS** reads pages straight from the file on disk, so multi-GB databases work without loading them into memory.
- No backend, no analytics, no cookies, no storage. A strict CSP blocks every third-party origin.
- The story, image export and MP4 video export are all drawn locally on a `<canvas>` and encoded in the browser with WebCodecs ([mediabunny](https://github.com/Vanilagy/mediabunny)). The music is synthesised with Web Audio, so there are no audio files. A toggle hides project names.

## What's in your Wrapped

A 23-slide animated story that scales to any screen, with a little procedural soundtrack. Export the whole thing as an MP4 or pick slides as PNGs, in Story (9:16), Square (1:1) or Landscape (16:9).

Prompts & words · agent hours & longest run · top projects · top models & Claude/Codex split · golden hour & hour-of-day chart · biggest day, best month & longest streak · tool calls & favorite shell commands · lines added/removed & languages · peak parallel agents & subagents · "please" and "thank you" counts · how many times you said "fix it" · average prompt length · little habits (questions, ALL CAPS, ultrathink…) · languages your agents liked · PRs · usage-limit bumps · most-used words · your first prompt of the year · a T3 Code personality (one of 24) plus side traits.

## Development

```sh
npm install
npm run dev        # local dev server
npm test           # unit + end-to-end tests (Node ≥ 22.5 for node:sqlite)
npm run build      # typecheck + production build into dist/

# Run the exact same pipeline against a database from the terminal:
npm run wrapped -- ~/.t3/userdata/statev2.sqlite [year|all]
```

Pushing to `main` runs the tests and deploys to GitHub Pages via `.github/workflows/deploy.yml`.

### Layout

```
src/data/vfs.ts      read-only SQLite VFS, LRU chunk cache, WAL overlay
src/data/stats.ts    schema detection + all the stats (v2 and legacy schemas)
src/data/worker.ts   Web Worker: FileReaderSync → VFS → stats
src/render/          canvas engine + scenes (one renderer for player, PNG and MP4)
src/audio.ts         procedural Web Audio soundtrack (live + offline render)
src/export/          PNG/ZIP and MP4 export
src/ui/              landing page, story player, export dialog, XSS-safe DOM helper
```

## License

MIT
