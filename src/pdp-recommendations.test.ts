import { describe, expect, it } from "vitest";
import { products } from "./catalog";
import { recommendProducts } from "./pdp-recommendations";
const product = (id:string) => products.find((item)=>item.id===id)!;
describe("PDP discovery",()=>{
  it("separates genuine substitutes and explicit one-way compatibility",()=>{
    const source=product("studio-headphones");
    const result=recommendProducts(source,products,4999,[source,product("audio-pads"),product("wireless-earbuds"),product("globe-lamp")]);
    expect(result.worksWith.map(({item})=>item.id)).toEqual(["audio-pads"]);
    expect(result.similar.map(({item})=>item.id)).toEqual(["wireless-earbuds"]);
    expect(result.viewed.map(({id})=>id)).toEqual(["globe-lamp"]);
    expect(recommendProducts(product("audio-pads"),products,699,[]).worksWith).toEqual([]);
  });
  it("does not recommend a sold-out substitute for stock recovery",()=>{
    const source=product("studio-headphones");
    const soldOut={...product("wireless-earbuds"),demoStock:0};
    expect(recommendProducts(source,[source,soldOut],4999,[]).similar).toEqual([]);
  });
});
