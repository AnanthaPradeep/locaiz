import { findRegionalCraft, regionalRequestHref } from "../regional-crafts";
import type { MakerToSave } from "../saved-makers";
import { ancestry, placeName, products, type Offer, type suppliers } from "./catalog";
import type { sampleRegionalMakers } from "./regional-data";

export function regionalSampleMaker(maker: (typeof sampleRegionalMakers)[number]): MakerToSave {
  const state = findRegionalCraft(maker.region, maker.craft)?.state;
  return {
    id: maker.id, name: maker.name, state, location: [maker.locality, state].filter(Boolean).join(", "),
    craft: maker.craft, types: ["Artisan"], minimum: maker.minimum, custom: maker.custom, pickup: maker.pickup,
    sample: true, profile: "/sourcing/supplier/" + maker.id + "?" + new URLSearchParams({ region: maker.region, craft: maker.craft }),
    rfq: regionalRequestHref(maker.region, maker.craft, false, maker),
  };
}

export function sampleSupplier(supplier: (typeof suppliers)[number], offer?: Offer): MakerToSave {
  const craft = products.find(({ id }) => id === offer?.productId)?.name;
  return {
    id: supplier.id, name: supplier.name, location: placeName(supplier.base),
    state: ancestry(supplier.base).find(({ kind }) => kind === "State")?.name,
    types: supplier.roles, craft, minimum: offer?.moq, custom: offer?.custom, pickup: offer?.pickup ? true : undefined,
    sample: true, profile: "/sourcing/supplier/" + supplier.id,
    rfq: "/connect?" + new URLSearchParams({ find: "1", q: craft ?? "", customNotes: "Preferred sample maker: " + supplier.name }),
  };
}

export function connectedMaker(maker: Omit<MakerToSave, "sample" | "profile" | "rfq">, verified: boolean, region?: string): MakerToSave {
  const context = region && maker.craft ? new URLSearchParams({ region, craft: maker.craft }) : undefined;
  return {
    ...maker, sample: false,
    profile: "/supplier/" + maker.id + (context ? "?" + context : ""),
    rfq: !verified ? undefined : region && maker.craft
      ? regionalRequestHref(region, maker.craft, true, maker)
      : "/account/journey?" + new URLSearchParams({ new: "1", supplier: maker.id, ...(maker.craft && { brief: maker.craft }) }),
  };
}
