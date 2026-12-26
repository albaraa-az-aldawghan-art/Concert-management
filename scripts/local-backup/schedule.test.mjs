import test from 'node:test';
import assert from 'node:assert/strict';
import { windowAt, quotaStart, allowance, selectRoots, withoutExcludedRoots } from './schedule.mjs';
test('Riyadh window and Monday full only',()=>{
  const at = time=>windowAt(new Date('2026-12-21T'+time+'+03:00'));
  assert.equal(at('06:59:59').allowed,false);
  assert.ok(at('07:00:00').allowed && at('07:00:00').weekly);
  assert.equal(at('09:49:59').allowed,true);
  assert.equal(at('09:50:00').allowed,false);
  assert.equal(windowAt(new Date('2026-12-17T04:00:00Z')).weekly,false);
});
test('Pacific quota day, reserve and missing readings',()=>{
  assert.equal(quotaStart(new Date('2026-12-21T04:00:00Z')),'2026-12-20T08:00:00.000Z');
  assert.equal(quotaStart(new Date('2026-06-21T04:00:00Z')),'2026-06-20T07:00:00.000Z');
  for(const v of [null,NaN,-1,49821,45000]) assert.equal(allowance(v,true),0);
  assert.equal(allowance(0,true),20000);
  assert.equal(allowance(0,false),1500);
  assert.equal(allowance(44000,false),500);
});
test('every root assigned and priority collections included daily',()=>{
  const ids = ['expense_vouchers','receipt_vouchers','cost_material_requests',...Array.from({length:40},(_,i)=>String(i))];
  const parts = [2,3,4,5,6,0].map(d=>selectRoots(ids,d));
  assert.deepEqual(new Set(parts.flat()),new Set(ids));
  assert.ok(parts.every(p=>ids.slice(0,3).every(id=>p.includes(id))));
  assert.deepEqual(selectRoots(ids,1),ids);
});
test('activity log is excluded from Firestore backups and other roots are kept',()=>{
  const ids = ['activity_logs','concerts','concert_payments','users'];
  assert.deepEqual(withoutExcludedRoots(ids),['concerts','concert_payments','users']);
  assert.deepEqual(withoutExcludedRoots(['concerts']),['concerts']);
});
