import { describe,expect,it } from "vitest";
import { deliveryParams,destinationFromParams,domesticDestination,landedCost,type DeliveryTerms } from "./landed-cost";
import type { BuyingOffer } from "./offer-comparison";

const offer:BuyingOffer={
  id:"retail",supplier:"maker",name:"Maker",method:"Online retail",currency:"INR",
  moq:10,baseMinor:24000,tiers:[{quantity:25,minor:22000}],shipping:["IN"],
};
const confirmed:DeliveryTerms={
  serviceable:true,rate:{id:"rate",currency:"INR",feeMinor:45000,taxTreatment:"included",taxMinor:null,otherMinor:0,expiresAt:null},
};

describe("domestic landed cost",()=>{
  it("uses the applied item tier and adds only confirmed charges",()=>{
    expect(landedCost(offer,25,confirmed,"delivery")).toMatchObject({subtotal:550000,delivery:45000,tax:0,other:0,total:595000});
    expect(landedCost({...offer,tiers:[{quantity:25,minor:20800}]},25,{serviceable:true,rate:null},"delivery"))
      .toMatchObject({subtotal:520000,known:520000,delivery:null,total:null});
  });
  it("handles confirmed zero, additional tax and additional charges",()=>{
    const rate={...confirmed.rate!,feeMinor:0,taxTreatment:"extra" as const,taxMinor:1000,otherMinor:2000};
    expect(landedCost(offer,25,{serviceable:true,rate},"delivery")).toMatchObject({delivery:0,tax:1000,other:2000,total:553000});
  });
  it("withholds totals for unknown charges, unavailable pricing, unsupported currency, and pickup",()=>{
    expect(landedCost(offer,25,{serviceable:true,rate:{...confirmed.rate!,taxTreatment:"unknown"}},"delivery").total).toBeNull();
    expect(landedCost(offer,25,{serviceable:true,rate:{...confirmed.rate!,otherMinor:null}},"delivery").total).toBeNull();
    expect(landedCost(offer,9,confirmed,"delivery").total).toBeNull();
    expect(landedCost({...offer,currency:"USD"},25,confirmed,"delivery").total).toBeNull();
    expect(landedCost(offer,25,confirmed,"pickup")).toMatchObject({subtotal:550000,delivery:null,total:null});
  });
  it("keeps historical terms while excluding an expired rate from a current total",()=>{
    const terms={serviceable:true,rate:{...confirmed.rate!,expiresAt:"2026-12-31T12:00:00Z"}};
    expect(landedCost(offer,25,terms,"delivery",Date.parse("2026-12-30")).total).toBe(595000);
    expect(landedCost(offer,25,terms,"delivery",Date.parse(terms.rate.expiresAt)).total).toBeNull();
  });
  it("requires a valid Indian PIN or an explicit city and state",()=>{
    expect(domesticDestination("Coimbatore","","")).toBeNull();
    expect(domesticDestination("Coimbatore","Tamil Nadu","041001")).toBeNull();
    const location=domesticDestination("","  Tamil   Nadu ","641001");
    expect(location).toEqual({country:"IN",city:"",state:"Tamil Nadu",pin:"641001"});
    expect(destinationFromParams(deliveryParams(location!,"pickup"))).toEqual(location);
    expect(destinationFromParams(new URLSearchParams({destination:"FR",pin:"641001"}))).toBeNull();
  });
});
