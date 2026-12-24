# Everybody Eats, Served video

A Spotify Wrapped style video of one volunteer's year, built with
[Remotion](https://www.remotion.dev) and sized for Instagram Stories and Reels.
Everybody Eats is a charity, so it uses Remotion under the free licence for
non-profits.

## Where people see it

| Where | What |
|-------|------|
| `/admin/year-in-review` | Managers release it to everyone, pick the year, see how it's landing (opened, watched, shared), make the videos in batches, and see where everyone's video stands |
| `/admin/year-in-review/[userId]` | One person's video: watch it, download it, make it again, and see why they got their twin |
| `/dashboard` | A banner once it's on, for anyone with a completed shift that year |
| `/year-in-review` | The volunteer's video: player, then "Get the video" renders the MP4 on the server for Download / Share |
| Mobile home tab | A card that opens `app/year-in-review.tsx`, a WebView onto `/embed/year-in-review` |

Admins and volunteers are treated alike: everyone with a completed shift
that year gets a video.

**Managers:** every admin sees the admin page, its sidebar and command
palette entries, can watch anyone's video, and can open theirs before it's
switched on.

### The admin page

Four parts, in the order a manager needs them (`components/admin/year-in-review/`):

1. **Release** (`release-panel.tsx`): one sentence on whether the year is out,
   the year picker, and "Release 2026" / "Take it down" behind a confirmation.
   It says how many videos are already made, since anyone else's is made when
   they first open it.
2. **How it's landing** (`engagement-panel.tsx`): of everyone with a video,
   how many opened, pressed play, watched to the end and downloaded or shared
   theirs; first-time viewers and sharers per day; web versus app; and the
   same split by how many shifts people did. See Engagement below.
3. **Making the videos** (`rendering-panel.tsx`): what's rendering now, then
   either the form to start a batch or the batch under way with Pause and
   Stop; the batch pace; how much storage the videos take; earlier batches.
4. **Everyone's video** (`people-panel.tsx`): a bar of the year's videos by
   state (ready, made before the latest design, being made, waiting, failed,
   not made) whose legend filters the list, a search, and a paged table. The
   filter lives in the URL (`?state=&q=&page=`). Each row opens the person's
   page.

The page polls `GET /api/admin/year-in-review/overview` (every 4 seconds
while anything is rendering or waiting, every 30 otherwise) and
`GET /api/admin/year-in-review/people` for the list.

**One person:** `/admin/year-in-review/[userId]?year=` plays their video and
has the MP4 and "Make it again" (`?force=1` on
`POST /api/year-in-review/video`, managers only), which re-renders just that
person without waiting on the cache or a batch. That's how to see a change to
the video on a real volunteer's year.

### Engagement

What volunteers do with their video is recorded as `YearInReviewEvent` rows
(`OPENED`, `PLAYED`, `FINISHED`, `DOWNLOADED`, `SHARED`, each `WEB` or `APP`),
only for the owner's own video of the released year: admin previews before
release, and admins watching someone else's, never count
(`isTracked`, `lib/year-in-review-engagement.server.ts`).

- **Opened**: recorded on the server when `/year-in-review` (web) or
  `/embed/year-in-review` (app) renders the video.
- **Played / finished**: the player reports them with `sendBeacon` to
  `POST /api/year-in-review/events`, carrying a token the page signed
  (`createEventToken`). A token rather than the session because the app's
  web view only sends its bearer token with the page itself.
- **Downloaded / shared (web)**: the share panel reports Download clicks and
  completed `navigator.share` calls the same way. The file route can't tell,
  since the page fetches the MP4 ahead of a tap so Share opens instantly.
- **Shared (app)**: the app only downloads the MP4 when someone taps Save or
  share, so the file route records a bearer-token download as a share. This
  works for app builds already in the stores.

The admin numbers count each person once per step, and anyone further along
counts at every earlier step (`summariseEngagement`,
`lib/year-in-review-engagement.ts`, unit tested). There's no history from
before the events were added: the panel says when counting began.

### Batches

Rendering is the heaviest thing the server does: the shader backgrounds draw
on the CPU (SwiftShader), and that keeps every core a render can reach busy
however few frames it draws at once. So videos are made ahead of time in
batches a manager sizes, and every render is capped.

- **Starting one** (`POST /api/admin/year-in-review/batch { year, scope, size, minShifts }`):
  pick who (`MISSING`: never made or failed; `OUTDATED`: made before the
  current `VIDEO_DESIGN`; `ALL`), how many, and optionally a shift cut-off
  (`minShifts`, default 1: only people with at least that many completed
  shifts that year, stored on the batch). The overview sends each scope's
  candidates' shift counts (`scopeShifts`) so the form recounts for any
  cut-off without asking the server again. One batch runs at a time
  (`409` if one is open). The page estimates the time and storage from recent
  videos.
- **Nothing is queued up front.** A batch is a `YearInReviewBatch` row; the
  render loop takes one person into it at a time, most shifts first
  (`takeNextBatchVideo`, `batchCandidates`). So stopping a batch leaves
  nothing behind, each video uses that moment's numbers, and a batch never
  takes the same person twice or retries a failure on a loop.
- **Pause / Resume** (`PUT /api/admin/year-in-review/render { paused }`):
  pausing stops the batch video under way at once and puts it back in the
  queue. Videos people ask for still render while batches are paused.
- **Stop** (`DELETE /api/admin/year-in-review/batch`): closes the batch. The
  video it was on is let go and finishes without being counted.
- **People come first.** A video someone asks for always renders before any
  batch video. If a batch video is under way and less than half done, it is
  interrupted and put back; past half, it's left to finish.
- **Pace** (`PUT /api/admin/year-in-review/render { pace }`): how many of the
  server's cores a batch video renders on. Gentle is one, steady is half,
  fast is all but one, so the site always keeps a core to itself. Videos
  people ask for render at fast. Chrome is started through a small launcher
  script (`browserLauncher`) that holds it to those cores with `taskset` and
  runs it at the lowest CPU priority with `nice -n 19`; Chrome's GPU and
  renderer processes inherit both. Core pinning needs Linux: on a Mac the
  launcher only lowers the priority, and the page says the pace changes
  little there. A container CPU quota or cpuset is respected
  (`getRenderCapacity`).
- **Restarts:** `src/instrumentation.ts` calls `resumeRendersAfterRestart` a
  minute after the server boots (production only), so a deploy mid-batch
  carries on by itself. A render under way touches its row every 30 seconds;
  one that hasn't been touched for 2 minutes was cut off and goes back in
  the queue.
- **One process:** the loop, Pause and making way for a requested video all
  live in the web process, which runs as a single container. Two processes
  overlapping (a deploy and the container it replaces) are safe: a job is
  claimed with a database compare-and-set, and a render whose heartbeat is
  fresh is never taken by another process. Running several replicas for
  good would still need Pause and the interrupt moved out of memory.

The rules (who a batch takes next, when it's finished, cores per pace, the
estimates) are pure functions in `lib/year-in-review-batch.ts`, unit tested
in `year-in-review-batch.test.ts`.

**Size of the job:** a video takes about 3 minutes on 4 cores and comes out
at about 11 MB (`YearInReviewVideo.sizeBytes` records each one). A year of
1,600 volunteers is therefore roughly 17 GB of storage and three to four
days of rendering at full speed, longer at a gentler pace. The 3 minutes is
an estimate: with the film grain the video used to carry it took 6 on the
server, and taking the grain off halved the time in a local benchmark (see
"What a render spends its time on" below). The admin page's own estimates
come from the videos actually rendered. Supabase's default upload limit is
50 MB per file, well clear of this.

### Rendering on the server

"Get the video" (web) and "Save or share video" (app) call
`POST /api/year-in-review/video`, which queues a `YearInReviewVideo` job and
answers straight away; the page polls `GET` for progress. A single loop inside
the web container renders queued jobs one at a time with `@remotion/renderer`
and Chrome Headless Shell, held to some of the server's cores and at low CPU
priority so the site stays responsive (see Batches above). Requests never
wait on a render: Cloudflare cuts requests off at 100 seconds.

- **Caching:** a finished video is reused until the person's stats change. A
  year in progress moves daily (the Everybody Eats totals), so a video under
  a day old is reused regardless. Failed renders are retried on the next ask.
  After changing how the video looks or sounds, bump `VIDEO_DESIGN` in
  `lib/year-in-review-render.server.ts` so finished videos render again.
- **Restarts:** a render cut off mid-way (deploy, crash) is picked up again
  once its row has gone 2 minutes without the renderer's heartbeat: shortly
  after the server boots in production, otherwise the next time anyone asks
  or polls.
- **Storage:** a private bucket, `year-in-review`: its own Supabase bucket
  (created on first upload), or a folder in the private R2 bucket, depending on
  `STORAGE_PROVIDER`. Files are served only through `/api/year-in-review/video/file`, to
  the owner or a manager. With no storage set up (local dev, CI) they go to
  `$YEAR_IN_REVIEW_VIDEO_DIR` or the OS temp dir.
- **Access:** session or the app's bearer token. Managers may pass `?userId=`
  and `?year=` for anyone's video (`lib/year-in-review-access.server.ts`).
- **Image:** CI runs `npm run video:bundle` after `next build`; the Dockerfile
  copies `remotion-bundle/` (source maps included: the renderer reads them),
  installs Chrome's shared libraries and colour emoji, and fetches Chrome
  Headless Shell into `node_modules/.remotion`. `next.config.ts` ships
  `@remotion/renderer` and every package it depends on whole into the
  standalone output, because file tracing misses the native compositor and
  picks ESM builds where the renderer `require()`s CommonJS ones. Locally,
  run `npm run video:bundle` once before asking for a video.
- **Resources:** a render holds Chrome (~0.5-1 GB RAM) for a few minutes:
  about 3 on 4 cores, since the shader backgrounds draw on the CPU.
  Videos render on demand, or in a batch from the admin page; never all at
  once when the year is released.

### What a render spends its time on

Measured in December 2026 on the sample volunteer's full 60-second video,
with the server's settings (`gl: "swangle"`, 2 tabs) on an M1 Pro. The
server is slower; the proportions are what carry over.

| Video | Render | MP4 at CRF 31 |
|-------|--------|---------------|
| With the grain | 308 s | 41.6 MB |
| Without it (today's video) | 149 s | 5.6 MB |
| With the grain, no shader backgrounds | 127 s | 41.6 MB |
| Neither | 82 s | 2.8 MB |

The sizes are all at CRF 31, the setting the grain needed, so the rows
compare like for like. Renders now use CRF 23, where today's video is
10.8 MB and takes the same time (152 s in the same test; a few seconds
either way is run-to-run noise).

- **Full-frame blend modes are slow without a GPU.** Most of the grain's
  time was Chrome compositing its two `mix-blend-mode` layers on the CPU:
  the same noise with plain blending took 87 ms a frame, against 159 ms
  blended and 75 ms with no grain. Think twice before laying a blend mode
  over the whole frame.
- **Noise is what makes a file big.** The grain, not the picture, was most
  of the 42 MB, and it forced CRF 31 to stay under Supabase's 50 MB.
  Without it renders use CRF 23 (`remotion.config.ts` and the render
  queue): about 11 MB, and the smooth backgrounds no longer block up.
- **The shader backgrounds are about 45% of what's left.** The heaviest
  are Liquid Ether (crew, docket), Gradient Waves (rhythm) and Line Spiral
  (intro). Every volunteer gets the same backgrounds, so they could be
  rendered once and played back as video; that hasn't been tried.
- **More tabs don't help.** 1, 2 and 4 tabs took the same time: the tabs
  share one software renderer, and that's the bottleneck.
- **A faster x264 preset doesn't either:** `ultrafast` saved about 5% and
  more than doubled the file.
- **A GPU does:** `gl: "angle"` on the same machine rendered about four
  times faster.

To measure a change, bundle it (`npx remotion bundle --out-dir=...`) and
time `renderMedia` over a `frameRange` with those settings, before and
after.

### In the app

The app opens `/embed/year-in-review` in a WebView with its bearer token as
an `Authorization` header (`getMobileUserFromHeaders`), so the player updates
without an app release. `/embed/*` pages render without the site header and
footer. The app's own "Save or share video" button asks for the MP4, shows
progress, then downloads it with the token and opens the share sheet. The
home card asks `GET /api/mobile/year-in-review` whether to show.

### Full screen

Where the browser has the Fullscreen API (desktop, Android Chrome, iPad) the
player uses it. iPhone browsers and web views don't have it for anything but a
`<video>`, so there the player shows its own button and goes full screen
inside the page: fixed over everything on black, with the body pinned so the
page behind can't scroll (`usePageFullscreen` in
`components/year-in-review/year-in-review-player.tsx`). Safari keeps its own
bars. Escape leaves.

A web view only covers part of the app's screen, so the page also posts
`{ type: "served-fullscreen", expanded }` to `window.ReactNativeWebView`, and
the app hides its header and share bar while `expanded` is true
(`mobile/components/year-in-review-player.tsx`). Android's back button leaves
full screen first. An app build from before this simply ignores the message,
and the video fills the web view only.

## Making a video from the command line

```bash
cd web
npm run video:props -- volunteer@example.com 2026   # year defaults to this NZ year
npm run video:studio -- --props=out/year-in-review/<userId>-2026.json
npm run video:render -- --props=out/year-in-review/<userId>-2026.json
```

`video:props` reads the database in `DATABASE_URL` and writes the props JSON
to `out/` (gitignored). Studio runs on http://localhost:3200 and shows a
sample volunteer when no `--props` is passed. Renders land in `out/` as
`everybody-eats-served-<year>-<name>.mp4`.

## What it shows

| Scene | Data | Shown when |
|-------|------|-----------|
| Intro | Logo, avatar (profile photo, else their initial), first name, year | Always |
| Shifts | Completed shifts, hours | Always |
| Meals | People served on their nights (all report types) and food saved | They have day reports |
| Rhythm | Shifts per month, favourite weekday | Always |
| Roles | Every shift type ranked by count, beside the go-to role's photo; 12 or more run down two columns without the photo (`rankingLayout`) | Always |
| Crew | Volunteers on the same nights, and the friends made that year (up to 5 faces, then "+N more") | Anyone else was on |
| Regulars | Their regular crew: the top 3 friends by shared nights, with how many, the night they usually shared and the shift type they most often worked together | A friend shared a night |
| Twin | Their near-anonymous "mahi twin" (initials only) from another restaurant (see below) | They have a home restaurant and someone at another one matches |
| Achievements | Every achievement unlocked that year as a plate on the table, in unlock order (`plateLayout` picks the columns; a lone one gets its description) | Any unlocked |
| Top percent | Rank by shifts among that year's volunteers | Top 25% |
| Together | Everybody Eats meals, service nights, volunteers, hours | Always |
| Docket | Summary as a kitchen docket | Always |
| Outro | Thanks and sign-off | Always |

A shift counts once it's CONFIRMED and has finished, the same basis as hours
and achievements elsewhere. A year in progress covers the year so far.
Friends with `PRIVATE` visibility are never named. "Friends made" counts
friendships accepted that year either way round; a count names no one, so
private friends count too.

### Mahi twin

After Spotify Wrapped 2026's Audio Twin. The twin always comes from a
different home restaurant (most shifts that year) than the volunteer's
own, anywhere in the country. The twin is whoever's year was most alike
(`twinScore` in `lib/year-in-review.ts`). It starts at 35% the mix of shift
types, 25% the nights of the week, 10% the busy months and 30% how big a
year each put in (`TWIN_WEIGHTS`), and admins can change all four. Habits
are shares rather than totals, so a quiet year and a busy one with the same
rhythm still match on rhythm.

Size is also a gate, not only a weight. A single shift lines up perfectly
with a regular's top role, night and month, so it scores 1 on every habit
however little volume counts; that put hundreds-of-shifts regulars next to
one-shift volunteers. `rankTwins` compares shift counts on a log scale
(`TWIN_VOLUME_FLOOR`, roughly a three to fourfold difference) and ranks
everyone out of that band below everyone in it, whatever they score.
Volunteers with no one in their band still get the closest match going, so
the scene never empties. Exact ties go to the lower user id, so a video
never changes twin without the data changing.

Admins can see the whole ranking under "Why this twin" on the admin page
(`GET /api/admin/year-in-review/[userId]/twin`), which reads it from the
same `rankTwins` the video uses. Every part is shown as a score out of 100%
with the count behind it, against the volunteer's own year on the first
row, and a row expands into the counts on both sides: shifts by type, by
night of the week and by month. That is usually what explains a part
scoring lower than the one-line summary suggests, since each part compares
the whole spread, not just the top one.

The same page tunes the match. The four weights and the size floor are
sliders; the page re-ranks the whole pool itself as they move, because the
parts don't change with the weighting, and says when the twin would change.
"Use this for every video" saves it as a site setting
(`YEAR_IN_REVIEW_TWIN_WEIGHTING`, read by `getTwinWeighting`) that every
video made from then on uses; videos already rendered keep the twin they
were made with until they're generated again. Anything missing or out of
range in that setting falls back to `DEFAULT_TWIN_WEIGHTING`, so a bad row
can never stop a video being made.

The scene is titled "Your volunteer twin", over two overlapping circles
that glide in and bump together on the beat: the volunteer's own photo
(or initial) and their twin's initials on peach ("?" with no name on
file). The twin stays close to anonymous, as Spotify's does: the video
shows their initials, restaurant ("They volunteer at Wellington"),
go-to role, usual night, shifts that year and the year they started
(their first shift or sign-up, whichever came first), never a name or
photo. Volunteers with `PRIVATE` friend visibility are never anyone's
twin. The last line says what the two share: role and night, then either
alone, then busiest month, else "Same mahi, different kitchen."

