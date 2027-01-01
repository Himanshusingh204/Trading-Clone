# Security

Scope: one person, on their own PC and home network. No accounts, orders or broker credentials.

| Threat | Protection |
|---|---|
| API keys leaking | Stay in `.env` or the CLI profile on the PC; never sent to the browser; `.env` is git-ignored |
| Others on the Wi-Fi using the app (and your AI credit) | Default bind is `127.0.0.1`; LAN mode requires a random access key, compared in constant time |
| Access key in logs | Passed after `#` in the link, which browsers do not send; then sent as a header |
| DNS rebinding | `Host` header must be localhost, a private address or `.local` |
| Another website posting to the server (CSRF) | POST requires `application/json`; no CORS headers are sent |
| Path traversal | Resolved path must stay inside `dist/` (tested) |
| Injection through symbols | Strict pattern, URL-encoded before use |
| XSS from data or AI output | DOM built with text nodes only; Content Security Policy allows same-origin scripts only |
| Prompt injection inside a screenshot | AI has no tools and can only return the fixed JSON shape |
| Runaway AI bill | One review at a time, input length caps, 8 MB body limit, runs only on click. Also set a spend limit in your API account |

## On a public host
- The server refuses to start without an `ACCESS_KEY` of 12 characters or more, and never prints it, as hosts keep logs.
- Strangers can load the empty page, but every data and AI request needs the key. Search engines are told not to list it.
- Everyone with the key shares your keys' limits: AI credit, broker data and price requests. Change `ACCESS_KEY` to shut people out.
- Put a broker token on a host only if you alone have the key. Keep a Fyers token off it: that token can also trade.

## Accepted risks
- LAN mode is plain HTTP: someone who controls your Wi-Fi could read the key and traffic. Do not use it on public Wi-Fi.
- With a fixed `ACCESS_KEY`, anyone who gets that link keeps access until you change it.
- Screenshots you review go to the configured AI (Google, Anthropic, or nowhere with Ollama). Gemini's free tier may use them to improve Google products. Crop account numbers, balances and names first.
- Run `npm audit` now and then.

## Added 1 Jan 2027
- **AI through the `claude` command:** runs with no tools, no MCP servers and no settings, so text inside a chart or note cannot make it act. Anyone holding the LAN access key can use up your Claude plan limit: keep the link private.
- **Broker tokens** stay in `.env` on the server. The app only calls data endpoints. A Fyers token can also trade, so treat it like a password; the Upstox analytics token is documented as read-only.
- **Browser connections:** own server, plus Binance's public price feed and the TradingView widget frame. `ALLOWED_HOST` turns the access key on.
