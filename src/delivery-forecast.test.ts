import { describe, expect, it } from "vitest";
import { scheduleDeliveryImpact, summarizeDelivery, type DeliveryPlan, type DeliveryRow } from "./delivery-forecast";

const row: DeliveryRow = {
  label:"Batch 1",first_unit:1,last_unit:60,method:"shipping",ready:"2026-12-15",eta:null,
  pickup_start:null,pickup_end:null,location:null,state:"Received",source:"receipt",
  receipt:"2026-12-16T04:30:00Z",risk:"received",
};
const plan: DeliveryPlan = {id:"order",thread:"thread",title:"Baskets",maker:"Maker",status:"preparing",
  deadline:"2026-12-20",quantity:100,method:"shipping",rows:[row,
    {...row,label:"Production",first_unit:61,last_unit:100,state:"Planned",risk:"risk",eta:"2026-12-22",receipt:null}]};

describe("buyer delivery forecasts", () => {
  it("compares civil dates using quoted calendar-day transit", () => {
    expect(scheduleDeliveryImpact("shipping","2026-12-15","2026-12-18",4,"2026-12-20")).toEqual({
      deadline:"2026-12-20",current:"2026-12-19",proposed:"2026-12-22",daysLate:2,
    });
    expect(scheduleDeliveryImpact("shipping","2026-12-29","2026-12-31",3,null).proposed).toBe("2027-01-03");
  });
  it("preserves uncertainty for pickup and for shipping without transit", () => {
    expect(scheduleDeliveryImpact("pickup","2026-12-15","2026-12-18",4,"2026-12-20").proposed).toBeNull();
    expect(scheduleDeliveryImpact("shipping","2026-12-15","2026-12-18",null,"2026-12-20").proposed).toBeNull();
    expect(scheduleDeliveryImpact("shipping","2026-12-15","2026-12-20",0,"2026-12-20").daysLate).toBe(0);
  });
  it("counts only outstanding quantities as risk and reports overdue on read", () => {
    expect(summarizeDelivery(plan,"2026-12-19")).toMatchObject({received:60,outstanding:40,atRisk:40,overdue:false});
    expect(summarizeDelivery(plan,"2026-12-21")).toMatchObject({received:60,outstanding:40,atRisk:40,overdue:true});
    expect(summarizeDelivery({...plan,status:"completed"},"2026-12-21")).toMatchObject({atRisk:0,overdue:false});
  });
});
