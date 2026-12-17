import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Firestore } from '@angular/fire/firestore';
import { EvprepStageConfigComponent } from './evprep-stage-config.component';

describe('EvprepStageConfigComponent', () => {
  let component: EvprepStageConfigComponent;
  let fixture: ComponentFixture<EvprepStageConfigComponent>;

  const base = {
    docid: 'a',
    stagename: '',
    description: '',
    stagetype: 'form' as const,
    referenceid: '',
    videoaskids: [],
    participants: 0,
    usedBy: [],
    savedName: '',
    isNew: true,
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EvprepStageConfigComponent],
      providers: [{ provide: Firestore, useValue: {} }],
    }).compileComponents();

    fixture = TestBed.createComponent(EvprepStageConfigComponent);
    component = fixture.componentInstance;
    component.forms = [{ id: 'f1', label: 'AEL form' }];
    component.videoAsks = [{ id: 'v1', label: 'Welcome VideoAsk' }];
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows a load error when the stages cannot be read', () => {
    expect(component.loadError).toBe('Could not load the stages. Try again.');
  });

  it('asks for a name, then a reference', () => {
    const row = { ...base };
    component.rows = [row];
    expect(component.problem(row)).toBe('Give this stage a name.');

    row.stagename = 'AEL';
    expect(component.problem(row)).toBe('Pick a form for this stage.');

    row.referenceid = 'f1';
    expect(component.problem(row)).toBe('');
  });

  it('rejects a repeated name and a repeated activity', () => {
    const first = { ...base, docid: 'a', stagename: 'AEL', referenceid: 'f1' };
    const second = { ...base, docid: 'b', stagename: 'ael', referenceid: 'f2' };
    component.rows = [first, second];
    expect(component.problem(second)).toBe('Another stage already has this name.');

    second.stagename = 'Aspiration';
    second.referenceid = 'f1';
    expect(component.problem(second)).toBe('This activity is already used by another stage.');
  });

  it('clears the reference when the type changes', () => {
    const row = { ...base, referenceid: 'f1' };
    component.setType(row, 'videoask');
    expect(row.stagetype).toBe('videoask');
    expect(row.referenceid).toBe('');
  });

  it('keeps the type and reference of a stage that has participants', () => {
    const row = { ...base, referenceid: 'f1', participants: 2 };
    component.setType(row, 'videoask');
    expect(row.stagetype).toBe('form');
    expect(row.referenceid).toBe('f1');
  });

  it('fills an empty name from the picked activity but keeps a typed one', () => {
    const empty = { ...base };
    component.onReference(empty, 'f1');
    expect(empty.stagename).toBe('AEL form');

    const named = { ...base, stagename: 'My stage' };
    component.onReference(named, 'f1');
    expect(named.stagename).toBe('My stage');
  });

  it('moves a stage up and down but not past either end', () => {
    component.rows = [{ ...base, docid: 'a' }, { ...base, docid: 'b' }];
    component.move(0, -1);
    expect(component.rows.map(r => r.docid)).toEqual(['a', 'b']);

    component.move(0, 1);
    expect(component.rows.map(r => r.docid)).toEqual(['b', 'a']);
  });

  it('does not delete a stage that has participants', () => {
    component.rows = [{ ...base, docid: 'a', participants: 1 }, { ...base, docid: 'b' }];
    component.remove(0);
    expect(component.rows.length).toBe(2);

    component.remove(1);
    expect(component.rows.map(r => r.docid)).toEqual(['a']);
  });

  it('cannot save while a stage is incomplete', () => {
    component.rows = [{ ...base }];
    expect(component.canSave).toBeFalse();

    component.rows = [{ ...base, stagename: 'AEL', referenceid: 'f1' }];
    expect(component.canSave).toBeTrue();
  });
});
