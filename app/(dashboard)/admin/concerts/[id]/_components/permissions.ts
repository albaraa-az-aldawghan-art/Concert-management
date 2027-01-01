/* صلاحيات صفحة الحفلة: كل زر مفتاحه المستقل، يُمنح وحده من قائمة الدور.
   الأدمن يملكها كلها دائماً. */
import type { PermissionPage } from "@/types";

type Feat = (page: PermissionPage, feature: string) => boolean;

export function concertPermissions(feat: Feat) {
  const fx = {
    /* بيانات الحفلة — كل حقل على حدة */
    editDate:     feat("concerts", "edit_date"),
    editVenue:    feat("concerts", "edit_venue"),
    editLocation: feat("concerts", "edit_location"),
    editPeople:   feat("concerts", "edit_people"),
    editNotes:    feat("concerts", "edit_notes"),
    editPrice:    feat("concerts", "edit_price"),
    editHall:     feat("concerts", "edit_hall"),
    markPaid:     feat("concerts", "mark_paid"),

    /* الدفعات */
    payView:    feat("concerts", "pay_view"),
    payAdd:     feat("concerts", "pay_add"),
    payInvoice: feat("concerts", "pay_invoice"),
    payDelete:  feat("concerts", "pay_delete"),

    /* المصروفات */
    expView:   feat("concerts", "exp_view"),
    expAdd:    feat("concerts", "exp_add"),
    expDelete: feat("concerts", "exp_delete"),

    /* المواد */
    matView:    feat("concerts", "mat_view"),
    matAdd:     feat("concerts", "mat_add"),
    matEditQty: feat("concerts", "mat_edit_qty"),
    matDelete:  feat("concerts", "mat_delete"),

    /* الأكل */
    foodView:    feat("concerts", "food_view"),
    foodAdd:     feat("concerts", "food_add"),
    foodEditQty: feat("concerts", "food_edit_qty"),
    foodDelete:  feat("concerts", "food_delete"),
    kitchen:     feat("concerts", "send_kitchen"),
    warehouse:   feat("concerts", "send_warehouse"),

    /* الفريق والوثائق */
    assignSup: feat("concerts", "assign_supervisors"),
    assignEmp: feat("concerts", "assign_employees"),
    stages:    feat("concerts", "stages_view"),
    wfRun:     feat("concerts", "wf_run"),
    wfUndo:    feat("concerts", "wf_undo"),
    log:       feat("concerts", "log_view"),
    contract:  feat("concerts", "contract_view"),
    cancel:    feat("concerts", "cancel"),
  };

  /* الحقول الظاهرة داخل كل مجموعة */
  const ff = {
    payMethod:  feat("concerts", "pf_method"),
    payDate:    feat("concerts", "pf_date"),
    payAmount:  feat("concerts", "pf_amount"),
    payBank:    feat("concerts", "pf_bank"),
    payInvoice: feat("concerts", "pf_invoice"),
    payActor:   feat("concerts", "pf_actor"),
    expType:     feat("concerts", "ef_type"),
    expSupplier: feat("concerts", "ef_supplier"),
    expAmount:   feat("concerts", "ef_amount"),
    expDate:     feat("concerts", "ef_date"),
    expActor:    feat("concerts", "ef_actor"),
    matCost:     feat("concerts", "mf_cost"),
    matAssignee: feat("concerts", "mf_assignee"),
    matStatus:   feat("concerts", "mf_status"),
    foodCost:      feat("concerts", "ff_cost"),
    foodAvailable: feat("concerts", "ff_available"),
    wfActor:       feat("concerts", "wf_actor"),
  };
  /* تسجيل منصرف على هذه الحفلة تحديداً — نفس صلاحية صفحة المنصرف
     المركزية (costs.out_add)، فما يظهر هنا يعمل فعلاً على الخادم */
  const canDispense = feat("costs", "out_add");
  const hasAnyPower = Object.values(fx).some(Boolean);
  return { fx, ff, canDispense, hasAnyPower };
}

export type ConcertFx = ReturnType<typeof concertPermissions>["fx"];
export type ConcertFf = ReturnType<typeof concertPermissions>["ff"];
