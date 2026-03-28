import {
  getTooltipOptions,
  getVerticalHoverLinePlugin
} from '@ghostfolio/common/chart-helper';
import { primaryColorRgb } from '@ghostfolio/common/config';
import {
  getBackgroundColor,
  getDateFormatString,
  getLocale,
  getTextColor,
  parseDate
} from '@ghostfolio/common/helper';
import { LineChartItem, User } from '@ghostfolio/common/interfaces';
import { hasPermission, permissions } from '@ghostfolio/common/permissions';
import { internalRoutes } from '@ghostfolio/common/routes/routes';
import { ColorScheme } from '@ghostfolio/common/types';
import { registerChartConfiguration } from '@ghostfolio/ui/chart';
import { GfPremiumIndicatorComponent } from '@ghostfolio/ui/premium-indicator';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatSelectModule } from '@angular/material/select';
import { RouterModule } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { SymbolProfile } from '@prisma/client';
import {
  Chart,
  ChartData,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  TimeScale,
  Tooltip,
  type TooltipOptions
} from 'chart.js';
import 'chartjs-adapter-date-fns';
import annotationPlugin from 'chartjs-plugin-annotation';
import { differenceInCalendarDays } from 'date-fns';
import { addIcons } from 'ionicons';
import { arrowForwardOutline } from 'ionicons/icons';
import { isNumber } from 'lodash';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    GfPremiumIndicatorComponent,
    IonIcon,
    MatSelectModule,
    NgxSkeletonLoaderModule,
    ReactiveFormsModule,
    RouterModule
  ],
  selector: 'gf-benchmark-comparator',
  styleUrls: ['./benchmark-comparator.component.scss'],
  templateUrl: './benchmark-comparator.component.html'
})
export class GfBenchmarkComparatorComponent implements OnChanges, OnDestroy {
  @Input() benchmarkDataItems: {
    id: string;
    items: LineChartItem[];
    label: string;
  }[] = [];
  @Input() benchmarks: Partial<SymbolProfile>[];
  @Input() selectedBenchmarkIds: string[] = [];
  @Input() colorScheme: ColorScheme;
  @Input() isLoading: boolean;
  @Input() locale = getLocale();
  @Input() performanceDataItems: LineChartItem[];
  @Input() user: User;

  @Output() benchmarkChanged = new EventEmitter<string[]>();

  @ViewChild('chartCanvas') chartCanvas: ElementRef<HTMLCanvasElement>;

  public chart: Chart<'line'>;
  public hasPermissionToAccessAdminControl: boolean;
  public legendItems: { color: string; label: string }[] = [];
  public localSelectedBenchmarkIds: string[] = [];
  public routerLinkAdminControlMarketData =
    internalRoutes.adminControl.subRoutes.marketData.routerLink;
  private readonly benchmarkColors = [
    'rgb(14, 165, 233)',
    'rgb(249, 115, 22)',
    'rgb(34, 197, 94)',
    'rgb(239, 68, 68)',
    'rgb(168, 85, 247)',
    'rgb(234, 179, 8)',
    'rgb(236, 72, 153)'
  ];

  public constructor() {
    Chart.register(
      annotationPlugin,
      LinearScale,
      LineController,
      LineElement,
      PointElement,
      TimeScale,
      Tooltip
    );

    registerChartConfiguration();

    addIcons({ arrowForwardOutline });
  }

  public ngOnChanges(changes: SimpleChanges) {
    this.hasPermissionToAccessAdminControl = hasPermission(
      this.user?.permissions,
      permissions.accessAdminControl
    );

    if (changes['selectedBenchmarkIds']) {
      this.localSelectedBenchmarkIds = [...(this.selectedBenchmarkIds ?? [])];
    }

    if (this.performanceDataItems) {
      this.initialize();
    }
  }

  public onChangeBenchmark(symbolProfileIds: string[]) {
    this.localSelectedBenchmarkIds = [...(symbolProfileIds ?? [])];
    this.benchmarkChanged.next(this.localSelectedBenchmarkIds);
  }

  public ngOnDestroy() {
    this.chart?.destroy();
  }

