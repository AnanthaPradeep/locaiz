import {expect,it} from "vitest";
import {accessoryHref,emptyPackage,packageError,packageIsIncomplete,type PackageRow} from "./product-box-contents";
import {demoPackage} from "./demo-box-contents";

const item:PackageRow={id:"hub",name:"Hub",quantity:1,unit:"piece",note:""};

it("keeps missing information distinct from confirmed none",()=>{
  const data=emptyPackage();
  expect(packageIsIncomplete(data)).toBe(true);
  data.required.status="none";
  expect(packageError(data)).toBeNull();
  data.included.status="items";
  expect(packageError(data)).toMatch(/status/);
});

it("rejects contradictory classifications and fractional quantities",()=>{
  const data=emptyPackage();
  data.included={status:"items",items:[item]};
  data.required={status:"items",items:[{...item,id:"copy",name:" HUB "}]};
  expect(packageError(data)).toMatch(/unique/);
  data.required.items=[{...item,id:"charger",name:"Charger",quantity:1.5}];
  expect(packageError(data)).toMatch(/whole quantity/);
});

it("keeps the exact SKU and its per-unit contents in the demo",()=>{
  expect(demoPackage("usb-c-hub","standard")?.contents.included.items).toHaveLength(1);
  expect(demoPackage("usb-c-hub","desk-kit")?.contents.included.items).toHaveLength(2);
  expect(demoPackage("usb-c-hub","invalid")).toBeNull();
  expect(demoPackage("stoneware-cups","standard")?.contents.included.items[0].quantity).toBe(2);
});

it("opens an exact accessory PDP without a cart action",()=>{
  expect(accessoryHref({product:"market-charger",variant:"STANDARD",evidence:"Manufacturer lists this SKU"}))
    .toBe("/listing/shop/market-charger?item=market-charger&sku=STANDARD");
});
