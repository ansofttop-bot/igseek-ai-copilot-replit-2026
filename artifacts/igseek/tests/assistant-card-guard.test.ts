import { strict as assert } from 'node:assert';
import test from 'node:test';
import { validateAssistantReview, isWorkspaceWrite } from '../src/lib/assistant-card-guard.ts';

const event = {kind:'calendar', action:'create', summary:'Fixture review', startTime:'2028-02-29T13:00:00+02:00', endTime:'2028-02-29T12:00:00Z'} as const;
test('only a named event with a dated, ordered and timezone-qualified interval can be confirmed', () => {
  assert.doesNotThrow(() => validateAssistantReview(event, false));
  for (const patch of [{action:''}, {summary:' '}, {startTime:undefined}, {endTime:''}, {startTime:'2027-02-29T10:00:00Z'},
    {startTime:'2028-02-29T09:00:00'}, {endTime:'2028-02-29T11:00:00Z'}]) {
    assert.throws(() => validateAssistantReview({...event,...patch}, false));
  }
  assert.doesNotThrow(() => validateAssistantReview({kind:'calendar',action:'update',eventId:'fixture'},true));
});
test('empty creates do not turn into tasks; reads do not need a title or a time interval', () => {
  assert.throws(() => validateAssistantReview({kind:'tasks',action:'create', title:'  '},true));
  assert.doesNotThrow(() => validateAssistantReview({kind:'tasks',action:'create',title:'Review sample'},true));
  for(const kind of ['gmail','tasks','calendar'] as const) assert.doesNotThrow(() => validateAssistantReview({kind,action:'list'},false));
  assert.equal(isWorkspaceWrite('send'),true);
  assert.equal(isWorkspaceWrite('check_free_busy'),false);
});
