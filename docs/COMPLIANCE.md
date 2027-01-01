# Rules to stay within

Checked on 30 Dec 2026. This is not legal or tax advice, and several sources were broker or adviser
articles rather than the regulator's own text. Confirm anything that matters to you.

## What keeps this app on the safe side
- Personal use. No fees, and no signals sold or sent to others. Publishing the code is not publishing signals, but a hosted copy shows prices to whoever has the key: keep it to yourself and close friends.
- No order placement, no broker connection.
- Every screen says it is not investment advice.

## Things that would change the picture
| If you... | Then |
|---|---|
| Share or sell signals in India (Telegram, YouTube, friends for a fee) | SEBI Research Analyst or Investment Adviser registration may be required |
| Advise others in the US | SEC or state investment adviser rules may apply |
| Show exchange data publicly | Exchange and vendor data licences apply |
| Add automated order placement in India | SEBI's retail algo framework (circular of 4 Feb 2025; in force for brokers from 1 Apr 2026): broker approval, static IP, order tagging and limits |

## Market data terms (read this one)
- **Yahoo** is an unofficial endpoint, and Yahoo's terms bar automated collection without permission.
  Personal low-volume use is commonly done but **is not clearly permitted**. It is a terms-of-service
  matter; decide for yourself.
- Clean alternatives: **Alpaca** (US, official, free key, included), **Demo**, or for India a broker's
  data API such as Kite Connect (paid). An India broker provider is not built yet; add it in `server/providers.ts`.

## India, if you actually trade
- Use a SEBI-registered broker.
- US stocks from India go through RBI's Liberalised Remittance Scheme: limit USD 250,000 per financial
  year; TCS of 20% applies to investment remittances above ₹10 lakh a year (claimable against tax).
- LRS money is not for margin trading or leveraged foreign exchange and derivatives.
- Cash-market short positions must be closed the same day.
- Report foreign holdings in your income tax return (Schedule FA).

## US, if you actually trade
- FINRA's intraday margin standards replaced the pattern-day-trader rule and its USD 25,000 minimum,
  effective 4 June 2026. Brokers may phase in until 20 Oct 2027, so ask yours.
  ([FINRA Notice 26-10](https://www.finra.org/rules-guidance/notices/26-10))

## Software licences
| Component | Licence | Note |
|---|---|---|
| lightweight-charts | Apache-2.0 | Attribution to TradingView kept (chart logo and footer link) |
| lucide | ISC | |
| @anthropic-ai/sdk | MIT | |
| Fonts | SIL OFL 1.1 | |
| TradingAgents, Vibe-Trading, backtrader | Apache-2.0, MIT, GPL-3.0 | Ideas only; no code copied |

"TradingView" is their trademark. Sangam is not affiliated and does not use their name or logo as its own.

## Added 1 Jan 2027 (personal use only)
- **Upstox, Fyers, Binance:** their data is for your own use. Showing or selling it to others needs their permission and, for NSE data, an exchange licence.
- **TradingView:** only their official widget and links. No scraping.
- **Hosted copy:** the price sources above allow personal use at most. Do not post the access key publicly.
- **Claude:** the app calls the official command with your own login; it reads no token. Do not offer it to other people.
- Check each provider's current terms before any use beyond yourself.
