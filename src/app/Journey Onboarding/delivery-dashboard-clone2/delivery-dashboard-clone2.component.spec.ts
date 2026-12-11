import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DeliveryDashboardClone2Component } from './delivery-dashboard-clone2.component';

describe('DeliveryDashboardClone2Component', () => {
  let component: DeliveryDashboardClone2Component;
  let fixture: ComponentFixture<DeliveryDashboardClone2Component>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DeliveryDashboardClone2Component]
    })
    .compileComponents();

    fixture = TestBed.createComponent(DeliveryDashboardClone2Component);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});