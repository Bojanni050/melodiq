# MelodIQ — User Guide

**Versie: 202612121640**

> AI Music Generation Web App

---

## What is MelodIQ

MelodIQ is a web app that lets you create music using AI providers. You describe your song in plain language, optionally generate lyrics and style prompts with AI, then produce audio tracks through connected music generation services.

---

## Quick Start

1. **Open the Studio** — the Create page is the main workspace
2. **Describe your song** — use the Style & Prompt textarea to describe genre, mood, instrumentation, tempo
3. **Set lyrics** — either write your own or use the AI lyrics generator (see below)
4. **Pick a provider** — choose from Lyria, PoYo (Suno), or Tempolor
5. **Give it a title** — required for instrumental tracks; auto-generated for vocal tracks if left empty
6. **Hit Generate** — the app sends everything to the chosen provider and saves the result

---

## Studio Form Sections

### Structure (top section)

Pick how your song should be arranged. Presets cover pop, dance/TCH, and singer-songwriter styles.

- **Kies jij maar** — let the AI decide the best structure
- **Handmatig** — write your own structure in plain text

### Lyrics

Toggle between **VOCAL** and **INSTRUMENTAL** mode.

**Vocal mode:**

- **Topic & Mood** — short description to guide the AI (e.g. "heartbreak, melancholic")
- **Lyrics textarea** — write lyrics manually or click **Generate Lyrics** to have AI write them based on your topic and style prompt
- Section labels in square brackets are expected: `[Verse]`, `[Chorus]`, `[Bridge]`
- Generated lyrics output is strict format: section tags + lyric lines only (no intro text, notes, or extra commentary)

**Instrumental mode:**

- No lyrics needed. Focus on the style prompt and give the track a descriptive title.

### Style & Prompt

Describe the musical style — genre, mood, instrumentation, production aesthetic.

- **Generate Style** — click to have AI rewrite your rough description into an optimized, provider-ready prompt
- **Style pill tags** — quick-add common descriptors (FX Risers, Lo-Fi, Synthwave, etc.)

### Provider & Model

Select which AI music service to use. Each provider shows its current credit balance.

- **Lyria** (Google) — synchronous, fast turnaround
- **PoYo** (Suno) — asynchronous, webhook-based; generated variants request their own HD/WAV conversion
- **Tempolor** — asynchronous, webhook-based
- **MusicGPT** — asynchronous, webhook-based, returns two generated variants

This selector now lives in the **Studio** card on the Create page.

### Language (Lyric Studio)

- **Language** — sets the language for AI-generated lyrics (English, Dutch, Spanish, etc.)
- **Other...** — lets you define a custom language or dialect
- **AI Style Suggestion** output is now capped at maximaal 1000 characters

The language selector now lives on the **Lyric Studio** page.

### Lyric Studio

Use **Lyric Studio** to build lyrics as separate editable blocks before sending them to the main Studio.

- Add blocks such as Intro, Verse, Pre-Chorus, Chorus, Bridge, and Outro
- Reorder blocks by dragging the card or drag handle on both desktop and touch screens; the up/down buttons stay available as fallback
- Use presets like Pop, ABABCB, AABA, Extended, and EDM/Dance structures to create a full structure quickly
- **Where is the song about? (Topic)** veld is nu een resizable textarea van minimaal 2 regels hoog.
- **Vibe/mood/atmosphere** en **Genre/stijl** invoervelden hebben nu clickable suggestietags (horizontaal scrollbaar, 50-tag pool per veld) die je met één klik kunt toggelen in de invoer. Er is ook een refresh-icoon om nieuwe suggestietags te laden met premium micro-animatie.
- De preset `ABABC` is aangepast naar `ABABCB` (Vers-Refrein-Vers-Refrein-Brug-Refrein).
- Je kunt nu de **huidige songstructuur opslaan** als een custom preset. Deze verschijnt direct in de Presets grid en kan met een 'x' knop ook weer worden verwijderd.
- **Geavanceerde instellingen** (Repetitive chorus, Creativity slider en Context slider) zijn nu samengevoegd in een inklapbaar blok dat standaard collapsed (ingeklapt) is om schermruimte te besparen.
- **Repetitive chorus** (default ON) in Song Structure: when enabled, AI writes one chorus and repeats it; when disabled, AI generates chorus variations
- **Creativity** slider (1-10) adjusts LLM temperature from 0.1 to 1.2 with zones: low (1-3), medium (4-7), high (8-10)
- **Context (Top-P)** slider (1-10) adjusts Top-P from 0.1 to 1.0 and is sent with each lyric generation prompt
- Generate one block at a time with the song topic, mood, language, style, and existing blocks as context
- Generate a complete song from the selected structure; each section is placed in its own block
- While full-song generation is running, use **Stop generating** to cancel remaining AI block generation
- Save your current Lyric Studio setup as a named snapshot and load it later from **Load saved lyrics**
- Delete old snapshots directly from the load dialog to keep only useful drafts
- On each Chorus block, use **Unique (do not auto-repeat)** to force a fresh chorus even when Repetitive chorus is enabled
- Reorder blocks with the up/down controls, duplicate blocks, edit labels and lyrics manually, or delete sections
- Drag blocks directly with the grip handle on both desktop and touch screens to reorder them faster
- Drag blocks over the list to jump over multiple positions in one move; you do not need to stop on every neighboring block
- Voeg nu ook markerblokken toe zonder lyricsinhoud: `[intrumental]` en `[instrumetal drop]`
- Deze twee markerblokken zijn expliciet leeg (geen lyric-generatie, geen vertaling), maar worden wel als sectietag meegenomen in de gecombineerde lyrics
- In Song Metadata staat nu een Title veld met een **Generate title** knop die op basis van je huidige lyrics een AI-titel maakt
- **Copy all lyrics** copies the finished block sequence
- In the collapsible **Volledige lyrics** sidebar, a dedicated **Copy** button now copies the full combined lyrics directly
- **Use in Studio →** sends all filled blocks to the main Studio lyrics field
- **Lines per section** — each block has a −/+ stepper for the number of lyric lines it generates (verse 4, chorus 4, bridge 6, pre-chorus 3, all others 4 by default)
- **Style Suggestion (AI Fill)** now returns a more elaborate style direction with concrete guidance for genre/feel, instrumentation, production/mix, and vocal direction
- Confirmaties, foutmeldingen en snapshot-opslag gebruiken in-app dialogs/notificaties in plaats van browser popups

