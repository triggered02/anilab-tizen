# Neko on Tizen: can the relay run on the TV?

Research date: 2026-12-14. Target: Samsung UA43AU7700KLXL, Tizen 6.0,
Chromium 76 web engine.

## Executive summary

A **pure Tizen web app cannot replace the companion relay** for the Anilab/Kyoto
playback flow. The blockers are:

1. **Kyoto's Cloudflare WAF rejects the TV browser's TLS fingerprint.** The TV
   gets HTTP 401 on a correctly signed `/episodes` request; a desktop client
   with a Chrome TLS fingerprint gets HTTP 200.
2. **A Cloudflare Worker does not help.** The Worker can serve the catalogue,
   but Kyoto returns HTTP 403 to Cloudflare Worker egress.
3. **Tizen web apps have no raw socket or arbitrary POST API.** `tizen.download`
   only fetches a URL (no request body), and there is no web-side TCP/HTTP
   client that could run a local proxy.
4. **The public Samsung TV SDK is web-only.** The TV SDK extension package list
   contains `TV-SAMSUNG-Public-WebAppDevelopment`, web add-ons, a web simulator
   and an emulator — but no TV native rootstrap/toolchain. A native/hybrid TPK
   is not a supported TV app path.

The reliable no-PC solution is a **tiny always-on LAN relay** (Raspberry Pi,
spare Linux box, NAS, or old phone) running the same `proxy_server.py`. It uses
the home's residential IP and a Chrome TLS fingerprint, which is exactly what
works today.

## What was tested

### 1. TV browser direct

From the TV's Tizen 6 browser:

| Request | Result |
|---|---|
| `GET https://anilab2.amdapi.click/api/home` | **200** (CORS `*`) |
| `GET https://api.kyotoplayer.com/cdn-cgi/trace` | **200** |
| signed `POST https://api.kyotoplayer.com/episodes` | **401** `{"error":"Error"}` |

The signature itself is valid: the same canonical string and HMAC chain returns
**200** through the local relay. The difference is the TLS/HTTP2 fingerprint of
the client, not the request body.

### 2. Local relay

`proxy_server.py` uses `curl_cffi` with `impersonate="chrome"`:

| Request | Result |
|---|---|
| signed `/episodes` | **200** |
| `/servers` | **200** |
| `/stream` | **200** with a real `.m3u8` |
| HLS manifest/segments through `/hls` | **200** |
| TV AVPlay / HTML5 playback | works (audio, video, subtitles) |

This is the current working setup.

### 3. Cloudflare Worker

A Worker (`worker/src/index.js`) was deployed to a temporary `workers.dev`
account:

| Route | Result |
|---|---|
| `/health` | **200** |
| `/anilab/home` | **200** |
| `/kyoto/episodes` | **403** from Kyoto's Cloudflare |
| `/hls` (CDN) | **200** |

The Worker's egress is Cloudflare/datacenter, and Kyoto's WAF blocks it. This is
not a code bug; a different Worker region or plan will not fix the IP/ASN
reputation.

### 4. Public relays

Several public CORS proxies were tested (`allorigins`, `codetabs`, `cors.eu.org`,
`corsproxy.io`, `corsfix`, `cors.lol`): results were 401/403/429/521, or required
an API key/registered domain. None reliably reach Kyoto.

### 5. Tizen web capabilities

The Tizen 8.0 Web Device API WIDL contains:

- `DownloadManager` / `DownloadRequest`: `url`, `destination`, `fileName`,
  `networkType`, `httpHeader` — **no request body, no POST method**.
- `BluetoothSocket`, but **no TCP/HTTP socket API**.

So a Tizen web app cannot bind a local port or implement an HTTP proxy.

### 6. Samsung TV SDK

The public TV extension package list
(`https://download.tizen.org/sdk/extensions/tv_extensions/pkg_list_ubuntu-64`)
contains:

- `TV-SAMSUNG-Public-WebAppDevelopment`
- `tv-samsung-public-web-add-ons`
- `tv-samsung-public-webapp-ext-eplugin`
- web simulator + emulator packages

There is **no `TV-SAMSUNG-Public-NativeAppDevelopment`**, no TV native rootstrap,
and no native toolchain. Native TPK/hybrid apps are not a supported distribution
path for Samsung TV apps.

## Options

| Option | All on TV? | PC? | Works for playback? | Effort | Verdict |
|---|---|---|---|---|---|
| Keep PC relay | No | Yes | Yes | done | Works, but PC must stay on |
| Cloudflare Worker | No | No | **No** — Kyoto 403 | low | Rejected |
| Public CORS relay | No | No | No / unreliable | low | Rejected |
| VPS + curl_cffi | No | No | Maybe — datacenter IP may be 403 | medium | Test before paying |
| Raspberry Pi / NAS relay | No (tiny box) | No | Yes — residential IP | low | **Recommended** |
| Native Tizen service | Yes | No | Unknown; unsupported SDK | very high | Not viable |
| Different stream backend | Yes | No | Maybe; different catalogue | high | Only pure-TV alternative |

## Why a Pi works

The relay is not CPU-heavy: it signs a request, fetches JSON/HLS, and rewrites
manifests. A Raspberry Pi 4/5 (64-bit OS) is ample; a Pi Zero 2 W with 64-bit
Raspberry Pi OS should also work, but use a proper power supply rather than a
TV USB port. The relay uses the home's public IP, which is the same residential
egress that already works from the PC.

`pi-setup.sh` installs Python + `curl_cffi`, registers a `systemd` service, and
starts it on port 8790. The TV then uses `http://<PI-IP>:8790` instead of the PC.

## If "TV-only" is non-negotiable

The only honest path is to replace the Kyoto backend with a **CORS-friendly
stream source** and resolve streams in the web app. That changes the catalogue
and provider, and public anime APIs are unreliable. It is not a port of the
original playback path.

A native/hybrid Tizen service could theoretically bundle a Chrome-impersonating
TLS stack (e.g. curl-impersonate/BoringSSL) and a localhost proxy, but Samsung's
public TV SDK does not support native TV apps, and the result would be fragile
against Cloudflare changes. Not recommended.

## References

- Samsung TV SDK extension package list:
  https://download.tizen.org/sdk/extensions/tv_extensions/pkg_list_ubuntu-64
- Tizen Download API (URL/header only):
  https://docs.tizen.org/application/web/api/8.0/device_api/download_api/index.html
- Tizen Web Device API index:
  https://docs.tizen.org/application/web/api/8.0/device_api/index.html
- curl-impersonate (Chrome TLS/HTTP2 fingerprint):
  https://github.com/lwthiker/curl-impersonate
- Cloudflare WAF documentation:
  https://developers.cloudflare.com/waf/
