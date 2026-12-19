# Security and Responsible Use

LeanCrawl is an archived personal learning project. It is not maintained and no
security fixes will be made. If you want to run it, read this page first and fork it if
you need any of the gaps below closed.

---

## Use it responsibly

LeanCrawl fetches whatever URLs it is given. You are responsible for how you use it.

- **Respect `robots.txt` and site terms.** `/crawl` **ignores `robots.txt` by default**.
  Pass `"honorRobotsTxt": true` to enforce Disallow rules. Single-page `/scrape`,
  `/batch` and `/search` never check `robots.txt`. Read a site's terms of service before
  scraping it.
- **Rate-limit yourself.** The built-in limiter (60 requests/minute per client IP) protects
  the LeanCrawl server, not the sites you fetch. A single `/batch` call fetches up to 20
  URLs in parallel, and `/crawl` can fetch up to 50 pages. Keep `concurrency` low and
  `crawlDelay` reasonable (defaults: 1 and 200 ms) when crawling someone else's site.
- **Do not use it for abusive scraping**: overloading sites, getting around access
  controls or paywalls, or collecting personal data in breach of privacy law (for
  example GDPR).
- **Proxies do not make abuse acceptable.** `PROXY_URL` exists for privacy and routing,
  not for evading blocks a site has deliberately put in place.

---

## Deploying it safely

- **Do not expose it to the public internet.** It is meant to run on localhost or a
  trusted private network. It has no TLS, a single shared API key, and no per-user
  accounts.
- **Set a strong `API_KEY`.** Every endpoint except `/health` requires it as a
  `Bearer` token. It is compared in constant time.
- **The cache is shared.** Every caller with the API key gets the same in-memory cache
  (default TTL 10 minutes for pages, 1 hour for search).
- **Credentials in proxy URLs can appear in logs.** If `SEARCH_PROXY_URL` is set, the
  full URL, including any `user:pass@`, is printed to stderr at startup.

---

## SSRF protection and its known gaps

A scraping service can be tricked into fetching internal addresses (server-side request
forgery, SSRF). LeanCrawl has some protection, but it is not complete.

Before fetching, the URL must be `http` or `https`, and its host
must not be `localhost`, `0.0.0.0`, or an address in 10.0.0.0/8, 172.16.0.0/12,
192.168.0.0/16, 127.0.0.0/8, 169.254.0.0/16 (including cloud metadata at
169.254.169.254), 100.64.0.0/10, IPv6 `::1`, `fe80::/10`, `fc00::/7`, or an IPv4-mapped
IPv6 form of these. For normal (curl) fetches without a proxy, the hostname is also
resolved by DNS first, the resolved IP is checked, and curl is pinned to that IP to
stop DNS rebinding. Search result URLs and crawl links are checked the same way.

Known gaps, found while preparing this repo for publication and not fixed:

1. **Redirects are not re-checked.** curl follows up to `maxRedirects` redirects
   (default 5), and only the first URL is validated. A public page that redirects to
   `http://127.0.0.1/` or `http://169.254.169.254/` will be fetched.
   Workaround: send `"maxRedirects": 0`.
2. **`render: true` skips the DNS check.** The Playwright path validates only the
   hostname as written, so a public hostname whose DNS points to a private IP gets
   through. Chromium also follows redirects and loads sub-resources (images, scripts,
   iframes) from any host without any checks.
3. **With a proxy configured, DNS is not checked locally.** The proxy resolves the
   hostname, so a hostname that resolves to a private address is not caught. Your
   proxy may or may not block it.
4. **Some reserved ranges are not listed**, for example 0.0.0.0/8 other than `0.0.0.0`
   itself, IPv6 `::`, 198.18.0.0/15 and multicast.

To reduce the risk, run LeanCrawl where it cannot reach anything sensitive. For example, use
a container or VM with no route to your LAN or to cloud metadata endpoints, or send all
traffic through an egress proxy that blocks private ranges.

---

## Reporting

The project is archived, so there is no one to report issues to and no fixes will be
released. If you find a problem and fork the project, consider documenting it in your
fork.
