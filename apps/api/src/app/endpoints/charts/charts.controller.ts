import { TransformDataSourceInRequestInterceptor } from '@ghostfolio/api/interceptors/transform-data-source-in-request/transform-data-source-in-request.interceptor';
import type {
  ChartRange,
  ChartSeriesApiResponse,
  PresetChartApiResponse
} from '@ghostfolio/common/interfaces';

import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  UseInterceptors
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { DataSource } from '@prisma/client';

import { ChartsService } from './charts.service';

@Controller('charts')
export class ChartsController {
  public constructor(private readonly chartsService: ChartsService) {}

  @Get('presets/:presetId')
  @UseGuards(AuthGuard('jwt'))
  public async getPresetChart(
    @Param('presetId') presetId: string,
    @Query('range') range: ChartRange = '1Y'
  ): Promise<PresetChartApiResponse> {
    return this.chartsService.getPresetChart({ presetId, range });
  }

  @Get(':dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(TransformDataSourceInRequestInterceptor)
  public async getChartSeries(
    @Param('dataSource') dataSource: DataSource,
    @Param('symbol') symbol: string,
    @Query('range') range: ChartRange = '1Y'
  ): Promise<ChartSeriesApiResponse> {
    return this.chartsService.getChartSeries({ dataSource, range, symbol });
  }
}
