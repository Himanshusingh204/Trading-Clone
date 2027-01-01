const INDICES: Record<string, string> = { '^NSEI': 'NSE:NIFTY', '^NSEBANK': 'NSE:BANKNIFTY', '^BSESN': 'BSE:SENSEX' };

/** The same symbol's chart on TradingView, which spells symbols differently. */
const COMMODITIES: Record<string, string> = { 'GC=F': 'TVC:GOLD', 'SI=F': 'TVC:SILVER', 'CL=F': 'TVC:USOIL', 'PL=F': 'TVC:PLATINUM' };

export function tradingViewUrl(symbol: string): string {
  if (COMMODITIES[symbol]) return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(COMMODITIES[symbol])}`;
  if (symbol.endsWith('-USD')) return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(`CRYPTO:${symbol.slice(0, -4)}USD`)}`;
  const listed = /^(.*)\.(NS|BO)$/.exec(symbol);
  const name = INDICES[symbol]
    ?? (listed ? `${listed[2] === 'NS' ? 'NSE' : 'BSE'}:${listed[1].replace(/[&-]/g, '_')}` : symbol.replace('-', '.'));
  return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(name)}`;
}

/**
 * TradingView's official free widget for a symbol. It is not licensed to show NSE data there,
 * so Indian stocks use their BSE listing and NSE indices have no widget (null).
 */
export function tradingViewWidgetUrl(symbol: string, theme: string): string | null {
  if (symbol === '^NSEI' || symbol === '^NSEBANK') return null;
  const name = decodeURIComponent(tradingViewUrl(symbol).split('symbol=')[1]).replace(/^NSE:/, 'BSE:');
  const settings = { symbol: name, interval: name.startsWith('BSE:') ? 'D' : '15', theme, style: '1', timezone: 'exchange', autosize: true, hide_side_toolbar: false, allow_symbol_change: true, withdateranges: true };
  return `https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#${encodeURIComponent(JSON.stringify(settings))}`;
}
