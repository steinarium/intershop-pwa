import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { v4 as uuid } from 'uuid';

import { CsvImportHelper } from 'ish-core/models/csv-import/csv-import.helper';
import { CsvData } from 'ish-core/models/csv-import/csv-import.model';

import { OrganizationManagementFacade } from '../../../facades/organization-management.facade';
import { B2bUser } from '../../../models/b2b-user/b2b-user.model';
import { UserBudget } from '../../../models/user-budget/user-budget.model';

@Component({
  selector: 'ish-user-csv-import',
  templateUrl: './user-csv-import.component.html',
  providers: [CsvImportHelper],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserCsvImportComponent implements OnInit {
  csvForm: FormGroup;
  parsedUsers: B2bUser[] = [];
  userBudget: UserBudget;

  @ViewChild('fileInput', { static: false }) fileInput: ElementRef<HTMLInputElement>;

  status: 'Default' | 'InvalidFormat' | 'InvalidHeader' | 'ValidFormat' = 'Default';

  userHeader: string[] = [
    'title',
    'firstName',
    'lastName',
    'e-mail',
    'Phone',
    'userStatus',
    'APP_B2B_BUYER',
    'APP_B2B_ACCOUNT_OWNER',
    'APP_B2B_APPROVER',
    'APP_B2B_COSTCENTER_OWNER',
    'APP_B2B_COSTOBJECT_MANAGER',
    'budgetCurrency',
    'budgetValue',
    'budgetPeriod',
    'orderSpentLimitCurrency',
    'orderSpentLimitCurrencyValue',
  ];

  constructor(
    private fb: FormBuilder,
    private csvImportHelper: CsvImportHelper,
    private cdRef: ChangeDetectorRef,
    private organizationManagementFacade: OrganizationManagementFacade
  ) {}

  ngOnInit(): void {
    this.csvForm = this.fb.group({
      csvFile: [undefined],
    });
  }

  onFileChange(event: Event) {
    const input = event.target as HTMLInputElement;
    this.csvImportHelper
      .processCsvFileChange(input.files[0], this.userHeader)
      .then(fileContent => {
        this.parseCsvData(fileContent as CsvData);
        this.status = 'ValidFormat';
        this.cdRef.markForCheck();
      })
      .catch(error => {
        this.status = error;
        this.cdRef.markForCheck();
      });
  }

  parseCsvData(csvData: CsvData) {
    if (!csvData?.data || csvData.data.length === 0) {
      this.parsedUsers = [];
      return;
    }

    const parsedData = csvData.data.map(line => {
      const values = line.split(',').map(v => v.trim());
      const user: B2bUser = {
        businessPartnerNo: `U${uuid()}`,
        roleIDs: [],
        userBudget: {
          budget: { type: 'Money', value: undefined, currency: undefined },
          budgetPeriod: undefined,
          orderSpentLimit: { type: 'Money', value: undefined, currency: undefined },
        },
      };

      csvData.headers.forEach((header, index) => {
        const value = values[index] !== undefined ? values[index] : '';
        this.processUserField(user, header, value);
      });

      return user;
    });

    this.parsedUsers = parsedData;
  }

  private processUserField(user: B2bUser, header: string, value: string): void {
    if (this.isPersonalInfoField(header)) {
      this.processPersonalInfo(user, header, value);
    } else if (this.isRoleField(header)) {
      this.processRoleInfo(user, header, value);
    } else if (this.isBudgetField(header)) {
      this.processBudgetInfo(user, header, value);
    }
  }

  private isPersonalInfoField(header: string): boolean {
    return ['title', 'firstName', 'lastName', 'e-mail', 'Phone', 'userStatus'].includes(header);
  }

  private isRoleField(header: string): boolean {
    return [
      'APP_B2B_BUYER',
      'APP_B2B_ACCOUNT_OWNER',
      'APP_B2B_APPROVER',
      'APP_B2B_COSTCENTER_OWNER',
      'APP_B2B_COSTOBJECT_MANAGER',
    ].includes(header);
  }

  private isBudgetField(header: string): boolean {
    return [
      'budgetCurrency',
      'budgetValue',
      'budgetPeriod',
      'orderSpentLimitCurrency',
      'orderSpentLimitCurrencyValue',
    ].includes(header);
  }

  private processPersonalInfo(user: B2bUser, header: string, value: string): void {
    switch (header) {
      case 'title':
        user.title = value;
        break;
      case 'firstName':
        user.firstName = value;
        break;
      case 'lastName':
        user.lastName = value;
        break;
      case 'e-mail':
        user.email = value;
        break;
      case 'Phone':
        user.phoneHome = value;
        break;
      case 'userStatus':
        user.active = value.toLowerCase() === 'true';
        break;
    }
  }

  private processRoleInfo(user: B2bUser, header: string, value: string): void {
    if (value.toLowerCase() === 'true') {
      user.roleIDs.push(header);
    }
  }

  private processBudgetInfo(user: B2bUser, header: string, value: string): void {
    if (!user.userBudget) {
      return;
    }

    switch (header) {
      case 'budgetCurrency':
        user.userBudget.budget.currency = value;
        break;
      case 'budgetValue':
        user.userBudget.budget.value = value ? parseInt(value, 10) : undefined;
        break;
      case 'budgetPeriod':
        user.userBudget.budgetPeriod = value;
        break;
      case 'orderSpentLimitCurrency':
        user.userBudget.orderSpentLimit.currency = value;
        break;
      case 'orderSpentLimitCurrencyValue':
        user.userBudget.orderSpentLimit.value = value ? parseInt(value, 10) : undefined;
        break;
    }
  }

  resetInput() {
    this.parsedUsers = [];
    this.status = 'Default';
  }

  submitCostCenters() {
    if (this.parsedUsers.length === 0) {
      return;
    }

    this.organizationManagementFacade.addUsersFromCsv(this.parsedUsers);
  }

  get isCsvDisabled() {
    return this.status !== 'ValidFormat' && this.status !== 'Default';
  }
}