  private initialize() {
    const normalizedPerformanceDataItems = this.normalizeSeries(
      this.performanceDataItems
    );
    const timeUnit = this.getTimeUnit(normalizedPerformanceDataItems);
    this.legendItems = [
      {
        color: `rgb(${primaryColorRgb.r}, ${primaryColorRgb.g}, ${primaryColorRgb.b})`,
        label: $localize`Portfolio`
      }
    ];

    const datasets: ChartData<'line'>['datasets'] = [
      {
        backgroundColor: `rgb(${primaryColorRgb.r}, ${primaryColorRgb.g}, ${primaryColorRgb.b})`,
        borderColor: `rgb(${primaryColorRgb.r}, ${primaryColorRgb.g}, ${primaryColorRgb.b})`,
        borderWidth: 2,
        data: normalizedPerformanceDataItems.map(({ date, value }) => {
          return { x: parseDate(date).getTime(), y: value * 100 };
        }),
        label: $localize`Portfolio`
      }
    ];

    for (const [index, benchmarkSeries] of this.benchmarkDataItems.entries()) {
      const benchmarkDataValues: Record<string, number> = {};
      const normalizedBenchmarkDataItems = this.normalizeSeries(
        benchmarkSeries.items
      );

      for (const { date, value } of normalizedBenchmarkDataItems) {
        benchmarkDataValues[date] = value;
      }

      const color =
        this.benchmarkColors[index % this.benchmarkColors.length] ??
        this.benchmarkColors[0];

      this.legendItems.push({
        color,
        label: benchmarkSeries.label
      });

      datasets.push({
        backgroundColor: color,
        borderColor: color,
        borderWidth: 2,
        data: normalizedPerformanceDataItems.map(({ date }, itemIndex) => {
          const benchmarkValue = benchmarkDataValues[date];

          return {
            x: parseDate(date).getTime(),
            y:
              itemIndex === 0
                ? 0
                : isNumber(benchmarkValue)
                  ? benchmarkValue
                  : null
          };
        }),
        label: benchmarkSeries.label
      });
    }

    const data: ChartData<'line'> = { datasets };

    if (this.chartCanvas) {
      if (this.chart) {
        this.chart.data = data;
        this.chart.options.plugins ??= {};
        this.chart.options.plugins.tooltip =
          this.getTooltipPluginConfiguration();

        this.chart.update();
      } else {
        this.chart = new Chart(this.chartCanvas.nativeElement, {
          data,
          options: {
            animation: false,
            elements: {
              line: {
                tension: 0
              },
              point: {
                hoverBackgroundColor: getBackgroundColor(this.colorScheme),
                hoverRadius: 2,
                radius: 0
              }
            },
            interaction: { intersect: false, mode: 'index' },
            maintainAspectRatio: false,
            plugins: {
              annotation: {
                annotations: {
                  yAxis: {
                    borderColor: `rgba(${getTextColor(this.colorScheme)}, 0.1)`,
                    borderWidth: 1,
                    scaleID: 'y',
                    type: 'line',
                    value: 0
                  }
                }
              },
              legend: {
                display: false
              },
              tooltip: this.getTooltipPluginConfiguration(),
              verticalHoverLine: {
                color: `rgba(${getTextColor(this.colorScheme)}, 0.1)`
              }
            },
            responsive: true,
            scales: {
              x: {
                border: {
                  color: `rgba(${getTextColor(this.colorScheme)}, 0.1)`,
                  width: 1
                },
                display: true,
                grid: {
                  display: false
                },
                ticks: {
                  autoSkip: true,
                  color: `rgba(${getTextColor(this.colorScheme)}, 0.7)`,
                  display: true,
                  callback: (value) => {
                    const date = new Date(value);

                    return new Intl.DateTimeFormat(this.locale, {
                      ...(timeUnit === 'month'
                        ? { month: 'short', year: '2-digit' }
                        : timeUnit === 'quarter'
                          ? { month: 'short', year: 'numeric' }
                          : { year: 'numeric' })
                    }).format(date);
                  },
                  maxRotation: 0,
                  maxTicksLimit: 6,
                  minRotation: 0,
                  padding: 8
                },
                type: 'time',
                time: {
                  displayFormats: {
                    month: 'MMM yy',
                    quarter: 'MMM yyyy',
                    year: 'yyyy'
                  },
                  tooltipFormat: getDateFormatString(this.locale),
                  unit: timeUnit
                },
                title: {
                  color: `rgba(${getTextColor(this.colorScheme)}, 0.7)`,
                  display: true,
                  text: $localize`Date`
                }
              },
              y: {
                border: {
                  width: 0
                },
                display: true,
                grid: {
                  color: ({ scale, tick }) => {
                    if (
                      tick.value === 0 ||
                      tick.value === scale.max ||
                      tick.value === scale.min
                    ) {
                      return `rgba(${getTextColor(this.colorScheme)}, 0.1)`;
                    }

                    return 'transparent';
                  }
                },
                position: 'right',
                ticks: {
                  callback: (value: number) => {
                    return `${value.toFixed(2)} %`;
                  },
                  display: true,
                  mirror: true,
                  z: 1
                }
              }
            }
          },
          plugins: [
            getVerticalHoverLinePlugin(this.chartCanvas, this.colorScheme)
          ],
          type: 'line'
        });
      }
    }
  }

  private getTooltipPluginConfiguration(): Partial<TooltipOptions<'line'>> {
    return {
      ...getTooltipOptions({
        colorScheme: this.colorScheme,
        locale: this.locale,
        unit: '%'
      }),
      mode: 'index',
      position: 'top',
      xAlign: 'center',
      yAlign: 'bottom'
    };
  }

  private normalizeSeries(items: LineChartItem[] = []) {
    if (!items.length) {
      return [];
    }

    const firstComparableItem = items.find(({ value }) => isNumber(value));

    if (!firstComparableItem || !isNumber(firstComparableItem.value)) {
      return items;
    }

    return items.map(({ date, value }, index) => {
      const normalizedValue =
        isNumber(value) && isNumber(firstComparableItem.value)
          ? value - firstComparableItem.value
          : value;

      return {
        date,
        value: index === 0 ? 0 : normalizedValue
      };
    });
  }

  private getTimeUnit(items: LineChartItem[]): 'month' | 'quarter' | 'year' {
    if (items.length < 2) {
      return 'month';
    }

    const startDate = parseDate(items[0].date);
    const endDate = parseDate(items.at(-1)?.date);

    if (!startDate || !endDate) {
      return 'month';
    }

    const days = differenceInCalendarDays(endDate, startDate);

    if (days <= 550) {
      return 'month';
    }

    if (days <= 2200) {
      return 'quarter';
    }

    return 'year';
  }
}
