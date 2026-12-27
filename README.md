# TutorCut

A personal video editor: simple like Camtasia on top, deep like After Effects underneath.

TutorCut is in early development. It is built on [OpenReel Video](https://github.com/Augani/openreel-video)
by Augustus Otu and contributors (MIT). See [CREDITS.md](CREDITS.md).

[STATUS.md](STATUS.md) lists what has been checked so far and what still needs work.

## Run it

You need [Node.js](https://nodejs.org) 22 and [pnpm](https://pnpm.io), and Chrome or Edge.

```bash
pnpm install
pnpm build
pnpm preview
```

Then open the address it prints.

## Check a change

```bash
pnpm typecheck
pnpm lint
pnpm check:i18n:ui
pnpm test
```

These also run on GitHub for every pull request. The long browser suite is started by hand from
Actions > CI > Run workflow.

## License

[MIT](LICENSE). The original OpenReel copyright notice is kept.
