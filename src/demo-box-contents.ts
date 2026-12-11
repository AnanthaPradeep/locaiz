import { emptyPackage,type PackageRow,type PublishedPackage } from "./product-box-contents";

function item(id:string,name:string,quantity:number,note=""):PackageRow {
  return {id,name,quantity,unit:quantity===1 ? "piece" : "pieces",note};
}

function example(included:PackageRow[],required?:PackageRow[],optional?:PackageRow[]):PublishedPackage {
  return {source:"Illustrative package",offer:null,demo:true,contents:{
    included:{status:"items",items:included},
    required:required ? {status:"items",items:required} : {status:"none",items:[]},
    optional:optional ? {status:"items",items:optional} : emptyPackage().optional,
  }};
}

const fixtures:Record<string,Record<string,PublishedPackage>>={
  "studio-headphones":{
    standard:example([item("headphones","Wireless headphones",1)],undefined,[
      {...item("pads","Replacement ear pads",1),accessory:{product:"audio-pads",variant:"standard",evidence:"Replacement pads for this demo model"}},
    ]),
    gift:example([item("headphones","Wireless headphones",1),item("case","Gift box",1)]),
  },
  "usb-c-hub":{
    standard:example([item("hub","USB-C hub",1)],[item("charger","Compatible USB-C charger",1,"For use with pass-through charging.")]),
    "desk-kit":example([item("hub","USB-C hub",1),item("hdmi","HDMI cable",1)],
      [item("charger","Compatible USB-C charger",1,"For use with pass-through charging.")]),
  },
  "stoneware-cups":{standard:example([item("cups","Handmade cups",2)])},
  "shaft-coupling":{standard:{...example([item("coupling","Shaft coupling",1)]),contents:{
    included:{status:"items",items:[item("coupling","Shaft coupling",1)]},
    required:{status:"unknown",items:[]},
    optional:{status:"unknown",items:[]},
  }}},
};

export function demoPackage(product:string,variant:string) {
  return fixtures[product]?.[variant] ?? null;
}
