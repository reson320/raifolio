import { DataSource } from '@prisma/client';

import { ChartCandle } from './chart-candle.interface';

export interface PresetChartLinePoint {
  date: string;
  value: number;
}

export interface PresetChartLineSeries {
  color?: string;
  key: string;
  label: string;
  points: PresetChartLinePoint[];
}

export interface PresetChartPriceSeries {
  candles: ChartCandle[];
  dataSource: DataSource;
  label: string;
  movingAverages: PresetChartLineSeries[];
  symbol: string;
}

export interface PresetChartBreadthSeries extends PresetChartLineSeries {
  percentage: true;
}

export interface PresetChartSourceMeta {
  breadthDataSource: DataSource | 'MIXED';
  constituentsDataSource: DataSource;
  totalSymbols: number;
  updatedAt: string;
}

export interface PresetChartResponse {
  breadthSeries: PresetChartBreadthSeries[];
  id: string;
  isSupported: boolean;
  priceSeries?: PresetChartPriceSeries;
  sourceMeta: PresetChartSourceMeta;
  thresholds: number[];
  title: string;
  unsupportedReason?: string;
}
