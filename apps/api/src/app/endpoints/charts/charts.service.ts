import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { FinancialModelingPrepService } from '@ghostfolio/api/services/data-provider/financial-modeling-prep/financial-modeling-prep.service';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { SymbolProfileService } from '@ghostfolio/api/services/symbol-profile/symbol-profile.service';
import { YahooFinanceService } from '@ghostfolio/api/services/data-provider/yahoo-finance/yahoo-finance.service';
import type {
  AssetProfileIdentifier,
  ChartCandle,
  ChartRange,
  ChartSeriesApiResponse,
  PresetChartApiResponse,
  PresetChartBreadthSeries,
  PresetChartLinePoint
} from '@ghostfolio/common/interfaces';

import { Injectable } from '@nestjs/common';
import { AssetSubClass, DataSource, MarketData } from '@prisma/client';
import { addDays, format, subDays, subMonths, subYears } from 'date-fns';

type BreadthSeriesCandidate = {
  closes: number[];
  indexByDate: Map<string, number>;
};

type BreadthSummary = {
  eligibleSymbols: number;
  series: PresetChartBreadthSeries[];
};

type PresetChartId = 'sp500-ma-breadth';

@Injectable()
export class ChartsService {
  private static readonly PRESET_SP500_MA_BREADTH: PresetChartId =
    'sp500-ma-breadth';
  private static readonly SP500_MAIN_SYMBOL = '^GSPC';
  private static readonly SP500_MAIN_LABEL = 'S&P 500';
  private static readonly BREADTH_PERIODS = [20, 50, 200] as const;
  private static readonly MIN_BREADTH_SYMBOLS = 200;
  private static readonly RANGE_BUFFER_DAYS = 260;
  private static readonly DATE_FORMAT = 'yyyy-MM-dd';

  public constructor(
    private readonly configurationService: ConfigurationService,
    private readonly dataProviderService: DataProviderService,
    private readonly financialModelingPrepService: FinancialModelingPrepService,
    private readonly marketDataService: MarketDataService,
    private readonly symbolProfileService: SymbolProfileService,
    private readonly yahooFinanceService: YahooFinanceService
  ) {}

  public async getChartSeries({
    dataSource,
    range = '1Y',
    symbol
  }: AssetProfileIdentifier & { range?: ChartRange }): Promise<ChartSeriesApiResponse> {
    const profile = await this.getProfile({ dataSource, symbol });

    if (profile?.assetSubClass !== AssetSubClass.STOCK) {
      return {
        candles: [],
        isSupported: false,
        profile: {
          assetSubClass: profile?.assetSubClass,
          companyName: profile?.name,
          currency: profile?.currency,
          dataSource,
          symbol
        },
        sourceMeta: {
          dataSource,
          granularity: 'DAY',
          updatedAt: new Date().toISOString()
        },
        unsupportedReason: '目前圖表頁只支援上市公司股票。'
      };
    }

    const { candles, resolvedDataSource } = await this.getCandles({
      dataSource,
      from: this.getStartDate(range),
      symbol,
      to: new Date()
    });

    if (!candles.length) {
      return {
        candles: [],
        isSupported: false,
        profile: {
          assetSubClass: profile?.assetSubClass,
          companyName: profile?.name,
          currency: profile?.currency,
          dataSource,
          symbol
        },
        sourceMeta: {
          dataSource,
          granularity: 'DAY',
          updatedAt: new Date().toISOString()
        },
        unsupportedReason: '目前無法取得這個標的的日 K 資料。'
      };
    }

    return {
      candles,
      isSupported: true,
      profile: {
        assetSubClass: profile?.assetSubClass,
        companyName: profile?.name,
        currency: profile?.currency,
        dataSource: resolvedDataSource,
        symbol
      },
      sourceMeta: {
        dataSource: resolvedDataSource,
        granularity: 'DAY',
        updatedAt: new Date().toISOString()
      }
    };
  }

