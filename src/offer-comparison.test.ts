import { describe, expect, it } from "vitest";
import { buyingQuantity, offerAmount, offerEnquiryHref, type BuyingOffer } from "./offer-comparison";

const sample:BuyingOffer={id:"offer-a",supplier:"supplier-a",name:"Local supplier",method:"Local retail",currency:"INR",
  moq:10,baseMinor:22000,tiers:[],shipping:[]};
describe("exact variant offer comparison",()=>{
  it("validates requested quantity separately from cart stock",()=>{
    for(const raw of ["", "0", "2.5", "-1", "1000001","NaN"]) expect(buyingQuantity(raw)).toBeNull();
    expect(buyingQuantity("1000000")).toBe(1000000);
  });
  it("compares 25 requested units and omits a subtotal for MOQ 50",()=>{
    expect(offerAmount(sample,25)).toMatchObject({eligibility:"eligible",subtotal:550000});
    expect(offerAmount({...sample,moq:50,baseMinor:18000},25)).toMatchObject({eligibility:"below",subtotal:null});
    expect(offerAmount({...sample,maximum:20},25)).toMatchObject({eligibility:"above",subtotal:null});
  });
  it("uses the highest applicable tier and ignores malformed tiers",()=>{
    const offer={...sample,tiers:[{quantity:50,minor:19000},{quantity:25,minor:20500},{quantity:8,minor:100},
      {quantity:30,minor:-50},{quantity:40,minor:18000},{quantity:40,minor:17500}]};
    expect(offerAmount(offer,25)).toMatchObject({tier:{quantity:25,minor:20500},subtotal:512500});
    expect(offerAmount(offer,50)).toMatchObject({tier:{quantity:50,minor:19000},subtotal:950000});
    expect(offerAmount({...sample,baseMinor:null},25).subtotal).toBeNull();
  });
  it("encodes exact offer and quantity while retaining optional intent",()=>{
    const url=new URL(offerEnquiryHref(sample,"product","SKU/+ A",25,new URLSearchParams({destination:"IN"})),"https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({supplier:"supplier-a",product:"product",variant:"SKU/+ A",
      offer:"offer-a",qty:"25",destination:"IN",new:"1"});
  });
});
