import {expect,it} from "vitest";
import {productQaEnquiry} from "./product-qa-model";

it("preserves exact offer context without copying private question details",()=>{
  const recipient={id:"seller",offer:"offer",question:"Private question"};
  const href=productQaEnquiry("basket","STANDARD",25,recipient);
  expect(Object.fromEntries(new URLSearchParams(href.split("?")[1]))).toEqual({
    product:"basket",variant:"STANDARD",supplier:"seller",offer:"offer",qty:"25",new:"1",
  });
});

it("uses the existing enquiry without an offer for a product owner",()=>{
  const href=productQaEnquiry("basket","GIFT",1,{id:"maker"});
  expect(Object.fromEntries(new URLSearchParams(href.split("?")[1]))).toEqual({
    product:"basket",variant:"GIFT",supplier:"maker",qty:"1",new:"1",
  });
});
