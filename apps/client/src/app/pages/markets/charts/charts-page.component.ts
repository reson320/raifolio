import {
  ChartDrawing,
  ChartIndicatorKey,
  ChartRange,
  ChartSeriesApiResponse,
  LookupItem
} from '@ghostfolio/common/interfaces';
import { publicRoutes } from '@ghostfolio/common/routes/routes';
import { GfSymbolAutocompleteComponent } from '@ghostfolio/ui/symbol-autocomplete';
import { DataService } from '@ghostfolio/ui/services';

import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AssetSubClass, DataSource } from '@prisma/client';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  LineSeries,
  createChart
} from 'lightweight-charts';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

type DrawingTool = ChartDrawing['type'] | null;

type ChartPoint = {
  close: number;
  high: number;
  low: number;
  open: number;
  time: number;
  volume?: number;
};

type MacdPoint = {
  histogram?: number;
  signal?: number;
  time: number;
  value?: number;
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    GfSymbolAutocompleteComponent,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    NgxSkeletonLoaderModule,
    ReactiveFormsModule,
    RouterModule
  ],
  selector: 'gf-charts-page',
  styleUrls: ['./charts-page.component.scss'],
  templateUrl: './charts-page.component.html'
})
export class GfChartsPageComponent
  implements AfterViewInit, OnDestroy, OnInit
{
  @ViewChild('mainChartHost')
  public mainChartHost?: ElementRef<HTMLDivElement>;

  @ViewChild('macdChartHost')
  public macdChartHost?: ElementRef<HTMLDivElement>;

  @ViewChild('overlayCanvas')
  public overlayCanvas?: ElementRef<HTMLCanvasElement>;

  @ViewChild('rsiChartHost')
  public rsiChartHost?: ElementRef<HTMLDivElement>;

  @ViewChild('volumeChartHost')
  public volumeChartHost?: ElementRef<HTMLDivElement>;

  public activeDrawingTool: DrawingTool = null;
  public chartForm: FormGroup;
  public chartSeries?: ChartSeriesApiResponse;
  public currentRange: ChartRange = '1Y';
  public isSelectionMode = false;
  public isSidebarCollapsed = false;
  public isLoading = false;
  public readonly rangeOptions: ChartRange[] = ['3M', '6M', '1Y', '3Y', 'MAX'];
  public readonly stockAssetSubClass = AssetSubClass.STOCK;

  private candleSeries: any;
  private chartPoints: ChartPoint[] = [];
  private drawingDraft?: ChartDrawing;
  private drawings: ChartDrawing[] = [];
  private dragStartPoint?: { price: number; time: number };
  private dragTargetId?: string;
  private isPointerDown = false;
  private macdChart?: any;
  private mainChart?: any;
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private resizeObserver?: ResizeObserver;
  private rsiChart?: any;
  private selectedDrawingId?: string;
  private viewReady = false;
  private volumeChart?: any;

  public readonly indicatorLabels: Record<ChartIndicatorKey, string> = {
    bollinger: '布林通道',
    ema: 'EMA 20',
    ma: 'MA 20',
    macd: 'MACD',
    rsi: 'RSI',
    volume: '成交量'
  };

  public readonly indicators: Record<ChartIndicatorKey, boolean> = {
    bollinger: true,
    ema: false,
    ma: true,
    macd: true,
    rsi: true,
    volume: true
  };

  public constructor() {
    this.chartForm = this.formBuilder.group(
      {
        searchSymbol: new FormControl<LookupItem | null>(null, [
          Validators.required
        ])
      },
      {
        validators: this.stockValidator
      }
    );
  }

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
        const dataSource = params.get('dataSource');
        const symbol = params.get('symbol');

        this.drawings = [];
        this.drawingDraft = undefined;
        this.selectedDrawingId = undefined;

        if (!dataSource || !symbol) {
          this.chartSeries = undefined;
          this.isLoading = false;
          this.destroyCharts();
          this.changeDetectorRef.markForCheck();

          return;
        }

        this.loadSeries({
          dataSource,
          range: this.currentRange,
          symbol
        });
      });
  }

  @HostListener('window:keydown', ['$event'])
  public onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Delete' && event.key !== 'Backspace') {
      return;
    }

    if (!this.selectedDrawingId) {
      return;
    }

    this.removeSelectedDrawing();
  }

  @HostListener('window:pointermove', ['$event'])
  public onPointerMove(event: PointerEvent) {
    if (!this.isPointerDown) {
      return;
    }

    const point = this.getDrawingPoint(event);

    if (!point) {
      return;
    }

    if (this.activeDrawingTool && this.drawingDraft) {
      if (this.activeDrawingTool === 'horizontal-line') {
        this.drawingDraft.points = [{ logical: point.time, price: point.price }];
      } else {
        this.drawingDraft.points = [
          this.drawingDraft.points[0],
          { logical: point.time, price: point.price }
        ];
      }

      this.renderOverlay();
      return;
    }

    if (!this.dragStartPoint || !this.dragTargetId) {
      return;
    }

    const deltaTime = point.time - this.dragStartPoint.time;
    const deltaPrice = point.price - this.dragStartPoint.price;

    this.drawings = this.drawings.map((drawing) => {
      if (drawing.id !== this.dragTargetId) {
        return drawing;
      }

      return {
        ...drawing,
        points: drawing.points.map(({ logical, price }) => {
          return {
            logical: logical + deltaTime,
            price: price + deltaPrice
          };
        })
      };
    });

    this.dragStartPoint = point;
    this.renderOverlay();
  }

  @HostListener('window:pointerup', ['$event'])
  public onPointerUp(event: PointerEvent) {
    if (!this.isPointerDown) {
      return;
    }

    const point = this.getDrawingPoint(event);

    if (this.activeDrawingTool && this.drawingDraft && point) {
      if (this.activeDrawingTool === 'horizontal-line') {
        this.drawings = [
          ...this.drawings,
          {
            ...this.drawingDraft,
            points: [{ logical: point.time, price: point.price }]
          }
        ];
      } else if (this.drawingDraft.points.length === 2) {
        this.drawings = [...this.drawings, this.drawingDraft];
      }

      this.selectedDrawingId = this.drawingDraft.id;
    }

    this.drawingDraft = undefined;
    this.dragStartPoint = undefined;
    this.dragTargetId = undefined;
    this.isPointerDown = false;
    this.renderOverlay();
    this.changeDetectorRef.markForCheck();
  }

  public get chartSubtitle() {
    const companyName = this.chartSeries?.profile.companyName;
    const symbol = this.chartSeries?.profile.symbol;

    if (!companyName && !symbol) {
      return '選取上市公司股票後，可查看日 K、成交量與技術指標。';
    }

    return `${companyName || symbol} · ${symbol} · 日線`;
  }

  public get hasCharts() {
    return !!this.chartSeries?.isSupported && this.chartSeries.candles.length > 0;
  }

  public get isUnsupportedStockSelection() {
    const searchSymbol = this.chartForm.get('searchSymbol')?.value as LookupItem;

    return (
      !!searchSymbol &&
      !!searchSymbol.symbol &&
      searchSymbol.assetSubClass !== AssetSubClass.STOCK
    );
  }

  public get isDrawingLayerInteractive() {
    return (
      this.isSelectionMode ||
      !!this.activeDrawingTool ||
      !!this.drawingDraft ||
      !!this.dragTargetId
    );
  }

  public get sourceLabel() {
    return this.chartSeries?.sourceMeta.dataSource || '未知';
  }

  public get updatedAtLabel() {
    const value = this.chartSeries?.sourceMeta.updatedAt;

    if (!value) {
      return '未知';
    }

    return new Intl.DateTimeFormat('zh-TW', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(value));
  }

  public navigateToCharts() {
    const searchSymbol = this.chartForm.get('searchSymbol')?.value as LookupItem;

    if (!searchSymbol?.dataSource || !searchSymbol?.symbol) {
      return;
    }

    this.router.navigate([
      ...publicRoutes.markets.subRoutes.charts.routerLink,
      searchSymbol.dataSource,
      searchSymbol.symbol
    ]);
  }

  public onChartContextMenu(event: MouseEvent) {
    event.preventDefault();
    this.enterPanMode();
  }

  public onCanvasPointerDown(event: PointerEvent) {
    if (!this.isDrawingLayerInteractive) {
      return;
    }

    const point = this.getDrawingPoint(event);

    if (!point) {
      return;
    }

    this.isPointerDown = true;

    if (this.activeDrawingTool) {
      this.selectedDrawingId = undefined;
      this.drawingDraft = {
        id: this.createDrawingId(),
        points:
          this.activeDrawingTool === 'horizontal-line'
            ? [{ logical: point.time, price: point.price }]
            : [
                { logical: point.time, price: point.price },
                { logical: point.time, price: point.price }
              ],
        type: this.activeDrawingTool
      };

      this.renderOverlay();
      return;
    }

    const targetDrawingId = this.findDrawingAtPoint(point);

    this.selectedDrawingId = targetDrawingId;

    if (targetDrawingId) {
      this.dragTargetId = targetDrawingId;
      this.dragStartPoint = point;
    }

    this.renderOverlay();
    this.changeDetectorRef.markForCheck();
  }

  public onChangeRange(range: ChartRange) {
    if (!range || range === this.currentRange) {
      return;
    }

    const dataSource = this.route.snapshot.paramMap.get('dataSource');
    const symbol = this.route.snapshot.paramMap.get('symbol');

    this.currentRange = range;

    if (dataSource && symbol) {
      this.loadSeries({ dataSource, range, symbol });
    }
  }

  public onChartWheel(event: WheelEvent) {
    if (!event.ctrlKey) {
      return;
    }

    if (!this.mainChart || !this.mainChartHost?.nativeElement) {
      return;
    }

    event.preventDefault();

    const timeScale = this.mainChart.timeScale() as any;
    const currentRange = timeScale.getVisibleLogicalRange?.();

    if (!currentRange) {
      return;
    }

    const currentSpan = currentRange.to - currentRange.from;

    if (!Number.isFinite(currentSpan) || currentSpan <= 0) {
      return;
    }

    const hostRect = this.mainChartHost.nativeElement.getBoundingClientRect();
    const pointerX =
      hostRect.width > 0 ? event.clientX - hostRect.left : hostRect.width / 2;
    const pointerLogical = timeScale.coordinateToLogical(pointerX);
    const anchor =
      pointerLogical ?? (currentRange.from + currentRange.to) / 2;
    const zoomFactor = event.deltaY < 0 ? 0.88 : 1.12;
    const nextSpan = Math.max(
      10,
      Math.min(this.chartPoints.length + 20, currentSpan * zoomFactor)
    );
    const anchorRatio =
      currentSpan > 0 ? (anchor - currentRange.from) / currentSpan : 0.5;
    const nextFrom = anchor - nextSpan * anchorRatio;
    const nextTo = nextFrom + nextSpan;

    timeScale.setVisibleLogicalRange({ from: nextFrom, to: nextTo });
    this.renderOverlay();
  }

  public onSelectDrawingTool(tool: DrawingTool) {
    this.activeDrawingTool = this.activeDrawingTool === tool ? null : tool;
    this.isSelectionMode = false;
    this.drawingDraft = undefined;
    this.dragTargetId = undefined;
    this.renderOverlay();
    this.changeDetectorRef.markForCheck();
  }

  public onSelectDrawing() {
    this.activeDrawingTool = null;
    this.isSelectionMode = true;
    this.renderOverlay();
    this.changeDetectorRef.markForCheck();
  }

  public onSelectPanMode() {
    this.enterPanMode();
  }

  public toggleSidebar() {
    this.isSidebarCollapsed = !this.isSidebarCollapsed;
    this.changeDetectorRef.markForCheck();
  }

  public removeSelectedDrawing() {
    if (!this.selectedDrawingId) {
      return;
    }

    this.drawings = this.drawings.filter(({ id }) => {
      return id !== this.selectedDrawingId;
    });
    this.selectedDrawingId = undefined;
    this.renderOverlay();
    this.changeDetectorRef.markForCheck();
  }

  public toggleIndicator(indicator: ChartIndicatorKey) {
    this.indicators[indicator] = !this.indicators[indicator];
    this.scheduleRenderCharts();
    this.changeDetectorRef.markForCheck();
  }

  private enterPanMode() {
    this.activeDrawingTool = null;
    this.drawingDraft = undefined;
    this.dragStartPoint = undefined;
    this.dragTargetId = undefined;
    this.isPointerDown = false;
    this.isSelectionMode = false;
    this.selectedDrawingId = undefined;
    this.renderOverlay();
    this.changeDetectorRef.markForCheck();
  }

  private buildBollingerData(period = 20, standardDeviation = 2) {
    const result: {
      lower: { time: number; value: number }[];
      middle: { time: number; value: number }[];
      upper: { time: number; value: number }[];
    } = {
      lower: [],
      middle: [],
      upper: []
    };

    for (let index = period - 1; index < this.chartPoints.length; index++) {
      const slice = this.chartPoints.slice(index - period + 1, index + 1);
      const mean =
        slice.reduce((sum, item) => {
          return sum + item.close;
        }, 0) / period;
      const variance =
        slice.reduce((sum, item) => {
          return sum + (item.close - mean) ** 2;
        }, 0) / period;
      const offset = Math.sqrt(variance) * standardDeviation;

      result.middle.push({ time: this.chartPoints[index].time, value: mean });
      result.upper.push({
        time: this.chartPoints[index].time,
        value: mean + offset
      });
      result.lower.push({
        time: this.chartPoints[index].time,
        value: mean - offset
      });
    }

    return result;
  }

  private buildEmaData(period: number) {
    const points: { time: number; value: number }[] = [];
    const multiplier = 2 / (period + 1);

    let ema: number | undefined;

    for (const point of this.chartPoints) {
      ema =
        ema === undefined
          ? point.close
          : point.close * multiplier + ema * (1 - multiplier);
      points.push({ time: point.time, value: ema });
    }

    return points;
  }

  private buildMacdData(): MacdPoint[] {
    const ema12 = this.buildEmaData(12);
    const ema26 = this.buildEmaData(26);
    const macdValues = ema12.map((point, index) => {
      return {
        time: point.time,
        value: point.value - (ema26[index]?.value ?? point.value)
      };
    });

    const signalValues = this.buildSignalData(macdValues, 9);

    return macdValues.map((point, index) => {
      const signal = signalValues[index]?.value;

      return {
        histogram: signal === undefined ? undefined : point.value - signal,
        signal,
        time: point.time,
        value: point.value
      };
    });
  }

  private buildRsiData(period = 14) {
    const result: { time: number; value: number }[] = [];
    const gains: number[] = [];
    const losses: number[] = [];

    for (let index = 1; index < this.chartPoints.length; index++) {
      const change =
        this.chartPoints[index].close - this.chartPoints[index - 1].close;
      gains.push(Math.max(change, 0));
      losses.push(Math.max(-change, 0));

      if (index < period) {
        continue;
      }

      const recentGains = gains.slice(index - period, index);
      const recentLosses = losses.slice(index - period, index);
      const averageGain =
        recentGains.reduce((sum, value) => {
          return sum + value;
        }, 0) / period;
      const averageLoss =
        recentLosses.reduce((sum, value) => {
          return sum + value;
        }, 0) / period;

      const rs = averageLoss === 0 ? 100 : averageGain / averageLoss;

      result.push({
        time: this.chartPoints[index].time,
        value: 100 - 100 / (1 + rs)
      });
    }

    return result;
  }

  private buildSignalData(
    values: { time: number; value: number }[],
    period: number
  ) {
    const points: { time: number; value: number }[] = [];
    const multiplier = 2 / (period + 1);

    let ema: number | undefined;

    for (const point of values) {
      ema =
        ema === undefined
          ? point.value
          : point.value * multiplier + ema * (1 - multiplier);
      points.push({ time: point.time, value: ema });
    }

    return points;
  }

  private buildSmaData(period: number) {
    const points: { time: number; value: number }[] = [];

    for (let index = period - 1; index < this.chartPoints.length; index++) {
      const slice = this.chartPoints.slice(index - period + 1, index + 1);
      const average =
        slice.reduce((sum, item) => {
          return sum + item.close;
        }, 0) / period;

      points.push({ time: this.chartPoints[index].time, value: average });
    }

    return points;
  }

  private createBaseChart(container: HTMLDivElement, height: number) {
    const chart = createChart(container, {
      autoSize: true,
      crosshair: {
        mode: CrosshairMode.Normal
      },
      grid: {
        horzLines: {
          color: 'rgba(148, 163, 184, 0.12)'
        },
        vertLines: {
          color: 'rgba(148, 163, 184, 0.08)'
        }
      },
      height,
      layout: {
        background: {
          color: 'transparent',
          type: ColorType.Solid
        },
        textColor: 'rgba(226, 232, 240, 0.86)'
      },
      handleScale: {
        axisPressedMouseMove: {
          price: true,
          time: true
        },
        mouseWheel: false,
        pinch: true
      },
      handleScroll: {
        horzTouchDrag: true,
        mouseWheel: false,
        pressedMouseMove: true,
        vertTouchDrag: false
      },
      localization: {
        locale: 'zh-TW'
      },
      rightPriceScale: {
        borderColor: 'rgba(148, 163, 184, 0.18)',
        minimumWidth: 72
      },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.18)',
        timeVisible: false
      }
    });

    chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      this.renderOverlay();
    });

    return chart;
  }

  private createDrawingId() {
    return `drawing-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  private destroyCharts() {
    this.mainChart?.remove();
    this.volumeChart?.remove();
    this.rsiChart?.remove();
    this.macdChart?.remove();

    this.mainChart = undefined;
    this.volumeChart = undefined;
    this.rsiChart = undefined;
    this.macdChart = undefined;
    this.candleSeries = undefined;

    const canvas = this.overlayCanvas?.nativeElement;

    if (canvas) {
      const context = canvas.getContext('2d');
      context?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  private findDrawingAtPoint(point: { price: number; time: number }) {
    const canvasPoint = this.toCanvasPoint(point);

    if (!canvasPoint) {
      return undefined;
    }

    const threshold = 8;

    for (const drawing of [...this.drawings].reverse()) {
      const points = drawing.points
        .map((item) =>
          this.toCanvasPoint({ price: item.price, time: item.logical })
        )
        .filter(Boolean) as { x: number; y: number }[];

      if (!points.length) {
        continue;
      }

      if (drawing.type === 'horizontal-line') {
        if (Math.abs(canvasPoint.y - points[0].y) <= threshold) {
          return drawing.id;
        }
      } else if (drawing.type === 'trend-line' && points.length === 2) {
        if (
          this.getDistanceToSegment(canvasPoint, points[0], points[1]) <=
          threshold
        ) {
          return drawing.id;
        }
      } else if (drawing.type === 'rectangle' && points.length === 2) {
        const left = Math.min(points[0].x, points[1].x);
        const right = Math.max(points[0].x, points[1].x);
        const top = Math.min(points[0].y, points[1].y);
        const bottom = Math.max(points[0].y, points[1].y);
        const nearBorder =
          Math.abs(canvasPoint.x - left) <= threshold ||
          Math.abs(canvasPoint.x - right) <= threshold ||
          Math.abs(canvasPoint.y - top) <= threshold ||
          Math.abs(canvasPoint.y - bottom) <= threshold;
        const inside =
          canvasPoint.x >= left - threshold &&
          canvasPoint.x <= right + threshold &&
          canvasPoint.y >= top - threshold &&
          canvasPoint.y <= bottom + threshold;

        if (nearBorder && inside) {
          return drawing.id;
        }
      }
    }

    return undefined;
  }

  private getDistanceToSegment(
    point: { x: number; y: number },
    start: { x: number; y: number },
    end: { x: number; y: number }
  ) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;

    if (dx === 0 && dy === 0) {
      return Math.hypot(point.x - start.x, point.y - start.y);
    }

    const t = Math.max(
      0,
      Math.min(
        1,
        ((point.x - start.x) * dx + (point.y - start.y) * dy) /
          (dx * dx + dy * dy)
      )
    );

    return Math.hypot(
      point.x - (start.x + t * dx),
      point.y - (start.y + t * dy)
    );
  }

  private getDrawingColor(drawingId: string) {
    return drawingId === this.selectedDrawingId ? '#f59e0b' : '#38bdf8';
  }

  private getDrawingPoint(event: PointerEvent) {
    const canvas = this.overlayCanvas?.nativeElement;

    if (
      !canvas ||
      !this.mainChart ||
      !this.candleSeries ||
      !this.chartPoints.length
    ) {
      return undefined;
    }

    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    const timeScale = this.mainChart.timeScale() as any;
    const logical = timeScale.coordinateToLogical(x);
    const price = this.candleSeries.coordinateToPrice(y);

    if (
      logical === null ||
      logical === undefined ||
      price === null ||
      price === undefined
    ) {
      return undefined;
    }

    const nearestIndex = Math.max(
      0,
      Math.min(this.chartPoints.length - 1, Math.round(Number(logical)))
    );

    return {
      price,
      time: this.chartPoints[nearestIndex].time
    };
  }

  private loadSeries({
    dataSource,
    range,
    symbol
  }: {
    dataSource: string;
    range: ChartRange;
    symbol: string;
  }) {
    this.isLoading = true;
    this.chartSeries = undefined;
    this.destroyCharts();
    this.changeDetectorRef.markForCheck();

    this.dataService
      .fetchChartSeries({
        dataSource,
        range,
        symbol
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (chartSeries) => {
          this.chartSeries = chartSeries;
          this.chartPoints = chartSeries.candles.map((candle) => {
            return {
              close: candle.close,
              high: candle.high,
              low: candle.low,
              open: candle.open,
              time: Math.floor(
                new Date(`${candle.date}T00:00:00Z`).getTime() / 1000
              ),
              volume: candle.volume
            };
          });
          this.isLoading = false;
          this.changeDetectorRef.markForCheck();
          this.scheduleRenderCharts();
        },
        error: () => {
          this.chartSeries = {
            candles: [],
            isSupported: false,
            profile: {
              dataSource: dataSource as DataSource,
              symbol
            },
            sourceMeta: {
              dataSource: dataSource as DataSource,
              granularity: 'DAY',
              updatedAt: new Date().toISOString()
            },
            unsupportedReason: '目前無法載入圖表資料。'
          };
          this.chartPoints = [];
          this.isLoading = false;
          this.destroyCharts();
          this.changeDetectorRef.markForCheck();
        }
      });
  }

  private observeResize() {
    if (!this.mainChartHost?.nativeElement) {
      return;
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.renderOverlay();
    });

    this.resizeObserver.observe(this.mainChartHost.nativeElement);
  }

  private renderCharts() {
    if (!this.viewReady || !this.mainChartHost?.nativeElement) {
      return;
    }

    this.destroyCharts();

    if (!this.hasCharts) {
      return;
    }

    this.mainChart = this.createBaseChart(
      this.mainChartHost.nativeElement,
      420
    );
    this.candleSeries = this.mainChart.addSeries(CandlestickSeries, {
      borderDownColor: '#ef4444',
      borderUpColor: '#22c55e',
      downColor: '#ef4444',
      upColor: '#22c55e',
      wickDownColor: '#ef4444',
      wickUpColor: '#22c55e'
    });

    this.candleSeries.setData(
      this.chartPoints.map(({ close, high, low, open, time }) => {
        return { close, high, low, open, time } as any;
      })
    );

    if (this.indicators.ma) {
      const maSeries = this.mainChart.addSeries(LineSeries, {
        color: '#f59e0b',
        lineWidth: 2,
        priceLineVisible: false
      });
      maSeries.setData(this.buildSmaData(20) as any);
    }

    if (this.indicators.ema) {
      const emaSeries = this.mainChart.addSeries(LineSeries, {
        color: '#38bdf8',
        lineWidth: 2,
        priceLineVisible: false
      });
      emaSeries.setData(this.buildEmaData(20) as any);
    }

    if (this.indicators.bollinger) {
      const bollinger = this.buildBollingerData();

      for (const data of [
        bollinger.upper,
        bollinger.middle,
        bollinger.lower
      ]) {
        const series = this.mainChart.addSeries(LineSeries, {
          color:
            data === bollinger.middle
              ? '#a78bfa'
              : 'rgba(167, 139, 250, 0.55)',
          lineStyle:
            data === bollinger.middle ? LineStyle.Solid : LineStyle.Dashed,
          lineWidth: 1,
          priceLineVisible: false
        });
        series.setData(data as any);
      }
    }

    if (this.indicators.volume && this.volumeChartHost?.nativeElement) {
      this.volumeChart = this.createBaseChart(
        this.volumeChartHost.nativeElement,
        140
      );
      const volumeSeries = this.volumeChart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceLineVisible: false
      });
      volumeSeries.setData(
        this.chartPoints
          .filter(({ volume }) => {
            return volume !== undefined;
          })
          .map(({ close, open, time, volume }) => {
            return {
              color:
                close >= open
                  ? 'rgba(34, 197, 94, 0.55)'
                  : 'rgba(239, 68, 68, 0.55)',
              time,
              value: volume
            } as any;
          })
      );
      this.syncVisibleRange(this.mainChart, this.volumeChart);
    }

    if (this.indicators.rsi && this.rsiChartHost?.nativeElement) {
      this.rsiChart = this.createBaseChart(this.rsiChartHost.nativeElement, 140);
      const rsiSeries = this.rsiChart.addSeries(LineSeries, {
        color: '#22d3ee',
        lineWidth: 2,
        priceLineVisible: false
      });
      rsiSeries.setData(this.buildRsiData() as any);
      this.syncVisibleRange(this.mainChart, this.rsiChart);
    }

    if (this.indicators.macd && this.macdChartHost?.nativeElement) {
      const macdData = this.buildMacdData();
      this.macdChart = this.createBaseChart(
        this.macdChartHost.nativeElement,
        160
      );
      const macdSeries = this.macdChart.addSeries(LineSeries, {
        color: '#60a5fa',
        lineWidth: 2,
        priceLineVisible: false
      });
      const signalSeries = this.macdChart.addSeries(LineSeries, {
        color: '#f97316',
        lineWidth: 2,
        priceLineVisible: false
      });
      const histogramSeries = this.macdChart.addSeries(HistogramSeries, {
        priceLineVisible: false
      });

      macdSeries.setData(
        macdData
          .filter(({ value }) => value !== undefined)
          .map(({ time, value }) => ({ time, value })) as any
      );
      signalSeries.setData(
        macdData
          .filter(({ signal }) => signal !== undefined)
          .map(({ signal, time }) => ({ time, value: signal })) as any
      );
      histogramSeries.setData(
        macdData
          .filter(({ histogram }) => histogram !== undefined)
          .map(({ histogram, time }) => {
            return {
              color:
                (histogram ?? 0) >= 0
                  ? 'rgba(34, 197, 94, 0.5)'
                  : 'rgba(239, 68, 68, 0.5)',
              time,
              value: histogram
            } as any;
          })
      );
      this.syncVisibleRange(this.mainChart, this.macdChart);
    }

    this.mainChart.timeScale().fitContent();
    this.syncSecondaryChartsToMain();
    this.renderOverlay();
  }

  private renderOverlay() {
    const canvas = this.overlayCanvas?.nativeElement;
    const host = this.mainChartHost?.nativeElement;

    if (!canvas || !host || !this.mainChart || !this.candleSeries) {
      return;
    }

    const width = host.clientWidth;
    const height = host.clientHeight;
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const context = canvas.getContext('2d');

    if (!context) {
      return;
    }

    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);

    const renderDrawing = (drawing: ChartDrawing, isDraft = false) => {
      const points = drawing.points
        .map((item) =>
          this.toCanvasPoint({ price: item.price, time: item.logical })
        )
        .filter(Boolean) as { x: number; y: number }[];

      if (!points.length) {
        return;
      }

      context.save();
      context.lineWidth = drawing.id === this.selectedDrawingId ? 2.5 : 2;
      context.setLineDash(isDraft ? [6, 4] : []);
      context.strokeStyle = this.getDrawingColor(drawing.id);
      context.fillStyle = 'rgba(56, 189, 248, 0.12)';

      if (drawing.type === 'horizontal-line') {
        context.beginPath();
        context.moveTo(0, points[0].y);
        context.lineTo(width, points[0].y);
        context.stroke();
      } else if (drawing.type === 'trend-line' && points.length === 2) {
        context.beginPath();
        context.moveTo(points[0].x, points[0].y);
        context.lineTo(points[1].x, points[1].y);
        context.stroke();
      } else if (drawing.type === 'rectangle' && points.length === 2) {
        const left = Math.min(points[0].x, points[1].x);
        const top = Math.min(points[0].y, points[1].y);
        const rectWidth = Math.abs(points[1].x - points[0].x);
        const rectHeight = Math.abs(points[1].y - points[0].y);

        context.fillRect(left, top, rectWidth, rectHeight);
        context.strokeRect(left, top, rectWidth, rectHeight);
      }

      context.restore();
    };

    for (const drawing of this.drawings) {
      renderDrawing(drawing);
    }

    if (this.drawingDraft) {
      renderDrawing(this.drawingDraft, true);
    }
  }

  private stockValidator(control: AbstractControl): ValidationErrors | null {
    const searchSymbol = control.get('searchSymbol')?.value as LookupItem;

    if (!searchSymbol?.dataSource || !searchSymbol?.symbol) {
      return { incomplete: true };
    }

    if (searchSymbol.assetSubClass !== AssetSubClass.STOCK) {
      return { unsupportedAsset: true };
    }

    return null;
  }

  private syncVisibleRange(sourceChart: any, targetChart: any) {
    const currentTimeRange = sourceChart.timeScale().getVisibleRange?.();

    if (currentTimeRange) {
      targetChart.timeScale().setVisibleRange(currentTimeRange);
    } else {
      const currentLogicalRange =
        sourceChart.timeScale().getVisibleLogicalRange?.();

      if (currentLogicalRange) {
        targetChart.timeScale().setVisibleLogicalRange(currentLogicalRange);
      }
    }

    sourceChart.timeScale().subscribeVisibleTimeRangeChange((range: any) => {
      if (range) {
        targetChart.timeScale().setVisibleRange(range);
      }
    });
  }

  private syncSecondaryChartsToMain() {
    const currentTimeRange = this.mainChart?.timeScale().getVisibleRange?.();
    const currentLogicalRange =
      this.mainChart?.timeScale().getVisibleLogicalRange?.();

    if (!currentTimeRange && !currentLogicalRange) {
      return;
    }

    for (const chart of [this.volumeChart, this.rsiChart, this.macdChart]) {
      if (currentTimeRange) {
        chart?.timeScale().setVisibleRange(currentTimeRange);
      } else if (currentLogicalRange) {
        chart?.timeScale().setVisibleLogicalRange(currentLogicalRange);
      }
    }
  }

  private scheduleRenderCharts() {
    queueMicrotask(() => {
      requestAnimationFrame(() => {
        this.renderCharts();
      });
    });
  }

  private toCanvasPoint({
    price,
    time
  }: {
    price: number;
    time: number;
  }) {
    const x = (this.mainChart.timeScale() as any).timeToCoordinate(time);
    const y = this.candleSeries.priceToCoordinate(price);

    if (x === null || x === undefined || y === null || y === undefined) {
      return undefined;
    }

    return { x, y };
  }
}
