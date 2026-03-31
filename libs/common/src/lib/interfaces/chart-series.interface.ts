import { AssetSubClass, DataSource } from '@prisma/client';

import { ChartCandle } from './chart-candle.interface';

export interface ChartSeriesProfile {
  assetSubClass?: AssetSubClass;
  companyName?: string;
  currency?: string;
  dataSource: DataSource;
  exchange?: string;
  symbol: string;
}

export interface ChartSeriesSourceMeta {
  dataSource: DataSource;
  granularity: 'DAY';
  updatedAt: string;
}

export interface ChartSeriesResponse {
  candles: ChartCandle[];
  isSupported: boolean;
  profile: ChartSeriesProfile;
  sourceMeta: ChartSeriesSourceMeta;
  unsupportedReason?: string;
}
