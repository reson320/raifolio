import { GfFearAndGreedIndexComponent } from '@ghostfolio/client/components/fear-and-greed-index/fear-and-greed-index.component';
import { UserService } from '@ghostfolio/client/services/user/user.service';
import { ghostfolioFearAndGreedIndexSymbol } from '@ghostfolio/common/config';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { resetHours } from '@ghostfolio/common/helper';
import {
  Benchmark,
  HistoricalDataItem,
  InfoItem,
  MarketDataOfMarketsResponse,
  SymbolItem,
  ToggleOption,
  User
} from '@ghostfolio/common/interfaces';
import { FearAndGreedIndexMode } from '@ghostfolio/common/types';
import { GfBenchmarkComponent } from '@ghostfolio/ui/benchmark';
import { GfLineChartComponent } from '@ghostfolio/ui/line-chart';
import { DataService } from '@ghostfolio/ui/services';
import { GfToggleComponent } from '@ghostfolio/ui/toggle';
import { GfTrendIndicatorComponent } from '@ghostfolio/ui/trend-indicator';
import { GfValueComponent } from '@ghostfolio/ui/value';

import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  OnInit
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DeviceDetectorService } from 'ngx-device-detector';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    GfBenchmarkComponent,
    GfFearAndGreedIndexComponent,
    GfLineChartComponent,
    GfToggleComponent,
    GfTrendIndicatorComponent,
    GfValueComponent,
    NgxSkeletonLoaderModule
  ],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  selector: 'gf-markets',
  styleUrls: ['./markets.scss'],
  templateUrl: './markets.html'
})
export class GfMarketsComponent implements OnInit {
  public benchmarks: Benchmark[];
  public deviceType: string;
  public fearAndGreedIndex: number;
  public fearAndGreedIndexData: MarketDataOfMarketsResponse['fearAndGreedIndex'];
  public fearLabel = $localize`Fear`;
  public greedLabel = $localize`Greed`;
  public hasPermissionToAccessFearAndGreedIndex: boolean;
  public hasPermissionToAccessFearAndGreedMarketData: boolean;
  public historicalDataItems: HistoricalDataItem[];
  public info: InfoItem;
  public insightCards: MarketInsightCard[] = [];
  public insightCharts: MarketInsightChart[] = [];
  public fearAndGreedIndexMode: FearAndGreedIndexMode = 'STOCKS';
  public fearAndGreedIndexModeOptions: ToggleOption[] = [
    { label: $localize`Stocks`, value: 'STOCKS' },
    { label: $localize`Cryptocurrencies`, value: 'CRYPTOCURRENCIES' }
  ];
  public isLoadingInsightBoard = true;
  public readonly numberOfDays = 365;
  public readonly insightCardCount = 6;
  public readonly insightCardDays = 90;
  public readonly insightChartCount = 3;
  public readonly insightChartDays = 180;
  public user: User;

  public constructor(
    private changeDetectorRef: ChangeDetectorRef,
    private dataService: DataService,
    private destroyRef: DestroyRef,
    private deviceService: DeviceDetectorService,
    private userService: UserService
  ) {
    this.deviceType = this.deviceService.getDeviceInfo().deviceType;
    this.info = this.dataService.fetchInfo();

    this.userService.stateChanged
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((state) => {
        if (state?.user) {
          this.user = state.user;
          this.hasPermissionToAccessFearAndGreedIndex = hasPermission(
            this.info?.globalPermissions,
            permissions.enableFearAndGreedIndex
          );
          this.hasPermissionToAccessFearAndGreedMarketData = hasPermission(
            this.user?.permissions,
            permissions.readMarketDataOfMarkets
          );
          this.fearLabel = this.isChineseLocale ? '恐懼' : $localize`Fear`;
          this.greedLabel = this.isChineseLocale ? '貪婪' : $localize`Greed`;

          if (this.hasPermissionToAccessFearAndGreedIndex) {
            this.loadFearAndGreedIndex();
          }

          this.changeDetectorRef.markForCheck();
        }
      });
  }