### Melody (Music Builder)

- **Use in Studio** — sends lyrics + generated music prompt + title to the main Studio. If Melody has no lyrics (e.g. you came via Generate Style from Studio without lyrics in Lyrics Studio), only the style is sent — your Studio lyrics stay untouched
- **Lyrics only to Studio** — copies only the lyrics; the Studio music prompt and title stay untouched

### Inspiration (APIMart v6)

- Via de trackopties (**⋯ → Use As Inspiration**) zet je een track als inspiratie voor een nieuwe song; in Studio verschijnt boven de lyrics een **Inspiration**-kaart met cover en titel (lyrics en stijl worden níet overgenomen).
- Bestaat een inspiratietrack alleen als WAV, FLAC of OGG, dan wordt er vóór het genereren eenmalig een **MP3**-versie van gemaakt en hergebruikt; de gateways krijgen dus altijd MP3.
- Er kunnen maximaal **4** inspiratietracks klaarstaan (ook via slepen naar de kaart); genereren met inspiratie werkt alleen met **APIMart v6/v6.1**.
- Met het **schakelaartje** naast de teller zet je inspiratie aan of uit zonder de tracks te verwijderen: uit = normale generatie, de tracks blijven geparkeerd staan. Een nieuwe track toevoegen schakelt inspiratie automatisch weer in.
- Zodra inspiratie actief is (aan + minimaal 1 track) verschijnt in de kaart een **Invloed-slider**: hoe sterk de inspiratie-audio het resultaat stuurt (APIMart `audio_weight` 0,00–1,00). Standaard staat deze op **20%**.

### Vocal Gender

- **Vocal Gender** — choose Female or Male vocals (only shown in vocal mode)

### Song Title

- **Instrumental tracks** — title is **required**
- **Vocal tracks** — if left empty, the AI will automatically extract a title from your lyrics when you generate. You can also click **Generate Title** to preview it beforehand
- In the desktop right-hand **Track Details** sidebar, the lyrics section now stays clipped to the panel height and fades to black at the bottom while you scroll.
![alt text](image.png)
---

## Generating a Track

When you click **Generate Track**:

1. The app validates required fields (title for instrumental, lyrics + prompt for vocal)
2. If vocal and no title is set, AI auto-generates one from your lyrics
3. Your prompt, lyrics, and settings are sent to the selected provider
4. A new track appears in the **Recent Tracks** list
5. Status updates: `pending` → `generating` → `done` (or `failed`)

When a generation fails, MelodIQ now shows the detailed provider error reason on the track whenever the provider returns one.

Lyria tracks complete in the same request. PoYo, Tempolor, and MusicGPT tracks may take longer; the app polls for status updates automatically and also processes provider webhooks when results arrive.

For MusicGPT, lyrics are limited to 3000 characters. If you exceed this, generation is blocked and the app shows a notification.

---

## Recent Tracks & Library

- **Recent Tracks** — shown in the lower half of the right Studio column. Click any track to open the detail panel.
- **Workspace Tracks** — shown in the upper half of the right Studio column for the currently selected workspace, with breadcrumb navigation (`Workspaces / {selected workspace}`). Workspace selection in Studio now uses the same folder cards (gradient + cover collage) as the dedicated Workspaces page.
- All track lists now include sorting controls: **New to old** and **Old to new**.
- All track lists now include a **Search tracks** bar to filter by title, prompt, provider, model, or lyrics.
- In all track lists except **Recent Tracks**, you can now drag and drop tracks to change the play order used when auto queueing tracks. De drag-and-drop functionaliteit is volledig geoptimaliseerd met **Zero-Render slepen** (geen React re-renders tijdens het bewegen van de muis), waardoor slepen boterzacht en zonder framedrops verloopt.
- Track drag-and-drop plaatst nu preciezer: raak je de bovenste helft van een track, dan wordt de gesleepte track erboven ingevoegd; raak je de onderste helft, dan wordt die eronder ingevoegd.
- De handmatig gesleepte trackvolgorde wordt nu onthouden; een verplaatste track blijft op die nieuwe positie staan tot je de volgorde zelf opnieuw wijzigt.
- De tracklijsten ondersteunen nu **Infinite Scroll / Lazy Loading**: standaard worden de eerste 30 tracks getoond, en zodra je naar beneden scrolt worden er automatisch 30 extra geladen. Dit verlaagt de rendertijd naar minder dan 3ms.
- Het dubbelklikken op de titel van een nummer om deze direct te bewerken flitst nu direct open en start zonder vertraging op, doordat kliks op de titeltekst de zware detailzijbalk niet meer triggeren.
- Dubbelklik op de **artiestennaam** onder een track om die direct te bewerken; de lijst toont de nieuwe naam meteen.
- **Library page** — browse all your tracks from the separate Library page in the sidebar.

