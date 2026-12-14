# podsub

Podcast transcription + side-by-side transcript player.

- `server/` — Hono backend: serves audio, transcribes via OpenRouter
  (`microsoft/mai-transcribe-2.5` by default), caches transcripts in `podcasts/`.
  Choose MAI Transcribe 2.5, Qwen3 ASR 1.7B, or Voxtral Small Transcribe 3.0
  (`mistralai/voxtral-small-transcribe-3-0`) in Settings.
- `web/` — React SPA (Vite): podcast list + player with clickable transcript.

Use the **sparkles** button beside any transcript line to translate it into English
and explain its meaning, grammar, and useful expressions (with pinyin for Chinese).
Choose the model under **Settings → AI translation & explanation**; DeepSeek V4.1
Flash is the default. This reuses `OPENROUTER_API_KEY` on the server. Only the
selected line and its immediate neighbors are sent on demand, and repeated
explanations are cached in memory (up to 200 entries, cleared on server restart).
Timestamp seeking and dictionary word lookups continue to work as before.

Podcast search and the episode-list podcast picker accept Chinese titles or full
pinyin: `gushi`, `gu shi`, and `gù shì` all find `故事`. Matching ignores case,
spacing, punctuation, and tone marks; use `ü` or `v` for the ü vowel. Simplified and
traditional titles are supported, including mixed Chinese/English names. The
pronunciation dictionary loads locally on the first Latin-letter search and
aliases are cached; no AI or external search service is used. Initials and episode
title pinyin search are not included.

Episode lists return only the metadata needed for browsing, playback progress,
and transcript actions, plus a podcast summary. Full episode descriptions and
audio metadata are fetched when opening the player, not for every list row.

Feed refreshes reuse saved HTTP validators (`ETag` and `Last-Modified`), skipping
parsing and database writes when the host returns `304 Not Modified`. At most
three feeds refresh concurrently; imports of the same URL share an in-flight
request. Validators are saved atomically with the imported metadata and episodes.

## Transcript search

Open **Search** to find a literal word or phrase across saved transcripts, optionally
scoped to one podcast. Results highlight every match in a passage and link to the
player near the first matching word. Played/archived episodes are included. Search
works with even one-character Chinese queries and ignores letter case; pinyin,
fuzzy matching, simplified/traditional conversion, and phrases spanning separate
transcript passages are not included.

On touch devices, long transcripts show only nearby lines in the player.
Use **Search** to find words anywhere in the episode.

Search stays in SQLite: a small derived passage table reuses the original word
timestamps, without a separate search service, full-text index, or generated audio
clips. Existing transcripts are backfilled on server startup; transcription writes
replace the affected episode's search rows atomically. Only the latest transcript
version shown by the player is searchable. Passages store Unicode-lowercased text,
so queries do not lowercase the entire library repeatedly. One matching scan feeds
both the result page and its exact total, including empty/out-of-range pages.
To rebuild the derived data manually:

```
pnpm --filter @podsub/server rebuild:search
```

Player links accept `?t=123.4` (seconds), overriding the saved resume position.
Browsers that block autoplay require pressing Play. Audio retention is unchanged:
an evicted audio file is streamed from the original host, so a searchable transcript
does not guarantee the audio will remain available upstream.

## Prerequisites

- Node.js + `pnpm`
- `ffmpeg` and `ffprobe` on your `PATH` (audio chunking, timestamp probing, and clip export)

## Configuration

Transcription calls OpenRouter, so it needs an API key:

```
cp .env.example .env   # then set OPENROUTER_API_KEY
```

Without a key the app still runs and plays audio, but transcription
requests fail upstream.

### Anki vocabulary underlines

To underline potentially unknown Chinese words in red, open **Settings → Anki
vocabulary**. Choose a deck, note type, and field containing one target word per
note. To count words from example sentences too, choose a sentence field. For
notes with `Target` and `Expression` fields, select them as the target and
sentence fields, respectively, then choose **Import reviewed words**.

Run Anki with AnkiConnect for the import and use the shared **Test connection**
button to load decks and fields. Imported words are saved in PodSub’s server
database and are available with Anki closed. Import again to add newly reviewed
words. Each import marks the words it finds as known and leaves other words
alone. If you previously saved vocabulary settings, use your existing selection
to run the first import.

A card in the selected deck or its subdecks contributes words once it has been
answered at least once. PodSub keeps the target word whole and splits the optional
sentence field into individual words using the same Jieba segmenter as transcripts.
Anki formatting is stripped, and simplified and traditional forms are matched
separately.

