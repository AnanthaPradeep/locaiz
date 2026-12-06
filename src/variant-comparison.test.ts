import { describe, expect, it } from "vitest";
import { comparisonAttributes, comparisonPair, variantPriceDifference, type VariantPrice } from "./variant-comparison";

describe("same product variant comparison",()=>{
  it("keeps the selected variant and selects a distinct second variant",()=>{
    expect(comparisonPair(["a","b","c"],"c")).toEqual(["c","a"]);
    expect(comparisonPair(["a","a",""],"a")).toBeNull();
    expect(comparisonPair(["a","b"],"removed")).toEqual(["a","b"]);
  });
  it("calculates signed differences and preserves equal prices",()=>{
    const standard={amountMinor:349900,currency:"INR"};
    const gift={amountMinor:364900,currency:"INR"};
    expect(variantPriceDifference(standard,gift)).toBe(15000);
    expect(variantPriceDifference(gift,standard)).toBe(-15000);
    expect(variantPriceDifference(gift,gift)).toBe(0);
    expect(variantPriceDifference(standard,null)).toBeNull();
  });
  it("requires the same connected price basis",()=>{
    const price:VariantPrice={amountMinor:10000,currency:"INR",supplier:"one",method:"Online retail",moq:1};
    expect(variantPriceDifference(price,{...price,amountMinor:11000})).toBe(1000);
    for(const delta of [{currency:"EUR"},{supplier:"two"},{method:"Wholesale"},{moq:100},{tiered:true},{custom:true}])
      expect(variantPriceDifference(price,{...price,...delta})).toBeNull();
  });
  it("distinguishes different recorded values from unknown metadata",()=>{
    expect(comparisonAttributes({Finish:"Walnut",Size:12},{Finish:"Oak",Packaging:"Gift box",Invalid:{extra:true}})).toEqual([
      {label:"Finish",left:"Walnut",right:"Oak",different:true},
      {label:"Packaging",left:null,right:"Gift box",different:false},
      {label:"Size",left:"12",right:null,different:false},
    ]);
  });
});