  public async getPresetChart({
    presetId,
    range = '1Y'
  }: {
    presetId: string;
    range?: ChartRange;
  }): Promise<PresetChartApiResponse> {
    if (presetId !== ChartsService.PRESET_SP500_MA_BREADTH) {
      return {
        breadthSeries: [],
        id: presetId,
        isSupported: false,
        sourceMeta: {
          breadthDataSource: 'MIXED',
          constituentsDataSource: DataSource.FINANCIAL_MODELING_PREP,
          totalSymbols: 0,
          updatedAt: new Date().toISOString()
        },
        thresholds: [15, 85],
        title: '常見預設圖表',
        unsupportedReason: '找不到這個預設圖表。'
      };
    }

    return this.getSp500MaBreadthPreset({ range });
  }

  private async getSp500MaBreadthPreset({
    range
  }: {
    range: ChartRange;
  }): Promise<PresetChartApiResponse> {
    const visibleFrom = this.getStartDate(range);
    const breadthFrom = subDays(visibleFrom, ChartsService.RANGE_BUFFER_DAYS);
    const to = new Date();

    const { candles, resolvedDataSource } = await this.getCandles({
      dataSource: DataSource.YAHOO,
      from: breadthFrom,
      symbol: ChartsService.SP500_MAIN_SYMBOL,
      to
    });

    if (!candles.length) {
      return {
        breadthSeries: [],
        id: ChartsService.PRESET_SP500_MA_BREADTH,
        isSupported: false,
        sourceMeta: {
          breadthDataSource: 'MIXED',
          constituentsDataSource: DataSource.FINANCIAL_MODELING_PREP,
          totalSymbols: 0,
          updatedAt: new Date().toISOString()
        },
        thresholds: [15, 85],
        title: 'S&P 500 預設圖表',
        unsupportedReason: '目前無法取得 S&P 500 主圖資料。'
      };
    }

    const visibleCandles = candles.filter(({ date }) => {
      return date >= this.formatDate(visibleFrom);
    });

    const constituents =
      await this.financialModelingPrepService.getSp500Constituents();

    if (!constituents.length) {
      return {
        breadthSeries: [],
        id: ChartsService.PRESET_SP500_MA_BREADTH,
        isSupported: false,
        sourceMeta: {
          breadthDataSource: 'MIXED',
          constituentsDataSource: DataSource.FINANCIAL_MODELING_PREP,
          totalSymbols: 0,
          updatedAt: new Date().toISOString()
        },
        thresholds: [15, 85],
        title: 'S&P 500 預設圖表',
        unsupportedReason:
          '目前無法取得 S&P 500 成分股清單，請確認 Financial Modeling Prep 設定是否可用。'
      };
    }

    const breadthSummary = await this.buildSp500BreadthSeries({
      constituents,
      from: breadthFrom,
      targetDates: visibleCandles.map(({ date }) => date),
      to
    });

    if (
      breadthSummary.eligibleSymbols === 0 ||
      breadthSummary.series.every(({ points }) => points.length === 0)
    ) {
      return this.buildSp500PresetResponse({
        breadthSeries: [],
        dataSource: resolvedDataSource,
        eligibleSymbols: breadthSummary.eligibleSymbols,
        isSupported: true,
        rangeStart: visibleFrom,
        title: 'S&P 500 預設圖表',
        visibleCandles,
        allCandles: candles
      });
    }

    if (breadthSummary.eligibleSymbols < ChartsService.MIN_BREADTH_SYMBOLS) {
      return this.buildSp500PresetResponse({
        breadthSeries: [],
        dataSource: resolvedDataSource,
        eligibleSymbols: breadthSummary.eligibleSymbols,
        isSupported: true,
        rangeStart: visibleFrom,
        title: 'S&P 500 預設圖表',
        visibleCandles,
        allCandles: candles
      });
    }

    return this.buildSp500PresetResponse({
      breadthSeries: breadthSummary.series,
      dataSource: resolvedDataSource,
      eligibleSymbols: breadthSummary.eligibleSymbols,
      isSupported: true,
      rangeStart: visibleFrom,
      title: 'S&P 500 預設圖表',
      visibleCandles,
      allCandles: candles
    });
  }