Hover or focus a transcript word and press **K** to mark it known or **U** to
mark it unknown. You can also open the word’s dictionary dialog and use **Mark
known** or **Mark unknown**. Manual choices are saved on the server. A later
import can mark an unknown word known if it finds that word in Anki. Before you
import any words, only words you manually mark unknown are underlined. The
Settings toggle hides underlines in your browser without deleting vocabulary.

## Development

```
pnpm install
pnpm dev
```

Open http://localhost:5173 (Vite proxies `/api` and `/p` to the backend on :3000).

## Other scripts

```
pnpm lint        # oxlint
pnpm fmt         # oxfmt
pnpm typecheck   # tsc in all packages
pnpm build       # build all packages
```

The server and web `build`, `typecheck`, `test`, and `dev` scripts rebuild
`@podsub/schemas` first. This also applies to filtered commands such as
`pnpm --filter @podsub/server typecheck`, so fresh checkouts and deployments with
cached `packages/schemas/dist` never check against stale shared declarations.
Use these package scripts rather than calling `tsc` directly when deploying.

## Production (self-host)

```
pnpm install
pnpm build
PORT=3000 node server/dist/index.js
```

The web build prepares the lookup buckets automatically. On upgrade it can
convert an existing `web/public/zh-dict.json` without downloading it again.

The backend serves the built UI itself on `:$PORT` (default 3000), so one
process is all you need — expose it on your LAN directly or put a reverse
proxy in front. Persist `server/data/` (SQLite) and `podcasts/` (audio
cache) across restarts.

Playback, clipping, and transcription share complete audio downloads. A cold
playback request still streams immediately; concurrent consumers reuse the finished
file. Partial upstream range responses are forwarded, never saved as complete files.
Audio cache filenames include the enclosure URL hash, so changed enclosures cannot
overwrite each other. Legacy unversioned files age out normally; the first request
after this upgrade downloads the source-versioned copy.

Parsed transcripts and segmented display lines share a 20-entry in-memory LRU.
Lightweight database revision checks invalidate stale entries, including same-second
rewrites and writes from other processes. Schema migrations and search backfills
run automatically at server startup.

Podcast artwork is resized to fit within 1024 × 1024 (without upscaling), encoded
as a quality-80 JPEG, and saved in SQLite on its first successful request.
Thumbnails and Anki exports reuse that optimized image, including after server
restarts, without contacting the image host again. Previously saved originals are
optimized locally on their next use. A changed artwork URL in the feed triggers a
new download; deleting the podcast also deletes its saved image. Downloads retain
the 10 MB size cap and upstream URL safety checks; decoding is limited to 25 megapixels.

## Install as an app (PWA)

The production build includes a web manifest, home-screen icons, and a service
worker. Serve it over **HTTPS** (localhost is also supported). Plain HTTP on a
LAN IP does not enable service workers or normal PWA installation.

- Chrome/Edge: use the browser’s Install app action.
- iPhone/iPad: open in Safari, then Share → Add to Home Screen.

After an online visit, opening the app without a server connection displays an
offline page with retry links. Audio, transcripts, feeds, and Anki export still
require the server; the service worker does not cache API responses, podcast
audio, or the generated dictionary. Static UI assets are precached per build.
Updates activate after all existing PodSub windows/tabs close, so a new deployment
does not reload an active player. Development (`pnpm dev`) does not register a worker.

Run `pnpm --filter @podsub/web test` for dependency-free PWA regression tests.
To check in a browser, build and serve production over HTTPS or localhost, visit
once, then reload so the worker controls the page. In DevTools → Application,
check the manifest/icons and activated worker; simulate Offline and open a player
deep link to check the fallback. Reconnect and retry. Verify audio seeking and
API writes online, and deploy a second build while playing to check that it waits
until existing windows close before activating.

## Audio regression tests

Run `pnpm --filter @podsub/server test` with ffmpeg/ffprobe installed. Tests check
decoded chunk timing at 8 kHz and 44.1 kHz, invalid trailing fragments, valid short
endings, and source-aware cache validators.

On older FFmpeg releases, incorrect MP3 encoder-delay metadata can discard
speech from the final chunk. Chunking detects this and independently re-encodes
that ending from the source.

Audio and clips are cached with revalidation against the current local source.
This does not refresh an upstream enclosure while its downloaded file remains
cached. Previously stored year-long browser responses may require a cache clear;
existing transcripts need retranscription to pick up corrected chunk timestamps.

## Dictionary

Chinese word-hover definitions use [CC-CEDICT](https://www.mdbg.net/chinese/dictionary)
(CC BY-SA 4.0). The web build and dev server reuse existing buckets, convert
the old dictionary, or try to download CC-CEDICT if neither is present.
If the download fails, the app can still build, but definitions need the data.
To retry or refresh it, run the command below and rebuild if serving production.

```
pnpm --filter @podsub/server build:dict   # → web/public/zh-dict-v1/
```
