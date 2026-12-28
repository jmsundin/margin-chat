# Explore: a walk through Wikipedia

A walk starts at one topic on the Explore map and follows Wikipedia links for a few steps, then lays
what it found out as a landscape. It is a way to see the shape of a subject before deciding what, if
anything, belongs in the vault.

The rule the whole feature keeps: **a walk never writes to the vault.** Topics reach the vault only
when the person saves one, the same as any other topic in Explore.

## Using it

- Pick a topic in Explore, then the walk icon in its menu. Choose the number of steps (1 to 4,
  3 by default) and the most articles to add (25 to 300, 100 by default), then **Walk**.
- Topics go on the map as the walk finds them, a few at a time, each beside the topic that led to
  it. A notice shows how far the walk has got, with **Stop**. Each group is written to the device as
  it is shown, so a stop, a failure or a closed tab keeps everything that was on screen.
- Nothing already placed moves while topics arrive (see "Showing topics as they are found"). When
  the walk ends the map stays as the walk left it; **Tidy** lays it out again in the chosen
  arrangement.
- **Let AI pick the links** (members with AI): AI chooses which of each article's links to follow.
  It can only choose among the links the article offers. The form shows an estimate before, and the
  closing message says what the picks cost. Without AI the walk follows Wikipedia's own order (links
  in the article's opening first) and costs nothing.
- **Use my map to steer** (shown with AI picks, on by default): see "The vault, read only" below.
- The arrangement menu has a second group, **Landscape**: Tiles, Clusters and 3D draw the walk
  grouped by its links, in levels. The map arrangements (Tree, Radial, Canvas and the rest) are
  unchanged. Picking a topic in a landscape gives the same menu as on the map.
- **Saved walks** in Explore's bar (under **More** on a phone) lists the walks saved to the account. Opening one adds it to the map
  without moving or removing what is there.
- The sidebar's **Explore** tab lists every topic on the Explore map and the saved walks. See "The
  sidebar's Explore tab" below.

## How a walk runs (`client/src/lib/exploreWalk.ts`)

