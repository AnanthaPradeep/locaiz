import { marketClient } from "./market-foundation";

export type RecentPublishedProduct = {
  id: string;
  name: string;
  sourcing_categories: { name: string } | null;
  market_media: { object_name: string; alt_text: string }[];
};

export async function recentPublishedProducts(ids: string[]) {
  const { data, error } = await marketClient!.from("sourcing_products")
    .select("id,name,sourcing_categories(name),market_media(object_name,alt_text)")
    .in("id", ids)
    .eq("publication_state", "published")
    .overrideTypes<RecentPublishedProduct[], { merge: false }>();
  if (error) throw error;
  return data;
}
