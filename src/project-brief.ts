import { requestedSample } from "./craft-brief";

export type Brief = {
  title: string; specifications: string; quantity: number; unit: string; destination: string;
  deadline: string | null; currency: string; custom: boolean;
};
export type BriefRevision = { id: string; version: number; brief: Brief; published_at: string };
export type BriefUpdate = { thread_id: string; sent_at: string; acknowledged_at: string | null };

export function briefFromForm(form: FormData): Brief {
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const notes = field("specifications").split(/\r?\n/).filter((line) => !/^Sample quantity: [1-9]\d*$/.test(line)).join("\n").trim();
  const sample = field("sample");
  if (sample && (!/^\d+$/.test(sample) || Number(sample) < 1 || Number(sample) > 1000000))
    throw new Error("Enter a whole sample quantity from 1 to 1,000,000.");
  const specifications = [sample ? "Sample quantity: " + Number(sample) : "", notes].filter(Boolean).join("\n");
  if (specifications.length > 3000) throw new Error("Shorten the specifications to fit the sample quantity.");
  return {
    title: field("title"), specifications, quantity: Number(field("quantity")), unit: field("unit"),
    destination: field("destination"), deadline: field("deadline") || null,
    currency: field("currency").toUpperCase(), custom: form.has("custom"),
  };
}

export const briefNotes = (brief: Brief) => brief.specifications.split(/\r?\n/)
  .filter((line) => !/^Sample quantity: [1-9]\d*$/.test(line)).join("\n").trim();

export function briefDifferences(previous: Brief, proposed: Brief) {
  const rows = (brief: Brief) => [
    brief.title, briefNotes(brief), String(brief.quantity), brief.unit, requestedSample(brief.specifications) ?? "",
    brief.destination, brief.deadline ?? "", brief.currency, brief.custom ? "Required" : "Optional",
  ];
  const old = rows(previous);
  const next = rows(proposed);
  return ["Title", "Specifications", "Quantity", "Unit", "Sample quantity", "Delivery destination", "Required date", "Currency", "Customisation"]
    .map((label, index) => ({
      label, old: old[index], next: next[index],
      status: old[index] === next[index] ? "Unchanged" : !old[index] ? "Added" : !next[index] ? "Removed" : "Changed",
    }));
}
