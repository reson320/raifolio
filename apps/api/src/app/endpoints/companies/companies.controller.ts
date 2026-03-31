import { TransformDataSourceInRequestInterceptor } from '@ghostfolio/api/interceptors/transform-data-source-in-request/transform-data-source-in-request.interceptor';
import type { CompanyAnalysisApiResponse } from '@ghostfolio/common/interfaces';

import {
  Controller,
  Get,
  Param,
  UseGuards,
  UseInterceptors
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { DataSource } from '@prisma/client';

import { CompaniesService } from './companies.service';

@Controller('companies')
export class CompaniesController {
  public constructor(private readonly companiesService: CompaniesService) {}

  @Get(':dataSource/:symbol')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(TransformDataSourceInRequestInterceptor)
  public async getCompanyAnalysis(
    @Param('dataSource') dataSource: DataSource,
    @Param('symbol') symbol: string
  ): Promise<CompanyAnalysisApiResponse> {
    return this.companiesService.getCompanyAnalysis({ dataSource, symbol });
  }
}
