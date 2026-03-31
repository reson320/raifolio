import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { YahooFinanceDataEnhancerService } from '@ghostfolio/api/services/data-provider/data-enhancer/yahoo-finance/yahoo-finance.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import {
  CompanyAnalysisApiResponse,
  CompanyAnalysisAudience,
  CompanyAnalysisCheck,
  CompanyAnalysisCheckStatus
} from '@ghostfolio/common/interfaces';

import { Injectable, NotFoundException } from '@nestjs/common';
import { AssetSubClass, DataSource } from '@prisma/client';
import YahooFinance from 'yahoo-finance2';

@Injectable()
export class CompaniesService {
  private readonly yahooFinance = new YahooFinance({
    suppressNotices: ['yahooSurvey']
  });

  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly dataProviderService: DataProviderService,
    private readonly symbolProfileService: SymbolProfileService,
    private readonly yahooFinanceDataEnhancerService: YahooFinanceDataEnhancerService
  ) {}

  public async getCompanyAnalysis({
    dataSource,
    symbol
  }: {
    dataSource: DataSource;
    symbol: string;
  }): Promise<CompanyAnalysisApiResponse> {
    const now = new Date().toISOString();
    const [storedProfile] = await this.symbolProfileService.getSymbolProfiles([
      { dataSource, symbol }
    ]);

    const providerProfile = await this.dataProviderService
      .getDataProvider(dataSource)
      .getAssetProfile({ symbol });

    const assetProfile = storedProfile ?? providerProfile;

    if (!assetProfile) {
      throw new NotFoundException();
    }

    const baseResponse: CompanyAnalysisApiResponse = {
      assetClass: assetProfile.assetClass,
      assetSubClass: assetProfile.assetSubClass,
      businessModel: {
        audience: 'Unknown',
        moatSummary: this.getManualReviewText(),
        monopolySignals: [],
        scalabilitySummary: this.getManualReviewText(),
        whatTheyDo: this.getManualReviewText()
      },
      checks: {
        fundamentals: [],
        greatCompany: []
      },
      fundamentals: {},
      isSupported: assetProfile.assetSubClass === AssetSubClass.STOCK,
      profile: {
        companyName: assetProfile.name,
        country: assetProfile.countries?.[0]?.name,
        dataSource,
        description: undefined,
        exchange: undefined,
        industry: assetProfile.sectors?.[0]?.name,
        sector: assetProfile.sectors?.[0]?.name,
        symbol,
        website: assetProfile.url
      },
      sourceMeta: {
        businessModel: { fetchedAt: now, source: 'heuristic' },
        fundamentals: { fetchedAt: now, source: 'Financial Modeling Prep' },
        profile: { fetchedAt: now, source: String(dataSource) },
        valuation: { fetchedAt: now, source: 'Financial Modeling Prep' }
      },
      unsupportedReason:
        assetProfile.assetSubClass === AssetSubClass.STOCK
          ? undefined
          : '第一版公司分析目前只支援上市公司股票。',
      valuation: {
        note: this.getManualReviewText()
      }
    };

    if (assetProfile.assetSubClass !== AssetSubClass.STOCK) {
      return {
        ...baseResponse,
        checks: {
          fundamentals: this.buildFundamentalChecks({}),
          greatCompany: this.buildGreatCompanyChecks({
            description: undefined,
            marketCap: undefined
          })
        }
      };
    }

    const [fmpData, yahooData] = await Promise.all([
      this.getFmpCompanyData(symbol),
      this.getYahooCompanyData(symbol)
    ]);

    const description = this.pickLongerString(
      yahooData.description,
      fmpData.description
    );
    const marketCap = this.pickNumber(fmpData.marketCap, yahooData.marketCap);

    const fundamentals = {
      ebitMargin: this.pickNumber(fmpData.ebitMargin, yahooData.ebitMargin),
      freeCashFlow: this.pickNumber(
        fmpData.freeCashFlow,
        yahooData.freeCashFlow
      ),
      marketCap,
      operatingCashFlow: this.pickNumber(
        fmpData.operatingCashFlow,
        yahooData.operatingCashFlow
      ),
      revenue: this.pickNumber(fmpData.revenue, yahooData.revenue),
      revenueGrowthYoY: this.pickNumber(
        fmpData.revenueGrowthYoY,
        yahooData.revenueGrowthYoY
      )
    };

    const valuation = {
      note: this.buildValuationNote({
        marketCap,
        pb: this.pickNumber(fmpData.pb, yahooData.pb),
        pe: this.pickNumber(fmpData.pe, yahooData.pe),
        ps: this.pickNumber(fmpData.ps, yahooData.ps)
      }),
      pb: this.pickNumber(fmpData.pb, yahooData.pb),
      pe: this.pickNumber(fmpData.pe, yahooData.pe),
      ps: this.pickNumber(fmpData.ps, yahooData.ps)
    };

    return {
      ...baseResponse,
      businessModel: {
        audience: this.inferAudience(description),
        moatSummary: this.buildMoatSummary(description),
        monopolySignals: this.buildMonopolySignals(description),
        scalabilitySummary: this.buildScalabilitySummary(description),
        whatTheyDo: this.buildWhatTheyDo(description)
      },
      checks: {
        fundamentals: this.buildFundamentalChecks(fundamentals),
        greatCompany: this.buildGreatCompanyChecks({
          description,
          marketCap
        })
      },
      fundamentals,
      profile: {
        ...baseResponse.profile,
        companyName: this.pickString(
          fmpData.companyName,
          yahooData.companyName,
          assetProfile.name
        ),
        country: this.pickString(
          fmpData.country,
          yahooData.country,
          baseResponse.profile.country
        ),
        description,
        exchange: this.pickString(fmpData.exchange, yahooData.exchange),
        industry: this.pickString(
          fmpData.industry,
          yahooData.industry,
          baseResponse.profile.industry
        ),
        sector: this.pickString(
          fmpData.sector,
          yahooData.sector,
          baseResponse.profile.sector
        ),
        website: this.pickString(
          fmpData.website,
          yahooData.website,
          assetProfile.url
        )
      },
      sourceMeta: {
        businessModel: {
          fetchedAt: now,
          source: yahooData.description
            ? 'Yahoo Finance + heuristic'
            : 'heuristic'
        },
        fundamentals: {
          fetchedAt: now,
          source: fmpData.hasData
            ? 'Financial Modeling Prep'
            : yahooData.hasData
              ? 'Yahoo Finance'
              : 'unavailable'
        },
        profile: {
          fetchedAt: now,
          source: fmpData.hasProfile
            ? 'Financial Modeling Prep'
            : yahooData.hasProfile
              ? 'Yahoo Finance'
              : String(dataSource)
        },
        valuation: {
          fetchedAt: now,
          source: fmpData.hasValuation
            ? 'Financial Modeling Prep'
            : yahooData.hasValuation
              ? 'Yahoo Finance'
              : 'unavailable'
        }
      },
      valuation
    };
  }

  private buildFundamentalChecks({
    ebitMargin,
    freeCashFlow,
    operatingCashFlow,
    revenue,
    revenueGrowthYoY
  }: {
    ebitMargin?: number;
    freeCashFlow?: number;
    operatingCashFlow?: number;
    revenue?: number;
    revenueGrowthYoY?: number;
  }): CompanyAnalysisCheck[] {
    return [
      this.buildCheck({
        label: '年營收大於 1 億美元',
        predicate: revenue !== undefined ? revenue > 100_000_000 : undefined,
        value: revenue
      }),
      this.buildCheck({
        label: '營收年增率介於 15% 到 20%',
        predicate:
          revenueGrowthYoY !== undefined
            ? revenueGrowthYoY >= 0.15 && revenueGrowthYoY <= 0.2
            : undefined,
        value: revenueGrowthYoY
      }),
      this.buildCheck({
        label: 'EBIT 利潤率為正',
        predicate: ebitMargin !== undefined ? ebitMargin > 0 : undefined,
        value: ebitMargin
      }),
      this.buildCheck({
        label: '營運現金流大於 0',
        predicate:
          operatingCashFlow !== undefined ? operatingCashFlow > 0 : undefined,
        value: operatingCashFlow
      }),
      this.buildCheck({
        label: '自由現金流大於 0',
        predicate: freeCashFlow !== undefined ? freeCashFlow > 0 : undefined,
        value: freeCashFlow
      })
    ];
  }

  private buildGreatCompanyChecks({
    description,
    marketCap
  }: {
    description?: string;
    marketCap?: number;
  }): CompanyAnalysisCheck[] {
    const text = description?.toLowerCase() ?? '';
    const hasWideReachSignals =
      text.includes('global') ||
      text.includes('worldwide') ||
      text.includes('millions') ||
      text.includes('customers');
    const hasPricingPowerSignals =
      text.includes('subscription') ||
      text.includes('platform') ||
      text.includes('premium');
    const hasMonopolySignals =
      text.includes('leading') ||
      text.includes('dominant') ||
      text.includes('largest') ||
      text.includes('market leader');

    return [
      this.buildCheck({
        label: '產品偏向無差別化',
        predicate: undefined
      }),
      this.buildCheck({
        label: '擁有最廣泛的用戶觸及',
        predicate: description ? hasWideReachSignals : undefined
      }),
      this.buildCheck({
        label: '具備定價權',
        predicate: description ? hasPricingPowerSignals : undefined
      }),
      this.buildCheck({
        label: '具備市場壟斷特性',
        predicate:
          description && marketCap
            ? hasMonopolySignals || marketCap > 100_000_000_000
            : undefined
      })
    ];
  }

  private buildCheck({
    label,
    predicate,
    value
  }: {
    label: string;
    predicate?: boolean;
    value?: number;
  }): CompanyAnalysisCheck {
    let status: CompanyAnalysisCheckStatus = 'UNKNOWN';

    if (predicate === true) {
      status = 'PASS';
    } else if (predicate === false) {
      status = 'FAIL';
    }

    return { label, status, value };
  }

  private buildMoatSummary(description?: string) {
    const text = description?.toLowerCase() ?? '';

    if (!text) {
      return this.getManualReviewText();
    }

    if (
      text.includes('platform') ||
      text.includes('ecosystem') ||
      text.includes('network')
    ) {
      return '從公司描述來看，平台或生態系效果可能提升客戶黏著度與通路優勢。';
    }

    if (
      text.includes('brand') ||
      text.includes('premium') ||
      text.includes('leading')
    ) {
      return '公司可能依靠品牌、品類領導地位或高端定位來建立護城河。';
    }

    if (text.includes('software') || text.includes('subscription')) {
      return '若具備軟體式經常性收入與嵌入式工作流程，通常有助於形成轉換成本，但仍需人工確認。';
    }

    return this.getManualReviewText();
  }

  private buildMonopolySignals(description?: string) {
    const text = description?.toLowerCase() ?? '';
    const signals = [
      ['leading', '市場領導地位'],
      ['largest', '大規模市場份額'],
      ['platform', '平台型分發優勢'],
      ['ecosystem', '生態系鎖定效果'],
      ['network', '具備網路效應訊號'],
      ['subscription', '經常性收入模式']
    ] as const;

    return signals
      .filter(([keyword]) => text.includes(keyword))
      .map(([, label]) => label);
  }

  private buildScalabilitySummary(description?: string) {
    const text = description?.toLowerCase() ?? '';

    if (!text) {
      return this.getManualReviewText();
    }

    if (
      text.includes('software') ||
      text.includes('cloud') ||
      text.includes('platform') ||
      text.includes('digital') ||
      text.includes('subscription')
    ) {
      return '這種商業模式看起來具備擴張性，新增客戶的速度可能快於成本上升的速度。';
    }

    if (
      text.includes('manufactur') ||
      text.includes('retail') ||
      text.includes('stores') ||
      text.includes('logistics')
    ) {
      return '公司仍可擴張，但描述顯示其更依賴營運或資本投入，成長天花板可能低於軟體型企業。';
    }

    return this.getManualReviewText();
  }

  private buildValuationNote({
    marketCap,
    pb,
    pe,
    ps
  }: {
    marketCap?: number;
    pb?: number;
    pe?: number;
    ps?: number;
  }) {
    if (pe === undefined && ps === undefined && pb === undefined) {
      return this.getManualReviewText();
    }

    const parts = [];

    if (pe !== undefined) {
      parts.push(
        pe > 30
          ? 'P/E 偏高，代表市場可能已反映較強的未來獲利預期。'
          : pe < 15
            ? 'P/E 相對溫和，可能反映成長預期較低，或市場認為風險較高。'
            : 'P/E 落在中間區間，單看這項指標尚不代表市場極度樂觀或悲觀。'
      );
    }

    if (ps !== undefined) {
      parts.push(
        ps > 8
          ? 'P/S 偏高，因此營收的持續性與未來利潤率擴張會特別重要。'
          : '單看 P/S，估值目前不算特別緊繃。'
      );
    }

    if (pb !== undefined) {
      parts.push(
        pb > 5
          ? 'P/B 偏高，通常代表市場更重視無形資產與未來報酬，而不只是帳面價值。'
          : 'P/B 較接近帳面價值，可能意味著市場預期相對保守。'
      );
    }

    if (marketCap && marketCap > 100_000_000_000) {
      parts.push(
        '公司規模已經很大，後續估值重評通常更依賴執行品質，而不是早期公司常見的倍數擴張。'
      );
    }

    return parts.join(' ');
  }

  private buildWhatTheyDo(description?: string) {
    if (!description) {
      return this.getManualReviewText();
    }

    const normalizedDescription = description.replace(/\s+/g, ' ').trim();
    const [firstSentence] = normalizedDescription.match(/.*?[.!?](\s|$)/) ?? [];

    return firstSentence?.trim() || normalizedDescription;
  }

  private getManualReviewText() {
    return '資料不足，建議人工補充判讀。';
  }

  private inferAudience(description?: string): CompanyAnalysisAudience {
    const text = description?.toLowerCase() ?? '';

    if (!text) {
      return 'Unknown';
    }

    const hasB2BSignals =
      text.includes('enterprise') ||
      text.includes('businesses') ||
      text.includes('merchant') ||
      text.includes('corporate');
    const hasB2CSignals =
      text.includes('consumer') ||
      text.includes('customers') ||
      text.includes('households') ||
      text.includes('users');

    if (hasB2BSignals && hasB2CSignals) {
      return 'Mixed';
    }

    if (hasB2BSignals) {
      return 'B2B';
    }

    if (hasB2CSignals) {
      return 'B2C';
    }

    return 'Unknown';
  }

  private async getFmpCompanyData(symbol: string) {
    const requestTimeout = this.configurationService.get('REQUEST_TIMEOUT');
    const apiKey = this.configurationService.get('API_KEY_FINANCIAL_MODELING_PREP');
    const query = new URLSearchParams({ apikey: apiKey, symbol });
    const getUrl = (path: string) =>
      `https://financialmodelingprep.com/stable/${path}?${query.toString()}`;

    try {
      const [
        profileRes,
        ratiosRes,
        keyMetricsRes,
        incomeStatementsRes,
        cashFlowRes
      ] = await Promise.all([
        fetch(getUrl('profile'), {
          signal: AbortSignal.timeout(requestTimeout)
        }).then((res) => res.json()),
        fetch(getUrl('ratios-ttm'), {
          signal: AbortSignal.timeout(requestTimeout)
        }).then((res) => res.json()),
        fetch(getUrl('key-metrics-ttm'), {
          signal: AbortSignal.timeout(requestTimeout)
        }).then((res) => res.json()),
        fetch(
          `https://financialmodelingprep.com/stable/income-statement?symbol=${encodeURIComponent(
            symbol
          )}&limit=2&apikey=${encodeURIComponent(apiKey)}`,
          {
            signal: AbortSignal.timeout(requestTimeout)
          }
        ).then((res) => res.json()),
        fetch(
          `https://financialmodelingprep.com/stable/cash-flow-statement?symbol=${encodeURIComponent(
            symbol
          )}&limit=1&apikey=${encodeURIComponent(apiKey)}`,
          {
            signal: AbortSignal.timeout(requestTimeout)
          }
        ).then((res) => res.json())
      ]);

      const profile = this.firstArrayItem(profileRes);
      const ratios = this.firstArrayItem(ratiosRes);
      const keyMetrics = this.firstArrayItem(keyMetricsRes);
      const currentIncome = this.firstArrayItem(incomeStatementsRes);
      const previousIncome = this.firstArrayItem(incomeStatementsRes, 1);
      const cashFlow = this.firstArrayItem(cashFlowRes);

      const revenue = this.pickNumber(currentIncome?.revenue);
      const previousRevenue = this.pickNumber(previousIncome?.revenue);

      return {
        companyName: profile?.companyName,
        country: profile?.country,
        description: profile?.description,
        ebitMargin: this.pickNumber(
          currentIncome?.revenue && currentIncome?.ebit
            ? currentIncome.ebit / currentIncome.revenue
            : undefined,
          ratios?.ebitPerRevenueTTM,
          keyMetrics?.ebitdaMarginTTM,
          currentIncome?.operatingIncomeRatio
        ),
        exchange: profile?.exchangeShortName ?? profile?.exchange,
        freeCashFlow: this.pickNumber(cashFlow?.freeCashFlow),
        hasData: !!(profile || ratios || keyMetrics || currentIncome || cashFlow),
        hasProfile: !!profile,
        hasValuation: !!(ratios || keyMetrics),
        industry: profile?.industry,
        marketCap: this.pickNumber(profile?.mktCap),
        operatingCashFlow: this.pickNumber(
          cashFlow?.netCashProvidedByOperatingActivities,
          cashFlow?.operatingCashFlow
        ),
        pb: this.pickNumber(
          ratios?.priceToBookRatioTTM,
          keyMetrics?.pbRatioTTM
        ),
        pe: this.pickNumber(
          ratios?.priceToEarningsRatioTTM,
          ratios?.peRatioTTM
        ),
        ps: this.pickNumber(ratios?.priceToSalesRatioTTM),
        revenue,
        revenueGrowthYoY:
          revenue !== undefined && previousRevenue && previousRevenue > 0
            ? revenue / previousRevenue - 1
            : undefined,
        sector: profile?.sector,
        website: profile?.website
      };
    } catch {
      return {
        hasData: false,
        hasProfile: false,
        hasValuation: false
      };
    }
  }

  private async getYahooCompanyData(symbol: string) {
    try {
      const yahooSymbol =
        this.yahooFinanceDataEnhancerService.convertToYahooFinanceSymbol(symbol);
      const result: any = await this.yahooFinance.quoteSummary(yahooSymbol, {
        modules: [
          'price',
          'summaryProfile',
          'financialData',
          'defaultKeyStatistics',
          'summaryDetail'
        ]
      });

      return {
        companyName:
          result.price?.longName ??
          result.price?.shortName ??
          result.price?.displayName,
        country: result.summaryProfile?.country,
        description: result.summaryProfile?.longBusinessSummary,
        ebitMargin: this.pickNumber(
          result.financialData?.ebitdaMargins,
          result.financialData?.operatingMargins
        ),
        exchange: result.price?.exchangeName,
        freeCashFlow: this.pickNumber(result.financialData?.freeCashflow),
        hasData: !!result,
        hasProfile: !!(result.price || result.summaryProfile),
        hasValuation: !!(result.summaryDetail || result.defaultKeyStatistics),
        industry: result.summaryProfile?.industry,
        marketCap: this.pickNumber(result.price?.marketCap),
        operatingCashFlow: this.pickNumber(
          result.financialData?.operatingCashflow
        ),
        pb: this.pickNumber(result.defaultKeyStatistics?.priceToBook),
        pe: this.pickNumber(result.summaryDetail?.trailingPE),
        ps: this.pickNumber(
          result.summaryDetail?.priceToSalesTrailing12Months
        ),
        revenue: this.pickNumber(result.financialData?.totalRevenue),
        revenueGrowthYoY: this.pickNumber(result.financialData?.revenueGrowth),
        sector: result.summaryProfile?.sector,
        website: result.summaryProfile?.website
      };
    } catch {
      return {
        hasData: false,
        hasProfile: false,
        hasValuation: false
      };
    }
  }

  private firstArrayItem(value: any, index = 0) {
    return Array.isArray(value) ? value[index] : undefined;
  }

  private pickLongerString(...values: (string | undefined)[]) {
    return values
      .filter((value): value is string => !!value)
      .sort((a, b) => b.length - a.length)[0];
  }

  private pickNumber(...values: (number | undefined | null)[]) {
    return values.find((value): value is number => typeof value === 'number');
  }

  private pickString(...values: (string | undefined)[]) {
    return values.find((value): value is string => !!value);
  }
}