### Library Views

- **Songs view** — full track list with playlist filter chips (`All tracks` + each playlist)
- In Library Songs view, use **Add Audio Files** to upload one or meerdere audiofiles tegelijk; MelodIQ ondersteunt batch-upload van MP3, WAV, OGG en FLAC
- Geüploade tracks worden automatisch direct getranscodeerd naar Ogg Vorbis voor snelle playback streaming en buffering
- In het upload-zijpaneel kun je audiobestanden nu ook direct naar een drag-and-drop veld slepen om ze aan de queue toe te voegen
- In Library upload kun je per queued track nu ook een metadata sidecar als **TXT of LRC** koppelen; bij LRC worden timed lyrics automatisch in sync opgeslagen
- Library upload ondersteunt maximaal 20 bestanden per keer; bij een te grote upload toont MelodIQ nu een duidelijke foutmelding in plaats van een technische JSON-parse fout
- De workspace-dropdown in Library upload wordt nu gevuld na persist-hydratie zodat je direct alle bestaande (sub)workspaces ziet
- Voor upload kies je eerst de doelworkspace in de workspace dropdown; alle succesvol geuploade tracks worden direct aan die workspace toegewezen
- Geuploade tracks tonen nu een duidelijke **Uploaded** badge in de tracklijst en **Uploaded file** label in Track Details
- MelodIQ berekent bij upload een audio-only SHA-256 hash (metadata zoals ID3/LRC/TXT telt niet mee) en blokkeert zo robuuster dubbele uploads van dezelfde audiotrack
- MelodIQ houdt nu per track bij hoe vaak je die afspeelt; een play telt pas mee na 30 seconden actieve playback, en het aantal plays staat onder de trackbeschrijving in de lijst
- Speel je een track zonder cover art langer dan 30 seconden af, dan start MelodIQ automatisch covergeneratie voor die track
- Nieuwe tracks zonder plays tonen een gele glow-dot naast de titel; zodra de track afspeelt verdwijnt deze indicator automatisch
- Track acties bevatten nu **Regenerate Cover Art** om direct nieuwe cover art voor een song te laten maken
- Heeft een track nog geen HD/WAV-versie, dan staat in de trackopties **WAV versie toevoegen**: kies een WAV- of FLAC-bestand en die wordt als HD-versie aan de track gekoppeld
- In Library Songs view, selecting a track now opens a right-side detail panel on desktop (resizable) and an overlay panel on mobile
- **Playlists view** — dedicated tab in Library with clickable playlist folders/cards
- Playlist folders now default to a random cover chosen from songs inside that playlist
- Per playlist folder, use **Change cover** to manually choose a different cover image; **Reset to auto** switches back to automatic random cover selection
- Clicking a playlist card opens that playlist in Songs view
- If you add a song to a playlist where it already exists, MelodIQ now asks: “Song is already on the playlist. Do you want to add it again?” with **Yes / No**
- Playlist-data (incl. trackvolgorde) wordt nu opgeslagen in de database en gesynchroniseerd per account, zodat je op andere devices dezelfde playlists en volgorde ziet
- In track actions staat nu ook **Remove from playlist** met een lijst van playlists waarin die track zit, zodat je die direct kunt loskoppelen

### Workspaces

- **Workspaces** live in the sidebar and open a dedicated page with folder-style cards
- The dedicated **Workspaces** page now uses the same layout and interaction model as the Library workspace section (same card/list views, create flow, and open behavior)
- Workspace cards keep a persistent gradient folder color and a seeded collage of cover art from the songs inside
- Studio now uses the same folder-card interaction (including create flow and active selection state) to choose which workspace is pinned in the Workspace Tracks panel
- MelodIQ now has a built-in **Default Workspace** that cannot be deleted
- All tracks that are not assigned to another workspace are automatically placed in **Default Workspace**
- New generated songs are assigned to **Default Workspace** when no specific workspace is selected
- If another workspace is currently open/selected in Studio, newly generated songs are assigned to that selected workspace
- In Studio, workspace cards now have a user grid setting with quick options **4 / 8 / 12 / 16** (saved locally per browser) as the exact number of folders per row
- In Library Workspaces en op de dedicated Workspaces-pagina kun je in grid mode nu ook **4 / 8 / 12 / 16** kiezen (wordt lokaal opgeslagen)
- The Studio workspace selector now keeps all folders visible and forces the selected row count exactly
- Clicking a workspace card in Studio now opens that folder view, hides the other workspace cards, and shows only tracks from that folder
- In folder view, use the **Back to folders** button or click the **Workspaces** breadcrumb to return to the overview grid
- If a workspace has exactly one cover image, the card now centers that cover instead of placing it in a corner of a 2x2 collage
- Workspace folder cards in Studio are now fully clickable across the full card surface
- The selected workspace section on the Workspaces page now uses the same playable **TrackList** component as other pages
- Moving a track to a workspace from **Recent Tracks** now immediately opens/focuses that target workspace in Studio
- **Move To Workspace** laat de verandering nu direct zien én brengt je erheen: de workspace-chip verschijnt meteen op de track en je gaat automatisch naar die workspace, zodat de track daar staat
- If multiple tracks are selected in a track list, **Move To Workspace** applies to all selected tracks (tracks already in that workspace are skipped silently)
- Moving a track to a workspace that already contains it is now silently skipped (no duplicate assignment)
- Track listings now show which workspace each track belongs to
- Op mobiel staat de cover nu bóven de titel en artiest in de tracklist: een brede banner met zichtbare play-knop (geen hover op touch), overal waar tracks staan. De compacte relax-weergave in Library blijft zoals hij is.
- Bij releases staat geen cover meer in de tracklisting — alleen de grote cover van de release zelf; rijen houden een compacte play-knop met duur.
- Release-tracklistings (detail én Mijn Releases-overzicht) tonen nu tracknummers vóór elke rij, in de getoonde volgorde.
- Track actions include **Move To Workspace** so songs can be filed into workspace folders from the track menu
- **Move To Workspace** now opens a large overlay dialog with a scrollable workspace list, per-workspace clip counts, and an inline create field/button at the bottom
- Workspace names are now unique (case-insensitive); creating a workspace with an existing name will merge into that workspace instead of creating a duplicate, with a confirmation popup in Move To Workspace
- Workspaces ondersteunen nu subfolders tot 1 niveau diep: **hoofdfolder -> tracks + subfolder -> tracks**
- In de Workspaces-pagina zie je in het overzicht alleen hoofdfolders; open een hoofdfolder om subfolders te zien en daar direct een subfolder toe te voegen
- In Studio kun je nu ook direct in een geopende hoofdfolder een subfolder aanmaken via **+ Add Subfolder**; in subfolders verschijnt deze optie bewust niet
- In **Move To Workspace** worden hoofdfolders en subfolders hiërarchisch weergegeven zodat je tracks direct naar de juiste subfolder kunt verplaatsen
- In de Workspaces-pagina opent een klik op een folder nu een aparte folderpagina (`/workspaces/{id}`) met alleen die tracklisting in beeld
- Op die folderpagina staat een **Back to folders** knop om terug te gaan naar het folderoverzicht

