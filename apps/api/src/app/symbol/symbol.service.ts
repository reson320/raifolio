import { DataProviderService } from '@ghostfolio/api/services/data-provider/data-provider.service';
import { DataGatheringItem } from '@ghostfolio/api/services/interfaces/interfaces';
import { MarketDataService } from '@ghostfolio/api/services/market-data/market-data.service';
import { DATE_FORMAT } from '@ghostfolio/common/helper';
import {
  DataProviderHistoricalResponse,
  HistoricalDataItem,
  LookupResponse,
  SymbolItem
} from '@ghostfolio/common/interfaces';
import { UserWithSettings } from '@ghostfolio/common/types';

import { Injectable, Logger } from '@nestjs/common';
import { format, subDays } from 'date-fns';

@Injectable()
export class SymbolService {
  public constructor(
    private readonly dataProviderService: DataProviderService,
    private readonly marketDataService: MarketDataService
  ) {}

  public async get({
    dataGatheringItem,
    includeHistoricalData
  }: {
    dataGatheringItem: DataGatheringItem;
    includeHistoricalData?: number;
  }): Promise<SymbolItem> {
    const quotes = await this.dataProviderService.getQuotes({
      items: [dataGatheringItem]
    });
    const { currency, marketPrice } = quotes[dataGatheringItem.symbol] ?? {};
    let effectiveMarketPrice = marketPrice;
    let historicalData: HistoricalDataItem[] = [];

    if (dataGatheringItem.dataSource && includeHistoricalData > 0) {
      const days = includeHistoricalData;

      const historicalMarketData = await this.marketDataService.getRange({
        assetProfileIdentifiers: [
          {
            dataSource: dataGatheringItem.dataSource,
            symbol: dataGatheringItem.symbol
          }
        ],
        dateQuery: { gte: subDays(new Date(), days) }
      });

      historicalData = historicalMarketData.map(({ date, marketPrice: value }) => {
        return {
          value,
          date: date.toISOString()
        };
      });

      if (!(effectiveMarketPrice >= 0) && historicalMarketData.length > 0) {
        effectiveMarketPrice = historicalMarketData.at(-1)?.marketPrice;
      }
    }

    if (dataGatheringItem.dataSource && !(effectiveMarketPrice >= 0)) {
      const [latestMarketData] = await this.marketDataService.marketDataItems({
        orderBy: {
          date: 'desc'
        },
        take: 1,
        where: {
          dataSource: dataGatheringItem.dataSource,
          symbol: dataGatheringItem.symbol
        }
      });

      if (latestMarketData) {
        effectiveMarketPrice = latestMarketData.marketPrice;
      }
    }

    if (dataGatheringItem.dataSource && effectiveMarketPrice >= 0) {

      return {
        currency,
        historicalData,
        marketPrice: effectiveMarketPrice,
        dataSource: dataGatheringItem.dataSource,
        symbol: dataGatheringItem.symbol
      };
    }

    return undefined;
  }

  public async getForDate({
    dataSource,
    date = new Date(),
    symbol
  }: DataGatheringItem): Promise<DataProviderHistoricalResponse> {
    let historicalData: {
      [symbol: string]: {
        [date: string]: DataProviderHistoricalResponse;
      };
    } = {
      [symbol]: {}
    };

    try {
      historicalData = await this.dataProviderService.getHistoricalRaw({
        assetProfileIdentifiers: [{ dataSource, symbol }],
        from: date,
        to: date
      });
    } catch {}

    return {
      marketPrice:
        historicalData?.[symbol]?.[format(date, DATE_FORMAT)]?.marketPrice
    };
  }

  public async lookup({
    includeIndices = false,
    query,
    user
  }: {
    includeIndices?: boolean;
    query: string;
    user: UserWithSettings;
  }): Promise<LookupResponse> {
    const results: LookupResponse = { items: [] };

    if (!query) {
      return results;
    }

    try {
      const { items } = await this.dataProviderService.search({
        includeIndices,
        query,
        user
      });
      results.items = items;
      return results;
    } catch (error) {
      Logger.error(error, 'SymbolService');

      throw error;
    }
  }
}
