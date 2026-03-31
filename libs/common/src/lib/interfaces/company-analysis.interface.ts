import { AssetClass, AssetSubClass, DataSource } from '@prisma/client';

export type CompanyAnalysisAudience = 'B2B' | 'B2C' | 'Mixed' | 'Unknown';
export type CompanyAnalysisCheckStatus = 'PASS' | 'FAIL' | 'UNKNOWN';

export interface CompanyAnalysisCheck {
  label: string;
  status: CompanyAnalysisCheckStatus;
  value?: number;
}

export interface CompanyAnalysisResponse {
  assetClass?: AssetClass;
  assetSubClass?: AssetSubClass;
  businessModel: {
    audience: CompanyAnalysisAudience;
    moatSummary: string;
    monopolySignals: string[];
    scalabilitySummary: string;
    whatTheyDo: string;
  };
  checks: {
    fundamentals: CompanyAnalysisCheck[];
    greatCompany: CompanyAnalysisCheck[];
  };
  fundamentals: {
    ebitMargin?: number;
    freeCashFlow?: number;
    marketCap?: number;
    operatingCashFlow?: number;
    revenue?: number;
    revenueGrowthYoY?: number;
  };
  isSupported: boolean;
  profile: {
    companyName?: string;
    country?: string;
    dataSource: DataSource;
    description?: string;
    exchange?: string;
    industry?: string;
    sector?: string;
    symbol: string;
    website?: string;
  };
  sourceMeta: {
    businessModel: {
      fetchedAt: string;
      source: string;
    };
    fundamentals: {
      fetchedAt: string;
      source: string;
    };
    profile: {
      fetchedAt: string;
      source: string;
    };
    valuation: {
      fetchedAt: string;
      source: string;
    };
  };
  unsupportedReason?: string;
  valuation: {
    note: string;
    pb?: number;
    pe?: number;
    ps?: number;
  };
}
