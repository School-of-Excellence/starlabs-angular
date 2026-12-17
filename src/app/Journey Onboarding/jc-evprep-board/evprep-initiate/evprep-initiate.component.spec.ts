import { ComponentFixture, TestBed } from '@angular/core/testing';

import { EvprepInitiateComponent } from './evprep-initiate.component';

describe('EvprepInitiateComponent', () => {
  let component: EvprepInitiateComponent;
  let fixture: ComponentFixture<EvprepInitiateComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EvprepInitiateComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(EvprepInitiateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
