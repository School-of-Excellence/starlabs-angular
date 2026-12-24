import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DatePipe } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Firestore } from '@angular/fire/firestore';
import { AuthguardService } from '../../authguard.service';
import { BookAppointmentComponent } from './book-appointment.component';

describe('BookAppointmentComponent', () => {
  let component: BookAppointmentComponent;
  let fixture: ComponentFixture<BookAppointmentComponent>;

  beforeEach(async () => {
    const guard = {
      getRoles: () => new Promise(() => {}),        // no profile picked in these tests
      getAppointmentMap: () => Promise.resolve({ map: {} }),
      getProductMap: () => Promise.resolve({}),
      getAppointmentRolesMap: () => Promise.resolve({ map: {} }),
      getProfileMap: () => Promise.resolve({ list: [], map: {} }),
    };
    await TestBed.configureTestingModule({
      imports: [BookAppointmentComponent, NoopAnimationsModule],
      providers: [DatePipe, provideHttpClient(), provideRouter([]),
        { provide: Firestore, useValue: {} }, { provide: AuthguardService, useValue: guard }],
    })
    .compileComponents();

    fixture = TestBed.createComponent(BookAppointmentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  /* The studio's lookup → Book passes a participant (operator, 2026-11-24): it is picked like a dropdown pick,
     only for an A&H role and only once the roles are in. */
  it('picks the participantId input for an A&H role, after the roles load', () => {
    const select = spyOn(component, 'onProfileSelect').and.resolveTo();
    const c: any = component;
    component.participantId = 'p9';
    component.ngOnChanges({ participantId: { currentValue: 'p9' } as any });
    expect(select).not.toHaveBeenCalled();                // roles not loaded yet
    c.rolesLoaded = true; c.superRole = true;
    c.openParticipant();                                  // what the roles callback does
    expect(component.selectedUser).toBe('p9');
    expect(select).toHaveBeenCalledTimes(1);
    component.ngOnChanges({ participantId: { currentValue: 'p9' } as any });
    expect(select).toHaveBeenCalledTimes(1);              // already picked: no reload
  });

  it('never switches a non-A&H user away from their own profile', () => {
    const select = spyOn(component, 'onProfileSelect').and.resolveTo();
    const c: any = component;
    c.rolesLoaded = true; c.superRole = false; component.selectedUser = 'me';
    component.participantId = 'p9';
    component.ngOnChanges({ participantId: { currentValue: 'p9' } as any });
    expect(component.selectedUser).toBe('me');
    expect(select).not.toHaveBeenCalled();
  });

  /* The studio's Book Session filter; without it (/bookappointment) nothing is hidden. */
  it('narrows products and appointment types only when a filter is given', () => {
    const products = [
      { productid: 'P1', appointment: [{ id: 'a' }, { id: 'b' }] },
      { productid: 'P2', appointment: [{ id: 'a' }] },
    ];
    expect(component.shownProducts(products).length).toBe(2);
    expect(component.shownAppointments(products[0]).length).toBe(2);
    component.filterProductId = 'P1';
    component.filterTypeIds = ['b'];
    expect(component.shownProducts(products).map(p => p.productid)).toEqual(['P1']);
    expect(component.shownAppointments(products[0]).map(a => a.id)).toEqual(['b']);
  });

  /* Production crash, 2026-12-16: "Cannot read properties of undefined (reading 'data')". */
  it('leaves out an appointment whose deliverable is missing and keeps the rest', () => {
    const ready = (id: string) => ({ sequenceref: { path: 'deliverables/' + id }, status: 'ready' });
    const deliverables = {
      'deliverables/d1': { ref: { path: 'deliverables/d1' }, data: () => ({ deliveryref: { id: 'typeA' } }) },
      'deliverables/d3': { ref: { path: 'deliverables/d3' }, data: () => ({}) },
    };
    const out = component.appointmentsFor([ready('gone'), ready('d1'), ready('d3'), { status: 'ready' }], deliverables, {}, 'P1');
    expect(out.appointment.map(a => [a.id, a.deliverypath, a.productid])).toEqual([['typeA', 'deliverables/d1', 'P1']]);
    expect(out.missing).toBe(3);
  });

  it('closes the spinner when loading the appointments fails', async () => {
    const c: any = component;
    const close = spyOn(c.matDialog, 'closeAll');
    spyOn(c.matDialog, 'open');
    spyOn(c, 'loadAppointments').and.rejectWith(new Error('read failed'));
    await expectAsync(component.getMyAppointment()).toBeRejected();
    expect(close).toHaveBeenCalled();
  });

  it('a product enrolled twice shows once: the entry with nothing matching the type filter is dropped', () => {
    const products = [{ productid: 'P1', appointment: [{ id: 'x' }] }, { productid: 'P1', appointment: [{ id: 'a' }] }];
    component.filterTypeIds = ['a'];
    expect(component.shownProducts(products)).toEqual([products[1]]);
    component.filterTypeIds = ['zzz'];                     // nothing matches anywhere: both stay, each says so
    expect(component.shownProducts(products).length).toBe(2);
  });
});
