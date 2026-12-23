# Writing the docs

[← Documentation Hub](../README.md)

How the pages of `docs/` are organized and written, and how they are checked.

- [Where a feature goes](#where-a-feature-goes)
- [Template of a feature](#template-of-a-feature)
- [Paths](#paths)
- [Every new version](#every-new-version)
- [docs_check.py](#docs_checkpy)

---

## Where a feature goes

- Everything is written in English.
- `docs/both-modes/` has what exists in Multiplayer and Singleplayer, `docs/multiplayer/` and `docs/singleplayer/` what
  exists in one mode only. The mode checks of the interface say where a feature exists: the `mode-sp` rules of
  `compile-sources/css/app.css`, the `sp-only` / `mp-only` classes and the `data-mp` sections of the inspector.
- A feature is described in one place only. When it exists in both modes but has options of one mode, it stays in
  `both-modes/` and those options get a badge: `MP`, `SP`, `open.mp only` or `SA-MP only`. Other pages link to it.
- One `.md` file per category, each linked from the [Documentation Hub](../README.md) and from the index of the
  [README](../../README.md#documentation).
- The version history stays in the README: `.github/workflows/release.yml` reads the notes of a release from there.

## Template of a feature

```
## <Feature>
<what it does, 1–3 sentences>

**Path:** Top menu > View\
**Shortcut:** `G` (when there is one)\
**Modes:** `MP` `SP` / `open.mp only` (when it applies)\
**Since:** 4.4.0 (only when the version history says so)

| Option | What it does | Default |
|---|---|---|

**Export:** what it generates in the Pawn code or in the mod (when it applies)
**Notes:** limits and cautions
```

The `\` at the end of the lines keeps them as separate lines on GitHub. A feature with two ways to reach it has two
`**Path:**` lines.

## Paths

- A path uses the exact English labels of the interface, separated by " > ". The source texts are in Portuguese and
  their translations are in `compile-sources/js/lang/en.json`.
- A path starts where the user clicks first: `Top menu > ...`, `Left panel > ...`, `Right panel > ...`, or what the user
  does first, such as `Select a vehicle > Right panel > ...` or `Click a map building > ...`.

## Every new version

The docs are updated together with each new version: a new feature gets its section (with **Since**), a changed option is
changed in its table, and a removed one is taken away.

## docs_check.py

`compile-sources/docs_check.py` runs in the build (see [Building the program](building.md#checks-of-the-build)) and can
be run by hand:

```powershell
python -X utf8 compile-sources/docs_check.py
```

It warns about:

- relative links (and images) of `README.md` and `docs/**` whose file does not exist, and anchors that no heading of the
  target has;
- each step of a `**Path:**` line that is not a text the interface shows in English: a value of `en.json`, a line of
  `compile-sources/i18n_same.txt` or a label shown as it is (MapIcons, GangZones...). The places of the window (`Top menu`,
  `Left panel`, `Right panel`, `Inspector`, `Map`, `In game`) are accepted in any step, and the first step can also be
  what the user does first (it starts with `Select`, `Click`, `Right-click`, `Double-click`, `Drag`, `Point at` or
  `Open`);
- each step that is a value of `en.json` whose Portuguese key is no longer in the code (`index.html`, `compile-sources/js`
  or `serve.py`): the label left the interface and only `en.json` still has it.

It also warns about the rules of `ai-rules.md` that can be measured:

- the **Version history** of the open version past its limits (350 characters an item, 20 items, 5,000 characters in all), or
  different from the `CHANGELOG` of `compile-sources/js/ui/about.js` (versions, dates and items);
- files the repository tracks that are out of place in the root, or with uppercase letters in the name;
- files whose line endings are not the ones the repository keeps for them, and language files with CRLF;
- texts of the interface with an optional plural (`object(s)`).

It only warns: the build goes on. It should end with 0 warnings.
