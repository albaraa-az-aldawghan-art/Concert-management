import assert from "node:assert/strict";
import test from "node:test";
import { adminTargetError, assignableRoleError, ownRoleEditError } from "./user-management";
import { riyadhDateString } from "./event-date";

test("صلاحية «إضافة موظف» لا تنشئ حساب مدير ولا دوراً مجهولاً", () => {
  assert.match(assignableRoleError("admin", null) ?? "", /مدير/);
  assert.equal(assignableRoleError("owner", null), "دور غير معروف");
  assert.equal(assignableRoleError(undefined, null), "دور غير معروف");
  assert.equal(assignableRoleError("custom", ""), "الدور المخصص مطلوب");
  assert.equal(assignableRoleError("custom", "a/b"), "الدور المخصص مطلوب");
  for (const role of ["warehouse_manager", "supervisor", "employee", "kitchen"]) assert.equal(assignableRoleError(role, null), null);
  assert.equal(assignableRoleError("custom", "role123"), null);
});

test("حساب المدير لا يعدّله ولا يحذفه إلا مدير", () => {
  assert.match(adminTargetError(false, "admin", "تعديل") ?? "", /لا يمكنك تعديل حساب المدير/);
  assert.match(adminTargetError(false, "admin", "حذف") ?? "", /لا يمكنك حذف حساب المدير/);
  assert.equal(adminTargetError(true, "admin", "تعديل"), null);
  assert.equal(adminTargetError(false, "employee", "تعديل"), null);
  assert.equal(adminTargetError(false, undefined, "حذف"), null);
});

test("لا يعدّل أحد الدور الذي يحمله، والمدير غير مقيّد", () => {
  assert.ok(ownRoleEditError(false, "roleA", "roleA"));
  assert.equal(ownRoleEditError(false, "roleA", "roleB"), null);
  assert.equal(ownRoleEditError(false, "roleA", null), null, "إنشاء دور جديد");
  assert.equal(ownRoleEditError(true, null, "roleA"), null);
});

test("تاريخ الرياض: حفلة الساعة 12 ليلاً تبقى في يومها (لا يوم غرينتش)", () => {
  // 25 أكتوبر 00:00 بتوقيت الرياض = 24 أكتوبر 21:00 غرينتش
  const midnight = new Date("2026-10-25T00:00:00+03:00");
  assert.equal(midnight.toISOString().slice(0, 10), "2026-10-24");
  assert.equal(riyadhDateString(midnight), "2026-10-25");
  // 2:30 فجراً بالرياض ما زال يوم أمس بغرينتش
  assert.equal(riyadhDateString(new Date("2027-01-01T02:30:00+03:00")), "2027-01-01");
});