### Track Detail Panel

Click a track to open a slide-out panel with:

- Track info (provider, model, status, date)
- Full style prompt, collapsed by default; click Prompt to expand it
- Bij geuploade tracks kun je de prompt in Track Details nu direct **bewerken en opslaan**
- Full lyrics (if vocal)
- In Library kun je in Track Details nu lyrics **toevoegen** als ze ontbreken en bestaande lyrics **bewerken en opslaan**
- Tracks met geldige JSON/LRC timestamps highlighten nu automatisch de actieve lyric-regel tijdens playback (ook bij geneste timestamp payloads en `mm:ss` tijdnotatie)
- **Play** — stream the audio inline
- **Download** — save the MP3 file (HD version if available)

### Fullscreen Player

- Album art now stays visible in fullscreen playback, including autoplay/next-track transitions
- Fullscreen background now has a fuzzy ambient glow based on the current artwork
- Lyrics are rendered in a smaller font for better readability on dense/long songs
- The player badge now shows whether audio came from a cache hit, cache warmup, or S3 fallback
- Playback blijft actief bij navigatie naar andere pagina's zoals Lyric Studio
- Onder de tracktitel staat nu de artiestnaam, gevolgd door de creditsregel `Lyrics: <writer> / Composed by <composer>` in kleiner formaat. Dit geldt ook voor de pop-outspeler.
- APIMart-tracks hebben in Track Details een **Section editor**. Kies een songsectie of een nauwkeurig tijdsbereik, eventueel met snap-to-grid uitgeschakeld, voeg vervangende lyrics toe en start een nieuwe trackversie.
- Het Track DNA-veld in **Edit Track Details** toont automatisch de reeds bekende audioanalyse, zoals tempo, toonsoort, energie, loudness, sfeer en kwaliteitsscores.

---

## Settings

The Settings page lets you configure each provider independently:

- API keys and connection testing per provider
- S3 storage configuration and connectivity check
- LLM Routing for separate prompt and lyrics providers
- Separate OpenRouter/OpenAI models for prompt generation and lyric generation
- OpenRouter image prompt model selection with pricing info
- On the **LLM** tab each provider now shows an **Active** chip listing the purposes it currently handles (e.g. "Active: Prompt, Lyrics"), or "Not in use" — so you can see at a glance which provider is actually routing.
- **LLM Routing** now supports **DeepInfra** as a fourth provider next to OpenRouter, OpenAI and Eden AI. DeepInfra is OpenAI-compatible (`https://api.deepinfra.com/v1/openai`) and serves open models such as DeepSeek, Qwen, Llama and Mistral; paste a `di_…` key in Settings and pick a model per purpose. Models, prices and capabilities come from DeepInfra's own catalog (`/models/list`), so the pickers show context size, per-token pricing and what each model accepts (vision, audio, video) — and Advanced DNA only offers the audio-capable ones, as with the other providers.
- **LLM Routing** also supports **Hopscotch** (`https://api.hopscotchlabs.ai`), an OpenAI-compatible router across OpenAI, Anthropic, Google, Meta and others. Paste a `ub_live_…` key and pick a model per purpose; model ids are provider-pinned (`openai/gpt-4o-mini`, `google/gemini-2.5-flash`, …) and its model list comes from `GET /v1/models` (so it needs your key). The pickers show context size, pricing and vision/audio capabilities, and Advanced DNA only lists models the catalog marks audio-capable.
- **Retrieve Models** buttons exist for OpenRouter and Hopscotch (both need your API key) and Eden AI/DeepInfra (public catalog, no key) — on the LLM tab inside the provider card, and in AI Routing per provider that is actually in use. Use them to (re)load the model dropdowns if they show "Retrieve models to select".
- MusicGPT recovery can now retry both stuck `generating` tracks and already-failed MusicGPT tracks from the same recovery button
- Under **Providers → Music** a **Cloned voices** section lists every APIMart persona: its status, the styles and description it was created with, and the track it came from ("From an uploaded sample" for direct uploads). **Use** picks the voice for the Studio, **Delete** removes it from MelodIQ — APIMart has no persona delete, so tracks that already used it keep their audio, and if you delete the voice in use the newest finished one takes over.
- Next to it, **DNA models** turns your own catalogue into a Suno custom model. **Train a model** opens a picker with your finished tracks, best match to your Melody DNA first (tempo, energy, genres, atmospheres and up/down ratings), newest ones pre-selected; pick **6 to 24** and give it a name. A training costs about **$0.96 (9.6 credits)** and takes a few minutes — it is billed even if you throw the model away, so pick a coherent set rather than a mix of styles. A model carries **both the style and the voice** of the clips, so it replaces a cloned voice rather than adding to it: in the Studio the **DNA model** picker sits under the voice picker and choosing one clears the other, and a model can also sing instrumentals (a cloned voice cannot). Models can be renamed, picked with **Use** and deleted, and the delete is local only — APIMart keeps the model and tracks that already used it keep their audio.

