# Neko for Samsung Tizen

An unofficial Tizen TV port of the **Anilab2** anime catalogue, with a 10-foot
UI, remote navigation, HLS playback, subtitles, and resume support.

![Neko home](preview-home.png)
![Neko detail](preview-detail.png)
![Player](preview-player.png)
![Episode drawer](preview-player-drawer.png)
![Subtitle panel](preview-player-subs.png)
![Up next](preview-player-upnext.png)
![Skip intro](preview-player-skip.png)
![Server picker](preview-servers.png)

## Features

- 10-foot hero with sharp poster + rotating featured titles
- 270×405 card rails with focus title in the header
- Spring-animated focus-ring overlay and column-preserving remote navigation
- Home, Spotlight / Trending / Most Popular / Top 10 rails
- Latest, Genres, Search, My List
- Title details, scores, genres, synopsis, seasons / similar titles
- Episode rail + SUB and DUB server picker
- 10-foot media UI: timeline with remaining time, SVG controls, focus ring, seek overlay
- Episodes drawer with seasons, in-player episode switching
- Two-column subtitles panel: track, size, background, sync
- Audio and quality menus
- Up-next countdown, buffering/loading/error/still-watching states
- Up-next card with countdown in the player
- HLS playback with **HTML5 + hls.js** on Tizen 6 (1080p/720p/360p)
- **AVPlay** engine selectable in Settings
- SRT / VTT / ASS subtitles (basic ASS text)
- Resume / Continue Watching with progress cards
- Persistent offline home cache
- Known adult titles are hidden from the home showcase; they remain searchable
- Proxy status dot in the top bar
- Remote navigation: arrows, Enter, Back, play/pause, ±10 s seek

Tested on a **Samsung UA43AU7700KLXL** (2021, Tizen 6.0, Chromium 76).

## Architecture

```
Samsung TV (Tizen web app)
        |
        |  HTTP JSON + HLS
        v
Companion relay (LAN server / Raspberry Pi / Docker)
        |
        |  signed requests, Chrome TLS fingerprint
        v
Anilab catalogue API  +  Kyoto playback API
```

The TV app is a normal signed Tizen WGT. The relay is a small Python service
that signs Kyoto requests and rewrites HLS manifests. It is required because
Kyoto's Cloudflare WAF rejects the TV browser's old Chromium TLS fingerprint
(HTTP 401/403), even when the request signature is correct. A Cloudflare Worker
does not help: Kyoto returns 403 to Cloudflare/datacenter egress. See
[RESEARCH.md](RESEARCH.md) for the tests and evidence.

## Quick start

### 1. Run the relay

On any always-on Linux box on the same Wi-Fi:

```bash
pip install -r requirements.txt
python3 proxy_server.py
# or: ./start_proxy.sh
```

It listens on **port 8790**. Check:

```bash
curl http://<relay-ip>:8790/health
```

A prebuilt Linux x86_64 binary is attached to the GitHub release. On a
Raspberry Pi (64-bit OS):

```bash
./pi-setup.sh
```

Docker/NAS:

```bash
docker compose up -d
```

### 2. Install the TV app

1. TV: **Apps → press 12345 → Developer Mode ON**.
2. Set **Host PC IP** to the development machine.
3. From a machine with Tizen Studio:

```bash
sdb connect <tv-ip>:26101
tizen install -n Neko.wgt -t <tv-model> -- .
```

Or, if your TV accepts plain SDB installs:

```bash
sdb install Neko.wgt
```

The filename must not contain spaces.

### 3. Point Neko at the relay

Open **Neko → Settings**, enter:

```
http://<relay-ip>:8790
```

Press **Test**, then **Save**. The top-bar dot should turn green.

## Build from source

Requires Tizen Studio with a signing profile:

```bash
./build.sh <profile-name>
```

The app source is in `app/`. The default relay URL in `app/js/data.js` is a
placeholder (`http://192.168.1.100:8790`); set your own in Settings or edit it
before building.

## Player engines

- **HTML5 + hls.js** (default on Tizen 6) — renders in the web layer, avoids the
  AVPlay video-plane issue on some 2021 Samsung TVs.
- **AVPlay** — uses the TV decoder; selectable in Settings.

Quality is selectable under **Settings → Quality** (1080p / 720p / 360p / Auto).

## Controls

| Key | Action |
|---|---|
| Arrows | Move focus |
| Enter | Select / play-pause |
| Back | Back / close player / double-Back to exit |
| Left / Right in player | Seek −10 s / +10 s |
| Play/Pause | Toggle playback |

## Troubleshooting

**Proxy offline**
- Check `http://<relay-ip>:8790/health`.
- Ensure the TV and relay are on the same LAN (no guest VLAN / AP isolation).
- Open the TV's firewall port `8790/tcp` if the relay host has a firewall.

**Playback fails / 401 / 403**
- The relay must use a **Chrome TLS fingerprint**; plain `requests`/`reqwest`
  will be blocked. Use the bundled `curl_cffi` relay or the prebuilt binary.
- A VPS/datacenter IP may also be blocked. A home LAN relay is recommended.

**Install fails**
- Enable Developer Mode and set Host PC IP.
- Use a `.wgt` filename without spaces.
- `sdb connect <tv-ip>:26101` before `tizen install`.

## Legal

Neko is an unofficial port for personal/educational use. It does not host or
redistribute video content. Playback uses third-party catalogue/player APIs;
respect the rights of content owners in your region. Not affiliated with
Anilab, Kyoto Player, Samsung, or Tizen.

## License

MIT for the Neko code. See [LICENSE](LICENSE) and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