## Look and motion

Type is Figtree throughout, not the brand's light Fraunces, which broke up
over the moving backgrounds: extra-bold headlines set tight with an italic
phrase ("Kia ora, *Aroha*"), sentences at medium and semi-bold, and
JetBrains Mono on the dockets (all from `@remotion/google-fonts`).
`fitFontSize` sizes headlines from Figtree's average glyph width. Colour is
the site's cream, forest, soft sun (`#f8fb69`) and peach.

Scenes flick up over each other like story cards: the next scene pushes
the last up off the top of the frame on the beat (`components/push.tsx`),
and each scene's entrances wait until it has mostly arrived
(`REVEAL_SECONDS` in `components/motion.tsx`). The intro is a type poster:
the logo up top, then one centred group of the avatar, the greeting, the year
as big as the frame allows (landing with a thump) and the tagline right under it.

Photos sit in rounded cards with a slow push-in (`components/photo.tsx`):
the photo the mobile app shows on the volunteer's go-to shift type in the
roles scene (`shift-photos.ts`
mirrors the app's `getShiftThemeByName`; keep them in step). They are the
app's shift cover photos, cropped so nobody's face is in frame except in
the dining room and catering spread, in `public/year-in-review/`.

Every cut lands on the beat. The music runs at 120 BPM (`BEAT` in
`timeline.ts`), so a beat is exactly 15 frames; scenes are whole beats long,
scene starts are rounded from the running beat count so they never drift,
and the hero number in each scene lands on a beat too.
Big counts climb from zero (`components/climb.tsx`), fast then easing in,
the figure widening as it grows, then squash into place with a click
(`useSquash`, after the kinetic-type idea of letters set under pressure).
Odometer reels were tried and dropped: the figures looked broken
mid-roll. Lines of display type
rise word by word out of a mask (`Words`).

Scene by scene: shifts set down as dots while the count steps; the role
name runs as two tickers against each other, one filled and one outlined;
the months grow as a plain bar chart; the crowd count climbs over
stirred liquid colour (a sunflower of dots was dropped: it ran behind the
type) and the year's new friends pop in face by face; the regulars land
one a beat; the year's achievements are set down one by one as plates, each
with a ring of light as it lands; the top-percent number counts down and lands with a thump; the
twins walk in and meet with a glow between them; the docket prints and is
stamped; the outro holds still (no moving background) and lights up
the site's dining-room mural (from marketing-cms, as a WebP mask tinted
cream).

