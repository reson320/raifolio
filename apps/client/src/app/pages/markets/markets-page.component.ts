import { TabConfiguration } from '@ghostfolio/common/interfaces';
import { publicRoutes } from '@ghostfolio/common/routes/routes';

import { Component, CUSTOM_ELEMENTS_SCHEMA, OnInit } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterModule } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  albumsOutline,
  analyticsOutline,
  businessOutline,
  statsChartOutline
} from 'ionicons/icons';
import { DeviceDetectorService } from 'ngx-device-detector';

@Component({
  host: { class: 'page has-tabs' },
  imports: [IonIcon, MatTabsModule, RouterModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  selector: 'gf-markets-page',
  styleUrls: ['./markets-page.scss'],
  templateUrl: './markets-page.html'
})
export class GfMarketsPageComponent implements OnInit {
  public deviceType: string;
  public readonly tabs: (TabConfiguration & { exact: boolean })[] = [
    {
      exact: true,
      iconName: 'analytics-outline',
      label: publicRoutes.markets.subRoutes.overview.title,
      routerLink: publicRoutes.markets.subRoutes.overview.routerLink
    },
    {
      exact: false,
      iconName: 'business-outline',
      label: $localize`Company`,
      routerLink: publicRoutes.markets.subRoutes.company.routerLink
    },
    {
      exact: false,
      iconName: 'stats-chart-outline',
      label: $localize`Charts`,
      routerLink: publicRoutes.markets.subRoutes.charts.routerLink
    },
    {
      exact: false,
      iconName: 'albums-outline',
      label: $localize`Presets`,
      routerLink: publicRoutes.markets.subRoutes.presets.routerLink
    }
  ];

  public constructor(private deviceService: DeviceDetectorService) {
    addIcons({
      albumsOutline,
      analyticsOutline,
      businessOutline,
      statsChartOutline
    });
  }

  public ngOnInit() {
    this.deviceType = this.deviceService.getDeviceInfo().deviceType;
  }
}
