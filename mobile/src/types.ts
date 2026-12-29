export interface UserProfile {
  id: string;
  email: string;
  name: string;
  hasGeminiApiKey: boolean;
  hasCustomGeminiKey: boolean;
  geminiModel: string;
  shortTermCgtRate: number;
  longTermCgtRate: number;
  isInstitutional: boolean;
  dpCharge: number;
  hasPin: boolean;
}

export interface NepseQuote {
  symbol: string;
  companyName: string;
  sector: string | null;
  ltp: number;
  previousClose: number;
  openPrice: number | null;
  highPrice: number | null;
  lowPrice: number | null;
  volume: number | null;
  turnover: number | null;
  percentChange: number;
  week52High: number | null;
  week52Low: number | null;
  source: string;
  updatedAt: string;
}

export interface HoldingValuation {
  units: number;
  buyPrice: number;
  currentPrice: number;
  previousClose: number;
  holdingDays: number;
  isLongTerm: boolean;
  cgtRate: number;
  buyGross: number;
  totalCostBasis: number;
  effectiveBuyPerShare: number;
  sellGross: number;
  capitalGain: number;
  cgtAmount: number;
  netReceivable: number;
  netProfitLoss: number;
  netProfitLossPct: number;
  grossProfitLoss: number;
  grossProfitLossPct: number;
  todaysProfitLoss: number;
  todaysProfitLossPct: number;
  breakEvenSellPrice: number;
  buyFees: {
    brokerCommission: number;
    sebonFee: number;
    dpCharge: number;
    totalCharges: number;
  };
  sellFeesBeforeCgt: {
    brokerCommission: number;
    sebonFee: number;
    dpCharge: number;
    totalCharges: number;
  };
}

export interface HoldingLotItem {
  id: string;
  symbol: string;
  companyName: string;
  sector: string | null;
  units: number;
  buyPrice: number;
  acquisitionType: AcquisitionType;
  purchaseDate: string;
  targetSellPrice: number;
  stopLossPrice: number | null;
  notes: string | null;
  alertEnabled: boolean;
  lastAlertedPrice: number | null;
  lastAlertedAt: string | null;
  quote: NepseQuote | null;
  valuation: HoldingValuation;
  targetValuation: HoldingValuation;
  targetReached: boolean;
  pctToTarget: number;
}

export interface ShareSummary {
  symbol: string;
  companyName: string;
  sector: string | null;
  totalUnits: number;
  weightedAvgBuy: number;
  ltp: number;
  previousClose: number;
  dayChangePct: number;
  nearestTargetPrice: number;
  anyTargetReached: boolean;
  totalInvested: number;
  currentValueGross: number;
  netReceivable: number;
  netProfitLoss: number;
  netProfitLossPct: number;
  grossProfitLoss: number;
  todaysProfitLoss: number;
  todaysProfitLossPct: number;
  quote: NepseQuote | null;
  lots: HoldingLotItem[];
}

export interface PortfolioSnapshot {
  summary: {
    totalSharesCount: number;
    totalLotsCount: number;
    totalInvested: number;
    totalCurrentGross: number;
    totalNetReceivable: number;
    totalNetProfitLoss: number;
    totalNetProfitLossPct: number;
    totalGrossProfitLoss: number;
    realisedProfit: number;
    dividendsReceived: number;
    totalReturn: number;
    totalTodaysProfitLoss: number;
    totalTodaysProfitLossPct: number;
    targetsReachedCount: number;
    marketSource: string;
    marketStale: boolean;
    asOf: string;
  };
  shares: ShareSummary[];
}

export interface MarketOverview {
  isOpen: boolean;
  statusLabel: string;
  nepseIndex: number | null;
  indexChange: number | null;
  indexChangePct: number | null;
  totalTurnover: number | null;
  totalTradedShares: number | null;
  advancers: number;
  decliners: number;
  unchanged: number;
  topGainers: NepseQuote[];
  topLosers: NepseQuote[];
  source: string;
  fetchedAt: string;
  stale: boolean;
}

export interface CompanyNewsItem {
  id: string;
  symbol: string;
  category: 'NEWS' | 'EVENT' | 'ANNOUNCEMENT' | 'DIVIDEND';
  title: string;
  summary: string;
  publishedAt: string | null;
  source: string;
  url: string;
}

export interface CompanyIntel {
  symbol: string;
  news: CompanyNewsItem[];
  events: CompanyNewsItem[];
  announcements: CompanyNewsItem[];
  dividends: Array<{
    fiscalYear: string;
    bonusSharePct: string | null;
    cashDividendPct: string | null;
    totalDividendPct: string | null;
    bookCloseDate: string | null;
  }>;
  fetchedAt: string;
  sources: string[];
}

export type AcquisitionType = 'MARKET' | 'IPO' | 'RIGHT' | 'BONUS';
export type HoldingAction = 'SELL_NOW' | 'SELL_PART' | 'HOLD' | 'REVIEW';

export interface CompanyFundamentals {
  sector: string | null;
  eps: number | null;
  epsPeriod: string | null;
  peRatio: number | null;
  bookValue: number | null;
  pbv: number | null;
}

export interface ShareAdvice {
  symbol: string;
  price: number;
  action: HoldingAction;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  headline: string;
  suggestedUnits: number | null;
  reasonsToSell: string[];
  reasonsToHold: string[];
  notes: string[];
  whatWouldChange: string[];
  signal: { action: string; asOf: string } | null;
  fundamentals: CompanyFundamentals | null;
  news: {
    summary: string;
    items: {
      title: string;
      url: string;
      publishedAt: string | null;
      impact: 'GOOD' | 'BAD' | 'NEUTRAL';
      why: string;
    }[];
  } | null;
  newsProblem: string | null;
  asOf: string;
}

export type BuyAction = 'BUY' | 'WAIT' | 'AVOID';

export interface BuyAdvice
  extends Pick<ShareAdvice, 'symbol' | 'confidence' | 'headline' | 'notes' | 'signal' | 'fundamentals' | 'news' | 'newsProblem' | 'asOf'> {
  action: BuyAction;
  companyName: string;
  quote: NepseQuote;
  ownedUnits: number;
  reasonsToBuy: string[];
  reasonsNotToBuy: string[];
  plan: {
    buyLow: number;
    buyHigh: number;
    sellLow: number;
    sellHigh: number;
    stopLoss: number;
    possibleGainPct: number;
    possibleLossPct: number;
  } | null;
  dividends: CompanyIntel['dividends'];
}

export interface AdviceListItem {
  symbol: string;
  action: HoldingAction;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  headline: string;
  newsRead: boolean;
}

export interface ShareSale {
  id: string;
  symbol: string;
  units: number;
  sellPrice: number;
  soldAt: string;
  fees: number;
  cgt: number;
  netReceived: number;
  netProfit: number;
}

export interface PortfolioActivity {
  sales: ShareSale[];
  dividends: { id: string; symbol: string; amount: number; receivedAt: string }[];
}

export interface PortfolioAiStrategy {
  marketMood: string;
  summary: string;
  sellCandidates: Array<{
    symbol: string;
    action: string;
    suggestedPrice: string;
    reason: string;
  }>;
  buyIdeas: Array<{
    symbolOrSector: string;
    thesis: string;
    entryApproach: string;
  }>;
  taxAndRiskTips: string[];
  modelUsed: string;
  disclaimer: string;
}

export interface PriceAlertLog {
  id: string;
  symbol: string;
  targetPrice: number;
  triggeredPrice: number;
  message: string;
  pushSent: boolean;
  read: boolean;
  createdAt: string;
}