---

## Logs

- The Logs page now shows each API call as a collapsed item by default.
- Click a log row to expand details for that specific call.
- Expanded view shows both **Input** (request payload) and **Output** (response payload).
- Click the same row again to collapse it.

---

## Tips

- On desktop Studio Create page, **Generate Track** stays anchored at the bottom of the Studio column while the form content above it scrolls
- Als de Studio-kolom lang is, kun je door de velden scrollen terwijl de generate-sectie onderaan zichtbaar blijft, net boven de player

---

## Releases

Er zijn drie releases-overzichten: **Mijn Releases** (alles wat je zelf beheert), **Albums** (alleen releases van het type album, met albumgerichte bediening) en **Releases** (alle gepubliceerde releases van alle artiesten, voor luisteraars).

### De playknop (staat op beide pagina's hetzelfd)

- De **playknop** zit in het midden van de cover en verschijnt alleen als je er met de muis overheen gaat.
- Terwijl de release speelt blijft de knop zichtbaar en verandert hij in een **pauze**-teken. Klikken zet de weergave op pauze.
- Klik je op de cover zelf, dan open je de release (zoals op de titel).
- De knop start de release vanaf de eerste track en vult de wachtrij met de rest, zodat het doorloopt.

Boven de lijst op de publieke pagina staat nog een **Play all**-knop: die speelt alle releases achter elkaar af.

### Stemming (poll per release)

- Op de release-detailpagina (Mijn Releases) kun je onder **Stemming** een poll starten: vink **max 5 tracks** aan (de versies van 1 song waaruit fans kiezen).
- Stel optioneel een **einddatum/tijd** in wanneer het stemmen sluit; laat leeg voor geen einddatum. Met **Sluiten/Heropenen** zet je de poll handmatig open of dicht, met **Verwijderen** haal je hem weg.
- Op de publieke release-pagina zien bezoekers de poll-card **"Welke versie is jouw favoriet?"** met per versie een Stem-knop, %-balken en het totaal aantal stemmen.
- **Iedereen mag stemmen, ook zonder account** — 1 stem per persoon via een cookie, **wijzigen mag** (opnieuw klikken verplaatst je stem). Er wordt geen IP-adres of andere herleidbare data opgeslagen, alleen een willekeurige stem-cookie. Na sluiten is alleen de uitslag zichtbaar.

### Meerdere tracks tegelijk aan een release toevoegen

- In de lijstweergave van **Mijn Releases** heeft elke trackrij een **selectievakje** (het bolletje links). Klik het aan om een track te selecteren; **Shift+klik** selecteert een bereik, **Ctrl/Cmd+klik** voegt los toe.
- Onderaan verschijnt een balk met het aantal geselecteerde tracks, **Wissen** en **Toevoegen aan release (n)**.
- Die knop opent dezelfde release-picker als bij een enkele track, maar voegt alle geselecteerde tracks in één keer toe — ook over meerdere releases heen geselecteerd.
- In de picker kun je **zoeken** op releasetitel of artiestennaam. Een vinkje naast een release betekent dat alle geselecteerde tracks er al op staan; staat er bijvoorbeeld **1/3**, dan staat een deel er al en worden alleen de ontbrekende toegevoegd.

### Artiest van een release wijzigen

- Verander je de artiest bij het bewerken van een release, dan vraagt de app of die artiest ook op alle tracks van die release moet worden gezet (**Release + tracks**) of alleen op de release zelf (**Alleen release**).

---

## Albums

Onder **Organiseren → Albums** staan alle releases van het type **Album** op één plek. Het is een gefilterde weergave van Mijn Releases: je beheert er dezelfde releases, maar ziet alleen albums.

**Overzicht**

- Elke kaart toont de albumhoes, titel, artiest, het aantal tracks en of het album gepubliceerd is.
- **Zoeken** filtert op albumtitel of artiestennaam; met de sorteerknop kies je **Recent** of **Titel**.
- Klik op een kaart (of op **Album openen**) om het album te openen.

**Bewerken**

Op de albumdetailpagina doe je alles wat ook op een release-detailpagina kan:

