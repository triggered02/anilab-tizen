#!/usr/bin/env python3
"""Neko Tizen companion proxy.

Runs on a PC/phone on the same LAN as the TV.  It signs Kyoto API requests with
the official client signature, forwards them with a browser TLS fingerprint
(Cloudflare rejects the TV browser and plain Python), and rewrites HLS manifests
so AVPlay can play them without CORS/Referer problems.
"""
import base64, hashlib, hmac, json, os, re, secrets, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, urljoin, quote

try:
    from curl_cffi import requests as creq
except Exception as e:
    print("curl_cffi is required: pip install curl_cffi", e)
    raise

CERT = "482a900b2906766b2e8d3cf19fcf6d06d0b6c9569cb6305c9c43200a8e20979e"
SEED = "38559dcba97914a033bd00064d1a7cd3e3b61ca81d7fdd1656587a0d80015afd"
KEY = hmac.new(bytes.fromhex(SEED), bytes.fromhex(CERT), hashlib.sha256).digest()
_TLS = threading.local()

def sess():
    s = getattr(_TLS, "s", None)
    if s is None:
        s = creq.Session()
        _TLS.s = s
    return s

def request(method, url, **kw):
    """One retry for transient CDN/Cloudflare hiccups."""
    last = None
    for attempt in range(2):
        try:
            r = sess().request(method, url, impersonate="chrome", timeout=30, **kw)
            if r.status_code < 500:
                return r
            last = r
        except Exception as e:
            last = e
        time.sleep(0.35)
    if isinstance(last, Exception):
        raise last
    return last
APP_VER = "137"
KYOTO = "https://api.kyotoplayer.com"
ANILAB = "https://anilab2.amdapi.click/api"
UA = "okhttp/4.12.0"
CACHE = {}
CACHE_LOCK = threading.Lock()
HLS_CACHE = {}
HLS_LOCK = threading.Lock()

def kyoto_post(path, fields):
    body = "&".join(f"{k}={quote(str(v), safe='')}" for k, v in fields.items())
    ts = str(int(time.time()))
    nonce = base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("=")
    bh = hashlib.sha256(body.encode()).hexdigest()
    canon = "\n".join(["POST", path, bh, ts, nonce, APP_VER])
    sig = hmac.new(KEY, canon.encode(), hashlib.sha256).hexdigest()
    headers = {
        "Accept": "application/json",
        "User-Agent": UA,
        "os-version": "36",
        "app-id": "com.kyotoplayer",
        "app-version": APP_VER,
        "device-model": "Google Pixel 8",
        "X-Kyoto-Ts": ts,
        "X-Kyoto-Nonce": nonce,
        "X-Kyoto-Sig": sig,
        "X-Kyoto-Cert": CERT,
        "Content-Type": "application/x-www-form-urlencoded",
    }
    r = request("POST", KYOTO + path, data=body, headers=headers)
    if r.status_code != 200:
        raise RuntimeError(f"Kyoto {path} HTTP {r.status_code}: {r.text[:200]}")
    return r.json()

