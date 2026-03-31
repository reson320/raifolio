import {
  ChartRange,
  PresetChartApiResponse
} from '@ghostfolio/common/interfaces';
import { publicRoutes } from '@ghostfolio/common/routes/routes';
import { DataService } from '@ghostfolio/ui/services';

import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  createChart
} from 'lightweight-charts';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

type PresetOption = {
  description: string;
  id: string;
  title: string;
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    MatButtonModule,
    MatButtonToggleModule,
    NgxSkeletonLoaderModule,
    RouterModule
  ],
  selector: 'gf-presets-page',
  styleUrls: ['./presets-page.component.scss'],
  templateUrl: './presets-page.component.html'
})
export class GfPresetsPageComponent
  implements AfterViewInit, OnDestroy, OnInit
{
  @ViewChild('breadthChartHost')
  public breadthChartHost?: ElementRef<HTMLDivElement>;

  @ViewChild('mainChartHost')
  public mainChartHost?: ElementRef<HTMLDivElement>;

  public currentPresetId = 'sp500-ma-breadth';
  public currentRange: ChartRange = '1Y';
  public isLoading = false;
  public presetChart?: PresetChartApiResponse;
  public readonly presetOptions: PresetOption[] = [
    {
      description:
        '上方顯示 S&P 500 主圖與 MA20、MA50、MA200；下方顯示 20、50、200 日市場寬度。',
      id: 'sp500-ma-breadth',
      title: 'S&P 500 均線與市場寬度'
    }
  ];
  public readonly rangeOptions: ChartRange[] = ['3M', '6M', '1Y', '3Y', 'MAX'];

  private breadthChart?: any;
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private mainChart?: any;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private resizeObserver?: ResizeObserver;
  private viewReady = false;

  public ngAfterViewInit() {
    this.viewReady = true;
    this.observeResize();
    this.scheduleRenderCharts();
  }

  public ngOnDestroy() {
    this.destroyCharts();
    this.resizeObserver?.disconnect();
  }

  public ngOnInit() {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const presetId = params.get('presetId') ?? 'sp500-ma-breadth';

        this.currentPresetId = presetId;
        this.loadPresetChart();
      });
  }

  public get hasChartData() {
    return (
      !!this.presetChart?.isSupported &&
      !!this.presetChart?.priceSeries?.candles?.length
    );
  }

  public get sourceLabel() {
    return this.presetChart?.priceSeries?.dataSource ?? '未知';
  }

  public get updatedAtLabel() {
    const updatedAt = this.presetChart?.sourceMeta.updatedAt;

    if (!updatedAt) {
      return '未知';
    }

    return new Intl.DateTimeFormat('zh-TW', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(updatedAt));
  }

  public onChangePreset(presetId: string) {
    if (!presetId || presetId === this.currentPresetId) {
      return;
    }

    this.router.navigate([
      ...publicRoutes.markets.subRoutes.presets.routerLink,
      presetId
    ]);
  }

  public onChangeRange(range: ChartRange) {
    if (!range || range === this.currentRange) {
      return;
    }

    this.currentRange = range;
    this.loadPresetChart();
  }

  private createChart(container: HTMLDivElement, height: number) {
    return createChart(container, {
      autoSize: true,
      crosshair: {
        mode: CrosshairMode.Normal
      },
      grid: {
        horzLines: {
          color: 'rgba(148, 163, 184, 0.08)'
        },
        vertLines: {
          color: 'rgba(148, 163, 184, 0.05)'
        }
      },
      height,
      layout: {
        background: {
          color: 'transparent',
          type: ColorType.Solid
        },
        textColor: '#cbd5e1'
      },
      rightPriceScale: {
        borderColor: 'rgba(148, 163, 184, 0.12)'
      },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.12)',
        timeVisible: false
      }
    });
  }

  private destroyCharts() {
    this.mainChart?.remove();
    this.mainChart = undefined;

    this.breadthChart?.remove();
    this.breadthChart = undefined;
  }

  private loadPresetChart() {
    this.isLoading = true;
    this.presetChart = undefined;
    this.destroyCharts();
    this.changeDetectorRef.markForCheck();

    this.dataService
      .fetchPresetChart({
        presetId: this.currentPresetId,
        range: this.currentRange
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (presetChart) => {
          this.presetChart = presetChart;
          this.isLoading = false;
          this.changeDetectorRef.markForCheck();
          this.scheduleRenderCharts();
        },
        error: () => {
          this.isLoading = false;
          this.changeDetectorRef.markForCheck();
        }
      });
  }

  private observeResize() {
    if (!this.mainChartHost?.nativeElement) {
      return;
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.mainChart?.timeScale().fitContent();
      this.breadthChart?.timeScale().fitContent();
    });

    this.resizeObserver.observe(this.mainChartHost.nativeElement);
  }

  private renderBreadthChart() {
    if (
      !this.breadthChartHost?.nativeElement ||
      !this.presetChart?.breadthSeries?.length
    ) {
      return;
    }

    const container = this.breadthChartHost.nativeElement;

    this.breadthChart = this.createChart(container, 260);

    for (const breadthSeries of this.presetChart.breadthSeries) {
      const lineSeries = this.breadthChart.addSeries(LineSeries, {
        color: breadthSeries.color ?? '#38bdf8',
        lastValueVisible: false,
        lineWidth: 2,
        priceLineVisible: false,
        title: breadthSeries.label
      } as any);

      lineSeries.applyOptions({
        autoscaleInfoProvider: () => ({
          priceRange: {
            maxValue: 100,
            minValue: 0
          }
        })
      } as any);

      lineSeries.setData(
        breadthSeries.points.map(({ date, value }) => {
          return {
            time: this.toChartTime(date),
            value
          };
        })
      );
    }

    const thresholdDates =
      this.presetChart.breadthSeries[0]?.points?.map(({ date }) => date) ?? [];

    for (const threshold of this.presetChart.thresholds) {
      const thresholdSeries = this.breadthChart.addSeries(LineSeries, {
        color: 'rgba(248, 250, 252, 0.28)',
        lastValueVisible: false,
        lineStyle: 2,
        lineWidth: 1,
        priceLineVisible: false,
        title: `${threshold}%`
      } as any);

      thresholdSeries.applyOptions({
        autoscaleInfoProvider: () => ({
          priceRange: {
            maxValue: 100,
            minValue: 0
          }
        })
      } as any);

      thresholdSeries.setData(
        thresholdDates.map((date) => {
          return {
            time: this.toChartTime(date),
            value: threshold
          };
        })
      );
    }

    this.breadthChart.timeScale().fitContent();
  }

  private renderCharts() {
    if (
      !this.viewReady ||
      !this.hasChartData ||
      !this.mainChartHost?.nativeElement
    ) {
      return;
    }

    this.destroyCharts();
    this.renderMainChart();
    this.renderBreadthChart();
  }

  private renderMainChart() {
    if (!this.mainChartHost?.nativeElement || !this.presetChart?.priceSeries) {
      return;
    }

    const container = this.mainChartHost.nativeElement;

    this.mainChart = this.createChart(container, 420);

    const candlestickSeries = this.mainChart.addSeries(CandlestickSeries, {
      downColor: '#ef4444',
      borderDownColor: '#ef4444',
      borderUpColor: '#22c55e',
      upColor: '#22c55e',
      wickDownColor: '#ef4444',
      wickUpColor: '#22c55e'
    });

    candlestickSeries.setData(
      this.presetChart.priceSeries.candles.map((candle) => {
        return {
          close: candle.close,
          high: candle.high,
          low: candle.low,
          open: candle.open,
          time: this.toChartTime(candle.date)
        };
      })
    );

    for (const average of this.presetChart.priceSeries.movingAverages) {
      const lineSeries = this.mainChart.addSeries(LineSeries, {
        color: average.color ?? '#60a5fa',
        lastValueVisible: false,
        lineWidth: 2,
        priceLineVisible: false,
        title: average.label
      });

      lineSeries.setData(
        average.points.map(({ date, value }) => {
          return {
            time: this.toChartTime(date),
            value
          };
        })
      );
    }

    this.mainChart.timeScale().fitContent();
  }

  private toChartTime(date: string) {
    return Math.floor(new Date(`${date}T00:00:00Z`).getTime() / 1000);
  }

  private scheduleRenderCharts() {
    queueMicrotask(() => {
      requestAnimationFrame(() => {
        this.renderCharts();
      });
    });
  }
}