- **Albumdetails** — titel (klik erop), artiest, writer/composer, credits, releasetype en spotlight.
- **Trackdetails** — via het potlood/de trackacties open je het trackpaneel: titel, artiest, metadata en de **eigen trackcover** uploaden.
- **Volgorde** — **Volgorde bewerken** aanzetten en tracks slepen; de volgorde wordt direct opgeslagen. Met de A/B-knoppen markeer je kanten.
- **Coverbeheer** — klik op de albumhoes of gebruik **Covers beheren** voor uploaden, genereren en het kiezen van de albumhoes.
- **Publiceren** — het album en de bijbehorende tracks publiceer je met de publicatieknop; depubliceren vraagt om bevestiging.

**Albumhoes op tracks**

- In de albumweergave tonen de trackrijen, het trackdetailpaneel en de speler de **albumhoes** in plaats van de single-cover. Zo wordt een track gepresenteerd als onderdeel van het album.
- Dat geldt ook voor luisteraars: speel je een track vanaf de publieke album-pagina, dan laat de speler de albumhoes zien.
- Buiten de albumcontext — bijvoorbeeld in je Bibliotheek of op de single-release van die track — blijft de **eigen single-cover** zichtbaar. De trackgegevens worden dus niet overschreven.
- Wil je een track toch een andere eigen cover geven, dan kan dat via **Trackdetails → Cover art**; die cover geldt buiten het album. De albumhoes beheer je apart via **Covers beheren**.

---

## Artiestenpagina's

Onder **Account** in het menu staat **Artiestenpagina's**. Daar maak je een eigen publieke pagina per artiestennaam, zodat je onder meerdere namen kunt publiceren zonder dat alles op één pagina op één account terechtkomt.

**Een pagina maken**

1. Zet eerst de artiestennaam op je **Account-pagina** (veld *Artist aliases*) — een pagina bestaat altijd voor een naam die je al gebruikt om tracks mee te creditten.
2. Open **Artiestenpagina's**. De namen zonder pagina staan helemaal onderaan als knoppen: **Maak pagina aan · [naam]**.
3. De pagina krijgt automatisch een webadres (`/artist/jay-blake`). Staat dat adres al in gebruik door een andere artiest? Dan krijgt de pagina een nummer erachter (`/artist/jay-blake-2`).

**Welke tracks erop staan — daar hoef je niets voor te doen**

Een pagina toont alle tracks die:

- **gepubliceerd** zijn (release-status *published*), en
- als artiestennaam exact de naam van deze pagina hebben.

Dat is de artiestennaam die je bij het toevoegen van de track koest (of die al in de track stond). Verandert die naam later, dan verhuist de track dus automatisch naar de pagina van die andere naam. Concepten, verborgen en gearchiveerde tracks blijven onzichtbaar, ook op de publieke pagina.

**Wat je per pagina kunt instellen**

| Veld | Wat het doet |
|---|---|
| **Webadres** | Het publieke adres. Alleen kleine letters, cijfers en enkele streepjes. Een adres dat al in gebruik is, wordt geweigerd. |
| **Bio** | Tekst voor deze pagina. Laat je het leeg, dan wordt je **account-bio** getoond. |
| **Portret** | Ronde foto naast je naam. |
| **Hero-afbeelding** | Grote afbeelding achter je naam. Zonder eigen afbeelding wordt de cover van de eerste gepubliceerde track gebruikt. |

De artiestennaam zelf is niet aanpasbaar op een bestaande pagina: daar worden je tracks op gefilterd, dus een andere naam zou de pagina leeg maken. Wil je een andere naam? Maak dan gewoon een nieuwe pagina voor die naam.

**Verwijderen** haalt alleen de pagina weg. Je tracks behouden hun artiestennaam en blijven op je andere pagina's staan. Dit kan niet ongedaan gemaakt worden.

De publieke pagina's zijn **zonder account** te bekijken, net als Discover, dus je kunt ze gewoon delen.

> Nog bestaande pagina: `/discover/artist/[userId]` toont al je tracks bij elkaar op één accountpagina. Die blijft gewoon werken; de nieuwe pagina's staan ernaast.

---

## Archief

Het **Archief**-tabblad in de Library bevat twee soorten tracks. Het verschil zit in wat er met je audiobestanden gebeurt:

| | **Verbergen** | **Archiveren** |
|---|---|---|
| Verdwijnt uit alle lijsten | ✅ | ✅ |
| Originele mp3 | ✅ blijft | ✅ blijft |
| HD/WAV, stems, masters | ✅ **blijven allemaal** | ❌ worden **definitief verwijderd** |
| Uit releases gehaald |nee | ja |
| Niet afspeelbaar | nee | ja |
| Opslag bespaard | nee | ja |
| Volledig omkeerbaar | ✅ | gedeeltelijk |

**Verbergen** is dus bedoeld om je Library op te ruimen zonder iets kwijt te raken. **Archiveren** is bedoeld om S3-opslag vrij te maken.

### Verbergen

- **Verbergen** zet de track uit alle lijsten: Library, workspaces, playlists, releases, Slim Archief en je eigen Discover-feed.
- De track is daarna alleen nog te vinden in het **Archief-tabblad**, met de datum waarop je hem hebt verborgen en het label *"alle bestanden bewaard"*.
- **Herstellen** in het Archief-tabblad maakt hem weer volledig zichtbaar, inclusief HD/WAV, stems en masters. Er gaat niets verloren.
- Er zijn geen beperkingen: je mag ook published tracks, Master Tracks en tracks in een playlist verbergen. Ze blijven gewoon staan waar ze stonden — je ziet ze alleen niet meer.
- Verbergen kan niet in de prullenbak; herstel die track eerst.
- Beschikbaar via het actiemenu (drie puntjes) op een track, via de **selectie-pill** in elke tracklijst, en op Slim Archief via **Hide selected**.