def anilab_get(path, params=None):
    r = request("GET", ANILAB + "/" + path, params=params or {}, headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0"})
    r.raise_for_status()
    return r.json()

def cached(key, ttl, fn):
    now = time.time()
    with CACHE_LOCK:
        hit = CACHE.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    val = fn()
    with CACHE_LOCK:
        CACHE[key] = (now, val)
    return val

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        try:
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.cors()
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
    def send_bytes(self, body, ctype="application/octet-stream", code=200):
        try:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.cors()
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.send_header("Content-Length","0"); self.end_headers()
    def log_message(self, fmt, *args):
        print("%s %s" % (self.address_string(), fmt % args), flush=True)
    def do_POST(self):
        u = urlparse(self.path)
        n = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(n).decode("utf-8", "replace") if n else ""
        if u.path == "/log":
            print("CLIENT", body[:2000], flush=True)
            return self.send_json({"ok": True})
        return self.send_json({"error": "not found"}, 404)

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/health":
                return self.send_json({"ok": True, "time": int(time.time())})
            if u.path == "/anilab/home":
                return self.send_json(cached("home", 300, lambda: anilab_get("home")))
            if u.path == "/anilab/latest":
                page = q.get("page", "1")
                return self.send_json(cached("latest:"+page, 120, lambda: anilab_get("latest", {"page": page})))
            if u.path == "/anilab/categories":
                return self.send_json(cached("cats", 3600, lambda: anilab_get("categories")))
            if u.path == "/anilab/category":
                cid, page = q.get("id", "1"), q.get("page", "1")
                return self.send_json(cached(f"cat:{cid}:{page}", 120, lambda: anilab_get("category", {"id": cid, "page": page})))
            if u.path == "/anilab/post":
                pid = q.get("id", "")
                return self.send_json(cached("post:"+pid, 600, lambda: anilab_get("post", {"id": pid})))
            if u.path == "/anilab/search":
                query, page = q.get("query", ""), q.get("page", "1")
                return self.send_json(cached(f"search:{query}:{page}", 120, lambda: anilab_get("search", {"query": query, "page": page})))
            if u.path == "/kyoto/episodes":
                pid = q.get("id", "")
                return self.send_json(cached("eps:"+pid, 600, lambda: kyoto_post("/episodes", {"id": pid})))
            if u.path == "/kyoto/seasons":
                pid = q.get("id", "")
                return self.send_json(cached("seasons:"+pid, 600, lambda: kyoto_post("/seasons", {"id": pid})))
            if u.path == "/kyoto/servers":
                pid, ep = q.get("id", ""), q.get("episode", "")
                return self.send_json(cached(f"servers:{pid}:{ep}", 300, lambda: kyoto_post("/servers", {"id": pid, "episode": ep})))
            if u.path == "/kyoto/stream":
                pid, server = q.get("id", ""), q.get("server", "")
                return self.send_json(cached(f"stream:{pid}:{server}", 300, lambda: kyoto_post("/stream", {"id": pid, "server": server})))
            if u.path == "/hls":
                return self.hls(q.get("url", ""))
            if u.path == "/subtitle":
                return self.subtitle(q.get("url", ""))
            return self.send_json({"error": "not found"}, 404)
        except Exception as e:
            return self.send_json({"error": str(e)}, 502)

    def hls(self, url):
        if not url:
            return self.send_json({"error": "missing url"}, 400)
        host = self.headers.get("Host", "127.0.0.1:8790")
        cache_key = (host, url)
        # Cache playlists for a moment; AVPlay often requests the master twice.
        if ".m3u8" in url.split("?")[0]:
            with HLS_LOCK:
                hit = HLS_CACHE.get(cache_key)
                if hit and time.time() - hit[0] < 5:
                    return self.send_bytes(hit[1], "application/vnd.apple.mpegurl")
        r = request("GET", url, headers={"Referer": "https://anilab2.org/", "User-Agent": "Mozilla/5.0", "Origin": "https://anilab2.org"})
        if r.status_code != 200:
            return self.send_json({"error": f"hls HTTP {r.status_code}"}, 502)
        ctype = r.headers.get("content-type", "")
        body = r.content
        if "mpegurl" in ctype or url.split("?")[0].endswith(".m3u8"):
            text = body.decode("utf-8", "replace")
            base = f"http://{host}/hls?url="
            out = []
            for line in text.splitlines():
                s = line.strip()
                if not s:
                    out.append(line); continue
                if s.startswith("#"):
                    # rewrite URI="..." attributes (keys, maps, iframe playlists)
                    def repl(m):
                        target = urljoin(url, m.group(1))
                        return 'URI="%s%s"' % (base, quote(target, safe=""))
                    out.append(re.sub(r'URI="([^"]+)"', repl, line))
                else:
                    out.append(base + quote(urljoin(url, s), safe=""))
            body = ("\n".join(out) + "\n").encode()
            ctype = "application/vnd.apple.mpegurl"
            with HLS_LOCK:
                HLS_CACHE[cache_key] = (time.time(), body)
                if len(HLS_CACHE) > 64:
                    for k in list(HLS_CACHE)[:16]:
                        HLS_CACHE.pop(k, None)
        return self.send_bytes(body, ctype or "application/octet-stream")

    def subtitle(self, url):
        if not url:
            return self.send_json({"error": "missing url"}, 400)
        r = request("GET", url, headers={"Referer": "https://anilab2.org/", "User-Agent": "Mozilla/5.0", "Origin": "https://anilab2.org"})
        if r.status_code != 200:
            return self.send_json({"error": f"subtitle HTTP {r.status_code}"}, 502)
        return self.send_bytes(r.content, r.headers.get("content-type", "text/vtt; charset=utf-8"))

def main():
    port = int(os.environ.get("NEKO_PORT", "8790"))
    srv = ThreadingHTTPServer(("0.0.0.0", port), H)
    srv.daemon_threads = True
    print(f"Neko proxy listening on http://0.0.0.0:{port}", flush=True)
    srv.serve_forever()

if __name__ == "__main__":
    main()
