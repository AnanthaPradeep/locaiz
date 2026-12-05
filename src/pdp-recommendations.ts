import type { Listing } from "./catalog";
import { retailVariants } from "./product-commerce";

const useCases = [
  { ids:["studio-headphones","wireless-earbuds"], reason:"Personal wireless audio" },
  { ids:["stainless-bottle","sports-bottle"], reason:"Reusable drink bottle" },
];
export const compatibility = [
  { productId:"studio-headphones", compatibleProductId:"audio-pads", reason:"Replacement pads for this model" },
] as const;

export function recommendProducts(item:Listing,catalog:readonly Listing[],selectedPrice:number,recent:readonly Listing[]) {
  const used=new Set([item.id]);
  const worksWith=compatibility.filter((connection)=>connection.productId===item.id).flatMap((connection)=>{
    const target=catalog.find((product)=>product.id===connection.compatibleProductId);
    if (!target || used.has(target.id)) return [];
    used.add(target.id);
    return [{item:target,reason:connection.reason}];
  });
  const useCase=useCases.find((group)=>group.ids.includes(item.id));
  const similar=catalog.flatMap((candidate)=>{
    if (used.has(candidate.id) || candidate.section!=="shop" || candidate.quoteOnly) return [];
    const price=retailVariants(candidate).filter(({stock})=>stock>0).reduce<number|undefined>(
      (best,variant)=>best===undefined || Math.abs(variant.price-selectedPrice)<Math.abs(best-selectedPrice) ? variant.price : best,undefined);
    if (price===undefined) return [];
    const sameUseCase=!!useCase?.ids.includes(candidate.id);
    const matches=Object.entries(item.specifications??{}).filter(([attribute,value])=>candidate.specifications?.[attribute]===value);
    const useMatch=matches.find(([attribute])=>attribute!=="Material");
    if (!sameUseCase && (candidate.category!==item.category || !useMatch)) return [];
    const proximity=Math.abs(price-selectedPrice)/Math.max(price,selectedPrice,1);
    const score=Number(!!sameUseCase)*100+matches.length*20+(1-proximity)*10+Number(!!candidate.image);
    return [{item:candidate,score,reason:sameUseCase ? useCase!.reason : "Matching "+useMatch![0].toLowerCase()+" · "+useMatch![1]}];
  }).sort((a,b)=>b.score-a.score||a.item.id.localeCompare(b.item.id)).filter(({item:product})=>{
    if (used.has(product.id)) return false;
    used.add(product.id);
    return true;
  });
  const viewed=recent.filter((product)=>{
    if (used.has(product.id)) return false;
    used.add(product.id);
    return true;
  });
  return {worksWith,similar,viewed};
}