### Archiveren

- **Archiveren** bewaart alleen de originele mp3 van de track en verwijdert de HD/WAV-versie, alle stems en alle masters. Dit bespaart S3-opslagruimte.
- Gearchiveerde tracks zijn **niet afspeelbaar** (play-knop moet weg) en **niet bruikbaar** in releases of playlists.
- De track blijft zichtbaar in het Archief-tabblad met de archiveringsdatum.
- **Herstellen** haalt de track terug naar de Library. Let op: WAV/stems/masters worden niet hersteld — alleen de mp3 was bewaard.
- Archiveren gaat via het actiemenu (drie puntjes) op een TrackCard — kies "Archiveren".

**Waarschuwing bij published, Master Track of playlist**

Je **kunt** deze tracks gewoon archiveren — het is een bewuste keuze, geen blokkade. Maar vooraf krijg je te zien wat er speelt:

- **Published** — de track staat in een release. Bij archiveren wordt hij daaruit gehaald en niet meer afspeelbaar voor luisteraars.
- **Master Track** — de track is de bron voor de lyrics en prompt van een item in je Song Archive.
- **In een playlist** — de track staat in één of meer playlists.

Waar je dit ziet:

- **Slim Archief** — de track krijgt een gele ⚠-regel met de reden, en de bevestiging toont hem opnieuw. Zulke tracks worden niet meer uit de groepen gefilterd.
- **Track-actiemenu** — de bevestiging toont de waarschuwing onder de opsomming van wat er verdwijnt.
- **Selectie-pill** — bij meerdere tracks worden de betreffende tracks apart vermeld ("Let op bij 2 van deze tracks").

De server weigert zulke tracks niet meer; de waarschuwing is puur informatie zodat je geïnformeerd kunt kiezen.

Een track kan tegelijk verborgen én gearchiveerd zijn. Herstellen in het Archief-tabblad haalt beide statussen weg; het tabblad toont dan aan welke status een track had.

### Smart Archive

De pagina **Slim Archief** (sidebar) groepeert tracks met vergelijkbare lyrics, prompt, audio DNA **en taal**, zodat je duplicates kunt vergelijken en er een kunt verbergen of archiveren.

- Een track komt alleen in een groep als hij **op de hele groep lijkt**, niet op één lid. Twee losse paren (A lijkt op B, B lijkt op C) worden dus niet meer via B aan elkaar geplakt tot één grote groep waarin A en C niets met elkaar te maken hebben. Groepen staan op sterkte gesorteerd: de duidelijkste duplicaten bovenaan.
- Het percentage bij een groep is het **gemiddelde van alle onderlinge paren** in die groep, niet alleen van de sterkste matches. Zo zie je meteen hoe hecht een groep echt is.
- De taal van de lyrics telt mee in de vergelijking. Twee tracks in verschillende talen die alleen een stijlbeschrijving delen, worden niet meer als duplicaat voorgesteld.
- Ligt er een taallabel bij een groep, dan hebben alle tracks in die groep dezelfde taal. Zonder label is de taal onbekend of verschillend.
- De taal wordt bepaald **zodra de track klaarstaat** — bij het uploaden en bij elke provider-webhook, dus niet meer pas als je hem afspeelt. Daardoor telt de taal vanaf het begin mee, ook op een bibliotheek die je nog niet hebt afgespeeld. Voor bestaande tracks wordt de taal alsnog ingevuld zodra je ze afspeelt.
- De taal wordt **lokaal** bepaald, zonder AI. Er is geen API-sleutel of internetverbinding nodig en het kost niets. Herkend worden precies de 13 talen die Lyric Studio aanbiedt; is het niet met zekerheid te zeggen, dan blijft de taal leeg en telt die track gewoon mee als "onbekend". Instrumentele tracks krijgen sowieso geen taal.
- In de tracklijst zie je een **hartje** bij favorieten en de **namen van de playlists** waarin de track staat, zodat je niet per ongeluk iets wegarchieert wat je hebt samengesteld. "Favorieten" en "Master Tracks" worden daar niet apart bij gezet: het hartje en de waarschuwing dekken die al af. Staat een track in geen enkele playlist, dan zie je een gestippeld label **"No playlist"** — zo zie je bij élke track of hij in een playlist zit. Ook de **lengte (duur)** van elke track staat nu als duidelijk label in de rij (met "—" als de duur onbekend is).
- Elke track heeft een **⋯ menu** rechts in de rij, met dezelfde opties als in de Library: toevoegen aan een playlist of release, verplaatsen naar een workspace, cover of titel opnieuw genereren, verbergen en archiveren. "Verbergen" en "Archiveren" werken daar op één track; archiveren vraagt net als bij de groepsactie om bevestiging.
- **Reuse Prompt** staat nu ook in Slim Archief (was een knop die niets deed) en heeft een submenu gekregen:
  - **Only Lyrics** — alleen de lyrics gaan mee, je promptveld wordt leeggemaakt
  - **Only Styles** — alleen de prompt (stijlbeschrijving) gaat mee, je lyrics worden leeggemaakt
  - **Both** — prompt én lyrics, zoals het altijd werkte

  Staan er al tekstvelden gevuld in de Studio, dan vraagt het eerst of die mogen worden overschreven. Het submenu is er nu ook in Library, Playlists, Archief en Releases.
