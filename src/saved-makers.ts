import { z } from "zod";

const maker = z.object({
  id: z.string().min(1),
  name: z.string(),
  location: z.string().optional(),
  state: z.string().optional(),
  craft: z.string().optional(),
  types: z.array(z.string()),
  minimum: z.number().positive().optional(),
  custom: z.boolean().optional(),
  pickup: z.boolean().optional(),
  sample: z.boolean(),
  profile: z.string().regex(/^\/(?:sourcing\/supplier|supplier|listing\/global)\/[^/]+$/),
  rfq: z.string().regex(/^\/(?:connect|account\/journey)\?/).optional(),
});
const shortlist = z.object({
  name: z.string().max(80),
  entries: z.array(maker.extend({ note: z.string().max(1000) })),
});

export type MakerToSave = z.infer<typeof maker>;
export type MakerShortlist = z.infer<typeof shortlist>;
export const emptyShortlist: MakerShortlist = { name: "My sourcing shortlist", entries: [] };
export const savedMakersHref = "/account/buying-journey?view=makers";
const key = (user: string) => "locaiz-saved-makers:" + user;

export function demoManufacturerMaker(item: { id: string; name: string; category: string; city?: string; detail: string }): MakerToSave {
  return {
    id: item.id, name: item.name, craft: item.category,
    location: [item.city, item.detail].filter(Boolean).join(", "),
    state: item.id === "weft-works" ? "Tamil Nadu" : undefined,
    types: ["Manufacturer"], minimum: 25, sample: true,
    profile: "/listing/global/" + item.id,
    rfq: "/connect?" + new URLSearchParams({ find: "1", q: item.category, customNotes: "Preferred sample maker: " + item.name }),
  };
}

export function readMakerShortlist(user: string): MakerShortlist {
  const raw = localStorage.getItem(key(user));
  if (!raw) return emptyShortlist;
  try {
    const parsed = shortlist.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : emptyShortlist;
  } catch {
    return emptyShortlist;
  }
}

export function updateMakerShortlist(user: string, update: (value: MakerShortlist) => MakerShortlist) {
  const next = update(readMakerShortlist(user));
  localStorage.setItem(key(user), JSON.stringify(next));
  return next;
}

export function saveMaker(value: MakerShortlist, maker: MakerToSave): MakerShortlist {
  return value.entries.some(({ id }) => id === maker.id)
    ? value
    : { ...value, entries: [...value.entries, { ...maker, note: "" }] };
}