  public ngOnInit() {
    this.dataService
      .fetchBenchmarks()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ benchmarks }) => {
        this.benchmarks = benchmarks;
        this.initializeInsightBoard();

        this.changeDetectorRef.markForCheck();
      });
  }

  public initialize() {
    if (!this.fearAndGreedIndexData?.[this.fearAndGreedIndexMode]) {
      this.fearAndGreedIndex = undefined;
      this.historicalDataItems = [];

      return;
    }

    this.fearAndGreedIndex =
      this.fearAndGreedIndexData[this.fearAndGreedIndexMode]?.marketPrice;

    this.historicalDataItems = [
      ...(this.fearAndGreedIndexData[this.fearAndGreedIndexMode]
        ?.historicalData ?? []),
      {
        date: resetHours(new Date()).toISOString(),
        value: this.fearAndGreedIndex
      }
    ];
  }

  public onChangeFearAndGreedIndexMode(
    aFearAndGreedIndexMode: FearAndGreedIndexMode
  ) {
    if (
      aFearAndGreedIndexMode === 'CRYPTOCURRENCIES' &&
      !this.hasPermissionToAccessFearAndGreedMarketData
    ) {
      return;
    }

    this.fearAndGreedIndexMode = aFearAndGreedIndexMode;

    this.loadFearAndGreedIndex();
  }

  public get isChineseLocale() {
    return this.user?.settings?.locale?.toLowerCase()?.startsWith('zh');
  }

  private loadFearAndGreedIndex() {
    if (this.fearAndGreedIndexMode === 'STOCKS') {
      this.dataService
        .fetchSymbolItem({
          dataSource: this.info?.fearAndGreedDataSource,
          includeHistoricalData: this.numberOfDays,
          symbol: ghostfolioFearAndGreedIndexSymbol
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: ({ historicalData, marketPrice }) => {
            this.fearAndGreedIndex = marketPrice;
            this.historicalDataItems = marketPrice
              ? [
                  ...(historicalData ?? []),
                  {
                    date: resetHours(new Date()).toISOString(),
                    value: marketPrice
                  }
                ]
              : [];

            this.changeDetectorRef.markForCheck();
          },
          error: () => {
            this.fearAndGreedIndex = undefined;
            this.historicalDataItems = [];

            this.changeDetectorRef.markForCheck();
          }
        });

      return;
    }

    if (!this.hasPermissionToAccessFearAndGreedMarketData) {
      this.fearAndGreedIndex = undefined;
      this.historicalDataItems = [];
      this.changeDetectorRef.markForCheck();

      return;
    }

    this.dataService
      .fetchMarketDataOfMarkets({ includeHistoricalData: this.numberOfDays })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ fearAndGreedIndex }) => {
          this.fearAndGreedIndexData = fearAndGreedIndex;

          this.initialize();

          this.changeDetectorRef.markForCheck();
        },
        error: () => {
          this.fearAndGreedIndexData = undefined;
          this.fearAndGreedIndex = undefined;
          this.historicalDataItems = [];

          this.changeDetectorRef.markForCheck();
        }
      });
  }

  private initializeInsightBoard() {
    const selectedBenchmarks = this.benchmarks?.slice(0, this.insightCardCount);

    if (!selectedBenchmarks?.length) {
      this.insightCards = [];
      this.insightCharts = [];
      this.isLoadingInsightBoard = false;

      return;
    }

    this.isLoadingInsightBoard = true;

    forkJoin(
      selectedBenchmarks.map((benchmark, index) => {
        return this.dataService
          .fetchSymbolItem({
            dataSource: benchmark.dataSource,
            includeHistoricalData:
              index < this.insightChartCount
                ? this.insightChartDays
                : this.insightCardDays,
            symbol: benchmark.symbol
          })
          .pipe(
            map((symbolItem) => ({ benchmark, symbolItem })),
            catchError(() => of({ benchmark, symbolItem: null }))
          );
      })
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((responses) => {
        this.insightCards = responses.map(({ benchmark, symbolItem }) => {
          return this.buildInsightCard({ benchmark, symbolItem });
        });
        this.insightCharts = responses
          .slice(0, this.insightChartCount)
          .map(({ benchmark, symbolItem }) => {
            return this.buildInsightChart({ benchmark, symbolItem });
          })
          .filter(
            (insightChart): insightChart is MarketInsightChart =>
              insightChart !== null
          );
        this.isLoadingInsightBoard = false;

        this.changeDetectorRef.markForCheck();
      });
  }

  private buildInsightCard({
    benchmark,
    symbolItem
  }: {
    benchmark: Benchmark;
    symbolItem: SymbolItem | null;
  }): MarketInsightCard {
    return {
      benchmark,
      currency: symbolItem?.currency,
      historicalDataItems: symbolItem?.historicalData ?? [],
      marketPrice: symbolItem?.marketPrice
    };
  }

  private buildInsightChart({
    benchmark,
    symbolItem
  }: {
    benchmark: Benchmark;
    symbolItem: SymbolItem | null;
  }): MarketInsightChart | null {
    if (!symbolItem?.historicalData?.length) {
      return null;
    }

    return {
      benchmark,
      currency: symbolItem.currency,
      historicalDataItems: symbolItem.historicalData,
      marketPrice: symbolItem.marketPrice
    };
  }
}

interface MarketInsightCard {
  benchmark: Benchmark;
  currency?: string;
  historicalDataItems: HistoricalDataItem[];
  marketPrice?: number;
}

interface MarketInsightChart {
  benchmark: Benchmark;
  currency?: string;
  historicalDataItems: HistoricalDataItem[];
  marketPrice?: number;
}
