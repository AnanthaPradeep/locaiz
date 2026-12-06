import { offerEnquiryHref } from "./offer-comparison";

export function productQaEnquiry(product:string,variant:string,quantity:number,recipient:{id:string;offer?:string}) {
  if(recipient.offer) return offerEnquiryHref({id:recipient.offer,supplier:recipient.id},product,variant,quantity,new URLSearchParams());
  return "/account/journey?"+new URLSearchParams({product,variant,supplier:recipient.id,qty:String(quantity),new:"1"});
}
