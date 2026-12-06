import { describe,expect,it } from "vitest";
import { savedOfferProductHref,savedOfferRows,type SavedOfferTerms } from "./saved-offer-model";

const historical:SavedOfferTerms={
  id:"offer",supplier:"supplier",product:"product",productName:"Cups",variant:"STANDARD",variantName:"Standard",
  name:"Maker",method:"Online retail",currency:"INR",moq:10,baseMinor:22000,tiers:[],shipping:["IN","SG"],
  leadDays:7,pickupId:"pickup",pickup:"Chennai",expiresAt:null,accepting:true,
};
describe("saved offer terms",()=>{
  it("keeps the historical subtotal while the saved quantity falls below the new MOQ",()=>{
    const rows=savedOfferRows(historical,{...historical,moq:50,leadDays:10,pickupId:null},25);
    expect(rows.find(row=>row.label==="Items subtotal")).toMatchObject({saved:"₹5,500.00",current:"Unavailable",changed:true});
    expect(rows.find(row=>row.label==="Quantity eligibility")).toMatchObject({current:"Below MOQ"});
    expect(rows.filter(row=>row.changed).map(row=>row.label)).toContain("Pickup");
  });
  it("ignores tier and destination ordering and distinguishes zero from missing",()=>{
    const saved={...historical,baseMinor:null,tiers:[{quantity:50,minor:19000},{quantity:25,minor:20500}]};
    expect(savedOfferRows(saved,{...saved,shipping:["SG","IN"],tiers:[...saved.tiers].reverse()},25).some(row=>row.changed)).toBe(false);
    expect(savedOfferRows(saved,{...saved,baseMinor:0},25).find(row=>row.label==="Published base price")?.changed).toBe(true);
  });
  it("preserves history and exact variant and quantity when current terms are unavailable",()=>{
    expect(savedOfferRows(historical,null,25).every(row=>row.current===null && !row.changed)).toBe(true);
    const url=new URL(savedOfferProductHref("market-cups","Gift/+ A",25,true),"https://example.test");
    expect(url.searchParams.get("sku")).toBe("Gift/+ A");
    expect(url.searchParams.get("qty")).toBe("25");
    expect(url.searchParams.get("compareOffers")).toBe("1");
  });
});
