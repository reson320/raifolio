import { GfSymbolAutocompleteComponent } from '@ghostfolio/ui/symbol-autocomplete';
import { DataService } from '@ghostfolio/ui/services';
import {
  CompanyAnalysisApiResponse,
  LookupItem
} from '@ghostfolio/common/interfaces';
import { publicRoutes } from '@ghostfolio/common/routes/routes';
import { translate } from '@ghostfolio/ui/i18n';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnInit,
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
import { MatFormFieldModule } from '@angular/material/form-field';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AssetSubClass, DataSource } from '@prisma/client';
import { NgxSkeletonLoaderModule } from 'ngx-skeleton-loader';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    GfSymbolAutocompleteComponent,
    MatButtonModule,
    MatFormFieldModule,
    NgxSkeletonLoaderModule,
    ReactiveFormsModule,
    RouterModule
  ],
  selector: 'gf-company-page',
  styleUrls: ['./company-page.component.scss'],
  templateUrl: './company-page.component.html'
})
export class GfCompanyPageComponent implements OnInit {
  public companyAnalysis?: CompanyAnalysisApiResponse;
  public readonly companyForm: FormGroup;
  public isLoading = false;
  public readonly stockAssetSubClass = AssetSubClass.STOCK;

  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly dataService = inject(DataService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  public constructor() {
    this.companyForm = this.formBuilder.group(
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

  public ngOnInit() {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const dataSource = params.get('dataSource');
        const symbol = params.get('symbol');

        if (!dataSource || !symbol) {
          this.companyAnalysis = undefined;
          this.isLoading = false;
          this.changeDetectorRef.markForCheck();

          return;
        }

        this.isLoading = true;
        this.companyAnalysis = undefined;
        this.changeDetectorRef.markForCheck();

        this.dataService
          .fetchCompanyAnalysis({
            dataSource: dataSource as DataSource,
            symbol
          })
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (companyAnalysis) => {
              this.companyAnalysis = companyAnalysis;
              this.isLoading = false;
              this.changeDetectorRef.markForCheck();
            },
            error: () => {
              this.companyAnalysis = {
                businessModel: {
                  audience: 'Unknown',
                  moatSummary: '無法載入公司分析資料。',
                  monopolySignals: [],
                  scalabilitySummary: '無法載入公司分析資料。',
                  whatTheyDo: '無法載入公司分析資料。'
                },
                checks: { fundamentals: [], greatCompany: [] },
                fundamentals: {},
                isSupported: false,
                profile: {
                  dataSource: dataSource as DataSource,
                  symbol
                },
                sourceMeta: {
                  businessModel: { fetchedAt: '', source: 'unavailable' },
                  fundamentals: { fetchedAt: '', source: 'unavailable' },
                  profile: { fetchedAt: '', source: 'unavailable' },
                  valuation: { fetchedAt: '', source: 'unavailable' }
                },
                unsupportedReason: '無法載入公司分析資料。',
                valuation: {
                  note: '無法載入公司分析資料。'
                }
              };
              this.isLoading = false;
              this.changeDetectorRef.markForCheck();
            }
          });
      });
  }

  public navigateToAnalysis() {
    const searchSymbol = this.companyForm.get('searchSymbol')?.value as LookupItem;

    if (!searchSymbol?.dataSource || !searchSymbol?.symbol) {
      return;
    }

    this.router.navigate([
      ...publicRoutes.markets.subRoutes.company.routerLink,
      searchSymbol.dataSource,
      searchSymbol.symbol
    ]);
  }

  public formatDateTime(value?: string) {
    if (!value) {
      return '未知';
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return new Intl.DateTimeFormat('zh-TW', {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(date);
  }

  public formatMetricLabel(value?: number, format?: 'currency' | 'percent') {
    if (value === undefined || value === null) {
      return '資料不足';
    }

    if (format === 'percent') {
      return new Intl.NumberFormat('zh-TW', {
        maximumFractionDigits: 2,
        style: 'percent'
      }).format(value);
    }

    if (format === 'currency') {
      return new Intl.NumberFormat('en-US', {
        currency: 'USD',
        maximumFractionDigits: 0,
        notation: 'compact',
        style: 'currency'
      }).format(value);
    }

    return new Intl.NumberFormat('en-US', {
      maximumFractionDigits: 2,
      notation: Math.abs(value) >= 1_000 ? 'compact' : 'standard'
    }).format(value);
  }

  public get assetSubClassLabel() {
    const assetSubClass = this.companyAnalysis?.assetSubClass;

    return assetSubClass ? translate(assetSubClass) : '';
  }

  public get companyDescription() {
    return (
      this.companyAnalysis?.profile.description ||
      '目前沒有可顯示的公司簡介。'
    );
  }

  public get isUnsupportedStockSelection() {
    const searchSymbol = this.companyForm.get('searchSymbol')?.value as LookupItem;

    return (
      !!searchSymbol &&
      !!searchSymbol.symbol &&
      searchSymbol.assetSubClass !== AssetSubClass.STOCK
    );
  }

  public get profileSourceLabel() {
    return this.companyAnalysis?.sourceMeta.profile.source || '未知';
  }

  public get fundamentalsSourceLabel() {
    return this.companyAnalysis?.sourceMeta.fundamentals.source || '未知';
  }

  public get valuationSourceLabel() {
    return this.companyAnalysis?.sourceMeta.valuation.source || '未知';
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
}