Every scene's colours are in `sceneColors` in `theme.ts`.

The texture follows Spotify Wrapped 2026: a moving background in every
scene, pulsing to the music.

- **Backgrounds** (`components/background.tsx`, per scene in
  `sceneBackground` in `theme.ts`): WebGL shaders adapted from
  [React Bits](https://reactbits.dev) backgrounds (MIT + Commons Clause),
  mixed so the video keeps changing texture:
  - **Heatwave** (`heatwave.tsx`), the thread through most scenes: heat-map
    arcs rise from the top and bottom edges, mostly in the margins
    Instagram covers, and every beat kicks them out with a heat wave.
    Scenes with their own artwork get one edge.
  - **Line Spiral** (`line-spiral.tsx`) opens the video: bloomed lines
    spiralling down a tunnel that surge on every beat and send a pulse of
    light down it every other beat.
  - **Gradient Waves** (`gradient-waves.tsx`) carries the rhythm scene: a
    rolling sea with a swell rolling in every other beat.
  - **Liquid Ether** (`liquid-ether.tsx`) for the crew: colour stirred
    through a liquid, with a push across the stroke every other beat. It's a
    real fluid simulation, so each frame re-runs it in fixed 60 Hz steps
    from the start of the scene (stepping on from the tab's last frame when
    frames come in order) with inputs that are pure functions of time.
  - **Lightfall** (`lightfall.tsx`) for the achievements, at a fifth of
    full strength: streaks of light falling down a tunnel under a glow,
    warping on every beat. The docket used it at full strength until
    December 2026, when it proved too busy; the docket now sits on the
    crew's Liquid Ether with the beat pushes off (`bursts: false`).
  - **Light Tunnel** (`light-tunnel.tsx`) for the top percent, as ink on
    the sun scene: cables streaming to the middle, with a surge of light
    rushing down them every other beat.
  - **Acid Squares** (`acid-squares.tsx`) behind the Everybody Eats totals:
    a floor of dark glossy tiles on a swell, a ripple rolling out every
    other beat. Lit low (`brightness`) so the totals read over it.
  - **Aurora** (`aurora.tsx`) behind the regular crew: a curtain of light
    kept to the top of the frame (`reach`), above the names. React Bits
    dims its colours towards a glow on black; over a coloured scene that
    reads as murk, so the curtain keeps its full colour, with a tighter
    edge for the tall frame. It drops in as the scene opens and lifts every
    other beat.

  The ports are deterministic, because a renderer draws frames in any order
  and in parallel tabs: time comes from the frame number, the mouse and
  wall clock are gone, and clicks became beats. `components/webgl.tsx`
  holds the shared canvas hook and bloom passes. Canvases draw at half
  resolution and are scaled up. A canvas keeps its one WebGL context for as
  long as it is on the page (React runs the hook's effect again over the
  same canvas under Strict Mode, and when the router hides a page and shows
  it again) and hands it back when it leaves; if the browser takes a
  context away, the hook sets up and draws again once it is restored. The
  server has no GPU, so renders pass `gl: "swangle"` (SwiftShader); without
  it headless Chrome has no WebGL and the backgrounds come out blank. Render
  locally with `--gl=swangle` to see what the server will.
- **No film grain.** Until December 2026 strong grain lay over the whole
  frame, as two `mix-blend-mode` layers (`soft-light` and `multiply`) of
  one noise tile. It was the costliest thing in the video and came out:
  see "What a render spends its time on" above.

The kawakawa illustration is cropped along its top edge, so it hangs from
the top of the frame (behind Instagram's header), never mid-frame.

## Readability

Most people watch this on a phone, where the 1080px frame is about 390pt
wide: 36px of type is roughly 13pt. Keep to these when adding or changing a
scene:

- No text under 32px (about 11pt on a phone), and sentences at 36px or more.
  Lists that shrink to fit (roles, achievements, new friends) stop at 28-32px.
- Text on the green scenes is cream, sun or white. `forest200` is for
  shapes and borders only: as text it falls under 4.5:1 on `forest500` and
  sinks into the moving backgrounds.
- Hierarchy comes from size and weight, not from dimming the colour.
- A line that a bright background can drift behind (the intro's tagline,
  the docket's closing line, names under the new friends) gets a soft dark
  halo (`textShadow`).

## Sound

An upbeat music bed with sound effects timed to the motion: a whip
as each scene flicks up, a click as each count lands, dots stacking in the
tally, a marimba run up the month bars, a shimmer as the crowd count climbs, a
confetti pop and a ting as each achievement's plate lands (one per half beat
for a long run), a bell when the top
percent lands, the twins meeting, the docket printer stepping and
the stamp coming down.

**Trial (December 2026):** the bed is currently `music-hitslab.mp3`, the Pixabay
track "Upbeat" by HitsLab (`hitslab-upbeat-upbeat-music-300654.mp3`). The
original runs at about 125 BPM, so it was slowed 4% with `atempo=0.96` (pitch
kept) to sit on the 120 BPM grid, and trimmed to start on its first full-groove
beat (3.655 s in), 62 seconds long. Confirm the licence on the track's page
(Pixabay Content License, no attribution) before shipping, and note that
Instagram may still Content ID match registered Pixabay tracks. The synthesised
bed below is still generated to `music.mp3` as the fallback; set `MUSIC_FILE`
in `components/sound.tsx` back to it (and `MUSIC_VOLUME` to 0.3) to revert.

The synthesised music is a 120 BPM house-pop groove in D (Bm G D A): four-on-the-floor
kick, claps on two and four, offbeat hats and bass, and wide saw chords
that duck on every kick, so the music pumps in time with the backgrounds. The kick
drops out for one bar halfway through. It isn't tied to any scene, since
scenes come and go per volunteer. `BPM` in the sounds script and in
`timeline.ts` must match.

- `components/sound.tsx` places each effect (`<Sound name at volume>`),
  mounted only while it plays; `MIX` lifts them all together and
  `MUSIC_VOLUME` sets the bed. A full render peaks around -4 dBFS.
- Whoosh, whip, page turn, mouse click and ding come from Remotion's sound
  library, copied into `public/year-in-review/audio/`. Everything else,
  music included, is synthesised by `npm run video:sounds`
  (`scripts/year-in-review-sounds.ts`), so Everybody Eats owns it and
  Instagram's copyright matching has nothing to flag. Volunteers can still
  turn the video's sound down and add a song in Instagram.
- The web player plays audio through a pool of shared `<audio>` tags on
  phones (`numberOfSharedAudioTags`); raise it if a scene ever stacks more
  sounds at once.

## Instagram fit

- 1080 x 1920 (9:16), H.264, yuv420p, 30 fps, AAC audio at 128k.
- Content stays out of the top 250px and bottom 400px, where Instagram draws
  its own UI (`layout` in `src/remotion/year-in-review/theme.ts`).
- With every scene it runs 115 beats, 57.5 seconds, under the 60 second
  Story limit. `timeline.test.ts` guards this, and that every scene starts
  on a beat.

## Code

| Path | Role |
|------|------|
| `src/lib/year-in-review.server.ts` | Prisma queries, builds the props |
| `src/lib/year-in-review.ts` | Pure aggregation (unit tested) |
| `src/remotion/year-in-review/schema.ts` | Zod props schema shared by both sides |
| `src/remotion/year-in-review/timeline.ts` | Scene order, optional scenes, beat grid, duration |
| `src/remotion/year-in-review/scenes/` | One component per scene |
| `scripts/year-in-review-props.ts` | CLI behind `video:props` |
| `src/lib/year-in-review-settings.ts` | On/off switch and year (site settings, category `YEAR_IN_REVIEW`) |
| `src/lib/year-in-review-render.server.ts` | Render queue: request, claim, render, store; batches, pause, the core and priority cap |
| `src/lib/year-in-review-batch.ts` | Pure batch rules: who's next, cores per pace, estimates (unit tested) |
| `src/lib/year-in-review-admin.server.ts` | What the admin page shows: overview, people list, one person |
| `src/lib/year-in-review-engagement.ts` | Pure engagement numbers for "How it's landing" (unit tested) |
| `src/lib/year-in-review-engagement.server.ts` | Records engagement events, signs the browser's event token, reads the numbers |
| `src/instrumentation.ts` | Picks rendering back up after a restart |
| `src/lib/year-in-review-video-storage.server.ts` | Private bucket (or local disk) for the MP4s |
| `src/app/api/year-in-review/video/` | Request / poll, and the file itself |
| `src/app/api/year-in-review/events/` | Plays, finishes, downloads and shares reported by the browser |
| `src/components/year-in-review/` | Player, share panel and its polling hook, dashboard banner |
| `src/app/admin/year-in-review/` | Admin page, and `[userId]/` for one person |
| `src/components/admin/year-in-review/` | Release, engagement, rendering and people panels; the person page |
| `src/app/api/admin/year-in-review/` | Settings, `overview`, `engagement`, `people`, `batch`, `render`, twin routes |
| `scripts/year-in-review-sounds.ts` | Synthesises the music bed and sound effects (`npm run video:sounds`) |
| `remotion.config.ts` | Entry point, Studio port, codecs |
