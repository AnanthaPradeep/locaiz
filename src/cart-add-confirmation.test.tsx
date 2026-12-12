import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, test } from "vitest";
import { CartAddConfirmation } from "./cart-add-confirmation";
import { useDemo } from "./store";

beforeEach(()=>useDemo.setState({cart:{},liked:["globe-lamp"],includeAlertSample:false}));

test("records the exact added variant and totals the same quantities as the cart",()=>{
  const {addCartVariant}=useDemo.getState();
  expect(addCartVariant("studio-headphones","standard",1)).toMatchObject({ok:true,key:"studio-headphones"});
  const added=addCartVariant("studio-headphones","gift",2);
  expect(added).toMatchObject({ok:true,key:"studio-headphones:gift",variant:"Gift packaging",photo:"hero",
    quantity:2,unitPrice:5149,lineSubtotal:10298,cartSubtotal:15297});
  expect(useDemo.getState().cart).toEqual({"studio-headphones":1,"studio-headphones:gift":2});
  expect(useDemo.getState().liked).toEqual(["globe-lamp"]);
  if (!added.ok) throw new Error("Expected a successful addition");
  const markup=renderToStaticMarkup(<MemoryRouter><CartAddConfirmation added={added} onDismiss={()=>{}} /></MemoryRouter>);
  expect(markup).toContain("Gift packaging");
  expect(markup).toContain("Added line subtotal");
  expect(markup).toContain("₹10,298");
  expect(markup).toContain("₹15,297");
  expect(markup).toContain("href=\"/account/cart\"");
  expect(markup).toContain("Continue shopping");
});

test("rejects invalid and excess quantities without partial additions, including on repeated calls",()=>{
  const {addCartVariant}=useDemo.getState();
  for(const quantity of [0,-1,0.5,NaN,Infinity]){
    expect(addCartVariant("studio-headphones","gift",quantity)).toMatchObject({ok:false,reason:"invalid"});
  }
  expect(addCartVariant("studio-headphones","missing",1)).toMatchObject({ok:false,reason:"unavailable"});
  expect(addCartVariant("globe-lamp","gift",1)).toMatchObject({ok:false,reason:"unavailable"});
  expect(addCartVariant("cnc-router","standard",1)).toMatchObject({ok:false,reason:"unavailable"});
  expect(useDemo.getState().cart).toEqual({});
  expect(addCartVariant("studio-headphones","gift",4)).toMatchObject({ok:true,quantity:4});
  expect(addCartVariant("studio-headphones","gift",4)).toEqual({ok:false,reason:"limit",remaining:1});
  expect(addCartVariant("studio-headphones","gift",1)).toMatchObject({ok:true,quantity:1});
  expect(addCartVariant("studio-headphones","gift",1)).toEqual({ok:false,reason:"limit",remaining:0});
  expect(useDemo.getState().cart).toEqual({"studio-headphones:gift":5});
});
