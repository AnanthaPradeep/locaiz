import { z } from "zod";

const projectSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(80),
  fields: z.record(z.string(), z.string()),
  makers: z.array(z.object({ id: z.string().min(1), name: z.string() })).max(3),
  edited: z.number(),
});

export type SourcingProject = z.infer<typeof projectSchema>;
export const sourcingProjectsHref = "/account/buying-journey?view=projects";
export const projectHref = (id: string) => sourcingProjectsHref + "&project=" + encodeURIComponent(id);
const key = (user: string) => "locaiz-sourcing-projects:" + user;

export function readProjects(user: string): SourcingProject[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(user)) ?? "[]");
    return Array.isArray(stored) ? stored.flatMap((value) => {
      const parsed = projectSchema.safeParse(value);
      return parsed.success ? [parsed.data] : [];
    }) : [];
  } catch {
    return [];
  }
}

export function upsertProject(projects: SourcingProject[], project: SourcingProject) {
  return [project, ...projects.filter(({ id }) => id !== project.id)];
}

export function persistProject(user: string, project: SourcingProject) {
  const next = upsertProject(readProjects(user), project);
  localStorage.setItem(key(user), JSON.stringify(next));
  return next;
}

export function projectPayload(project: SourcingProject) {
  const { fields } = project;
  const title = fields.title?.trim();
  const destination = fields.destination?.trim();
  const quantity = Number(fields.quantity);
  const sample = fields.sampleQuantity ? Number(fields.sampleQuantity) : undefined;
  const businesses = [...new Set(project.makers.map(({ id }) => id))];
  if (!title || title.length < 3 || title.length > 120 || !destination || destination.length < 2 || destination.length > 120)
    throw new Error("Enter a requirement title and delivery destination.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000000)
    throw new Error("Enter a whole quantity from 1 to 1,000,000.");
  if (sample !== undefined && (!Number.isInteger(sample) || sample < 1 || sample > 1000000))
    throw new Error("Enter a whole sample quantity from 1 to 1,000,000.");
  if (businesses.length < 1 || businesses.length > 3 || businesses.length !== project.makers.length)
    throw new Error("Choose one to three different makers.");
  const currency = fields.currency?.trim().toUpperCase() || "INR";
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Enter a three-letter currency code.");
  const specifications = [
    ...(sample ? ["Sample quantity: " + sample] : []),
    fields.specifications?.trim(),
  ].filter(Boolean).join("\n");
  if (specifications.length > 3000) throw new Error("Shorten the specifications to 3,000 characters including the sample quantity.");
  return {
    title, specifications, quantity, destination, currency, businesses,
    submission: project.id, unit: fields.unit || "units", deadline: fields.deadline || null,
    custom: fields.custom === "on", budget: null,
  };
}
