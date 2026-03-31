import { AuthGuard } from '@ghostfolio/client/core/auth.guard';
import { publicRoutes } from '@ghostfolio/common/routes/routes';

import { Routes } from '@angular/router';

import { GfMarketsPageComponent } from './markets-page.component';

export const routes: Routes = [
  {
    canActivate: [AuthGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('../../components/markets/markets.component').then(
            (m) => m.GfMarketsComponent
          )
      },
      {
        path: publicRoutes.markets.subRoutes.company.path,
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./company/company-page.component').then(
                (m) => m.GfCompanyPageComponent
              ),
            pathMatch: 'full'
          },
          {
            path: ':dataSource/:symbol',
            loadComponent: () =>
              import('./company/company-page.component').then(
                (m) => m.GfCompanyPageComponent
              )
          }
        ],
        title: publicRoutes.markets.subRoutes.company.title
      },
      {
        path: publicRoutes.markets.subRoutes.charts.path,
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./charts/charts-page.component').then(
                (m) => m.GfChartsPageComponent
              ),
            pathMatch: 'full'
          },
          {
            path: ':dataSource/:symbol',
            loadComponent: () =>
              import('./charts/charts-page.component').then(
                (m) => m.GfChartsPageComponent
              )
          }
        ],
        title: publicRoutes.markets.subRoutes.charts.title
      },
      {
        path: publicRoutes.markets.subRoutes.presets.path,
        children: [
          {
            path: '',
            loadComponent: () =>
              import('./presets/presets-page.component').then(
                (m) => m.GfPresetsPageComponent
              ),
            pathMatch: 'full'
          },
          {
            path: ':presetId',
            loadComponent: () =>
              import('./presets/presets-page.component').then(
                (m) => m.GfPresetsPageComponent
              )
          }
        ],
        title: publicRoutes.markets.subRoutes.presets.title
      }
    ],
    component: GfMarketsPageComponent,
    path: '',
    title: publicRoutes.markets.title
  }
];
