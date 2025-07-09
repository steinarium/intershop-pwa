import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { Observable, combineLatest, map } from 'rxjs';

import { CostCenterImportResult } from 'ish-core/models/cost-center/cost-center.model';

import { OrganizationManagementFacade } from '../../facades/organization-management.facade';

type CostCenterColumnsType =
  | 'costCenterId'
  | 'costCenterName'
  | 'costCenterManager'
  | 'costCenterBudget'
  | 'costCenterBudgetPeriod'
  | 'status';

@Component({
  selector: 'ish-cost-center-import-page',
  templateUrl: './cost-center-import-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CostCenterImportPageComponent implements OnInit {
  viewModel$: Observable<{
    loading: boolean;
    importedCostCenters: CostCenterImportResult[];
  }>;

  columnsToDisplay: CostCenterColumnsType[] = [
    'costCenterId',
    'costCenterName',
    'costCenterManager',
    'costCenterBudget',
    'status',
  ];

  constructor(private organizationManagementFacade: OrganizationManagementFacade) {}

  ngOnInit(): void {
    this.viewModel$ = combineLatest([
      this.organizationManagementFacade.costCentersLoading$,
      this.organizationManagementFacade.importedCostCenters$,
    ]).pipe(
      map(([loading, importedCostCenters]) => ({
        loading,
        importedCostCenters,
      }))
    );
  }
}