Breadth first, one step at a time. For each article of a step it reads the article's outline
(`wikipediaArticleOutline`), keeps a shortlist of 24 links, takes up to 5 of them (AI's choice or
Wikipedia's order), and resolves the chosen titles to topics 50 per request. Near the article cap
the remaining room is shared between the articles of the step. Links between articles that both end
up on the map are kept as cross links; they are what the landscape groups by.

`runWalk` never throws for a stop or for Wikipedia failing part-way: it returns what it found and
says how it ended. It throws only when the starting article cannot be read.

The articles of a step are read, picked and resolved in small groups: 5 at a time, or 10 when a
step has more than 50 articles (`walkGroupSize`). Each group's new articles are handed to `onFound`
as soon as they are resolved, every article exactly once and in the order found. `keep` lets the
caller say an article is no longer wanted (the person removed it from the map), and the walk does
not read on from it.

## Showing topics as they are found (`client/src/lib/explorePins.ts`)

A tidy arrangement is worked out from scratch, so adding one topic would move all the others. To
show topics while a walk runs without the map jumping, the map is **held** from the moment the walk
starts: every topic on screen is pinned where it is, and each new topic takes the first free spot
beside the topic that led to it (to the right, going down; to the left for a branch that already
sits left of its parent). A topic is pinned as soon as it has been placed, so later groups cannot
move it. On Grid new topics fill the grid's free cells. Canvas keeps spots of its own, and the walk
writes the new topics' spots there. Focus shows one neighbourhood at a time and is not held.

- The view moves once, to the starting topic and its first branches, and after that only when the
  person moves it.
- The hold lasts after the walk, until **Tidy** or until an arrangement is picked. It is kept in
  memory only: reopening Explore shows the tidy arrangement.
- Picking another arrangement while a walk runs holds that arrangement from then on.
- **Tiles, Clusters and 3D** group topics by all their links, so a new topic can regroup everything.
  While a walk runs a landscape keeps drawing the map as it was when the walk began, its notice
  names the newest topics, and it regroups once, when the walk ends.
- A topic removed while the walk runs is not walked any further, and nothing is added under it.

### Wikipedia etiquette

Requests come from the reader's browser, as Explore's other Wikipedia requests do. A walk makes one
request at a time with a 150 ms pause between them, and batches titles with `|`, in line with
[API:Etiquette](https://www.mediawiki.org/wiki/API:Etiquette). A 429 or `maxlag` answer backs off
(`lib/wikipedia.ts`). Every topic is labelled as coming from Wikipedia and keeps the link to its
article ("Read on Wikipedia").

## AI link picks (`server/explore/walk.mjs`)

`POST /api/explore/walk/picks`. The device sends, per article, its title, the path that led to it
and the shortlisted link titles. AI answers with positions in each list, so it cannot name a link
the article does not offer. The server takes up to 20 articles a request; the device sends 5 at a
time (10 in a big step) so that topics show up as they are found, which makes about seven requests
for a walk of 100 articles and at most twenty for the largest walk. Calls run in fast mode and are metered like any other AI call (operation
`explore-walk`); one call at a time per account, 240 an hour. If a call fails, that step follows
Wikipedia's order and the closing message says so.

## Saved walks (`server/explore/walks.mjs`, table `marginchat_explore_walks`)

A walk is saved to the account after it ends or is stopped, one record per starting topic's tree, and
saved again a little after the tree changes (not while a walk is still adding to it; until the walk
ends its topics are on the device). `GET/POST /api/explore/walks`, `GET/PUT/DELETE
/api/explore/walks/:id`. At 50 walks a new one is refused rather than an old one deleted. Saved
walks are in the account export and are deleted with the account. Signed out, a walk stays on the
device only.

The table arrives with migration `0044_explore_walks.sql`.

## The sidebar's Explore tab (`client/src/lib/exploreSidebar.ts`, `ExploreSidebar.tsx`)

The left panel's Explore tab lists what Explore holds, outside the vault:

- **On this map**: every topic on the device's Explore map, as one tree per starting topic, newest
  starting topic first. This includes topics explored by hand. Each starting topic says whether its
  tree is saved to the account's walks or is on this device only. A map of eight or more topics gets
  a search field.
- **Saved walks** (signed in): the account's walks. One whose starting topic is on the map shows
  that topic; another is put on the map when picked, and its topics can be unfolded first (read from
  the account then).

Picking a topic chooses it in Explore, with its menu, and brings it into view only if it was out of
sight; in a landscape the group it is in opens. On a phone the sidebar closes. Nothing here writes
to the vault.

While Explore is open, `TopicExplorer` draws the list into the tab. While it is closed (and More map
tools is on), `KnowledgeGraphWorkspace` draws the same list from what Explore keeps on the device,
folded under one **Explored topics** row above the notes map's own panel; it reads nothing until the
row is on screen, and picking a topic there opens Explore on it.

## The landscape (`client/src/lib/walkLibrary.ts`)

The walk's links are grouped into communities at three resolutions (Louvain, `lib/graphCommunities`),
giving sections inside sections. A section is named after its most linked topic. The result is a
`LibrarySection`, the same shape the vault's Tiles, Clusters and 3D draw, so `ExploreLibrary` draws
it with the walk's own titles and previews.

## The vault, read only (`client/src/lib/walkSteering.ts`)

With **Use my map to steer** on, two things use the vault, and neither changes it:

1. **Topic group names go to AI.** The names of the topic groups the map shows (at most 40, biggest
   first) are sent with each pick request as `interests`, so AI can lean toward what the person
   already keeps notes on. Names only, never note text. A group the map could not name is called
   after the note at its centre, so a name can be a note's title. A group that holds a note hidden
   from AI is left out whole.
2. **Articles near a note are marked.** After the walk, the new topics' names and Wikipedia's
   one-line descriptions are embedded and compared with the vault's search index
   (`POST /api/explore/near-notes`, `vaultPassages.nearTexts`, 40 topics a request). A topic close
   enough to a note gets a mark and a line in its menu that opens the note. Notes hidden from AI
   never match. The embeddings are metered (operation `explore-near-notes`); a walk of 100 articles
   embeds about 100 short lines. The marks are kept on the device beside the Explore map and fall
   away when the topic is removed or the note is deleted or hidden.

With the switch off, or with AI picks off, nothing from the vault is read or sent.

## Not built yet

- Keeping a branch of a walk as one page in the vault (headings with Wikipedia's one-line
  description and a link).
- Drawing a walk in the Roadmap layout.