  private buildSp500PresetResponse({
    allCandles,
    breadthSeries,
    dataSource,
    eligibleSymbols,
    isSupported,
    rangeStart,
    title,
    visibleCandles
  }: {
    allCandles: ChartCandle[];
    breadthSeries: PresetChartBreadthSeries[];
    dataSource: DataSource;
    eligibleSymbols: number;
    isSupported: boolean;
    rangeStart: Date;
    title: string;
    visibleCandles: ChartCandle[];
  }): PresetChartApiResponse {
    return {
      breadthSeries,
      id: ChartsService.PRESET_SP500_MA_BREADTH,
      isSupported,
      priceSeries: {
        candles: visibleCandles,
        dataSource,
        label: ChartsService.SP500_MAIN_LABEL,
        movingAverages: ChartsService.BREADTH_PERIODS.map((period, index) => {
          return {
            color: ['#60a5fa', '#f59e0b', '#f97316'][index],
            key: `ma-${period}`,
            label: `MA ${period}`,
            points: this.buildSimpleMovingAverage({
              candles: allCandles,
              fromDate: this.formatDate(rangeStart),
              period
            })
          };
        }),
        symbol: ChartsService.SP500_MAIN_SYMBOL
      },
      sourceMeta: {
        breadthDataSource: 'MIXED',
        constituentsDataSource: DataSource.FINANCIAL_MODELING_PREP,
        totalSymbols: eligibleSymbols,
        updatedAt: new Date().toISOString()
      },
      thresholds: [15, 85],
      title
    };
  }

  private async buildSp500BreadthSeries({
    constituents,
    from,
    targetDates,
    to
  }: {
    constituents: string[];
    from: Date;
    targetDates: string[];
    to: Date;
  }): Promise<BreadthSummary> {
    const candidateIdentifiers = this.buildBreadthIdentifiers(constituents);
    const rows: MarketData[] = [];
    const chunkSize = 180;

    for (let index = 0; index < candidateIdentifiers.length; index += chunkSize) {
      rows.push(
        ...(await this.marketDataService.getRange({
          assetProfileIdentifiers: candidateIdentifiers.slice(
            index,
            index + chunkSize
          ),
          dateQuery: {
            gte: from,
            lt: addDays(to, 1)
          }
        }))
      );
    }

    const candidatesByKey = new Map<string, BreadthSeriesCandidate>();

    for (const row of rows) {
      const key = `${row.dataSource}:${row.symbol}`;
      const current =
        candidatesByKey.get(key) ?? { closes: [], indexByDate: new Map() };

      current.indexByDate.set(this.formatDate(row.date), current.closes.length);
      current.closes.push(row.marketPrice);
      candidatesByKey.set(key, current);
    }

    const selectedCandidates = new Map<string, BreadthSeriesCandidate>();

    for (const symbol of constituents) {
      const candidates = this.getBreadthIdentifierCandidates(symbol)
        .map(({ dataSource, symbol: candidateSymbol }) => {
          return candidatesByKey.get(`${dataSource}:${candidateSymbol}`);
        })
        .filter((candidate): candidate is BreadthSeriesCandidate => {
          return !!candidate && candidate.closes.length > 0;
        })
        .sort((a, b) => b.closes.length - a.closes.length);

      if (candidates[0]) {
        selectedCandidates.set(symbol, candidates[0]);
      }
    }

    return {
      eligibleSymbols: selectedCandidates.size,
      series: ChartsService.BREADTH_PERIODS.map((period, index) => {
        const points: PresetChartLinePoint[] = [];

        for (const targetDate of targetDates) {
          let above = 0;
          let eligible = 0;

          for (const candidate of selectedCandidates.values()) {
            const currentIndex = candidate.indexByDate.get(targetDate);

            if (currentIndex === undefined || currentIndex < period - 1) {
              continue;
            }

            const slice = candidate.closes.slice(
              currentIndex - period + 1,
              currentIndex + 1
            );
            const movingAverage =
              slice.reduce((sum, close) => sum + close, 0) / period;
            const close = candidate.closes[currentIndex];

            eligible++;

            if (close > movingAverage) {
              above++;
            }
          }

          if (eligible > 0) {
            points.push({
              date: targetDate,
              value: parseFloat(((above / eligible) * 100).toFixed(2))
            });
          }
        }

        return {
          color: ['#22c55e', '#38bdf8', '#eab308'][index],
          key: `breadth-${period}`,
          label: `${period} 日市場寬度`,
          percentage: true,
          points
        };
      })
    };
  }

