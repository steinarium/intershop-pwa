import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { Observable, combineLatest, map } from 'rxjs';

import { OrganizationManagementFacade } from '../../facades/organization-management.facade';
import { B2bUser } from '../../models/b2b-user/b2b-user.model';

type UserColumnsType = 'userLogin' | 'userName' | 'userRoles' | 'status';

@Component({
  selector: 'ish-user-import-page',
  templateUrl: './user-import-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserImportPageComponent implements OnInit {
  viewModel$: Observable<{
    loading: boolean;
    importedUsers: { user: B2bUser; status: string }[];
    totalUsers: number;
    currentProgress: number;
    progressPercentage: number;
  }>;

  columnsToDisplay: UserColumnsType[] = ['userLogin', 'userName', 'userRoles', 'status'];

  constructor(private organizationManagementFacade: OrganizationManagementFacade) {}

  ngOnInit(): void {
    this.viewModel$ = combineLatest([
      this.organizationManagementFacade.usersLoading$,
      this.organizationManagementFacade.importedUsers$,
      this.organizationManagementFacade.totalUsersToImport$,
    ]).pipe(
      map(([loading, importedUsers, totalUsers]) => ({
        loading,
        importedUsers,
        totalUsers,
        currentProgress: importedUsers.length,
        progressPercentage: totalUsers > 0 ? Math.round((importedUsers.length / totalUsers) * 100) : 0,
      }))
    );
  }
}
