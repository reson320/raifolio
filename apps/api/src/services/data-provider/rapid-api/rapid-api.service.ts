import { ConfigurationService } from '@ghostfolio/api/services/configuration/configuration.service';
import {
  DataProviderInterface,
  GetAssetProfileParams,
  GetDividendsParams,
  GetHistoricalParams,
  GetQuotesParams,
  GetSearchParams
} from '@ghostfolio/api/services/data-provider/interfaces/data-provider.interface';
import {
  ghostfolioFearAndGreedIndexSymbol,
  ghostfolioFearAndGreedIndexSymbolStocks
} from '@ghostfolio/common/config';
import { DATE_FORMAT, getYesterday } from '@ghostfolio/common/helper';
import {
  DataProviderHistoricalResponse,
  DataProviderInfo,
  DataProviderResponse,
  LookupResponse
} from '@ghostfolio/common/interfaces';

import { Injectable, Logger } from '@nestjs/common';
import { DataSource, SymbolProfile } from '@prisma/client';
import { format, isAfter, isBefore } from 'date-fns';

@Injectable()
export class RapidApiService implements DataProviderInterface {
  private static CNN_FEAR_AND_GREED_URL =
    'https://production.dataviz.cnn.io/index/fearandgreed/graphdata';

  public constructor(
    private readonly configurationService: ConfigurationService
  ) {}

  public canHandle() {
    return true;
  }

  public async getAssetProfile({}: GetAssetProfileParams): Promise<
    Partial<SymbolProfile>
  > {
    return undefined;
  }

  public getDataProviderInfo(): DataProviderInfo {
    return {
      dataSource: DataSource.RAPID_API,
      isPremium: false,
      name: 'CNN Fear & Greed',
      url: 'https://www.cnn.com/markets/fear-and-greed'
    };
  }

  public async getDividends({}: GetDividendsParams) {
    return {};
  }

  public async getHistorical({
    from,
    symbol,
    to
  }: GetHistoricalParams): Promise<{
    [symbol: string]: { [date: string]: DataProviderHistoricalResponse };
  }> {
    try {
      if (
        [
          ghostfolioFearAndGreedIndexSymbol,
          ghostfolioFearAndGreedIndexSymbolStocks
        ].includes(symbol)
      ) {
        const fgi = await this.getFearAndGreedIndex();
        const historicalData = fgi?.historicalData ?? [];

        const filteredHistoricalData = historicalData.filter(({ date }) => {
          return (
            !isBefore(date, from) &&
            !isAfter(date, to)
          );
        });

        if (filteredHistoricalData.length > 0) {
          return {
            [symbol]: filteredHistoricalData.reduce(
              (accumulator, { date, value }) => {
                accumulator[format(date, DATE_FORMAT)] = {
                  marketPrice: value
                };

                return accumulator;
              },
              {}
            )
          };
        }

        return {
          [symbol]: {
            [format(getYesterday(), DATE_FORMAT)]: {
              marketPrice: fgi.previousClose.value
            }
          }
        };
      }
    } catch (error) {
      throw new Error(
        `Could not get historical market data for ${symbol} (${this.getName()}) from ${format(
          from,
          DATE_FORMAT
        )} to ${format(to, DATE_FORMAT)}: [${error.name}] ${error.message}`
      );
    }

    return {};
  }

  public getName(): DataSource {
    return DataSource.RAPID_API;
  }

  public async getQuotes({
    symbols
  }: GetQuotesParams): Promise<{ [symbol: string]: DataProviderResponse }> {
    if (symbols.length <= 0) {
      return {};
    }

    try {
      const symbol = symbols[0];

      if (
        [
          ghostfolioFearAndGreedIndexSymbol,
          ghostfolioFearAndGreedIndexSymbolStocks
        ].includes(symbol)
      ) {
        const fgi = await this.getFearAndGreedIndex();

        return {
          [symbol]: {
            currency: undefined,
            dataSource: this.getName(),
            marketPrice: fgi.now.value,
            marketState: 'open'
          }
        };
      }
    } catch (error) {
      Logger.error(error, 'RapidApiService');
    }

    return {};
  }

  public getTestSymbol() {
    return undefined;
  }

  public async search({}: GetSearchParams): Promise<LookupResponse> {
    return { items: [] };
  }

  private async getFearAndGreedIndex(): Promise<{
    historicalData: { date: Date; value: number }[];
    now: { value: number; valueText: string };
    previousClose: { value: number; valueText: string };
    oneWeekAgo: { value: number; valueText: string };
    oneMonthAgo: { value: number; valueText: string };
    oneYearAgo: { value: number; valueText: string };
  }> {
    try {
      const response = await fetch(RapidApiService.CNN_FEAR_AND_GREED_URL, {
        headers: {
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'en-US,en;q=0.9',
          Origin: 'https://www.cnn.com',
          Referer: 'https://www.cnn.com/markets/fear-and-greed',
          'Sec-Fetch-Dest': 'empty',
          'Sec-Fetch-Mode': 'cors',
          'Sec-Fetch-Site': 'same-site',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
        },
        signal: AbortSignal.timeout(
          this.configurationService.get('REQUEST_TIMEOUT')
        )
      }).then((res) => res.json());

      return {
        historicalData: (response?.fear_and_greed_historical?.data ?? [])
          .filter((item: { x?: number; y?: number }) => {
            return typeof item?.x === 'number' && typeof item?.y === 'number';
          })
          .map((item: { x: number; y: number }) => {
            return {
              date: new Date(item.x),
              value: item.y
            };
          }),
        now: this.mapCnnReading({
          rating: response?.fear_and_greed?.rating,
          score: response?.fear_and_greed?.score
        }),
        oneMonthAgo: this.mapCnnReading({
          rating: response?.fear_and_greed?.rating,
          score: response?.fear_and_greed?.previous_1_month
        }),
        oneWeekAgo: this.mapCnnReading({
          rating: response?.fear_and_greed?.rating,
          score: response?.fear_and_greed?.previous_1_week
        }),
        oneYearAgo: this.mapCnnReading({
          rating: response?.fear_and_greed?.rating,
          score: response?.fear_and_greed?.previous_1_year
        }),
        previousClose: this.mapCnnReading({
          rating: response?.fear_and_greed?.rating,
          score: response?.fear_and_greed?.previous_close
        })
      };
    } catch (error) {
      let message = error;

      if (['AbortError', 'TimeoutError'].includes(error?.name)) {
        message = `RequestError: The operation was aborted because the request to the data provider took more than ${(
          this.configurationService.get('REQUEST_TIMEOUT') / 1000
        ).toFixed(3)} seconds`;
      }

      Logger.error(message, 'RapidApiService');

      return undefined;
    }
  }

  private mapCnnReading(reading: { rating?: string; score?: number } = {}) {
    return {
      value: reading?.score,
      valueText: reading?.rating
    };
  }
}