- **Reuse Prompt vraagt nu twee dingen voordat het doorgaat**: of de **titel** gewist moet worden, en — als de track met een gekloonde stem is gezongen — of die **stem** overgenomen moet worden. Bij "Titel wissen" blijft het titelveld leeg en wordt de tracktitel niet overgenomen; bij "Titel behouden" wordt de Studio-titel gevuld met de tracktitel. Bij "Stem overnemen" wordt de stem waarmee de track is gezongen in de Studio geselecteerd (dezelfde keuze als in de Stem-picker), zodat de volgende generatie die stem gebruikt. Bij "Niet overnemen" blijft je huidige stemkeuze in de Studio staan. De stemvraag verschijnt alleen bij tracks die met een gekloonde stem zijn gemaakt.
- Klik op de **titel** van een track om rechts het **Track Details**-paneel te openen, met hetzelfde uiterlijk en dezelfde gegevens als elders in de app: cover, titel, artiest, lyrics, prompt en de metadata. De titel is nu een aan/uit-knop; **Library** ernaast springt nog steeds direct naar de track in de Library. Het paneel is versleepbaar en alleen zichtbaar op een breed scherm.
- In dat paneel staat na de taal ook **met welke generator de track is gemaakt** (bijv. "Suno 5.5", "Lyria 3", "Mureka 9"). Interne namen worden daarvoor vertaald: `poyo` + `V5_5` heet hier "Suno 5.5", want PoYo is de API achter Suno. Staat er geen model bij, dan wordt alleen de generator genoemd; is ook die onbekend dan blijft de regel weg.
- **Mislukte tracks** staan nooit in Slim Archief: ze hebben geen audio om op te vergelijken en vormen dus nooit een groep. Ze staan in de **Library**, waar je ze in één keer kunt opruimen met de knop **"N mislukt verwijderen"** boven de tracklijst. Die verdwijnt vanzelf als er geen mislukte tracks zijn. De tracks gaan naar de prullenbak, niet permanent weg — je herstelt ze vanuit het Archief-tabblad.
- Published tracks, Master Tracks en tracks in een playlist staan gewoon in de groepen, met een ⚠-regel erbij. Zie hierboven wat de waarschuwing inhoudt.
- Er wordt nooit automatisch iets gedaan; je vinkt zelf aan wat weg mag.
- **Hide selected** verbergt de aangevinkte tracks (alle bestanden blijven bewaard). **Archive selected** verwijdert de HD/WAV, stems en masters — met een bevestigingsvenster dat opsomt wat er verdwijnt en welke tracks een status hebben.
- **Smart Ordening:** **Move to workspace (n)** verplaatst de aangevinkte tracks naar een workspace. Dezelfde popup als elders: kies een bestaande workspace of maak onderin een nieuwe aan. Groepen blijven daarna gewoon staan, zodat je daarna alsnog kunt archiveren. Per track zie je in welke workspace hij staat: een groen label voor een gewone workspace, en **"Default Workspace"** als de track in geen enkele workspace is ingedeeld — zo zie je bij élke track waar hij zit. Voeg je een track toe aan een playlist of verplaats je hem naar een workspace (via de selectie-acties onderin én via het ⋯ menu van één track), dan werken de labels in de rij meteen bij; de pagina hoeft niet opnieuw te laden. In de popups voor **playlist** en **workspace** kun je bovenaan **zoeken op naam**, zodat je ook bij lange lijsten snel de juiste vindt; de knop in de playlist-popup telt altijd het aantal tracks dat wordt toegevoegd (bijv. "Add 2 tracks").

### Meerdere tracks selecteren

In alle tracklijsten (Library, Playlists, Workspaces, Releases, Archief) en in **Slim Archief** geldt:

- **Klik** op het bolletje — selecteer één track (klik nogmaals om de selectie op te heffen)
- **Shift + klik** — selecteer alles tussen de vorige selectie en de aangeklikte track
- **Ctrl + klik** (of **Cmd + klik** op een Mac) — voeg één track toe of haal één track weg, zonder de rest van je selectie te raken
- **Shift + Ctrl + klik** — selecteer een bereik vanaf je laatste losse selectie
- De ronde knop bovenin de lijst selecteert alles in één keer (of heft alles op als alles al geselecteerd is)

Een **Shift-klik of Ctrl-klik op de trackkaart zelf** past de selectie aan en opent géén detailvenster — alleen een gewone klik opent de track.

Bij Slim Archief werkt de range-selectie per groep: je kunt dus binnen één groep een bereik aanvinken zonder de andere groepen mee te nemen. Je hoeft daarvoor niet op het kleine vinkje te mikken: **Shift- of Ctrl-klik ergens op de rij** past de selectie aan, en een aangevinkte rij krijgt een lichte highlight zodat je de selectie blijft zien. Publiced tracks, Master Tracks en playlist-tracks zijn gewoon selecteerbaar; de bevestiging waarschuwt per track.

#### Select all per groep (Slim Archief)

Rechtsboven in elke groep staat een **Select all**-knop:

- **Select all** zet alle tracks in die groep aan — daarna verandert de knop in **Deselect all**
- **Deselect all** haalt ze er weer allemaal uit
- Het bolletje ervoor toont de voortgang net als in de hoofdtracklijst: leeg ringje = niets geselecteerd, half gevuld = gedeeltelijk, vol = alles
- De knop werkt per groep: hij raakt de andere groepen niet aan
- Alle tracks in de groep tellen mee, ook published of Master Tracks — die zijn nu selecteerbaar en krijgen bij archiveren een waarschuwing

Handig om snel een hele groep duplicaten in één keer te archiveren: **Select all** → **Archive selected (n)**.