  private buildBreadthIdentifiers(symbols: string[]) {
    const identifiers: AssetProfileIdentifier[] = [];
    const seen = new Set<string>();

    for (const symbol of symbols) {
      for (const candidate of this.getBreadthIdentifierCandidates(symbol)) {
        const key = `${candidate.dataSource}:${candidate.symbol}`;

        if (!seen.has(key)) {
          seen.add(key);
          identifiers.push(candidate);
        }
      }
    }

    return identifiers;
  }

  private getBreadthIdentifierCandidates(symbol: string) {
    const normalizedFmpSymbol = symbol.trim();
    const yahooSymbol = normalizedFmpSymbol.replace(/\./g, '-');
    const fmpSymbolFromYahoo = normalizedFmpSymbol.replace(/-/g, '.');

    return [
      {
        dataSource: DataSource.FINANCIAL_MODELING_PREP,
        symbol: normalizedFmpSymbol
      },
      { dataSource: DataSource.YAHOO, symbol: normalizedFmpSymbol },
      { dataSource: DataSource.YAHOO, symbol: yahooSymbol },
      {
        dataSource: DataSource.FINANCIAL_MODELING_PREP,
        symbol: fmpSymbolFromYahoo
      }
    ];
  }

  private buildSimpleMovingAverage({
    candles,
    fromDate,
    period
  }: {
    candles: ChartCandle[];
    fromDate: string;
    period: number;
  }): PresetChartLinePoint[] {
    const points: PresetChartLinePoint[] = [];

    for (let index = period - 1; index < candles.length; index++) {
      const slice = candles.slice(index - period + 1, index + 1);
      const movingAverage =
        slice.reduce((sum, candle) => sum + candle.close, 0) / period;
      const date = candles[index].date;

      if (date >= fromDate) {
        points.push({
          date,
          value: parseFloat(movingAverage.toFixed(4))
        });
      }
    }

    return points;
  }

  private async getCandles({
    dataSource,
    from,
    symbol,
    to
  }: {
    dataSource: DataSource;
    from: Date;
    symbol: string;
    to: Date;
  }): Promise<{ candles: ChartCandle[]; resolvedDataSource: DataSource }> {
    const preferredDataSources =
      dataSource === DataSource.FINANCIAL_MODELING_PREP
        ? [DataSource.FINANCIAL_MODELING_PREP, DataSource.YAHOO]
        : [DataSource.YAHOO, DataSource.FINANCIAL_MODELING_PREP];

    for (const currentDataSource of preferredDataSources) {
      try {
        const candles =
          currentDataSource === DataSource.FINANCIAL_MODELING_PREP
            ? await this.financialModelingPrepService.getHistoricalCandles({
                from,
                requestTimeout: this.configurationService.get('REQUEST_TIMEOUT'),
                symbol,
                to
              })
            : await this.yahooFinanceService.getHistoricalCandles({
                from,
                requestTimeout: this.configurationService.get('REQUEST_TIMEOUT'),
                symbol,
                to
              });

        if (candles?.length) {
          return {
            candles,
            resolvedDataSource: currentDataSource
          };
        }
      } catch {}
    }

    return { candles: [], resolvedDataSource: dataSource };
  }

  private async getProfile({ dataSource, symbol }: AssetProfileIdentifier) {
    const [symbolProfile] = await this.symbolProfileService.getSymbolProfiles([
      { dataSource, symbol }
    ]);

    if (symbolProfile) {
      return symbolProfile;
    }

    return (
      await this.dataProviderService.getAssetProfiles([{ dataSource, symbol }])
    )?.[symbol];
  }

  private getStartDate(range: ChartRange) {
    const now = new Date();

    switch (range) {
      case '3M':
        return subMonths(now, 3);
      case '6M':
        return subMonths(now, 6);
      case '3Y':
        return subYears(now, 3);
      case 'MAX':
        return subYears(now, 20);
      case '1Y':
      default:
        return subYears(now, 1);
    }
  }

  private formatDate(date: Date) {
    return format(date, ChartsService.DATE_FORMAT);
  }
}
