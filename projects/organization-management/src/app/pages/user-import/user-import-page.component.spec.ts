import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslateModule } from '@ngx-translate/core';
import { MockComponent, MockPipe } from 'ng-mocks';
import { of } from 'rxjs';

import { Price } from 'ish-core/models/price/price.model';
import { PricePipe } from 'ish-core/models/price/price.pipe';

import { OrganizationManagementFacade } from '../../facades/organization-management.facade';
import { B2bUser } from '../../models/b2b-user/b2b-user.model';
import { UserRolesBadgesComponent } from '../users/user-roles-badges/user-roles-badges.component';

import { UserImportPageComponent } from './user-import-page.component';

const dummyUser: B2bUser = {
  businessPartnerNo: 'Udummy',
  roleIDs: [],
  userBudget: {
    budget: { type: 'Money', value: 500, currency: 'USD' },
    budgetPeriod: 'monthly',
    orderSpentLimit: { type: 'Money', value: 100, currency: 'USD' },
  },
  title: 'Mr.',
  firstName: 'John',
  lastName: 'Doe',
  email: 'test@example.com',
  phoneHome: '1234567890',
  active: true,
};

describe('User Import Page Component', () => {
  let component: UserImportPageComponent;
  let fixture: ComponentFixture<UserImportPageComponent>;
  let element: HTMLElement;
  const fakeFacade = {
    usersLoading$: of(false),
    importedUsers$: of([{ user: dummyUser, status: 'Created successfully' }]),
    totalUsersToImport$: of(1),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReactiveFormsModule, RouterTestingModule, TranslateModule.forRoot()],
      declarations: [
        MockComponent(UserRolesBadgesComponent),
        MockPipe(PricePipe, (price: Price) => `${price.currency} ${price.value}`),
        UserImportPageComponent,
      ],
      providers: [{ provide: OrganizationManagementFacade, useValue: fakeFacade }],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(UserImportPageComponent);
    component = fixture.componentInstance;
    element = fixture.nativeElement;
  });

  it('should be created', () => {
    expect(component).toBeTruthy();
    expect(element).toBeTruthy();
    expect(() => fixture.detectChanges()).not.toThrow();
  });

  it('should initialize viewModel$ with loading false and one imported user', done => {
    fixture.detectChanges();
    component.viewModel$.subscribe(vm => {
      expect(vm.loading).toBeFalse();
      expect(vm.importedUsers).toHaveLength(1);
      expect(vm.importedUsers[0].user.firstName).toEqual('John');
      expect(vm.importedUsers[0].user.lastName).toEqual('Doe');
      expect(vm.importedUsers[0].status).toEqual('Created successfully');
      expect(vm.totalUsers).toBe(1);
      expect(vm.currentProgress).toBe(1);
      expect(vm.progressPercentage).toBe(100);
      done();
    });
  });
});
