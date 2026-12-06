import { useQuery } from "@tanstack/react-query";
import { marketClient } from "./market-foundation";

export function useVariantAvailability(product: string, variant: string, enabled = true) {
  return useQuery({
    queryKey: ["market", "variant-availability", product, variant],
    enabled: Boolean(enabled && marketClient && product && variant),
    refetchOnMount: "always",
    queryFn: async () => {
      const {data,error}=await marketClient!.rpc("variant_availability",{p_product:product,p_variant:variant});
      if (error) throw error;
      return data as "unknown" | "available" | "sold_out";
    },
  });
}
