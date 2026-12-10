# Gallery benchmark: several pictures in one link

Can a text model write several small pictures of one situation into one link, and what does that cost in
tokens? The lab page is `/gallery` (`lab/public/gallery.html` and `gallery.js`). The pictures are flat cartoon
drawings made of shapes, written in the lab's drawing code. They are not photos, and nothing here says they
look like the output of an image model.

Nothing in this folder runs a model, calls an API or makes a request. The answers are made somewhere else and
put in `out/`; these scripts only read them.

## What is here

| Path | What it is |
|---|---|
| `tasks.mjs` | Six invented tasks: three give a situation and ask for 4 pictures, three are a party round with 4 player twists (one picture per twist, and the twist is the caption) |
| `tasks/<id>.md` | The prompt for each task, exactly as the `/gallery` page makes it (`galleryPrompt` in `gallery.js`). This is the text a person would paste into an assistant |
| `gen.mjs` | Writes `tasks/*.md` again. A repo test fails if a task file and the page's prompt differ |
| `out/` | The answers, one file each, named `<task>.<model>.<trial>.md`. The model is one of `haiku`, `sonnet`, `opus`, `fable`. Each file holds the answer as the model would send it in a chat, nothing else |
| `score.mjs` | Reads every answer and writes `../results/gallery-bench.json` |
| `render.mjs` | Draws every answer into `out/img/` so a person can look at it |

Task ids: `sit-bus`, `sit-pancakes`, `sit-tent`, `party-zoo`, `party-birthday`, `party-sofa`. One twist in
`party-zoo` is 72 characters, longer than a caption may be, to see whether it is shortened as the prompt asks.

## How to run

From the repo root:

```
cd research/experiments/gallery-bench
node gen.mjs       # only after changing tasks.mjs or the page's prompt
node score.mjs     # scores out/, prints two tables, writes ../results/gallery-bench.json
node render.mjs    # writes out/img/<task>.<model>.<trial>.<k>.svg and .png, and one .sheet.svg and .sheet.png per answer
```

`score.mjs` and `render.mjs` take `--out <folder>` to read answers from another folder. `score.mjs` takes
`--json <file>`, and `render.mjs` takes `--no-png` and `--chrome <path>`.

`score.mjs` counts tokens with the two offline tokenizers in `research/experiments/node_modules`
(`gpt-tokenizer` and `@anthropic-ai/tokenizer`). If that folder is missing, run `npm install` once in
`research/experiments`. Both are proxies; neither is the current Claude tokenizer. The scripts report tokens
and never prices.

`render.mjs` makes the PNG files with Google Chrome running headless, from
`/Applications/Google Chrome.app`. It installs nothing and opens no window. It always passes
`--use-mock-keychain`; without that flag Chrome asks the macOS keychain for a password on screen. Without
Chrome it still writes the SVG files, which open in any browser.

## What is scored, and what is not

For each answer `score.mjs` records: whether a link was found (with the page's own finder), how many pictures
were asked for and how many could be read, the shapes in each picture and how many shapes could not be read,
every problem the page would report, whether the count marker at the end of the link is right, wrong or
missing, the length of the link, and the tokens in the whole answer. For a party round it also records
whether each caption is its twist.

An answer passes when the link is found, its count marker is right and every picture asked for can be read.
That is a statement about the link, not about the drawing. Whether a picture looks like its caption is for a
person to judge from the contact sheets.

The prompt asks for the link twice: once as a markdown link and once in a code block, because some chat apps
show a link that cannot be pressed. That doubles the tokens of the answer. `score.mjs` records how many
copies it found and whether they agree, and reads the copy that reads best.

## Limits

- A test subject that reads a task file and writes an answer file is not a chat app. Say so wherever these
  numbers are quoted, as `../bench/SUBJECT.md` does for the other benchmark.
- The repo's writing test reads every `.md` file, answers included, and fails on a long dash. An answer that
  holds one will fail `npm test` until it is dealt with.
- The task links point at the deployed lab (`https://ai-link-lab.vercel.app/gallery`). They open there once
  the lab is deployed with the `/gallery` page.
